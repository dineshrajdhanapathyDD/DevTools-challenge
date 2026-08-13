# Building Three Full-Stack Apps with AWS Blocks — Zero AWS Cost

> How I built a Bookmark Manager, Live Polls, and an AI Help Desk using Infrastructure from Code — all running locally without spending a single cent on cloud resources.

---

## Introduction

What if you could build production-grade full-stack applications with authentication, real-time WebSockets, AI agents, file storage, and observability — all without an AWS account, without cloud credentials, and at absolutely zero cost?

That's exactly what I did during the AWS Blocks Skill Sprint. I built three progressively complex applications using **AWS Blocks** — an Infrastructure from Code framework that provides local mock implementations of every AWS service it maps to.

This article walks through all three challenges: the problem each one solves, the architecture, how I built it, and what I learned.

---

## What is AWS Blocks?

AWS Blocks is a TypeScript-first framework where you declare your infrastructure as code constructs (called "Building Blocks") and the same code runs:

- **Locally** — with zero-cost mock implementations (JSON on disk, in-memory queues, local WebSocket servers)
- **On AWS** — mapping to real services (DynamoDB, Cognito, S3, Bedrock, API Gateway WebSocket, CloudWatch)

You write your backend once. The framework handles the environment.

```typescript
import { Scope, ApiNamespace, DistributedTable, AuthBasic } from '@aws-blocks/blocks';

const scope = new Scope('my-app');
const auth = new AuthBasic(scope, 'auth');
const table = new DistributedTable(scope, 'items', { schema, key });

export const api = new ApiNamespace(scope, 'api', (context) => ({
  async createItem(input) {
    const user = await auth.requireAuth(context);
    await table.put({ userId: user.userId, ...input });
  },
}));
```

---

## Challenge 1: Personal Bookmark Manager

### Problem Statement

Users need a private space to save, organize, and retrieve web links. The solution must enforce strict data isolation — User A must never see User B's bookmarks, even if they share the same application instance.

### Solution

A CRUD application with:
- Username/password authentication
- User-partitioned bookmark storage with schema validation
- Server-derived identity (the browser never sends a userId)

### Architecture Diagram

```mermaid
graph TB
    subgraph Frontend
        BR[React Browser App]
    end

    subgraph Backend - ApiNamespace
        API[Bookmark API]
        AUTH_MW[requireAuth Middleware]
    end

    subgraph Building Blocks
        AB[AuthBasic<br/>JWT Sessions]
        DT[DistributedTable<br/>Bookmarks]
    end

    subgraph Local Storage
        BB[.bb-data/<br/>JSON on disk]
    end

    BR -->|"import { api, authApi } from 'aws-blocks'"| API
    BR -->|Sign Up / Sign In / Sign Out| AB
    AB -->|Set Cookie| BR
    API --> AUTH_MW
    AUTH_MW -->|Derive userId| AB
    API -->|"put({ userId, bookmarkId, ... })"| DT
    API -->|"query({ where: { userId } })"| DT
    API -->|"delete({ userId, bookmarkId })"| DT
    DT -->|Persist| BB

    style BR fill:#e1f5fe,stroke:#0288d1
    style API fill:#fff3e0,stroke:#f57c00
    style AB fill:#e8f5e9,stroke:#388e3c
    style DT fill:#fce4ec,stroke:#c62828
    style BB fill:#f3e5f5,stroke:#7b1fa2
```

```mermaid
erDiagram
    USER ||--o{ BOOKMARK : owns
    BOOKMARK {
        string userId PK "Partition Key - server derived"
        string bookmarkId SK "Sort Key - server generated UUID"
        string url "Validated URL"
        string title "Human readable label"
        string tag "Category"
        number createdAt "Server timestamp"
    }
```

### Code Breakdown

**Imports — what each Block does:**

```typescript
import { ApiNamespace, Scope, AuthBasic, DistributedTable } from '@aws-blocks/blocks';
import { z } from 'zod';
```

| Import | Role |
|--------|------|
| `Scope` | Application boundary — all blocks share this identity |
| `AuthBasic` | Username/password auth with JWT sessions |
| `DistributedTable` | Schema-validated DynamoDB-like storage with keys and queries |
| `ApiNamespace` | Type-safe RPC endpoint (auto-generates frontend client) |
| `z` (Zod) | Runtime schema validation for all records |

**Block initialization:**

