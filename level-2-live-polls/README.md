# Level 2: Live Polls

Real-time polling application built with **AWS Blocks**. Create polls, vote live, and watch results update instantly across all connected clients via WebSocket.

## Features

- **Authentication** — Username/password sign-up and sign-in (AuthBasic)
- **Create Polls** — Add a question with 2–10 options
- **Live Voting** — One vote per authenticated user, enforced via conditional writes
- **Real-time Results** — All clients receive full result snapshots instantly via WebSocket
- **Close Poll** — Creator can close the poll; triggers an async summary job
- **Vote Rejection** — Closed polls reject new votes; duplicate votes are blocked
- **State Recovery** — Clients reconnect and reload canonical state automatically
- **Persistent Data** — All poll and vote data survives server restarts (`.bb-data/`)

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 + TypeScript |
| Backend | AWS Blocks (Infrastructure from Code) |
| Auth | AuthBasic (local JWT in dev, DynamoDB in prod) |
| Storage | DistributedTable × 2 (Polls + Votes) |
| Real-time | Realtime (WebSocket pub/sub) |
| Background Jobs | AsyncJob (poll summary generation) |
| Build | Vite + tsx |

## Prerequisites

- Node.js >= 22
- npm >= 10

No AWS account or credentials required for local development.

## Quick Start

```bash
cd level-2-live-polls
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

## Project Structure

```
level-2-live-polls/
├── aws-blocks/
│   ├── index.ts              # Backend: auth, tables, realtime, async job, API
│   ├── index.cdk.ts          # CDK entry point (AWS deploy)
│   ├── index.handler.ts      # Lambda handler (AWS deploy)
│   ├── client.js             # Auto-generated client stubs
│   ├── package.json
│   └── scripts/
│       ├── server.ts          # Dev server startup
│       ├── deploy.ts          # Production deploy
│       ├── destroy.ts         # Tear down stack
│       ├── sandbox.ts         # Sandbox deploy
│       ├── sandbox-destroy.ts # Sandbox teardown
│       ├── cleanup.ts         # Kill local processes
│       └── console.ts         # Open AWS console
├── src/
│   ├── main.tsx              # React entry point
│   ├── App.tsx               # View routing (list/create/detail)
│   ├── types.ts              # Shared TypeScript types
│   ├── styles.css            # Application styles
│   ├── hooks/
│   │   ├── useAuth.ts        # Auth state hook
│   │   └── useRealtime.ts    # WebSocket subscription hook
│   └── components/
│       ├── AuthGate.tsx       # Sign-in/out UI wrapper
│       ├── PollList.tsx       # Browse all polls
│       ├── CreatePoll.tsx     # New poll form
│       ├── PollDetail.tsx     # Vote + view results
│       ├── LiveResults.tsx    # Bar chart visualization
│       └── ConnectionIndicator.tsx  # WebSocket status dot
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── .bb-data/                 # Local persistent storage (gitignored)
```

## API Methods

| Method | Description |
|--------|-------------|
| `createPoll({ question, options })` | Create a new poll (2–10 options) |
| `getPoll(pollId)` | Fetch poll state (used for reconnect recovery) |
| `vote({ pollId, optionIndex })` | Cast a vote (one per user, rejects if closed) |
| `closePoll(pollId)` | Close poll (creator only), triggers summary job |
| `listPolls()` | List all polls, newest first |
| `subscribe(pollId)` | Get a Realtime channel token for live updates |

## Design Decisions

### One Vote Per User
The Votes table uses a composite key `(pollId, userId)`. Before writing, the backend checks for an existing record — if one exists, the vote is rejected.

### Optimistic Concurrency
Every poll has a `revision` field that increments on each mutation (vote, close, summary). The frontend only applies Realtime snapshots when `snapshot.revision > local.revision`.

### Full Snapshots (No Deltas)
Every Realtime publish sends the complete vote tally, not incremental changes. This simplifies client logic and guarantees consistency after reconnection.

### State Recovery
When a WebSocket connection is re-established, the `useRealtime` hook calls `getPoll()` to fetch the latest canonical state from the database — no stale data.

### AsyncJob for Summary
When a poll is closed, an `AsyncJob` fires to compute the final summary (winner, percentages). The result is persisted and broadcast as a final Realtime snapshot.

## Testing Checklist

| Scenario | Expected Result |
|----------|----------------|
| User A creates a poll | Poll opens with 0 votes, status "open" |
| User A and B both view it | Both see identical initial tallies |
| User A votes | Both screens update within ~1 second |
| User A votes again | Rejected: "You have already voted" |
| User B votes | Both screens update with new totals |
| Creator closes poll | Status → closed, summary appears on both screens |
| Anyone votes after closure | Rejected: "Poll is closed" |
| Client disconnects/reconnects | Reloads canonical state via `getPoll()` |
| Server restarts | Data persists in `.bb-data/` |

### Multi-User Testing

Use two browser contexts to simulate two users:
- **User A**: Normal browser window
- **User B**: Incognito/private window (or a different browser)

Each gets its own auth session.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start local dev server (frontend + backend) |
| `npm run build` | TypeScript check + Vite production build |
| `npm run typecheck` | Run TypeScript compiler (no emit) |
| `npm run sandbox` | Deploy to AWS sandbox |
| `npm run sandbox:destroy` | Tear down AWS sandbox |
| `npm run deploy` | Deploy to production |
| `npm run destroy` | Tear down production stack |
| `npm run cleanup` | Kill lingering local processes |

## Data Persistence

Local data is stored in `.bb-data/`:

```
.bb-data/
├── live-polls-app-polls/data.json     # All polls
├── live-polls-app-votes/data.json     # All vote records
├── live-polls-app-auth-users/store.json  # User accounts
└── settings.json
```

Inspect persisted data:

```powershell
Get-Content ".bb-data\live-polls-app-polls\data.json" | ConvertFrom-Json
Get-Content ".bb-data\live-polls-app-votes\data.json" | ConvertFrom-Json
```

## License

MIT
