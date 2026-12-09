import { useEffect, useMemo, useState } from 'react';
import { useFieldArray, useFormContext, Controller } from 'react-hook-form';
import type { User, PropSeed } from '../../../types';
import { dbService } from '../../../services/dbService';
import { propsCreateInputSchema } from '@shared/schemas';
import { WizardShell, StepBasics, StepFeeAndPayment, StepBranding, LaunchStep } from '../index';
import { TextField, NumberField, Field } from '../fields';
import { PoolTypeGate } from '../../PoolTypeGate';
import type { ScheduleGame, ScheduleLeague } from '../../../services/espnSchedule';
import { useScheduleSearch } from '../../../hooks/useScheduleSearch';
import { now as serverNow } from '../../../utils/serverClock';
import {
  LOCK_CHOICES, LOCK_CUSTOM, LOCK_DEFAULT, lockMillisFor, lockChoiceOpen, openLockChoice, lockAsTyped,
  toLocalInputValue, answerRows, cleanAnswers, seedCategories, filterSeeds, seedIsAdded, seedToQuestion,
} from './propsSetup';
import { PROP_MAX_OPTIONS } from '@shared/propsRules';
import type { WizardStepDef } from '../types';
import { prefillFromUser } from './profilePrefill';
import { buildPropsPayload } from './buildPropsPayload';
import { StepPropsPayouts } from './StepPropsPayouts';

// Creates the PROPS pool and RESOLVES its poolId (no navigation) for LaunchStep.
async function createPropsPool(values: Record<string, unknown>): Promise<string> {
  return dbService.createPool(buildPropsPayload(values));
}

const inputCls = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-indigo-500';
const pickerCls = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-indigo-500';
const smallBtnCls = 'rounded-md border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800';

const timeText = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

type PickedGame = { id: string; kickoff: number; league?: ScheduleLeague } | null;

/**
 * The answers of one question: ONE BOX PER ANSWER. They were typed into one
 * box, split on commas, and that box showed the stored list joined back
 * together — so a comma or a space was deleted the moment it was typed and no
 * second answer could be entered (Kevin, 2026-12-04). One box each also keeps
 * an answer that holds a comma ("1,000 yards or more") whole (codex r1).
 *
 * The boxes hold the text AS TYPED; the form gets the trimmed, non-empty list.
 */
