# PLAN-WAITLIST-PRIVACY: sweeps

Run 2026-12-21 at `58ad2cf2`. The commands are the source of truth. Run them again
before PR 1.

## S1. Every use of the stored list

```
git grep -n -i waitlist -- src functions/src shared firestore.rules functions/scripts tests
```

| Site | Use | Result |
|---|---|---|
| `functions/src/waitlist.ts:45-73` | reads, checks and adds | change |
| `functions/src/waitlist.ts:142-148` | reads on release, mails | change |
| `functions/src/reminders.ts:543` | empty `if` block | remove |
| `functions/src/reminders.ts:565-582` | mails each entry; audit log holds a count only | change |
| `functions/src/poolOps.ts:144` | pool creation refuses the field | keep |
| `firestore.rules:693,702` | a manager may only remove | keep (plan §4) |
| `src/components/AdminPanel.tsx:1092-1130` | shows, clears, removes | change |
| `src/components/Grid.tsx:1030` | public count | D1 |
| `src/components/routes/PoolRoute.tsx:507` | duplicate check in the browser | remove |
| `src/services/dbService.ts:584` `addToWaitlist` | no caller; the rules refuse it | remove |
| `src/services/dbService.ts:1199` `joinWaitlist` | calls the server | keep |
| `src/types/index.ts:503`, `functions/src/types.ts:225` | type | change |
| `clientWritePayloads.rules.test.mjs`, `securityHardening.emulator.test.ts`, `tests/auto-release.test.ts` | tests | update |

No code in `shared/` uses it.

## S2. Triggers that a pool write runs

```
git grep -nE "onDocument(Deleted|Written|Updated|Created)" -- functions/src
```

On `pools/{poolId}`: `onPoolParticipantChange` (`billing.ts`),
`syncParticipantIndices` (`participant.ts`), `creditReferralOnPayment`
(`referral.ts`), `onPoolRosterFieldsChange` (`rosterAggregate.ts`), `onPoolLocked`
(`statsTrigger.ts`), `onSquareReleased` (`waitlist.ts`), and `onGameComplete`
(`postGameEmail.ts`), whose path is on the next line of the file. Confirm that one
and `onWinnerUpdate` in PR 1, with the emulator test in plan §5.

**There is no delete trigger on pools.** This is the reason for D3.

## S3. Ways a pool is deleted

| Path | Subcollections |
|---|---|
| `dbService.deletePool` (super admin page, test tools), a browser delete | stay behind |
| `functions/src/simHarness.ts` `recursiveDelete` | deleted |

The rules also let an owner or manager delete a pool.