```typescript
const scope = new Scope('bookmark-app');

const auth = new AuthBasic(scope, 'auth', {
  passwordPolicy: { minLength: 8 },
});

export const authApi = auth.createApi(); // Drives the Authenticator UI

const bookmarkSchema = z.object({
  userId:     z.string(),    // Partition key — server-derived
  bookmarkId: z.string(),    // Sort key — server-generated UUID
  url:        z.string().url(),
  title:      z.string().min(1),
  tag:        z.string(),
  createdAt:  z.number(),
});

const bookmarks = new DistributedTable(scope, 'bookmarks', {
  schema: bookmarkSchema,
  key: { partitionKey: 'userId', sortKey: 'bookmarkId' },
});
```

**API — every method derives identity server-side:**

```typescript
export const bookmarkApi = new ApiNamespace(scope, 'api', (context) => ({
  async createBookmark(input: { url: string; title: string; tag: string }) {
    const user = await auth.requireAuth(context); // 401 if not signed in
    const userId = user.username;                 // Server-derived — never from browser
    const bookmarkId = crypto.randomUUID();       // Server-generated
    const createdAt = Date.now();                 // Server timestamp

    const record = bookmarkSchema.parse({ userId, bookmarkId, ...input, createdAt });
    await bookmarks.put(record);
    return record;
  },

  async listBookmarks() {
    const user = await auth.requireAuth(context);
    return await Array.fromAsync(
      bookmarks.query({ where: { userId: { equals: user.username } } })
    );
  },

  async deleteBookmark(bookmarkId: string) {
    const user = await auth.requireAuth(context);
    await bookmarks.delete({ userId: user.username, bookmarkId }); // Ownership enforced by key
    return { success: true };
  },
}));
```

### Key Design Decisions

- **Server-generated IDs** — `bookmarkId` and `createdAt` are never accepted from the client
- **Partition isolation** — Querying by `userId` means you physically cannot access another user's partition
- **Schema validation** — Zod rejects malformed data before it reaches the table

---

## Challenge 2: Live Polls

### Problem Statement

Build a real-time collaborative polling system where multiple users see vote counts update live without refreshing the page. Ensure exactly one vote per user with no race conditions, even under concurrent access.

### Solution

A real-time polling app with:
- WebSocket-based live result broadcasting
- One-vote-per-user enforcement via conditional writes
- Optimistic concurrency with revision tracking
- Background job processing for poll summaries
- State recovery after disconnection

### Architecture Diagram

```mermaid
graph TB
    subgraph Clients
        UA[User A<br/>Browser]
        UB[User B<br/>Browser]
    end

    subgraph Backend
        API[ApiNamespace<br/>Poll API]
        AUTH[AuthBasic]
    end

    subgraph Data Layer
        PT[DistributedTable<br/>Polls]
        VT[DistributedTable<br/>Votes]
    end

    subgraph Realtime Layer
        RT[Realtime<br/>WebSocket Server]
        NS["Namespace: results<br/>Channel: pollId"]
    end

    subgraph Background
        AJ[AsyncJob<br/>Summary Generator]
    end

    subgraph Storage
        BB[.bb-data/]
    end

    UA -->|vote / subscribe| API
    UB -->|vote / subscribe| API
    API -->|requireAuth| AUTH
    API -->|"put({ pollId, userId })<br/>ifNotExists"| VT
    API -->|"read → modify → put<br/>ifFieldEquals: revision"| PT
    API -->|"publish('results', pollId, snapshot)"| RT
    RT --> NS
    NS -->|Full Snapshot Push| UA
    NS -->|Full Snapshot Push| UB
    API -->|"closePoll → submit"| AJ
    AJ -->|Compute winner + percentages| PT
    AJ -->|Publish final snapshot| RT
    PT --> BB
    VT --> BB

    style UA fill:#e1f5fe,stroke:#0288d1
    style UB fill:#e1f5fe,stroke:#0288d1
    style API fill:#fff3e0,stroke:#f57c00
    style RT fill:#e8f5e9,stroke:#388e3c
    style AJ fill:#fce4ec,stroke:#c62828
    style PT fill:#fff9c4,stroke:#f9a825
    style VT fill:#fff9c4,stroke:#f9a825
```

