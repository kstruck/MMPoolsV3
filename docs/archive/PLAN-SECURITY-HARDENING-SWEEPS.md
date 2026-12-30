# PLAN-SECURITY-HARDENING — sweeps

**Status: CLOSED.** The work shipped as PR #888. This is the state on 2026-12-16,
not a current list.

Measured 2026-12-16 on the branch. Each line gives the search and the answer.

| Sweep | Result |
|---|---|
| Client writes to Firestore that the rules allow | `users/{uid}`, `pools/{id}` (manager fields), `messages`, `ai_requests`, `announcements`, `shareClicks`, `members/{uid}` (self-report), `referrals`. Each has a field allowlist or bounded text, and a case in `clientWritePayloads.rules.test.mjs` or `userProfileFields.rules.test.mjs` |
| Callables through `validated()` | 145 call sites. The raw `onCall` and `onRequest` endpoints are pinned by `rawCallableExceptions.test.ts` and `callableExportSurface.test.ts` |
| Raw HTML in the browser | One: `SEO.tsx` (JSON-LD). Pinned by `tests/safe-rendering.test.tsx` |
| Links built from typed values | `charity.url` (2), Venmo handle (3). All go through `shared/safeUrl.ts` or `encodeURIComponent` |
| Links inside payment instructions | `PaymentsPanel.linkify` links only text that starts with `http://` or `https://` |
| HTML emails that contain typed text | Every sender uses `escapeHtml`; `renderEmailHtml` escapes the title, link and button itself |
| Stored `id` that could replace the document id | 8 places in 5 files, all now `{ ...data, id: doc.id }` |
| Inline scripts and handlers in our HTML | None after `src/analytics.ts`. Pinned by `tests/csp-invariants.test.ts` |
| Browser build settings | 11 `VITE_*` names, all public by design, listed in `.env.example` |