function AnswersInput(props: { id: string; value: unknown; onChange: (options: string[]) => void }) {
  const [rows, setRows] = useState(() => answerRows(props.value));
  const update = (next: string[]) => { setRows(next); props.onChange(cleanAnswers(next)); };
  return (
    <div data-testid={`${props.id}-rows`}>
      {rows.map((row, r) => (
        <div key={r} className="mb-2 flex items-center gap-2">
          <input
            id={r === 0 ? props.id : `${props.id}-${r}`}
            aria-label={`Answer ${r + 1}`}
            className={inputCls}
            value={row}
            onChange={(e) => update(rows.map((old, at) => (at === r ? e.target.value : old)))}
            placeholder={r === 0 ? 'Heads' : r === 1 ? 'Tails' : `Answer ${r + 1}`}
          />
          <button
            type="button"
            aria-label={`Remove answer ${r + 1}`}
            disabled={rows.length <= 2}
            onClick={() => update(rows.filter((_, at) => at !== r))}
            className="shrink-0 rounded-md border border-slate-700 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={rows.length >= PROP_MAX_OPTIONS}
        onClick={() => update([...rows, ''])}
        className={smallBtnCls + ' disabled:cursor-not-allowed disabled:opacity-40'}
      >
        + Add answer
      </button>
    </div>
  );
}

/**
 * The question library Super Admin keeps (`prop_questions`). A commissioner
 * picks from it here; before, the library was only on the pool page, after
 * the pool was made, so the wizard looked as if it had none.
 */
function SeedPicker(props: { questions: readonly unknown[]; onAdd: (seed: PropSeed) => void }) {
  const [seeds, setSeeds] = useState<PropSeed[] | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  useEffect(() => {
    let live = true;
    dbService.getPropSeeds()
      .then((found) => { if (live) setSeeds(Array.isArray(found) ? found : []); })
      .catch(() => { if (live) setSeeds([]); });
    return () => { live = false; };
  }, []);

  const categories = useMemo(() => seedCategories(seeds ?? []), [seeds]);
  const shown = useMemo(() => filterSeeds(seeds ?? [], search, category), [seeds, search, category]);

  return (
    <div className="mb-4 rounded-lg border border-slate-800 bg-slate-950/50 p-4" data-testid="props-seed-picker">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Question library</p>
      <p className="mb-3 text-xs text-slate-400">Pick ready-made questions. You can change each one after you add it.</p>

      {seeds === null ? (
        <p className="text-sm text-slate-400">Loading the library…</p>
      ) : seeds.length === 0 ? (
        <p className="text-sm text-slate-400">The library has no questions yet. Write your own below.</p>
      ) : (
        <>
          <input
            type="search"
            aria-label="Search the question library"
            placeholder="Search questions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputCls} mb-2`}
          />
          <div className="mb-3 flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${category === c ? 'bg-indigo-600 text-white' : 'border border-slate-700 text-slate-300 hover:bg-slate-800'}`}
              >
                {c}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="text-sm text-slate-400">No question matches.</p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto pr-1" data-testid="props-seed-list">
              {shown.map((seed) => {
                const added = seedIsAdded(props.questions, seed);
                return (
                  <li key={seed.id} className="flex items-center justify-between gap-3 rounded-md border border-slate-800 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-white">{seed.text}</span>
                      <span className="block truncate text-xs text-slate-400">{(seed.options ?? []).join(' · ')}</span>
                    </span>
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => props.onAdd(seed)}
                      className="shrink-0 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-default disabled:bg-transparent disabled:text-emerald-400"
                    >
                      {added ? 'Added' : 'Add'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The Props wizard's setup step.
 *
 * PICK THE GAME, DON'T TYPE THE TEAMS (Kevin, 2026-12-04). The step had two
 * free-text team boxes and a bare date box. It now has the squares wizard's
 * game search: a picked game fills both teams and gives the pool its lock
 * time, as a choice of "how long before kickoff". The team boxes and a typed
 * lock time stay, for a game that is not on the schedule.
 *
 * The picked game is form state (`pickedGame`, `lockChoice`). What is sent is
 * the teams, the lock time, and the picked game's ESPN id and league. The id
 * was left off until PLAN-PROPS-AI-GRADE-ASSIST: a props pool is still graded
 * by its commissioner, but the AI grading helper reads that game's final box
 * score to propose answers, and it has no other way to find the game.
 */
export function StepPropsSetup() {
  const { register, control, setValue, watch, formState } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: 'props.questions' });
  // The server refuses a lock time that is not in the future. Ten minutes
  // ahead, on a whole minute, read once at mount (the Playoff wizard's rule).
  const [earliest] = useState(() => toLocalInputValue(new Date(Math.ceil((Date.now() + 10 * 60_000) / 60_000) * 60_000)));

  const picked = (watch('pickedGame') as PickedGame) ?? null;
  const lockChoice = (watch('lockChoice') as string | undefined) || LOCK_DEFAULT;
  const homeTeam = (watch('homeTeam') as string | undefined) || '';
  const awayTeam = (watch('awayTeam') as string | undefined) || '';
  const questions = (watch('props.questions') as unknown[] | undefined) ?? [];

  const { league, setLeague, date, setDate, games, loading, error, find: findGames, clear, hasStarted } = useScheduleSearch('nfl');

  const set = (name: string, value: unknown) => setValue(name, value, { shouldDirty: true, shouldValidate: true });

  const lockAt = picked ? lockMillisFor(picked.kickoff, lockChoice) : null;
  const typedLock = !picked || lockChoice === LOCK_CUSTOM;

  // A choice stores the lock time as epoch ms, the exact instant (see
  // `lockMillisFor`). A choice whose time has passed stores NOTHING, so the
  // step cannot be left with it: the schema asks for a lock time.
  const applyLock = (kickoff: number, choice: string) => {
    if (choice === LOCK_CUSTOM) {
      // The typed box takes text. What a choice had set is kept, as text.
      set('lockDate', lockAsTyped(watch('lockDate')));
      return;
    }
    const at = lockMillisFor(kickoff, choice);
    set('lockDate', at !== null && at > serverNow() ? at : '');
  };

  const pick = (g: ScheduleGame) => {
    set('pickedGame', { id: g.id, kickoff: g.kickoff, league });
    set('homeTeam', g.homeTeam);
    set('awayTeam', g.awayTeam);
    // Never a choice whose time has passed (a game that is minutes away).
    const choice = openLockChoice(g.kickoff, lockChoice === LOCK_CUSTOM ? LOCK_DEFAULT : lockChoice, serverNow());
    set('lockChoice', choice);
    applyLock(g.kickoff, choice);
    clear();
  };

  const unpick = () => {
    set('pickedGame', null);
    // The typed box comes back, and it takes text.
    set('lockDate', lockAsTyped(watch('lockDate')));
  };

  // Time passes while the step is open, or the commissioner comes back to it
  // later: a chosen lock time that has now passed is taken off the form. The
  // step draws itself again every 15 seconds while a game is picked, so this
  // happens with no key pressed (codex r2): Next cannot go on with a time
  // that passed while the screen sat open.
  const [, redraw] = useState(0);
  const hasPick = picked !== null;
  useEffect(() => {
    if (!hasPick) return undefined;
    const timer = setInterval(() => redraw((n) => n + 1), 15_000);
    return () => clearInterval(timer);
  }, [hasPick]);
  const lockPassed = lockAt !== null && lockAt <= serverNow();
  const storedLock = watch('lockDate');
  useEffect(() => {
    if (lockPassed && storedLock !== '') setValue('lockDate', '', { shouldDirty: true, shouldValidate: true });
  }, [lockPassed, storedLock, setValue]);

  const questionErrors = (formState.errors as { props?: { questions?: Record<number, { options?: { message?: string; root?: { message?: string } } }> } }).props?.questions;

  return (
    <div>
      <h3 className="mb-1 text-lg font-bold text-white">Props setup</h3>
      <p className="mb-5 text-sm text-slate-400">The game, when the pool locks, and the questions players answer.</p>

      <div className="mb-5 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">The game</p>

        {picked ? (
          <div data-testid="props-picked-game">
            <p className="text-sm font-bold text-white">{awayTeam} at {homeTeam}</p>
            <p className="text-sm text-slate-300">Kickoff: {timeText(picked.kickoff)}</p>
            <button type="button" onClick={unpick} className={`mt-3 ${smallBtnCls}`}>Choose a different game</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label htmlFor="props-game-league" className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                <span className="mb-1 block">League</span>
                <select id="props-game-league" value={league} onChange={(e) => setLeague(e.target.value as ScheduleLeague)} className={`${pickerCls} normal-case`}>
                  <option value="nfl">NFL</option>
                  <option value="college">College football</option>
                </select>
              </label>
              <label htmlFor="props-game-date" className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                <span className="mb-1 block">Game day</span>
                <input id="props-game-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={pickerCls} />
              </label>
              <button type="button" onClick={findGames} disabled={loading || !date} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-wait disabled:opacity-60">
                {loading ? 'Looking…' : 'Find games'}
              </button>
            </div>

            {error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}

            {games && games.length === 0 && (
              <p className="mt-3 text-sm text-slate-400">No games found on that day. Check the date, or type the teams in below.</p>
            )}

            {games && games.length > 0 && (
              <ul className="mt-3 space-y-1" data-testid="props-game-list">
                {games.map((g) => {
                  // A game that has kicked off cannot take a new pool: the
                  // lock time would be in the past, and the server refuses it.
                  const started = hasStarted(g);
                  return (
                    <li key={g.id}>
                      <button type="button" onClick={() => pick(g)} disabled={started} className="flex w-full items-center justify-between gap-3 rounded-md border border-slate-800 px-3 py-2 text-left hover:border-indigo-500 hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-800 disabled:hover:bg-transparent">
                        <span className="text-sm font-semibold text-white">{g.awayTeam} at {g.homeTeam}</span>
                        <span className="shrink-0 text-xs text-slate-400">{timeText(g.kickoff)}{started ? ' · already started' : ''}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="mt-3 text-xs text-slate-400">
              Game not on the list? Type the teams below and set the lock time yourself.
            </p>
          </>
        )}
      </div>

      {!picked && (
        <div className="grid grid-cols-2 gap-x-4">
          {/* One explanation, two fields (voice rule 10) — both point at the
              shared `matchup.teams` topic rather than repeating it. */}
          <TextField name="homeTeam" label="Home team" placeholder="Optional" helpId="matchup.teams" />
          <TextField name="awayTeam" label="Away team" placeholder="Optional" helpId="matchup.teams" />
        </div>
      )}

      {picked && (
        <div className="mb-4">
          <label htmlFor="props-lock-choice" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-400">The pool locks</label>
          <select
            id="props-lock-choice"
            value={lockChoice}
            onChange={(e) => { set('lockChoice', e.target.value); applyLock(picked.kickoff, e.target.value); }}
            className={inputCls}
          >
            {LOCK_CHOICES.map((c) => {
              const open = lockChoiceOpen(picked.kickoff, c.value, serverNow());
              return <option key={c.value} value={c.value} disabled={!open}>{open ? c.label : `${c.label} (passed)`}</option>;
            })}
          </select>
          {lockAt !== null && (
            <p role={lockPassed ? 'alert' : undefined} className={`mt-1 text-xs ${lockPassed ? 'text-rose-400' : 'text-slate-400'}`} data-testid="props-lock-at">
              {lockPassed
                ? `That time (${timeText(lockAt)}) has passed. Choose a later lock, or a different game.`
                : `Locks ${timeText(lockAt)}, in your own time zone.`}
            </p>
          )}
        </div>
      )}

      {/* The typed lock time: with no game, or with "A time I set". A picked
          game with any other choice sets `lockDate` itself (`applyLock`). */}
      {typedLock && (
        <Field label="Lock date &amp; time" htmlFor="lockDate" helpId="props.lockDate">
          <input id="lockDate" type="datetime-local" min={earliest} className={inputCls} {...register('lockDate')} />
        </Field>
      )}
      <p className="-mt-2 mb-4 text-xs text-slate-400">
        The pool locks itself at this time: no card can be bought or changed after it, and every player&apos;s answers stay hidden from the others until then.
      </p>

      <NumberField name="props.maxCards" label="Max cards per player" min={1} />

      <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Questions</p>
      <SeedPicker questions={questions} onAdd={(seed) => append(seedToQuestion(seed))} />

      <div className="space-y-4">
        {fields.map((f, i) => (
          <div key={f.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Question {i + 1}</span>
              <button type="button" onClick={() => remove(i)} className="text-xs font-semibold text-rose-400 hover:text-rose-300">Remove</button>
            </div>
            <Field label="Prompt" htmlFor={`q-${i}-text`} helpId="props.questions.*.text">
              <input id={`q-${i}-text`} className={inputCls} placeholder="Who wins the coin toss?" {...register(`props.questions.${i}.text`)} />
            </Field>
            <Controller
              control={control}
              name={`props.questions.${i}.options`}
              render={({ field }) => (
                <Field
                  label={`Answers (2 to ${PROP_MAX_OPTIONS})`}
                  htmlFor={`q-${i}-opts`}
                  helpId="props.questions.*.options"
                  error={questionErrors?.[i]?.options?.message ?? questionErrors?.[i]?.options?.root?.message}
                >
                  <AnswersInput id={`q-${i}-opts`} value={field.value} onChange={field.onChange} />
                </Field>
              )}
            />
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => append({ text: '', options: [] })}
        className="mt-2 rounded-md border border-slate-700 px-4 py-1.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
      >
        + Write my own question
      </button>
    </div>
  );
}

const defaultValues: Record<string, unknown> = {
  type: 'PROPS',
  name: '', managerName: '', contactEmail: '', isPublic: true,
  homeTeam: '', awayTeam: '', theme: 'default', lockDate: '',
  // The game picked on the setup step, and how long before its kickoff the
  // pool locks. `buildPropsPayload` sends the picked game's id and league (for
  // the AI grading helper) and neither of these objects.
  pickedGame: null, lockChoice: LOCK_DEFAULT,
  paymentInstructions: '',
  paymentHandles: { venmo: '', zelle: '', cashapp: '', paypal: '', googlePay: '' },
  branding: { logoUrl: '', primaryColor: '', secondaryColor: '' },
  // Empty array, not a pre-seeded blank question: a blank question fails the
  // schema's min(1)-text/min(2)-options validation, which would silently
  // block "Next" on the setup step before the commissioner touches anything.
  props: { cost: 0, maxCards: 1, payouts: [100], questions: [] },
  // Launch inputs (LaunchStep): player estimate + add-ons drive free vs trial.
  estimatedPlayers: 0,
  addons: { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false },
  _tosAccepted: false,
};

export function CreatePropsPool(props: { user: User; onComplete: (poolId: string) => void; onCancel: () => void }) {
  const { user, onComplete, onCancel } = props;
  // Start from the commissioner's own profile: they are already a signed-in
  // member, so their name, contact email and payout handles are known.
  //
  // Read ONCE, at mount. `useForm({ defaultValues })` in WizardShell does not
  // re-initialise when this object changes, and that is fine here rather than a
  // latent bug: App.tsx gates this whole route on `user &&`, so the wizard never
  // mounts with a null user and there is no late-arriving profile to wait for.
  // It is also the safe direction — the post-create write-back updates the user
  // doc, and a shell that DID re-initialise would wipe a half-filled form the
  // moment that landed. The useMemo is for referential stability, nothing more.
  const seededDefaults = useMemo(() => ({ ...defaultValues, ...prefillFromUser(user) }), [user]);
  const steps: WizardStepDef[] = useMemo(() => [
    { id: 'basics', title: 'Basics', fields: ['name'], Component: StepBasics },
    { id: 'setup', title: 'Props setup', fields: ['lockDate', 'props.maxCards', 'props.questions'], Component: StepPropsSetup },
    { id: 'fee', title: 'Fee & Payment', Component: () => <StepFeeAndPayment feeField="props.cost" feeLabel="Cost per card ($)" /> },
    { id: 'payouts', title: 'Payouts', fields: ['props.payouts'], Component: StepPropsPayouts },
    { id: 'branding', title: 'Branding', Component: StepBranding },
    {
      id: 'launch', title: 'Launch', ownsSubmit: true,
      Component: () => (
        <LaunchStep
          uid={user.id}
          user={user}
          poolType="PROPS"
          feeField="props.cost"
          createPool={createPropsPool}
          onCreated={onComplete}
        />
      ),
    },
  ], [user, onComplete]);

  // THE OFF SWITCH THAT NEEDS NO DEPLOY (`system/config.poolTypeFlags.PROPS`).
  // The callable is what refuses a closed type; without this gate a
  // commissioner fills in all six steps and is refused on the last one.
  return (
    <PoolTypeGate type="PROPS">
    <div className="min-h-screen bg-slate-950 px-4 py-10">
      <div className="mx-auto mb-6 max-w-2xl">
        <h1 className="text-2xl font-bold text-white">Create a Props pool</h1>
      </div>
      <WizardShell
        poolType="PROPS"
        steps={steps}
        schema={propsCreateInputSchema}
        defaultValues={seededDefaults}
        userId={user.id}
        submitLabel="Launch pool"
        onSubmit={async (values) => {
          // Fallback only — LaunchStep owns the create → launch flow (see Bracket).
          onComplete(await createPropsPool(values));
        }}
        onCancel={onCancel}
      />
    </div>
    </PoolTypeGate>
  );
}
