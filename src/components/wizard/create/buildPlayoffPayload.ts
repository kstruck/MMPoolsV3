import { writePaymentHandles, CLEAR } from '@shared/paymentHandles';
import { MAX_ENTRIES_PER_USER_CAP } from '@shared/multiEntry';
import { readLaunchFields } from './launchFields';

// Maps validated wizard form values to the NFL_PLAYOFFS pool payload for
// dbService.createPool (which routes to the createPool callable). The callable
// re-validates and stamps server-only fields (billing/status/ownerId/id), so we
// never send those. JSON round-trip drops undefined for Firestore/transport.
function dropUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

// The Yes/No toggle is a wizard-only key. Off means exactly ONE entry per
// player, whatever a now-hidden number field still holds; on means at least 2.
// The same fold as `buildNFLPayload`. Without it the pool stored no limit and
// the server used its own default of 50.
function maxEntriesFrom(v: Record<string, unknown>): number {
  if (!v.multiEntry) return 1;
  const n = Number((v.settings as { maxEntriesPerUser?: unknown } | undefined)?.maxEntriesPerUser);
  return Number.isFinite(n) && n >= 2 ? Math.min(Math.floor(n), MAX_ENTRIES_PER_USER_CAP) : 2;
}

export function buildPlayoffPayload(values: Record<string, unknown>): Record<string, unknown> {
  const v = values as Record<string, any>;

  // Nested handles are canonical; dual-write the legacy top-level fields the
  // playoff pool doc + dashboards read.
  const hp = writePaymentHandles(v.paymentHandles);
  const legacyHandles: Record<string, string> = {};
  (['venmo', 'zelle', 'cashapp', 'paypal'] as const).forEach((k) => {
    const val = hp[k];
    if (val && val !== CLEAR) legacyHandles[k] = val as string;
  });

  return dropUndefined({
    ...readLaunchFields(values),
    type: 'NFL_PLAYOFFS',
    league: 'NFL',
    name: v.name,
    season: v.season != null && v.season !== '' ? String(v.season) : undefined,
    urlSlug: v.slug || undefined,
    managerName: v.managerName || undefined,
    contactEmail: v.contactEmail || undefined,
    ...legacyHandles,
    paymentHandles: hp.paymentHandles,
    paymentInstructions: v.paymentInstructions || undefined,
    branding: v.branding,
    isPublic: v.isPublic ?? true,
    settings: {
      entryFee: Number(v.settings?.entryFee ?? 0),
      maxEntriesTotal: v.settings?.maxEntriesTotal,
      maxEntriesPerUser: maxEntriesFrom(values),
      paymentInstructions: v.paymentInstructions || undefined,
      isListedPublic: v.isPublic ?? true,
      payouts: v.settings?.payouts,
      scoring: v.settings?.scoring,
    },
    // No `teams` and no `results`: the server stamps this season's saved
    // playoff field (or none until it is saved) and starts results empty.
    // lockDate may arrive as a datetime-local string or a millis number.
    lockDate: toMillis(v.lockDate),
  });
}

function toMillis(input: unknown): number | undefined {
  if (input == null || input === '') return undefined;
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined;
  const ms = new Date(input as string).getTime();
  return Number.isFinite(ms) ? ms : undefined;
}
