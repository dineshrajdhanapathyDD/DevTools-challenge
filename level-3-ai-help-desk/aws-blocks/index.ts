/**
 * Backend — aws-blocks/index.ts
 *
 * Level 3: AI Help Desk
 *
 * Features:
 *  - AuthCognito with customer + agent groups
 *  - DistributedTable for tickets and rate limiting
 *  - FileBucket for protected document uploads
 *  - KnowledgeBase for semantic document retrieval
 *  - Agent with tools (searchHelpDocs, createTicket)
 *  - Realtime for live ticket updates (agent-only)
 *  - Logger for structured logging
 *  - Metrics for operational metrics
 *  - Fixed-window rate limiter with optimistic concurrency
 */
import {
  Scope,
  ApiNamespace,
  AuthCognito,
  DistributedTable,
  DistributedTableErrors,
  FileBucket,
  KnowledgeBase,
  Agent,
  Realtime,
  Logger,
  Metrics,
  isBlocksError,
} from '@aws-blocks/blocks';
import { z } from 'zod';

// ─── Scope ───────────────────────────────────────────────────────────────────
const scope = new Scope('help-desk-app');

// ─── Logger ──────────────────────────────────────────────────────────────────
const logger = new Logger(scope, 'app-logger');

// ─── Metrics ─────────────────────────────────────────────────────────────────
const metrics = new Metrics(scope, 'app-metrics', {
  namespace: 'HelpDesk',
});

// ─── Auth ────────────────────────────────────────────────────────────────────
const auth = new AuthCognito(scope, 'auth', {
  passwordPolicy: { minLength: 8, requireDigits: true },
  groups: ['agent'],
  selfSignUp: true,
  codeDelivery: async (username, code, purpose) => {
    logger.info('Auth code delivered', { username, purpose });
  },
});

export const authApi = auth.createApi();

// ─── Schemas ─────────────────────────────────────────────────────────────────
const ticketSchema = z.object({
  ticketId: z.string(),
  customerId: z.string(),
  subject: z.string(),
  description: z.string(),
  status: z.enum(['open', 'in-progress', 'resolved', 'closed']),
  createdAt: z.number(),
  updatedAt: z.number(),
  version: z.number(),
});

type Ticket = z.infer<typeof ticketSchema>;

const rateLimitSchema = z.object({
  userId: z.string(),
  windowKey: z.string(),
  count: z.number(),
  version: z.number(),
});

// ─── Tables ──────────────────────────────────────────────────────────────────
const tickets = new DistributedTable(scope, 'tickets', {
  schema: ticketSchema,
  key: { partitionKey: 'customerId', sortKey: 'ticketId' },
  indexes: {
    byStatus: { partitionKey: 'status', sortKey: 'createdAt' },
  },
});

const rateLimits = new DistributedTable(scope, 'rate-limits', {
  schema: rateLimitSchema,
  key: { partitionKey: 'userId', sortKey: 'windowKey' },
});

// ─── FileBucket ──────────────────────────────────────────────────────────────
const uploads = new FileBucket(scope, 'help-uploads');

// ─── KnowledgeBase ───────────────────────────────────────────────────────────
const kb = new KnowledgeBase(scope, 'help-docs', {
  source: './aws-blocks/knowledge',
  description: 'Help desk documentation and FAQs',
});

// ─── Realtime ────────────────────────────────────────────────────────────────
const realtime = new Realtime(scope, 'ticket-updates', {
  namespaces: {
    tickets: Realtime.namespace(ticketSchema),
  },
});

