# The March Melee Pools playbook

Written 2026-12-31 from the repo at commit `d3012270`.

This folder is one playbook in five parts. With it, a person who has never
seen the project can do one of two things:

- **Take over the live site**: run it as Super Admin, deploy it, and keep
  changing it safely.
- **Build it again from nothing** on new accounts.

## How to read it

| You want to | Read |
|---|---|
| Understand what the system is and build it again | [Part 1: architecture and rebuild from scratch](01-architecture-and-rebuild.md) |
| Run the live site day to day | [Part 2: running the site as Super Admin](02-super-admin-operations.md) |
| Deploy, verify, roll back, handle an outage | [Part 3: deploy and run production](03-deploy-and-production.md) |
| Know what GitHub checks before a merge, and set that up | [Part 4: GitHub, the merge process and every automated check](04-github-and-ci.md) |
| Run the local gates, the code reviews and the AI coding tools | [Part 5: code review, gates and the coding harness](05-code-review-and-harness.md) |
| Know what is weak, slow or missing today | [The workflow audit of 2026-12-31](AUDIT-2026-12-31.md) |

A new owner reads part 1, then part 2, then part 3. A new developer or AI
agent reads part 5, then part 4.

## What this playbook is, and what it is not

- It is a **snapshot**. It was true on 2026-12-31. The live state of the
  project is in [`HANDOFF.md`](../../../HANDOFF.md). When the two disagree,
  `HANDOFF.md` wins.
- The **rules** for an agent are in [`AGENTS.md`](../../../AGENTS.md). This
  playbook explains them; it does not replace them. When the two disagree,
  `AGENTS.md` wins. Fix this playbook in the same pull request.
- The **words** (commissioner, entry, strike, grace) are defined in
  [`CONTEXT.md`](../../../CONTEXT.md).
- Every fact here came from a file in the repo or from a command that was run.
  Each section names its sources. Where the repo does not record a step, the
  text says `NOT RECORDED IN THE REPO`. Those places are real gaps: a new
  owner must get that information from Kevin before Kevin is unreachable. The
  audit lists them.
- It holds **no secret**. The repository is public. Never add a key, a token
  or a password to these files.

## The system on one page

```mermaid
flowchart TD
  U[Player or commissioner] --> CF[Cloudflare]
  CF --> W[www: nginx image on Coolify]
  W --> B[React app in the browser]
  B --> A[Firebase Auth]
  B --> FS[Firestore + rules]
  B --> FN[Cloud Functions, node 22]
  FN --> FS
  FN --> ST[Stripe: hosting fees]
  FN --> CL[Claude API]
  FN --> ES[ESPN data]
  FN --> EM[Email]
```

```mermaid
flowchart TD
  D[Change in a worktree] --> G[8 local gates]
  G --> C[codex review]
  C --> P[Pull request]
  P --> K[GitHub checks]
  P --> R[Greptile, when credits allow]
  K --> M[Kevin merges]
  R --> M
  M --> F[Deploy functions by name]
  M --> X[Rebuild www in Coolify]
  M --> L[Deploy rules]
```

A merge to `main` deploys nothing. Each of the three deploys is a manual step,
and each pull request states its own order (part 3).

## Keeping it current

Change a part when the thing it describes changes, in the same pull request.
Write the date and the commit at the top of the part you changed. Do not copy
live state (what is deployed, what is open) into this folder: that belongs in
`HANDOFF.md`.
