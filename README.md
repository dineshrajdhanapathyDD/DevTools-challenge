# AWS Blocks Skill Sprint

> Three progressively complex full-stack applications built with [AWS Blocks](https://docs.aws.amazon.com/blocks/latest/devguide/what-is-blocks.html), demonstrating Infrastructure from Code across authentication, data, realtime, AI, file storage, and observability.

[![Node.js](https://img.shields.io/badge/Node.js-22%2B-green)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3%2B-blue)](https://www.typescriptlang.org/)
[![AWS Blocks](https://img.shields.io/badge/AWS%20Blocks-0.1.0-orange)](https://www.npmjs.com/package/@aws-blocks/blocks)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

All three levels run locally with `npm run dev`. **No AWS account, credentials, or deployment needed.**

---

## Table of Contents

- [Overview](#overview)
- [Levels](#levels)
- [Screenshots](#screenshots)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Project Structure](#project-structure)
- [Tech Stack](#tech-stack)
- [AWS Blocks Coverage](#aws-blocks-coverage)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

This repository contains three independent full-stack applications that progressively introduce AWS Blocks building blocks — from basic CRUD to real-time collaboration to AI-powered agents with role-based access.

Each level is self-contained with its own dependencies and can be run independently.

| Level | Application | Complexity | Key Concepts |
|-------|------------|-----------|--------------|
| **1** | Personal Bookmark Manager | Beginner | Auth, CRUD, data privacy |
| **2** | Live Polls | Intermediate | Realtime, concurrency, background jobs |
| **3** | AI Help Desk | Advanced | AI agents, RBAC, file uploads, observability |

---

## Levels

### Level 1 — Personal Bookmark Manager

A private CRUD app where users sign up, save links with tags, list their bookmarks, and delete them. Each user sees only their own data.

**Blocks used:** `AuthBasic`, `DistributedTable`

**What it demonstrates:**
- Username/password authentication with session management
- User-partitioned data with Zod schema validation
- Server-derived identity (browser never sends userId)
- Data persistence across restarts

---

### Level 2 — Live Polls

A real-time polling application. Create polls, vote live, and watch results update instantly across all connected clients via WebSocket.

**Blocks used:** `AuthBasic`, `DistributedTable`, `Realtime`, `AsyncJob`

**What it demonstrates:**
- One-vote-per-user enforced via conditional writes
- WebSocket pub/sub with full result snapshots (never deltas)
- Optimistic concurrency with revision fields
- Background job processing (poll summary generation)
- State recovery after reconnect

---

### Level 3 — AI Help Desk

An AI-powered help desk. Customers get instant answers via an AI agent backed by a knowledge base. Human support agents manage tickets in real time with live updates.

**Blocks used:** `AuthCognito`, `DistributedTable`, `FileBucket`, `KnowledgeBase`, `Agent`, `Realtime`, `Logger`, `Metrics`

**What it demonstrates:**
- Role-based access control (customer vs agent groups)
- AI agent with tools (`searchHelpDocs`, `createTicket`)
- Semantic document retrieval with source citations
- Protected file uploads with validation
- Fixed-window rate limiter using conditional writes
- Structured logging and metrics emission
- Real-time ticket updates (agent-only subscription)

---

## Screenshots

<table>
  <tr>
    <td><strong>Login</strong></td>
    <td><strong>Customer AI Chat</strong></td>
    <td><strong>Agent Ticket Queue</strong></td>
  </tr>
  <tr>
    <td><img src="level-3-ai-help-desk/screenshots/01-login-page.png" width="280"/></td>
    <td><img src="level-3-ai-help-desk/screenshots/03-customer-chat-response.png" width="280"/></td>
    <td><img src="level-3-ai-help-desk/screenshots/06-agent-ticket-queue.png" width="280"/></td>
  </tr>
  <tr>
    <td><strong>Customer Chat View</strong></td>
    <td><strong>Agent View (Logged In)</strong></td>
    <td><strong>Document Upload</strong></td>
  </tr>
  <tr>
    <td><img src="level-3-ai-help-desk/screenshots/02-customer-chat-view.png" width="280"/></td>
    <td><img src="level-3-ai-help-desk/screenshots/05-agent-logged-in.png" width="280"/></td>
    <td><img src="level-3-ai-help-desk/screenshots/07-agent-upload-documents.png" width="280"/></td>
  </tr>
</table>

---

## Prerequisites

- **Node.js** >= 22
- **npm** >= 10

Verify your setup:

```bash
node --version   # v22.x.x
npm --version    # 10.x.x
```

No AWS account, AWS CLI, or credentials required.

---

## Quick Start

Each level is independent. Pick one and run:

```bash
# Level 1 — Personal Bookmark Manager
cd level-1-personal-bookmark-manager
npm install
npm run dev

# Level 2 — Live Polls
cd level-2-live-polls
npm install
npm run dev

# Level 3 — AI Help Desk
cd level-3-ai-help-desk
npm install
npm run dev
```

Open http://localhost:3000 in your browser.

---

## Project Structure

```
aws-blocks-skill-sprint/
├── README.md
├── LICENSE
├── level-1-personal-bookmark-manager/
│   ├── aws-blocks/          # Backend (AuthBasic + DistributedTable)
│   ├── src/                 # Frontend (vanilla TS)
│   ├── package.json
│   └── README.md
├── level-2-live-polls/
│   ├── aws-blocks/          # Backend (AuthBasic + DistributedTable + Realtime + AsyncJob)
│   ├── src/                 # Frontend (React + hooks)
│   ├── package.json
│   └── README.md
└── level-3-ai-help-desk/
    ├── aws-blocks/          # Backend (AuthCognito + 7 more Blocks)
    │   └── knowledge/       # KnowledgeBase source documents
    ├── src/                 # Frontend (React + components)
    ├── screenshots/         # App screenshots
    ├── package.json
    └── README.md
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite |
| Backend | AWS Blocks (Infrastructure from Code) |
| Runtime | Node.js 22+, tsx watch, local mocks |
| Schema | Zod 4 |
| Build | Vite 6, esbuild |

---

## AWS Blocks Coverage

| Block | L1 | L2 | L3 | AWS Service (if deployed) |
|-------|:--:|:--:|:--:|--------------------------|
| `AuthBasic` | x | x | | DynamoDB + JWT |
| `AuthCognito` | | | x | Amazon Cognito |
| `DistributedTable` | x | x | x | Amazon DynamoDB |
| `Realtime` | | x | x | API Gateway WebSocket |
| `AsyncJob` | | x | | SQS + Lambda |
| `Agent` | | | x | Amazon Bedrock |
| `KnowledgeBase` | | | x | Bedrock Knowledge Bases |
| `FileBucket` | | | x | Amazon S3 |
| `Logger` | | | x | CloudWatch Logs |
| `Metrics` | | | x | CloudWatch (EMF) |

---

## Contributing

Contributions are welcome! Here's how you can help:

### Getting Started

1. **Fork** the repository
2. **Clone** your fork locally
3. **Create a branch** for your feature or fix:
   ```bash
   git checkout -b feature/your-feature-name
   ```
4. **Make your changes** and test them locally with `npm run dev`
5. **Commit** with a clear message:
   ```bash
   git commit -m "feat: add search functionality to bookmark manager"
   ```
6. **Push** to your fork and open a **Pull Request**

### Guidelines

- Each level is independent — changes to one level should not break another
- Follow the existing code style (strict TypeScript, no `any`)
- Test your changes locally with `npm run dev` before submitting
- Keep PR scope focused — one feature or fix per PR
- Update the relevant `README.md` if you add new features
- Do not commit `.bb-data/` or `node_modules/`

### Commit Convention

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` — New feature
- `fix:` — Bug fix
- `docs:` — Documentation changes
- `refactor:` — Code refactoring
- `style:` — Formatting, CSS changes
- `chore:` — Build/tooling changes

### Ideas for Contributions

- Add e2e tests for Level 2 and Level 3
- Add dark mode to any level
- Improve accessibility (ARIA labels, keyboard navigation)
- Add search/filter functionality
- Create a Level 4 with more advanced patterns
- Improve error handling and user feedback
- Add CI/CD pipeline configuration

### Reporting Issues

Open an [issue](../../issues) with:
- Which level is affected
- Steps to reproduce
- Expected vs actual behavior
- Node.js and npm versions

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

- [AWS Blocks](https://docs.aws.amazon.com/blocks/latest/devguide/what-is-blocks.html) — Infrastructure from Code framework
- [AWS Blocks npm package](https://www.npmjs.com/package/@aws-blocks/blocks)
- Built during the AWS Builders Skill Sprint — DevTools Month (June 2026)