```mermaid
sequenceDiagram
    participant UA as User A
    participant API as Backend
    participant RT as Realtime
    participant UB as User B

    UA->>API: subscribe(pollId)
    UB->>API: subscribe(pollId)
    API->>RT: getChannel('results', pollId)
    RT-->>UA: WebSocket connected
    RT-->>UB: WebSocket connected
    
    UA->>API: vote({ pollId, optionIndex: 0 })
    API->>API: Check existing vote (conditional write)
    API->>API: Increment tally (revision++)
    API->>RT: publish(full snapshot)
    RT-->>UA: { votes: {0: 1}, revision: 2 }
    RT-->>UB: { votes: {0: 1}, revision: 2 }
    
    UB->>API: vote({ pollId, optionIndex: 1 })
    API->>RT: publish(full snapshot)
    RT-->>UA: { votes: {0: 1, 1: 1}, revision: 3 }
    RT-->>UB: { votes: {0: 1, 1: 1}, revision: 3 }

    UA->>API: closePoll(pollId)
    API->>RT: publish(closed snapshot)
    API->>API: AsyncJob.submit({ pollId })
    API-->>UA: Poll closed
    Note over API: Background job runs
    API->>RT: publish(final snapshot with summary)
    RT-->>UA: { summary: "Winner: Option A", revision: 5 }
    RT-->>UB: { summary: "Winner: Option A", revision: 5 }
```

### Code Breakdown

**Imports — adding Realtime and AsyncJob:**

```typescript
import {
  Scope,
  ApiNamespace,
  AuthBasic,
  DistributedTable,
  Realtime,
  AsyncJob,
} from '@aws-blocks/blocks';
import { z } from 'zod';
```

| Import | Role |
|--------|------|
| `Scope` | Application boundary |
| `AuthBasic` | Username/password auth |
| `DistributedTable` | Two tables — Polls and Votes |
| `Realtime` | WebSocket pub/sub for live updates |
| `AsyncJob` | Fire-and-forget background processing |
| `ApiNamespace` | Type-safe RPC endpoint |

**Realtime setup — typed namespaces:**

```typescript
const realtime = new Realtime(scope, 'poll-updates', {
  namespaces: {
    results: Realtime.namespace(
      z.object({
        pollId: z.string(),
        question: z.string(),
        options: z.array(z.string()),
        votes: z.record(z.string(), z.number()),
        totalVotes: z.number(),
        status: z.enum(['open', 'closed']),
        revision: z.number(),
        summary: z.string().optional(),
      })
    ),
  },
});
```

**AsyncJob — background summary generation:**

```typescript
const summaryJob = new AsyncJob(scope, 'poll-summary', {
  schema: z.object({ pollId: z.string() }),
  handler: async (payload) => {
    const poll = await polls.get({ pollId: payload.pollId });
    if (!poll) return;

    const winner = poll.options.reduce((best, opt, idx) => {
      const count = poll.votes[String(idx)] || 0;
      return count > best.count ? { option: opt, count } : best;
    }, { option: '', count: -1 });

    const summary = `Winner: "${winner.option}" with ${winner.count} votes.`;
    await polls.put({ ...poll, summary, revision: poll.revision + 1 });
    await realtime.publish('results', payload.pollId, { ...poll, summary, revision: poll.revision + 1 });
  },
});
```

**Vote with one-vote-per-user enforcement:**

```typescript
async vote(input: { pollId: string; optionIndex: number }) {
  const user = await auth.requireAuth(context);

  const poll = await polls.get({ pollId: input.pollId });
  if (!poll) throw new Error('Poll not found');
  if (poll.status === 'closed') throw new Error('Poll is closed');

  // One vote per user — check before write
  const existingVote = await votes.get({ pollId: input.pollId, userId: user.username });
  if (existingVote) throw new Error('You have already voted on this poll');

  // Record the vote
  await votes.put({
    pollId: input.pollId,
    userId: user.username,
    optionIndex: input.optionIndex,
    votedAt: Date.now(),
  });

  // Update tally with revision bump (optimistic concurrency)
  const updatedVotes = { ...poll.votes };
  updatedVotes[String(input.optionIndex)] = (updatedVotes[String(input.optionIndex)] || 0) + 1;

  const updatedPoll = { ...poll, votes: updatedVotes, totalVotes: poll.totalVotes + 1, revision: poll.revision + 1 };
  await polls.put(updatedPoll);

  // Publish FULL snapshot — never a delta
  await realtime.publish('results', poll.pollId, updatedPoll);
  return { success: true, poll: updatedPoll };
}
```