// ─── Agent ───────────────────────────────────────────────────────────────────
const supportAgent = new Agent(scope, 'support-agent', {
  model: {
    deployed: { provider: 'bedrock', modelId: 'us.anthropic.claude-sonnet-4-6' },
    local: { provider: 'canned' },
  },
  systemPrompt: `You are a helpful AI support agent for our Help Desk. Your job is to:
1. Answer customer questions using the knowledge base
2. Always include source references when citing documentation
3. If you cannot answer a question or the customer needs human help, escalate by creating a support ticket
4. Be concise, professional, and helpful

When searching documentation, always report which source document the answer came from.
When creating tickets, include a clear subject and description of the issue.`,
  tools: (tool) => ({
    searchHelpDocs: tool({
      description: 'Search the help documentation knowledge base for answers to customer questions',
      parameters: z.object({
        query: z.string().describe('The search query to find relevant documentation'),
      }),
      handler: async ({ input }) => {
        const startTime = Date.now();
        const results = await kb.retrieve(input.query, { maxResults: 3 });
        const latency = Date.now() - startTime;
        metrics.emit('KnowledgeRetrievalLatency', latency, { unit: 'Milliseconds' });
        logger.info('Retrieval completed', { query: input.query, resultCount: results.length, latencyMs: latency });
        return results.map((r) => ({
          answer: r.text,
          source: r.source,
          score: r.score,
        }));
      },
    }),
    createTicket: tool({
      description: 'Create a support ticket to escalate an issue to a human agent',
      parameters: z.object({
        subject: z.string().describe('Brief subject line for the ticket'),
        description: z.string().describe('Detailed description of the issue'),
      }),
      handler: async ({ input, context }) => {
        const userId = (context as { userId: string }).userId;
        const ticketId = crypto.randomUUID();
        const now = Date.now();
        const ticket: Ticket = {
          ticketId,
          customerId: userId,
          subject: input.subject,
          description: input.description,
          status: 'open',
          createdAt: now,
          updatedAt: now,
          version: 1,
        };
        await tickets.put(ticket);
        metrics.emit('TicketsCreated', 1, { unit: 'Count' });
        logger.info('Ticket created', { ticketId, customerId: userId, subject: input.subject });
        await publishTicketSnapshot(ticket);
        return { ticketId, status: 'open', message: 'Ticket created successfully. A support agent will review it shortly.' };
      },
    }),
  }),
  toolContextSchema: z.object({ userId: z.string() }),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function publishTicketSnapshot(ticket: Ticket): Promise<void> {
  await realtime.publish('tickets', 'all', ticket);
}

// Rate limiter: fixed-window, per user, 10 requests per minute
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;

async function checkRateLimit(userId: string): Promise<boolean> {
  const windowKey = String(Math.floor(Date.now() / RATE_LIMIT_WINDOW_MS));
  const maxRetries = 3;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const existing = await rateLimits.get({ userId, windowKey });

    if (!existing) {
      // First request in this window
      try {
        await rateLimits.put(
          { userId, windowKey, count: 1, version: 1 },
          { ifNotExists: true }
        );
        return true;
      } catch (e: unknown) {
        if (isBlocksError(e, DistributedTableErrors.ConditionalCheckFailed)) {
          continue; // Retry - another request beat us
        }
        throw e;
      }
    }

    if (existing.count >= RATE_LIMIT_MAX) {
      return false; // Rate limited
    }

    // Increment with optimistic concurrency
    try {
      await rateLimits.put(
        { userId, windowKey, count: existing.count + 1, version: existing.version + 1 },
        { ifFieldEquals: { version: existing.version } }
      );
      return true;
    } catch (e: unknown) {
      if (isBlocksError(e, DistributedTableErrors.ConditionalCheckFailed)) {
        continue; // Retry - version conflict
      }
      throw e;
    }
  }

  // Exhausted retries - reject to be safe
  return false;
}

// File validation helpers
const ALLOWED_EXTENSIONS = ['.md', '.txt'];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

function validateFilename(filename: string): boolean {
  if (!filename || filename.length === 0) return false;
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return false;
  const ext = filename.substring(filename.lastIndexOf('.'));
  return ALLOWED_EXTENSIONS.includes(ext.toLowerCase());
}

function validateFileContent(content: string): boolean {
  if (!content || content.length === 0) return false;
  if (content.length > MAX_FILE_SIZE) return false;
  return true;
}

// ─── API ─────────────────────────────────────────────────────────────────────
export const api = new ApiNamespace(scope, 'api', (context) => ({
  // ─── Customer: Create Ticket ─────────────────────────────────────────────
  async createTicket(input: { subject: string; description: string }) {
    const user = await auth.requireAuth(context);
    const ticketId = crypto.randomUUID();
    const now = Date.now();
    const ticket: Ticket = {
      ticketId,
      customerId: user.username,
      subject: input.subject,
      description: input.description,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    await tickets.put(ticket);
    metrics.emit('TicketsCreated', 1, { unit: 'Count' });
    logger.info('Ticket created', { ticketId, customerId: user.username, subject: input.subject });
    await publishTicketSnapshot(ticket);
    return { ticketId, ticket };
  },

  // ─── Customer: List Own Tickets ──────────────────────────────────────────
  async listMyTickets() {
    const user = await auth.requireAuth(context);
    const results: Ticket[] = [];
    for await (const ticket of tickets.query({
      where: { customerId: { equals: user.username } },
    })) {
      results.push(ticket);
    }
    results.sort((a, b) => b.createdAt - a.createdAt);
    return results;
  },

  // ─── Agent: List All Open Tickets ────────────────────────────────────────
  async listOpenTickets() {
    await auth.requireRole(context, 'agent');
    const results: Ticket[] = [];
    for await (const ticket of tickets.query({
      index: 'byStatus',
      where: { status: { equals: 'open' } },
    })) {
      results.push(ticket);
    }
    // Also get in-progress tickets
    for await (const ticket of tickets.query({
      index: 'byStatus',
      where: { status: { equals: 'in-progress' } },
    })) {
      results.push(ticket);
    }
    results.sort((a, b) => b.createdAt - a.createdAt);
    return results;
  },

  // ─── Agent: Update Ticket Status ─────────────────────────────────────────
  async updateTicketStatus(input: { customerId: string; ticketId: string; status: 'open' | 'in-progress' | 'resolved' | 'closed' }) {
    await auth.requireRole(context, 'agent');
    const ticket = await tickets.get({ customerId: input.customerId, ticketId: input.ticketId });
    if (!ticket) {
      throw new Error('Ticket not found');
    }
    const updated: Ticket = {
      ...ticket,
      status: input.status,
      updatedAt: Date.now(),
      version: ticket.version + 1,
    };
    await tickets.put(updated, { ifFieldEquals: { version: ticket.version } });
    logger.info('Ticket updated', { ticketId: input.ticketId, newStatus: input.status });
    await publishTicketSnapshot(updated);
    return updated;
  },

  // ─── Agent: Subscribe to Ticket Updates ──────────────────────────────────
  async subscribeTickets() {
    await auth.requireRole(context, 'agent');
    return realtime.getChannel('tickets', 'all');
  },

  // ─── Agent: Get All Tickets for Reload ───────────────────────────────────
  async getAllTickets() {
    await auth.requireRole(context, 'agent');
    const results: Ticket[] = [];
    for await (const ticket of tickets.scan()) {
      results.push(ticket);
    }
    results.sort((a, b) => b.createdAt - a.createdAt);
    return results;
  },

  // ─── Customer: AI Chat ───────────────────────────────────────────────────
  async chatWithAgent(input: { message: string; conversationId?: string }) {
    const user = await auth.requireAuth(context);

    // Rate limit check
    const allowed = await checkRateLimit(user.username);
    if (!allowed) {
      metrics.emit('RateLimitRejected', 1, { unit: 'Count' });
      logger.info('Rate-limit rejection', { userId: user.username });
      throw new Error('Rate limit exceeded. Please try again in a minute.');
    }

    metrics.emit('AgentRequests', 1, { unit: 'Count' });

    try {
      let conversationId = input.conversationId;
      if (!conversationId) {
        conversationId = await supportAgent.createConversationId(user.username);
      }

      const result = await supportAgent.stream(input.message, {
        conversationId,
        userId: user.username,
        context: { userId: user.username },
      });

      const done = await result.complete();
      logger.info('Agent success', { userId: user.username, conversationId });
      return {
        response: done.text,
        conversationId,
        usage: done.usage,
      };
    } catch (e: unknown) {
      metrics.emit('AgentErrors', 1, { unit: 'Count' });
      logger.error('Agent failure', { userId: user.username, error: (e as Error).message });
      throw e;
    }
  },

  // ─── Customer: Get Conversation History ──────────────────────────────────
  async getConversation(conversationId: string) {
    const user = await auth.requireAuth(context);
    const conversations = await supportAgent.listConversations(user.username);
    if (!conversations.some((c) => c.conversationId === conversationId)) {
      throw new Error('Conversation not found');
    }
    const messages = await supportAgent.getConversation(conversationId);
    return messages;
  },

  // ─── Knowledge Base: Search ──────────────────────────────────────────────
  async searchKnowledge(query: string) {
    await auth.requireAuth(context);
    const startTime = Date.now();
    const results = await kb.retrieve(query, { maxResults: 5 });
    const latency = Date.now() - startTime;
    metrics.emit('KnowledgeRetrievalLatency', latency, { unit: 'Milliseconds' });
    logger.info('Retrieval completed', { query, resultCount: results.length, latencyMs: latency });
    return results.map((r) => ({
      text: r.text,
      source: r.source,
      score: r.score,
    }));
  },

  // ─── Agent: Upload Document ──────────────────────────────────────────────
  async uploadDocument(input: { filename: string; content: string }) {
    await auth.requireRole(context, 'agent');

    if (!validateFilename(input.filename)) {
      logger.info('Upload rejected', { filename: input.filename, reason: 'invalid filename' });
      throw new Error('Invalid filename. Only .md and .txt files are allowed. No path separators permitted.');
    }

    if (!validateFileContent(input.content)) {
      logger.info('Upload rejected', { filename: input.filename, reason: 'invalid content' });
      throw new Error('Invalid file content. File must not be empty and must be under 5MB.');
    }

    const path = `help-staging/${input.filename}`;
    await uploads.put(path, input.content, { contentType: 'text/plain' });
    metrics.emit('HelpDocsStaged', 1, { unit: 'Count' });
    logger.info('Upload accepted', { filename: input.filename, size: input.content.length });
    return { path, size: input.content.length };
  },

  // ─── Agent: List Uploaded Documents ──────────────────────────────────────
  async listDocuments() {
    await auth.requireRole(context, 'agent');
    const files: Array<{ path: string; size: number }> = [];
    for await (const file of uploads.scan({ prefix: 'help-staging/' })) {
      files.push({ path: file.path, size: file.size });
    }
    return files;
  },

  // ─── Agent: Download Document ────────────────────────────────────────────
  async downloadDocument(path: string) {
    await auth.requireRole(context, 'agent');
    if (!path.startsWith('help-staging/')) {
      throw new Error('Access denied: can only download from help-staging/');
    }
    const file = await uploads.get(path);
    if (!file) {
      throw new Error('File not found');
    }
    return { content: file.body as string, contentType: file.contentType };
  },

  // ─── Agent: Delete Document ──────────────────────────────────────────────
  async deleteDocument(path: string) {
    await auth.requireRole(context, 'agent');
    if (!path.startsWith('help-staging/')) {
      throw new Error('Access denied: can only delete from help-staging/');
    }
    await uploads.delete(path);
    logger.info('Document deleted', { path });
    return { deleted: true };
  },
}));
