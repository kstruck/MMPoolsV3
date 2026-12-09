// Side Hustle client wiring (PLAN-SIDE-HUSTLE-READY, PR 2). The pure rules have
// unit tests beside them; this file pins that the screens USE them, in the way
// `tests/playoff-client-invariants.test.ts` does for the Playoff Challenge.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

const superAdmin = read('src/components/SuperAdmin.tsx');
const leaderboard = read('src/components/Props/PropLeaderboard.tsx');
const grading = read('src/components/Props/PropGradingDashboard.tsx');
const cardForm = read('src/components/Props/PropCardForm.tsx');
const statusCard = read('src/components/StatusCard.tsx');
const manager = read('src/components/Props/PropsManager.tsx');
const wizard = read('src/components/PropsWizard/PropsWizard.tsx');
const dashboard = read('src/components/PropsPoolDashboard/PropsPoolDashboard.tsx');
const createWizard = read('src/components/wizard/create/CreatePropsPool.tsx');
const repairPanel = read('src/components/admin/PropsRepairPanel.tsx');
const adminPanel = read('src/components/AdminPanel.tsx');

describe('Super Admin: seed library and repair', () => {
    it('has no "Seed NCAA Props" button and none of its code', () => {
        expect(superAdmin).not.toMatch(/Seed NCAA/i);
        expect(superAdmin).not.toContain('handleSeedNCAAProps');
    });

    it('renders the 2-to-10 answer seed form and the repair panel', () => {
        expect(superAdmin).toContain('<SeedQuestionForm');
        expect(superAdmin).toContain('<PropsRepairPanel');
        expect(superAdmin).not.toContain('seedOpt2');
    });

    it('the repair panel: Apply is off until a dry run of the same target, and asks first', () => {
        expect(repairPanel).toContain('report.dryRun && reportTarget === target && report.needingRepair > 0');
        expect(repairPanel).toContain('disabled={!canApply}');
        expect(repairPanel).toMatch(/if \(apply\) \{\s*if \(!canApply\) return;\s*const ok = await toast\.confirm/);
    });
});

describe('scores and ranks come from the shared rules', () => {
    it('the leaderboard and the grading screen rank with buildPropLeaderboard', () => {
        expect(leaderboard).toContain('buildPropLeaderboard(');
        expect(grading).toContain('buildPropLeaderboard(');
    });

    it('no screen sums a score by hand', () => {
        for (const source of [leaderboard, grading, cardForm]) {
            expect(source).not.toMatch(/score \+= \(?q\.points/);
        }
        expect(cardForm).toContain('scorePropCard(card.answers, questions)');
    });

    it('grading: tiebreaker result, clear and void go through the callables', () => {
        expect(grading).toContain('dbService.setPropTiebreakerResult(');
        expect(grading).toMatch(/setPropQuestionState\([^)]*'clear'/);
        expect(grading).toMatch(/setPropQuestionState\([^)]*'void'/);
        expect(grading).toContain('toast.confirm(');
    });
});

describe('a free pool says "Free"', () => {
    it('no screen falls back to a made-up $5', () => {
        for (const source of [cardForm, statusCard, dashboard, wizard]) {
            expect(source).not.toMatch(/cost \|\| 5/);
        }
        expect(statusCard).toContain('propEntryFeeLine(gameState.props?.cost)');
        expect(cardForm).toContain('propEntryFeeLine(cost)');
    });

    it('the tiebreaker prompt is not hardcoded to a game total', () => {
        expect(cardForm).not.toContain('>Total points scored in the game');
        expect(cardForm).toContain('propTiebreakerPrompt(gameState)');
        expect(dashboard).toContain('tiebreakerPrompt={propTiebreakerPrompt(pool)}');
    });
});

describe('the pool page', () => {
    it('subscribes to cards again when picks close', () => {
        expect(dashboard).toContain('}, [pool.id, picksClosed, viewerId]);');
    });

    it('opens Stats with the lock, by the server rule, and marks own-only numbers', () => {
        expect(dashboard).toContain('const showStats = picksClosed || canManage;');
        expect(dashboard).toContain('ownOnly={!picksClosed && !canManage}');
    });

    it('shows no scoreboard and no ESPN repair on a pool with no game', () => {
        // The scoreboard is inside the panel that opens and closes, and the
        // panel is on the page only for a pool that follows a game.
        expect(dashboard).toMatch(/\{hasGame && \(\s*<PropScoreboardPanel[^>]*>\s*<GameScoreboard/);
        expect(dashboard).toMatch(/\{hasGame && <div className="bg-card[^>]*>\s*<div>\s*<h3[^>]*>\s*<Shield[^>]*\/> Score Sync Repair/);
    });

    it('has the players panel and the winners card, and counts cards with the server count', () => {
        expect(dashboard).toContain('<PropPlayersPanel');
        expect(dashboard).toContain('<PropWinnersCard');
        expect(dashboard).toContain("typeof pool.propCardCount === 'number' ? pool.propCardCount : allCards.length");
    });

    it('shares /pool/:id, not the old hash link', () => {
        expect(dashboard).not.toContain('/#pool/');
        expect(wizard).not.toContain('/#pool/');
        expect(dashboard).toContain('/pool/${pool.id}');
    });
});

describe('the edit screen (PropsWizard)', () => {
    it('is edit-only: no create call, no trial copy, no terms gate, no reminders step', () => {
        expect(wizard).not.toContain('createPool');
        expect(wizard).not.toContain('100% Free Trial Setup');
        expect(wizard).not.toContain('tosAccepted');
        expect(wizard).not.toContain('BillingInvoiceCard');
        expect(wizard).not.toContain('WizardStepReminders');
        expect(wizard).not.toMatch(/reminders!/);
    });

    it('saves only the changed fields, from any step', () => {
        expect(wizard).toContain('changedPropsPoolFields(');
        expect(wizard).toContain('dbService.updatePool(initialData.id, changes)');
        expect(wizard).toContain('data-testid="props-wizard-save"');
    });

    it('still renders the branding step (the help topics point at it) and has no year in the placeholder', () => {
        expect(wizard).toContain('<WizardStepBranding');
        expect(wizard).not.toMatch(/placeholder="[^"]*20\d\d/);
    });
});

describe('the question editor', () => {
    it('is read-only when frozen, and a live save writes the questions by path with current grades', () => {
        expect(manager).toContain('data-testid="props-questions-frozen"');
        expect(manager).toContain("{ 'props.questions': questionsToSave }");
        expect(manager).toContain('mergeQuestionGrades(questions, latestQuestions)');
    });

    it('sets categories on edit and keeps points in range', () => {
        expect(manager).toContain('categories: [category]');
        expect(manager).not.toMatch(/parseInt\(e\.target\.value\) \|\| 1/);
    });

    it('the edit screen and the add-on step pass the frozen state', () => {
        expect(wizard).toContain('frozen={questionsFrozen}');
        expect(read('src/components/admin/WizardStepSideHustle.tsx')).toContain('frozen={propQuestionsFrozen(');
    });
});

describe('the create wizard', () => {
    it('has a payouts step and a lock time field', () => {
        expect(createWizard).toContain("{ id: 'payouts', title: 'Payouts', fields: ['props.payouts'], Component: StepPropsPayouts }");
        expect(createWizard).toContain('id="lockDate"');
    });

    // Kevin, 2026-12-04. The behaviour is tested where it runs
    // (`StepPropsSetup.dom.test.tsx`, `propsSetup.test.ts`); this holds the
    // wizard to USING those parts.
    it('has the game search, the lock choice and the question library on the setup step', () => {
        expect(createWizard).toContain("useScheduleSearch('nfl')");
        expect(createWizard).toContain('LOCK_CHOICES.map(');
        expect(createWizard).toContain('<SeedPicker questions={questions} onAdd={(seed) => append(seedToQuestion(seed))} />');
        expect(createWizard).toContain('dbService.getPropSeeds()');
    });

    it('a question has one box per answer, and no box splits its text on commas', () => {
        expect(createWizard).toContain('<AnswersInput id={`q-${i}-opts`} value={field.value} onChange={field.onChange} />');
        expect(createWizard).not.toContain("field.value.join(', ')");
        expect(createWizard).not.toContain(".split(',')");
        expect(createWizard).not.toContain('comma-separated');
    });

    it('sends no game id: a props pool is graded by hand, not from the score feed', () => {
        expect(createWizard).not.toMatch(/set\('gameId'/);
        expect(createWizard).toContain("set('pickedGame', { id: g.id, kickoff: g.kickoff });");
    });

    it('is behind the pool-type switch, so a closed type is refused at the door', () => {
        expect(createWizard).toContain('<PoolTypeGate type="PROPS">');
    });
});

describe('the squares admin player editor', () => {
    it('does not send an email for a prop card: a card stores none', () => {
        expect(adminPanel).not.toContain('userEmail: details.email');
        expect(adminPanel).toContain('data-testid="props-player-name-only"');
    });
});

// codex r2 (client): the grades a save keeps are the pool's grades NOW, read
// just before the save, not the ones from when the edit screen opened.
describe('the edit wizard keeps grades made while it was open', () => {
    it('reads the pool again before it builds the changes', () => {
        const read = wizard.indexOf('await dbService.getPoolById(initialData.id)');
        const build = wizard.indexOf('changedPropsPoolFields(before as Record<string, unknown>, next, gradesFrom)');
        const write = wizard.indexOf('await dbService.updatePool(initialData.id, changes)');
        expect(read).toBeGreaterThan(-1);
        expect(build).toBeGreaterThan(read);
        expect(write).toBeGreaterThan(build);
        expect(wizard).not.toContain('next, initialData.props?.questions)');
    });
});

describe('the Overview tab puts the entry card first (Kevin, 2026-12-05)', () => {
    // The order of the `cards` tab, as it is written in the dashboard.
    const tab = dashboard.slice(dashboard.indexOf("{activeTab === 'cards' && ("), dashboard.indexOf("{activeTab === 'leaderboard' && ("));
    const at = (needle: string) => {
        const i = tab.indexOf(needle);
        expect(i, needle).toBeGreaterThan(-1);
        return i;
    };

    it('instructions, then the card, then the details, then the leaderboard and the AI Commissioner', () => {
        const order = [at('<PropCardForm'), at('guide={(mode) => ('), at('<PropHowToPlayCard'), at('mode={mode}'), at('<StatusCard'), at('<PayoutSummaryCard'), at('<PropLeaderboard'), at('<AICommissioner')];
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('the scoreboard is inside the panel that opens and closes', () => {
        expect(at('<PropScoreboardPanel')).toBeLessThan(at('<GameScoreboard'));
        expect(at('<GameScoreboard')).toBeLessThan(at('</PropScoreboardPanel>'));
        expect(at('</PropScoreboardPanel>')).toBeLessThan(at('<PropCardForm'));
    });

    it('the card draws the instructions at its top, above its heading', () => {
        const form = read('src/components/Props/PropCardForm.tsx');
        const guide = form.indexOf('{guide?.(propCardFormMode({ viewingCardId: viewingCard ? viewingCardId : null, editingCardId, showNewCardForm: formOpen }))}');
        expect(guide).toBeGreaterThan(-1);
        expect(guide).toBeLessThan(form.indexOf('Side Hustle Props'));
    });

    it('the card is not in a two-column grid beside the leaderboard', () => {
        expect(tab).not.toContain('lg:grid-cols-2');
    });
});

// PLAN-PROPS-AI-GRADE-SUGGEST. The AI proposes; it never grades.
describe('AI grading help never writes a grade', () => {
    const serverFiles = (dir: string): string[] =>
        readdirSync(join(__dirname, '..', dir), { withFileTypes: true }).flatMap((e) => {
            const path = `${dir}/${e.name}`;
            if (e.isDirectory()) return e.name === '__tests__' || e.name === 'shared' ? [] : serverFiles(path);
            return e.name.endsWith('.ts') ? [path] : [];
        });

    it('on the server, `correctOption` is assigned in propBets.ts and in no other file', () => {
        const writers = serverFiles('functions/src').filter((path) => /\.correctOption\s*=[^=]/.test(read(path)));
        expect(writers).toEqual(['functions/src/propBets.ts']);
    });

    it('the suggest callable imports no code that grades or rescores, and writes no pool document', () => {
        const suggest = read('functions/src/propGradeSuggest.ts');
        expect(suggest).not.toMatch(/\bgradeProp\b(?!`)/);
        expect(suggest).not.toContain('recomputePropScores');
        expect(suggest).not.toContain('correctOption');
        // Its only writes: `t.set` on its own usage documents, and the audit event.
        expect(suggest).not.toMatch(/poolRef\s*\.\s*(set|update|delete)\(/);
        expect(suggest).not.toMatch(/\.collection\(['"]propCards['"]\)/);
        expect(suggest.match(/\bt\.(set|update|delete)\(/g)).toHaveLength(6);
        expect(suggest.match(/\bt\.set\((poolUsageRef|dayRef|callerDayRef),/g)).toHaveLength(6);
    });

    it('on the screen, only Accept sends a fingerprint, and nothing grades when suggestions arrive', () => {
        expect(grading.match(/dbService\.gradeProp\(/g)).toHaveLength(2); // the manual grade, and Accept
        expect(grading.match(/\{ fingerprint: row\.fingerprint, gameId: game\.id, linked: game\.linked \}/g)).toHaveLength(1);
        const suggestHandler = grading.slice(grading.indexOf('const handleSuggest'), grading.indexOf('const handleAccept'));
        expect(suggestHandler).toContain('dbService.suggestPropGrades(');
        expect(suggestHandler).not.toContain('gradeProp');
        expect(grading).not.toMatch(/Accept all/i);
    });

    it('the wizard still stores no game id, so the Grading tab asks for the game', () => {
        expect(createWizard).not.toMatch(/set\('gameId'/);
        expect(read('src/components/Props/PropGradeSuggestPanel.tsx')).toContain('useScheduleSearch(');
    });
});
