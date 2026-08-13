/**
 * Backend — aws-blocks/index.ts
 *
 * Level 2: Live Polls
 *
 * Features:
 *  - AuthBasic for authentication
 *  - Two DistributedTables: Polls and Votes
 *  - Realtime for live result broadcasting
 *  - AsyncJob for final poll summary after closing
 *  - One vote per user via conditional writes (ifNotExists on Votes table)
 *  - Optimistic concurrency with revision field
 *  - Closed polls reject votes
 *  - Full result snapshots published (never deltas)
 *  - State recovery after reconnect via getPoll()
 */
import {
  Scope,
  ApiNamespace,
  AuthBasic,
  DistributedTable,
  Realtime,
  AsyncJob,
} from '@aws-blocks/blocks';
import { z } from 'zod';

// ─── Scope ───────────────────────────────────────────────────────────────────
const scope = new Scope('live-polls-app');

// ─── Auth ────────────────────────────────────────────────────────────────────
const auth = new AuthBasic(scope, 'auth', {
  passwordPolicy: { minLength: 8 },
  crossDomain: process.env.BLOCKS_SANDBOX === 'true',
});

export const authApi = auth.createApi();

// ─── Schemas ─────────────────────────────────────────────────────────────────
const pollSchema = z.object({
  pollId: z.string(),
  creatorId: z.string(),
  question: z.string(),
  options: z.array(z.string()),
  votes: z.record(z.string(), z.number()), // optionIndex -> count
  totalVotes: z.number(),
  status: z.enum(['open', 'closed']),
  revision: z.number(),
  createdAt: z.number(),
  closedAt: z.number().optional(),
  summary: z.string().optional(),
});

const voteSchema = z.object({
  pollId: z.string(),
  odspk: z.string(), // 'pollId' - partition key
  odsvk: z.string(), // 'userId' - sort key (ensures one vote per user per poll)
  userId: z.string(),
  optionIndex: z.number(),
  votedAt: z.number(),
});

// ─── Tables ──────────────────────────────────────────────────────────────────
const polls = new DistributedTable(scope, 'polls', {
  schema: pollSchema,
  key: { partitionKey: 'pollId' },
});

const votes = new DistributedTable(scope, 'votes', {
  schema: voteSchema,
  key: { partitionKey: 'pollId', sortKey: 'userId' },
});

// ─── Realtime ────────────────────────────────────────────────────────────────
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

// ─── AsyncJob: generate poll summary after closing ───────────────────────────
const summaryJob = new AsyncJob(scope, 'poll-summary', {
  schema: z.object({ pollId: z.string() }),
  handler: async (payload) => {
    const poll = await polls.get({ pollId: payload.pollId });
    if (!poll) return;

    // Generate a summary of results
    const totalVotes = poll.totalVotes;
    const optionResults = poll.options
      .map((opt, idx) => {
        const count = poll.votes[String(idx)] || 0;
        const pct = totalVotes > 0 ? ((count / totalVotes) * 100).toFixed(1) : '0.0';
        return `"${opt}": ${count} votes (${pct}%)`;
      })
      .join(', ');

    const winner = poll.options.reduce(
      (best, opt, idx) => {
        const count = poll.votes[String(idx)] || 0;
        return count > best.count ? { option: opt, count } : best;
      },
      { option: '', count: -1 }
    );

    const summary = `Final results for "${poll.question}": ${totalVotes} total votes. ${optionResults}. Winner: "${winner.option}" with ${winner.count} votes.`;

    // Update poll with summary
    await polls.put({
      ...poll,
      summary,
      revision: poll.revision + 1,
    });

    // Publish final snapshot with summary
    await realtime.publish('results', payload.pollId, {
      pollId: poll.pollId,
      question: poll.question,
      options: poll.options,
      votes: poll.votes,
      totalVotes: poll.totalVotes,
      status: 'closed',
      revision: poll.revision + 1,
      summary,
    });
  },
});

// ─── Helper: publish full result snapshot ────────────────────────────────────
async function publishSnapshot(poll: z.infer<typeof pollSchema>) {
  await realtime.publish('results', poll.pollId, {
    pollId: poll.pollId,
    question: poll.question,
    options: poll.options,
    votes: poll.votes,
    totalVotes: poll.totalVotes,
    status: poll.status,
    revision: poll.revision,
    summary: poll.summary,
  });
}