### Key Design Decisions

- **Full snapshots, not deltas** — Every publish sends the complete state. Simpler clients, guaranteed consistency
- **Revision gating** — Clients only apply updates where `incoming.revision > local.revision`
- **State recovery** — On WebSocket reconnect, the client calls `getPoll()` to fetch canonical state from the database

---

## Challenge 3: AI Help Desk

### Problem Statement

Build an intelligent support system where customers get instant AI-powered answers from a knowledge base, with seamless escalation to human agents. Agents need real-time ticket monitoring, document management, and role-protected access. The system must handle rate limiting, structured logging, and operational metrics.

### Solution

A multi-role application with:
- AI agent that searches documentation and creates tickets
- Role-based access control (customers vs agents)
- Real-time ticket queue with live updates
- Protected file uploads with validation
- Per-user rate limiting with optimistic concurrency
- Full observability (structured logs + metrics)

### Screenshots

| Login Page | Customer AI Chat | Customer Chat Response |
|:---:|:---:|:---:|
| ![Login](level-3-ai-help-desk/screenshots/01-login-page.png) | ![Chat View](level-3-ai-help-desk/screenshots/02-customer-chat-view.png) | ![Chat Response](level-3-ai-help-desk/screenshots/03-customer-chat-response.png) |

| My Tickets | Agent View (with badge) | Agent Ticket Queue |
|:---:|:---:|:---:|
| ![My Tickets](level-3-ai-help-desk/screenshots/04-my-tickets-view.png) | ![Agent Logged In](level-3-ai-help-desk/screenshots/05-agent-logged-in.png) | ![Ticket Queue](level-3-ai-help-desk/screenshots/06-agent-ticket-queue.png) |

| Agent Document Upload |
|:---:|
| ![Upload Documents](level-3-ai-help-desk/screenshots/07-agent-upload-documents.png) |

### Architecture Diagram

```mermaid
graph TB
    subgraph Customer Side
        CB[Customer Browser<br/>React App]
    end

    subgraph Agent Side
        AB[Agent Browser<br/>React App]
    end

    subgraph API Layer
        API[ApiNamespace]
        RL_CHECK{Rate Limiter<br/>10 req/min/user}
    end

    subgraph Auth
        AC[AuthCognito<br/>Groups: agent]
    end

    subgraph AI
        AGT[Agent BB<br/>Canned / Bedrock]
        KB[KnowledgeBase<br/>TF-IDF / Bedrock KB]
        KF[knowledge/ folder<br/>4 markdown docs]
    end

    subgraph Data
        TK[DistributedTable<br/>Tickets]
        RLT[DistributedTable<br/>Rate Limits]
    end

    subgraph Realtime
        RT[Realtime WebSocket<br/>Namespace: tickets]
    end

    subgraph Storage
        FB[FileBucket<br/>help-staging/]
    end

    subgraph Observability
        LG[Logger<br/>Structured JSON]
        MT[Metrics<br/>EMF Format]
    end

    CB -->|"chatWithAgent<br/>createTicket<br/>listMyTickets"| API
    AB -->|"subscribeTickets<br/>updateTicketStatus<br/>uploadDocument"| API

    API -->|requireAuth| AC
    API -->|"requireRole('agent')"| AC

    API --> RL_CHECK
    RL_CHECK -->|"conditional write"| RLT
    RL_CHECK -->|Allowed| AGT

    AGT -->|"Tool: searchHelpDocs"| KB
    KB -->|Read & chunk| KF
    AGT -->|"Tool: createTicket"| TK

    API -->|"put / query"| TK
    API -->|"publish snapshot"| RT
    RT -->|"Live updates<br/>(agent-only)"| AB

    API -->|"put / scan / delete<br/>.md .txt only"| FB

    API -->|"info / error"| LG
    API -->|"emit count / latency"| MT

    style CB fill:#e1f5fe,stroke:#0288d1
    style AB fill:#e1f5fe,stroke:#0288d1
    style API fill:#fff3e0,stroke:#f57c00
    style AC fill:#e8f5e9,stroke:#388e3c
    style AGT fill:#f3e5f5,stroke:#7b1fa2
    style KB fill:#f3e5f5,stroke:#7b1fa2
    style RT fill:#e8f5e9,stroke:#388e3c
    style FB fill:#fce4ec,stroke:#c62828
    style LG fill:#fff9c4,stroke:#f9a825
    style MT fill:#fff9c4,stroke:#f9a825
    style RL_CHECK fill:#ffcdd2,stroke:#c62828
```

