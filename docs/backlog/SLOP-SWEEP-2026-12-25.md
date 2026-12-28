# Slop sweep, holiday 2026

Kevin, 2026-12-25: use the doubled Claude limits for a cleanup of this repo.
The doubling ends 2027-01-03 at 4pm PT. It does not cover the API or credits
([Anthropic's terms](https://support.claude.com/en/articles/19096155-holiday-2026-usage-promotion)).
This file dies when every row is merged or rejected.

## Rules for a sweep session

1. Take the first row that is not started. One open sweep PR at a time
   (AGENTS.md §2d). No swarm of parallel PRs.
2. The PR title starts with the normal type, for example `chore(slop):`. The PR
   gets the label `slop-sweep`. List them with
   `gh pr list --state all --label slop-sweep`.
3. One kind of change per PR, no behaviour change, so one revert undoes it. The
   label finds PRs; it does not undo a merge. A merged PR needs a revert and,
   when it touched shipped code, a redeploy.
4. No money, authorization, production data or scoring behaviour. A row that
   turns out to touch one stops and takes the plan gate (`mmp-change-control` §1).
5. Before deleting a file: search for its name in `src`, `functions`, `shared`,
   `tests` and `scripts`. A test that names it must be updated, never dropped
   to make the deletion pass.
6. Do not delete tests as slop. Many of them guard past incidents.
7. All gates in AGENTS.md §2e, then codex (§2c). Kevin merges.
8. Start no new row after 2027-01-02. An unfinished sweep PR is worse than none.

## Queue

| # | Change | Evidence | Status |
|---|---|---|---|
| 1 | Delete 14 frontend files that nothing imports (list below), and `react-markdown`, used only by one of them | 3,122 lines | merged, #931 |
| 2 | Load the Help text only when a reader opens Help | see "First load" | merged, #937 |
| 3 | Delete `functions/src/debug.ts`, `scoring.ts` and `tournamentSim.ts`, which nothing imports | 397 lines. `apiTrustBoundary.test.ts` names `debug.ts` | merged, #938 |
| 4 | Lower the lint warning count, then lower the cap | first group: cap 924 to 894 | merged, #941 |
| 5 | Remove unused exports, a small group at a time | see "Unused exports" | PR open |
| 6 | Kevin decides: delete the callables in `functions/src/aiTesting.ts`? | no screen calls the three of them; comments there still name the deleted `aiTestingService.ts` | not started |

### Row 1 files

In `src/`: `version.ts`, `types/espn.ts`, `utils/themeUtils.ts`,
`services/aiTestingService.ts`, and in `components/`: `Countdown.tsx`,
`CustomSportsLanding.tsx`, `ManagerDashboard.tsx`, `PayoutGallery.tsx`,
`ResourcesPage.tsx`, `TestingDashboard.tsx`, `WizardStepReminders.tsx` (not
the one in `admin/`), `admin/WizardTypes.ts`,
`articles/BracketPoolGuideArticle.tsx`, `modals/PlayoffSettingsModal.tsx`.

Tests that name some of them: `season-milestones`, `admin-route-invariants`,
`referral-promise-off`, `overlay-stack-invariants`, `imageDeliveryBudget`,
`theme-picker-removed`.

### Kept on purpose

- `BracketShareCard.tsx` and `html-to-image`: the import in
  `BracketPoolDashboard.tsx` is commented out as "temporarily disabled".
- `components/referral/`: the referral program is to be rebuilt
  (`AUDIT-REMEDIATION-2026-12-15.md`).
- `shared/achievements.ts`, `consensus.ts`, `simOracle.ts`: knip reports them,
  but `functions/` uses its copied version of each.
- ESLint packages, `react-is` and `@jest/types`: knip reports them. The ESLint
  report is false (its config was switched off for the scan). The other two
  were not checked.

## First load, measured on the live site 2026-12-25

| File | Raw bytes | Gzip bytes |
|---|---|---|
| main script | 760,315 | 233,621 |
| vendor-firebase | 689,507 | 203,827 |
| vendor-react | 50,449 | 17,865 |
| CSS | 134,801 | 21,611 |

The member Help text is inside the main script: of 458 long strings sampled
from the member content files, 456 were found there. Every visitor downloads
it, also those who never open Help. The admin Help text is already separate.

Row 2 moved it to a chunk of its own. Local production build, before and after:

| File | Before, gzip | After, gzip |
|---|---|---|
| main script | 234.05 kB | 194.48 kB |
| Help text (`registry`) | in the main script | 36.22 kB, on demand |

The chunk loads when a reader opens Help, and on a screen that shows a `?` icon
(create wizards, NFL picks, standings and manager screens): the icon's name is
the topic's title. Other pages never fetch it.

## Unused exports

Row 5 deletes the exports whose name appears in no other tracked code file and
nowhere else in their own file, 142 in all. Most are one-line `...Input` types.
Kept on purpose:

- `calculateWinners` in `src/services/gameLogic.ts` (310 lines, no caller):
  `tests/help-content-squares-props.test.ts` reads its text to prove a Help
  claim about payouts. Point that test at the server code first.
- `UI_EXEMPTIONS` (planned Help guard), `LEGACY_PLAINTEXT_FIELDS` (names the
  old password fields), and `PickemWeekGames`, `SurvivorWeekGame` and
  `MarginWeekGame` (they describe stored data).

Another 419 exports are used only inside their own file. The code is live and
only the word `export` is spare, so removing it saves nothing.

## How the dead files were found

`knip` 5 on commit `92a2c453`, then a search for importers of each file. Test
files counted as users.
