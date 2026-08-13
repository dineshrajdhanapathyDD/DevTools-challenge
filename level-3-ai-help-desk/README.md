# Level 3: AI Help Desk

An AI-powered help desk built with AWS Blocks. Customers get instant answers via an AI agent backed by a knowledge base, and can escalate to human support agents who manage tickets in real time.

## Screenshots

### Login Page
![Login Page](screenshots/01-login-page.png)

### Customer - AI Chat
![Customer Chat View](screenshots/02-customer-chat-view.png)

### Customer - AI Response
![Customer Chat Response](screenshots/03-customer-chat-response.png)

### Customer - My Tickets
![My Tickets](screenshots/04-my-tickets-view.png)

### Agent - Logged In (with role badge and view toggle)
![Agent Logged In](screenshots/05-agent-logged-in.png)

### Agent - Ticket Queue
![Agent Ticket Queue](screenshots/06-agent-ticket-queue.png)

### Agent - Upload Documents
![Agent Upload Documents](screenshots/07-agent-upload-documents.png)

## Features

- **AuthCognito** - Customer sign-up/sign-in, agent group with role-based access
- **AI Agent** - Canned provider locally, Bedrock in production. Tools: `searchHelpDocs`, `createTicket`
- **KnowledgeBase** - Local TF-IDF search over markdown docs in `aws-blocks/knowledge/`
- **Ticket Management** - DistributedTable with indexes, optimistic concurrency, CRUD
- **Realtime** - Live ticket updates pushed to agents via WebSocket
- **File Upload** - Protected FileBucket for `.md`/`.txt` with validation
- **Rate Limiter** - Fixed-window per-user limiter using conditional writes
- **Logger** - Structured JSON logs for all operations
- **Metrics** - EMF metrics: TicketsCreated, HelpDocsStaged, AgentRequests, AgentErrors, RateLimitRejected, KnowledgeRetrievalLatency

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite |
| Backend | AWS Blocks (AuthCognito, DistributedTable, FileBucket, KnowledgeBase, Agent, Realtime, Logger, Metrics) |
| Local Dev | All mocks run in-process, no AWS account needed |

## Getting Started

```bash
npm install
npm run dev
```

Open http://localhost:3000

### Test Accounts

1. **Customer** - Sign up via the UI (any username, password must have 8+ chars with digit and symbol)
2. **Agent** - Sign up, then add the username to the `agent` group in `.bb-data/help-desk-app-auth/state.json`:

```json
"groups": {
  "agent": ["your-agent-username"]
}
```

Restart the dev server after editing the state file.

## Project Structure

```
level-3-ai-help-desk/
├── aws-blocks/
│   ├── index.ts              # Backend: all Building Blocks + API
│   ├── knowledge/            # KnowledgeBase source documents
│   │   ├── getting-started.md
│   │   ├── technical-support.md
│   │   ├── billing-faq.md
│   │   └── account-management.md
│   ├── scripts/              # Dev/deploy scripts
│   ├── client.js             # Auto-generated frontend client
│   ├── index.cdk.ts          # CDK entry point
│   └── index.handler.ts      # Lambda handler
├── src/
│   ├── main.tsx              # React entry point
│   ├── App.tsx               # Auth gate + view routing
│   ├── styles.css            # All styles
│   ├── views/
│   │   ├── CustomerView.tsx  # Chat + My Tickets tabs
│   │   └── AgentView.tsx     # Ticket Queue + Upload tabs
│   └── components/
│       ├── ChatPanel.tsx     # AI chat with source citations
│       ├── MyTickets.tsx     # Customer ticket list + create
│       ├── TicketQueue.tsx   # Agent queue with realtime + status changes
│       └── DocumentUpload.tsx# Agent file upload with validation
├── screenshots/              # App screenshots
├── .bb-data/                 # Local persistence (auto-created)
├── package.json
├── tsconfig.json
├── vite.config.ts
└── index.html
```

## API Endpoints

### Customer (requireAuth)
- `chatWithAgent({ message, conversationId? })` - AI chat with rate limiting
- `createTicket({ subject, description })` - Create support ticket
- `listMyTickets()` - List own tickets
- `searchKnowledge(query)` - Search knowledge base
- `getConversation(conversationId)` - Get chat history

### Agent (requireRole "agent")
- `listOpenTickets()` - All open/in-progress tickets
- `getAllTickets()` - All tickets (for state reload)
- `updateTicketStatus({ customerId, ticketId, status })` - Change ticket status
- `subscribeTickets()` - Realtime channel for live updates
- `uploadDocument({ filename, content })` - Upload .md/.txt to staging
- `listDocuments()` - List staged documents
- `downloadDocument(path)` - Download a staged document
- `deleteDocument(path)` - Delete a staged document

## Deployment

```bash
npm run sandbox          # Deploy to AWS sandbox
npm run deploy           # Production deploy
npm run sandbox:destroy  # Tear down sandbox
```

<!-- ## Verification Checklist

- [x] Customer login
- [x] Agent login
- [x] Customer denied agent-only APIs
- [x] Customer ticket creation
- [x] Agent realtime ticket updates
- [x] KnowledgeBase retrieval with source
- [x] Agent tool creates tickets
- [x] Protected uploads (agent-only)
- [x] Invalid upload rejection
- [x] Rate limiting (10 req/min per user)
- [x] Structured logs
- [x] Metric markers
- [x] Persistence in .bb-data
- [x] State recovery after restart

-->