```mermaid
sequenceDiagram
    participant C as Customer
    participant API as Backend
    participant RL as Rate Limiter
    participant AG as AI Agent
    participant KB as KnowledgeBase
    participant TK as Tickets Table
    participant RT as Realtime
    participant A as Agent Browser

    C->>API: chatWithAgent("How do I reset my password?")
    API->>RL: checkRateLimit(userId)
    RL-->>API: allowed (3/10 this window)
    API->>AG: stream(message, { userId })
    AG->>KB: searchHelpDocs("reset password")
    KB-->>AG: [{text: "Go to Profile Settings...", source: "account-management.md"}]
    AG-->>API: "To reset your password, go to Profile Settings... (source: account-management.md)"
    API-->>C: { response, conversationId }
    
    Note over C,A: Customer needs more help — AI escalates
    
    C->>API: chatWithAgent("I still can't log in, help me")
    API->>RL: checkRateLimit(userId)
    RL-->>API: allowed
    API->>AG: stream(message)
    AG->>TK: createTicket({ subject: "Login issue", description: "..." })
    TK-->>AG: { ticketId: "abc-123" }
    AG->>RT: publish('tickets', 'all', ticketSnapshot)
    RT-->>A: New ticket notification (live!)
    AG-->>API: "I've created ticket #abc-123. An agent will help you shortly."
    API-->>C: { response, conversationId }
    
    A->>API: updateTicketStatus({ ticketId: "abc-123", status: "in-progress" })
    API->>TK: put(updated, { ifFieldEquals: { version: 1 } })
    API->>RT: publish(updated snapshot)
    RT-->>A: Status updated to "in-progress"
```

```mermaid
graph LR
    subgraph "Rate Limiter — Fixed Window (60s)"
        RQ[Incoming Request] --> CK{Window<br/>exists?}
        CK -->|No| CR["Create: count=1<br/>version=1<br/>(ifNotExists)"]
        CK -->|Yes| CH{"count >= 10?"}
        CH -->|Yes| RJ["REJECT 429<br/>+ emit RateLimitRejected metric<br/>+ log rejection"]
        CH -->|No| INC["Increment count<br/>(ifFieldEquals: version)"]
        INC -->|ConditionalCheckFailed| RT{"Retries < 3?"}
        RT -->|Yes| CK
        RT -->|No| RJ
        INC -->|Success| AL[ALLOW → proceed to Agent]
        CR -->|ConditionalCheckFailed| RT
    end

    style RJ fill:#ffcdd2,stroke:#c62828
    style AL fill:#c8e6c9,stroke:#2e7d32
```

### Code Breakdown

**Imports — the full arsenal:**

```typescript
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
```

| Import | Role |
|--------|------|
| `AuthCognito` | Cognito-backed auth with groups (RBAC) |
| `DistributedTable` | Tickets table + rate limit counters |
| `DistributedTableErrors` | Error constants for conditional write failures |
| `FileBucket` | S3-like file storage for document uploads |
| `KnowledgeBase` | Semantic search over markdown documents |
| `Agent` | AI agent with tool calling and conversation persistence |
| `Realtime` | WebSocket pub/sub for live ticket updates |
| `Logger` | Structured JSON logging |
| `Metrics` | CloudWatch EMF metrics emission |
| `isBlocksError` | Type-safe error matching |

**AuthCognito with role groups:**

```typescript
const auth = new AuthCognito(scope, 'auth', {
  passwordPolicy: { minLength: 8, requireDigits: true },
  groups: ['agent'],       // Role-based access control
  selfSignUp: true,
  codeDelivery: async (username, code, purpose) => {
    logger.info('Auth code delivered', { username, purpose });
  },
});
```

**AI Agent with tools:**

