import { useMemo, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import type { User } from '../../../types';
import { dbService } from '../../../services/dbService';
import {
  WizardShell, StepBasics, StepFeeAndPayment, StepBrandingThemed, LaunchStep,
} from '../index';
import { StepPayouts } from '../steps/StepPayouts';
import { ReadOnlyField, NumberField, Field } from '../fields';
import { CURRENT_SEASON } from './currentSeason';
import type { WizardStepDef } from '../types';
import { prefillFromUser } from './profilePrefill';
import { buildPlayoffPayload } from './buildPlayoffPayload';
import { MultiEntryFields } from './MultiEntryFields';
import { defaultPlayoffLock, playoffWizardSchema, toLocalInputValue } from './playoffLock';
import { FIRST_PLAYOFF_KICKOFF_MS, playoffDayLabel, playoffTimeLabel } from '../../../config/playoffSchedule';
import { now as serverNow } from '../../../utils/serverClock';

// Creates the NFL_PLAYOFFS pool and RESOLVES its poolId (no navigation) for LaunchStep.
async function createPlayoffPool(values: Record<string, unknown>): Promise<string> {
  return dbService.createPool(buildPlayoffPayload(values));
}

// Playoff-specific slot: season, lock date, and round scoring.
export function StepPlayoffDetails() {
  const { register, formState: { errors } } = useFormContext();
  // The server refuses a lock time in the past. Read the clock once, at mount.
  // Ten minutes ahead, on a whole minute. The picker gives whole minutes, and
  // the server refuses a time that is not in the future when the request
  // arrives: "now" as the minimum offered a minute that had already begun
  // (codex, PR 2 r3). A form left open past this is still caught by the
  // server, and its message is shown.
  // In the last ten minutes before the first kickoff that is past the latest
  // legal time, so the kickoff itself is the minimum there.
  const [earliest] = useState(() => {
    const now = serverNow();
    const soon = Math.ceil((now + 10 * 60_000) / 60_000) * 60_000;
    return toLocalInputValue(new Date(now < FIRST_PLAYOFF_KICKOFF_MS ? Math.min(soon, FIRST_PLAYOFF_KICKOFF_MS) : soon));
  });
  // No `max`: `playoffWizardSchema` refuses a time after the first kickoff and
  // says why. A `max` read at mount goes stale on a form left open past it.
  const inputCls = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-[color:var(--text)] outline-none focus:ring-2 focus:ring-indigo-500';
  return (
    <div>
      <h3 className="mb-1 text-lg font-bold text-[color:var(--text)]">Playoff details</h3>
      <p className="mb-5 text-sm text-muted">Season, lock time, and how each round scores.</p>
      <ReadOnlyField label="Season" value={CURRENT_SEASON} helpId="wizard.season" />
      <Field label="Lock date &amp; time" htmlFor="lockDate" helpId="lockDate" error={errors.lockDate?.message as string | undefined}>
        <input id="lockDate" type="datetime-local" min={earliest} className={inputCls} {...register('lockDate')} />
      </Field>
      {/* What the lock time really does. This wizard used to end with a
          Reminders step of four switches, and the server read none of them. */}
      <p className="-mt-2 mb-4 text-xs text-muted">
        Required, and in your own time zone. Until the first Wild Card kickoff, {playoffDayLabel(FIRST_PLAYOFF_KICKOFF_MS)} at {playoffTimeLabel(FIRST_PLAYOFF_KICKOFF_MS)}, it starts at that time, and you can set it earlier, not later. The pool locks itself at this time, and picks also close when the first playoff game has a result. A player whose entry is still unpaid gets one email in the 2 hours before the lock.
      </p>
      <MultiEntryFields />
      <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Round multipliers</p>
      <div className="grid grid-cols-2 gap-x-4">
        {/* ONE topic for all four (T12). Four boxes are one decision — how
            steeply a round outweighs the one before it — and four tooltips
            would be four copies of the same sentence (voice rule 10). None of
            the four paths is the topic's id, so each names it explicitly. */}
        <NumberField name="settings.scoring.roundMultipliers.WILD_CARD" helpId="playoff.roundMultipliers" label="Wild Card" min={1} />
        <NumberField name="settings.scoring.roundMultipliers.DIVISIONAL" helpId="playoff.roundMultipliers" label="Divisional" min={1} />
        <NumberField name="settings.scoring.roundMultipliers.CONF_CHAMP" helpId="playoff.roundMultipliers" label="Conf. Championship" min={1} />
        <NumberField name="settings.scoring.roundMultipliers.SUPER_BOWL" helpId="playoff.roundMultipliers" label="Super Bowl" min={1} />
      </div>
    </div>
  );
}

const defaultValues: Record<string, unknown> = {
  type: 'NFL_PLAYOFFS',
  name: '', managerName: '', contactEmail: '', isPublic: true,
  season: CURRENT_SEASON, slug: '', lockDate: '',
  // Wizard-only toggle; `buildPlayoffPayload` folds it into settings.maxEntriesPerUser.
  multiEntry: false,
  paymentInstructions: '',
  paymentHandles: { venmo: '', zelle: '', cashapp: '', paypal: '', googlePay: '' },
  branding: { logoUrl: '', primaryColor: '', secondaryColor: '' },
  // Launch inputs (LaunchStep): player estimate + add-ons drive free vs trial.
  estimatedPlayers: 0,
  addons: { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false },
  settings: {
    entryFee: 0,
    maxEntriesPerUser: 1,
    isListedPublic: true,
    payouts: { places: [{ rank: 1, percentage: 100 }], bonuses: [] },
    scoring: { roundMultipliers: { WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 } },
  },
  _tosAccepted: false,
};

export function CreatePlayoffPool(props: { user: User; onComplete: (poolId: string) => void; onCancel: () => void }) {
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
  const [firstLock] = useState(() => defaultPlayoffLock(serverNow()));
  const seededDefaults = useMemo(() => ({ ...defaultValues, lockDate: firstLock, ...prefillFromUser(user) }), [user, firstLock]);
  // One launch: its schema, and a create that tells the schema the pool exists.
  const [launch] = useState(() => {
    let created = false;
    return {
      schema: playoffWizardSchema(() => created),
      createPool: async (values: Record<string, unknown>) => {
        const poolId = await createPlayoffPool(values);
        created = true;
        return poolId;
      },
    };
  });
  const steps: WizardStepDef[] = useMemo(() => [
    { id: 'basics', title: 'Basics', fields: ['name'], Component: StepBasics },
    { id: 'details', title: 'Playoff details', fields: ['lockDate', 'settings.scoring.roundMultipliers'], Component: StepPlayoffDetails },
    { id: 'fee', title: 'Fee & Payment', Component: () => <StepFeeAndPayment feeField="settings.entryFee" /> },
    { id: 'payouts', title: 'Payouts', Component: () => <StepPayouts payoutsField="settings.payouts" /> },
    { id: 'branding', title: 'Branding', Component: StepBrandingThemed },
    {
      id: 'launch', title: 'Launch', ownsSubmit: true,
      Component: () => (
        <LaunchStep
          uid={user.id}
          user={user}
          poolType="NFL_PLAYOFFS"
          feeField="settings.entryFee"
          createPool={launch.createPool}
          onCreated={onComplete}
        />
      ),
    },
  ], [user, onComplete, launch]);

  return (
    <div className="min-h-screen bg-page px-4 py-10">
      <div className="mx-auto mb-6 max-w-2xl">
        <h1 className="text-2xl font-bold text-[color:var(--text)]">Create a Playoff Challenge pool</h1>
      </div>
      <WizardShell
        poolType="NFL_PLAYOFFS"
        steps={steps}
        schema={launch.schema}
        defaultValues={seededDefaults}
        userId={user.id}
        submitLabel="Launch pool"
        onSubmit={async (values) => {
          // Fallback only — LaunchStep owns the create → launch flow (see Bracket).
          onComplete(await createPlayoffPool(values));
        }}
        onCancel={onCancel}
      />
    </div>
  );
}