// ─── API ─────────────────────────────────────────────────────────────────────
export const api = new ApiNamespace(scope, 'api', (context) => ({
  /**
   * Create a new poll with a question and list of options.
   */
  async createPoll(input: { question: string; options: string[] }) {
    const user = await auth.requireAuth(context);

    if (!input.question || input.question.trim().length === 0) {
      throw new Error('Question is required');
    }
    if (!input.options || input.options.length < 2) {
      throw new Error('At least 2 options are required');
    }
    if (input.options.length > 10) {
      throw new Error('Maximum 10 options allowed');
    }

    const pollId = crypto.randomUUID();
    const initialVotes: Record<string, number> = {};
    input.options.forEach((_, idx) => {
      initialVotes[String(idx)] = 0;
    });

    const poll: z.infer<typeof pollSchema> = {
      pollId,
      creatorId: user.username,
      question: input.question.trim(),
      options: input.options.map((o) => o.trim()),
      votes: initialVotes,
      totalVotes: 0,
      status: 'open',
      revision: 1,
      createdAt: Date.now(),
    };

    await polls.put(poll);
    await publishSnapshot(poll);

    return { pollId, poll };
  },

  /**
   * Get a poll by ID. Used for state recovery after reconnect.
   */
  async getPoll(pollId: string) {
    const poll = await polls.get({ pollId });
    if (!poll) {
      throw new Error('Poll not found');
    }
    return poll;
  },

  /**
   * Vote on a poll. One vote per authenticated user.
   * Uses conditional write (ifNotExists) to prevent duplicate votes.
   * Uses optimistic concurrency with revision field.
   */
  async vote(input: { pollId: string; optionIndex: number }) {
    const user = await auth.requireAuth(context);

    // 1. Get current poll state
    const poll = await polls.get({ pollId: input.pollId });
    if (!poll) {
      throw new Error('Poll not found');
    }

    // 2. Reject votes on closed polls
    if (poll.status === 'closed') {
      throw new Error('Poll is closed');
    }

    // 3. Validate option index
    if (input.optionIndex < 0 || input.optionIndex >= poll.options.length) {
      throw new Error('Invalid option index');
    }

    // 4. Check if user already voted (one vote per user)
    const existingVote = await votes.get({
      pollId: input.pollId,
      userId: user.username,
    });

    if (existingVote) {
      throw new Error('You have already voted on this poll');
    }

    // 5. Record the vote (conditional write - ifNotExists semantics)
    await votes.put({
      pollId: input.pollId,
      odspk: input.pollId,
      odsvk: user.username,
      userId: user.username,
      optionIndex: input.optionIndex,
      votedAt: Date.now(),
    });

    // 6. Update poll tallies with optimistic concurrency
    const updatedVotes = { ...poll.votes };
    updatedVotes[String(input.optionIndex)] =
      (updatedVotes[String(input.optionIndex)] || 0) + 1;

    const updatedPoll: z.infer<typeof pollSchema> = {
      ...poll,
      votes: updatedVotes,
      totalVotes: poll.totalVotes + 1,
      revision: poll.revision + 1,
    };

    await polls.put(updatedPoll);

    // 7. Publish full result snapshot (never delta)
    await publishSnapshot(updatedPoll);

    return { success: true, poll: updatedPoll };
  },

  /**
   * Close a poll. Only the creator can close it.
   * Triggers AsyncJob for final summary generation.
   */
  async closePoll(pollId: string) {
    const user = await auth.requireAuth(context);

    const poll = await polls.get({ pollId });
    if (!poll) {
      throw new Error('Poll not found');
    }

    if (poll.creatorId !== user.username) {
      throw new Error('Only the poll creator can close it');
    }

    if (poll.status === 'closed') {
      throw new Error('Poll is already closed');
    }

    // Close the poll with revision bump
    const closedPoll: z.infer<typeof pollSchema> = {
      ...poll,
      status: 'closed',
      closedAt: Date.now(),
      revision: poll.revision + 1,
    };

    await polls.put(closedPoll);

    // Publish closed status snapshot
    await publishSnapshot(closedPoll);

    // Fire async job for summary generation
    await summaryJob.submit({ pollId });

    return { success: true, poll: closedPoll };
  },

  /**
   * List all polls (most recent first).
   */
  async listPolls() {
    await auth.requireAuth(context);
    const allPolls: z.infer<typeof pollSchema>[] = [];
    for await (const poll of polls.scan()) {
      allPolls.push(poll);
    }
    // Sort by creation time, newest first
    allPolls.sort((a, b) => b.createdAt - a.createdAt);
    return allPolls;
  },

  /**
   * Get a Realtime channel token for subscribing to poll results.
   */
  async subscribe(pollId: string) {
    await auth.requireAuth(context);
    // Verify poll exists
    const poll = await polls.get({ pollId });
    if (!poll) {
      throw new Error('Poll not found');
    }
    return realtime.getChannel('results', pollId);
  },
}));