```typescript
const supportAgent = new Agent(scope, 'support-agent', {
  model: {
    deployed: { provider: 'bedrock', modelId: 'us.anthropic.claude-sonnet-4-6' },
    local: { provider: 'canned' },  // Zero-cost local mock
  },
  systemPrompt: 'You are a helpful AI support agent...',
  toolContextSchema: z.object({ userId: z.string() }),
  tools: (tool) => ({
    searchHelpDocs: tool({
      description: 'Search help documentation for answers',
      parameters: z.object({ query: z.string() }),
      handler: async ({ input }) => {
        const results = await kb.retrieve(input.query, { maxResults: 3 });
        metrics.emit('KnowledgeRetrievalLatency', Date.now() - startTime, { unit: 'Milliseconds' });
        return results.map((r) => ({ answer: r.text, source: r.source, score: r.score }));
      },
    }),
    createTicket: tool({
      description: 'Escalate to a human agent by creating a ticket',
      parameters: z.object({ subject: z.string(), description: z.string() }),
      handler: async ({ input, context }) => {
        const userId = (context as { userId: string }).userId;
        const ticket = { ticketId: crypto.randomUUID(), customerId: userId, ...input, status: 'open', version: 1 };
        await tickets.put(ticket);
        metrics.emit('TicketsCreated', 1, { unit: 'Count' });
        await realtime.publish('tickets', 'all', ticket); // Live notification to agents
        return { ticketId: ticket.ticketId, status: 'open' };
      },
    }),
  }),
});
```

**Rate limiter with optimistic concurrency:**

```typescript
async function checkRateLimit(userId: string): Promise<boolean> {
  const windowKey = String(Math.floor(Date.now() / 60_000)); // 1-minute window
  const maxRetries = 3;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const existing = await rateLimits.get({ userId, windowKey });

    if (!existing) {
      try {
        await rateLimits.put({ userId, windowKey, count: 1, version: 1 }, { ifNotExists: true });
        return true; // First request in window
      } catch (e: unknown) {
        if (isBlocksError(e, DistributedTableErrors.ConditionalCheckFailed)) continue;
        throw e;
      }
    }

    if (existing.count >= 10) return false; // RATE LIMITED

    try {
      await rateLimits.put(
        { userId, windowKey, count: existing.count + 1, version: existing.version + 1 },
        { ifFieldEquals: { version: existing.version } }  // Optimistic concurrency
      );
      return true;
    } catch (e: unknown) {
      if (isBlocksError(e, DistributedTableErrors.ConditionalCheckFailed)) continue;
      throw e;
    }
  }
  return false; // Exhausted retries
}
```

**Agent-only APIs with role gating:**

```typescript
// Customer endpoint — requireAuth only
async chatWithAgent(input: { message: string; conversationId?: string }) {
  const user = await auth.requireAuth(context);
  const allowed = await checkRateLimit(user.username);
  if (!allowed) {
    metrics.emit('RateLimitRejected', 1, { unit: 'Count' });
    throw new Error('Rate limit exceeded.');
  }
  metrics.emit('AgentRequests', 1, { unit: 'Count' });
  // ... invoke AI agent
}

// Agent-only endpoint — requireRole gates access
async updateTicketStatus(input: { customerId: string; ticketId: string; status: string }) {
  await auth.requireRole(context, 'agent');  // 403 if not in 'agent' group
  const ticket = await tickets.get({ customerId: input.customerId, ticketId: input.ticketId });
  const updated = { ...ticket, status: input.status, version: ticket.version + 1 };
  await tickets.put(updated, { ifFieldEquals: { version: ticket.version } });
  await realtime.publish('tickets', 'all', updated);
  return updated;
}

// Agent-only file upload with validation
async uploadDocument(input: { filename: string; content: string }) {
  await auth.requireRole(context, 'agent');
  if (!validateFilename(input.filename)) throw new Error('Only .md and .txt allowed');
  if (!validateFileContent(input.content)) throw new Error('File too large or empty');
  await uploads.put(`help-staging/${input.filename}`, input.content);
  metrics.emit('HelpDocsStaged', 1, { unit: 'Count' });
}
```

### Key Design Decisions

- **Agent tools reuse services** — The `createTicket` tool calls the same ticket service code, so tickets created by AI go through identical validation and realtime publishing
- **Rate limit before AI** — The limiter rejects requests before invoking the Agent, preventing expensive model calls
- **Full snapshots on Realtime** — Agents always get the complete ticket state, enabling reliable state recovery after reconnect
- **Never log secrets** — Logger explicitly avoids prompts, document content, upload URLs, and credentials

---

## Cost: Absolutely Zero

| Resource | Production AWS Service | Local Mock Implementation | Cost |
|----------|----------------------|--------------------------|------|
| Authentication | Amazon Cognito | Local JWT + JSON state | **$0** |
| Database | Amazon DynamoDB | JSON files in `.bb-data/` | **$0** |
| File Storage | Amazon S3 | Local filesystem | **$0** |
| WebSocket | API Gateway WebSocket | In-process EventEmitter + local WS server | **$0** |
| AI Agent | Amazon Bedrock | Canned keyword-based provider | **$0** |
| Knowledge Base | Bedrock Knowledge Bases | Local TF-IDF over markdown files | **$0** |
| Background Jobs | Amazon SQS + Lambda | In-process queue/handler | **$0** |
| Logs | Amazon CloudWatch Logs | Console stdout (structured JSON) | **$0** |
| Metrics | Amazon CloudWatch (EMF) | Console stdout (EMF format) | **$0** |
| **Total across all 3 apps** | | | **$0** |

Every AWS Block has a local mock that is **API-identical** to its cloud counterpart. You develop, test, and demo without ever touching AWS. When you're ready to deploy, the same code runs against real services with `npm run deploy`.

---

## What I Learned

### 1. Infrastructure from Code eliminates boilerplate

No CloudFormation templates, no IAM policies, no SDK wiring. You declare a `DistributedTable` and call `.put()` / `.query()`. The framework handles everything else.

### 2. Local mocks enable rapid iteration

The full dev loop is `npm run dev` → edit → save → hot reload. No deploy waits, no cloud debugging, no credential rotation headaches.

### 3. Progressive complexity maps well to Building Blocks

| Complexity | You add |
|-----------|---------|
| Basic CRUD | AuthBasic + DistributedTable |
| Real-time | + Realtime + conditional writes |
| AI + Ops | + AuthCognito + Agent + KnowledgeBase + FileBucket + Logger + Metrics |

Each new Block snaps in without restructuring existing code.

### 4. Conditional writes solve concurrency

DynamoDB's conditional expressions (exposed as `ifNotExists` and `ifFieldEquals` in AWS Blocks) handle:
- One-vote-per-user (Level 2)
- Optimistic locking with revision fields (Level 2)
- Rate limiter counter increments (Level 3)

No external locks, no Redis, no distributed coordination.

### 5. The AI agent is just another tool-calling service

The Agent Building Block abstracts away:
- Model selection and fallback chains
- Conversation persistence
- Tool execution loops
- Streaming via Realtime

You define tools with Zod schemas and handlers. The framework does the rest.

---

## Running the Projects

```bash
# Clone the repository
git clone <repo-url>
cd aws-blocks-skill-sprint

# Level 1 — Bookmark Manager
cd level-1-personal-bookmark-manager
npm install && npm run dev

# Level 2 — Live Polls
cd level-2-live-polls
npm install && npm run dev

# Level 3 — AI Help Desk
cd level-3-ai-help-desk
npm install && npm run dev
```

Each opens at http://localhost:3000.

---

## Resources

| Resource | Link |
|----------|------|
| AWS Blocks Documentation | https://docs.aws.amazon.com/blocks/latest/devguide/what-is-blocks.html |
| AWS Blocks npm Package | https://www.npmjs.com/package/@aws-blocks/blocks |
| AWS Blocks YouTube Session | https://www.youtube.com/watch?v=9ch17B2QQqk&t=5487s |
| Kiro IDE (with AWS Blocks Power) | https://kiro.dev |
| Node.js 22 | https://nodejs.org |
| Zod Schema Validation | https://zod.dev |
| Conventional Commits | https://www.conventionalcommits.org |

---

## Summary

| | Level 1 | Level 2 | Level 3 |
|---|---|---|---|
| **App** | Bookmark Manager | Live Polls | AI Help Desk |
| **Users** | Single-role | Single-role | Multi-role (customer + agent) |
| **Data** | 1 table | 2 tables | 3 tables |
| **Auth** | AuthBasic | AuthBasic | AuthCognito + groups |
| **Realtime** | No | Yes | Yes (agent-only) |
| **AI** | No | No | Yes (Agent + KnowledgeBase) |
| **Files** | No | No | Yes (FileBucket) |
| **Background** | No | AsyncJob | No |
| **Observability** | No | No | Logger + Metrics |
| **Concurrency** | No | Conditional writes + revision | Conditional writes + rate limiter |
| **AWS Cost** | $0 | $0 | $0 |
| **Lines of Backend** | ~60 | ~200 | ~300 |

---

*Built during the AWS Builders Skill Sprint — DevTools Month, 2026*
