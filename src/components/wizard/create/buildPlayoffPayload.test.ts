import { describe, it, expect } from 'vitest';
import { buildPlayoffPayload } from './buildPlayoffPayload';
import { playoffCreateInputSchema } from '@shared/schemas';

const base: Record<string, unknown> = {
  type: 'NFL_PLAYOFFS',
  name: 'Test Pool',
  season: '2025',
  isPublic: true,
  managerName: '',
  contactEmail: '',
  paymentHandles: { venmo: '@me', zelle: '', cashapp: '', paypal: '', googlePay: 'g' },
  paymentInstructions: '',
  branding: { logoUrl: '', primaryColor: '', secondaryColor: '' },
  reminders: { auto24h: true, auto1h: true, autoLock: true, announceWinner: true },
  lockDate: '2026-01-10T18:00',
  settings: {
    entryFee: 25,
    payouts: { places: [{ rank: 1, percentage: 100 }], bonuses: [] },
    scoring: { roundMultipliers: { WILD_CARD: 1, DIVISIONAL: 2, CONF_CHAMP: 3, SUPER_BOWL: 4 } },
  },
};

describe('buildPlayoffPayload', () => {
  it('produces a well-formed NFL_PLAYOFFS payload', () => {
    const p = buildPlayoffPayload(base) as Record<string, any>;
    expect(p.type).toBe('NFL_PLAYOFFS');
    expect(p.league).toBe('NFL');
    expect(p.name).toBe('Test Pool');
    expect(p.settings.entryFee).toBe(25);
    expect(p.settings.scoring.roundMultipliers.SUPER_BOWL).toBe(4);
    // The server stamps the season's teams and empty results. The wizard used
    // to send a fixed 2023-24 team list here.
    expect('teams' in p).toBe(false);
    expect('results' in p).toBe(false);
  });

  it('dual-writes legacy handles and drops the empty ones', () => {
    const p = buildPlayoffPayload(base) as Record<string, any>;
    expect(p.venmo).toBe('@me');
    expect(p.paymentHandles.venmo).toBe('@me');
    expect(p.paymentHandles.googlePay).toBe('g');
    expect('zelle' in p).toBe(false);
    expect('zelle' in p.paymentHandles).toBe(false);
  });

  it('converts a datetime-local lockDate to millis', () => {
    const p = buildPlayoffPayload(base) as Record<string, any>;
    expect(typeof p.lockDate).toBe('number');
    expect(p.lockDate).toBe(new Date('2026-01-10T18:00').getTime());
  });

  it('output passes the server-side create schema gate', () => {
    const p = buildPlayoffPayload(base);
    const result = playoffCreateInputSchema.safeParse(p);
    expect(result.success).toBe(true);
  });

  it('carries top-level launch fields (estimatedPlayers + addons) the server reads for free/trial', () => {
    const p = buildPlayoffPayload({
      ...base,
      estimatedPlayers: 30,
      addons: { aiCommissioner: true, smsNotifications: false, whatIfSimulator: false, customBranding: false },
    }) as Record<string, any>;
    expect(p.estimatedPlayers).toBe(30);
    expect(p.addons.aiCommissioner).toBe(true);
    expect(playoffCreateInputSchema.safeParse(p).success).toBe(true);
  });

  it('omits estimatedPlayers when blank/0 and defaults all addons to false', () => {
    const p = buildPlayoffPayload(base) as Record<string, any>;
    expect('estimatedPlayers' in p).toBe(false);
    expect(p.addons).toEqual({ aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false });
  });

  // The pool used to store no limit, and the server then allowed 50 entries
  // for each player. The toggle is folded the same way as in `buildNFLPayload`.
  it('stores ONE entry per player when the multi-entry toggle is off, whatever the hidden field holds', () => {
    const settings = { ...(base.settings as object), maxEntriesPerUser: 7 };
    const off = buildPlayoffPayload({ ...base, settings }) as Record<string, any>;
    expect(off.settings.maxEntriesPerUser).toBe(1);
    expect('multiEntry' in off).toBe(false);
    expect(playoffCreateInputSchema.safeParse(off).success).toBe(true);
  });

  it('stores the typed limit when the toggle is on, and at least 2', () => {
    const settings = { ...(base.settings as object), maxEntriesPerUser: 5 };
    expect((buildPlayoffPayload({ ...base, multiEntry: true, settings }) as Record<string, any>).settings.maxEntriesPerUser).toBe(5);
    const low = { ...(base.settings as object), maxEntriesPerUser: 1 };
    expect((buildPlayoffPayload({ ...base, multiEntry: true, settings: low }) as Record<string, any>).settings.maxEntriesPerUser).toBe(2);
    expect((buildPlayoffPayload({ ...base, multiEntry: true }) as Record<string, any>).settings.maxEntriesPerUser).toBe(2);
  });

  it('never stores more than the shared cap of 10, and the schema refuses more', () => {
    const settings = { ...(base.settings as object), maxEntriesPerUser: 100 };
    const built = buildPlayoffPayload({ ...base, multiEntry: true, settings }) as Record<string, any>;
    expect(built.settings.maxEntriesPerUser).toBe(10);
    // A direct call that skips the wizard is refused by the schema the server runs.
    const direct = { ...built, settings: { ...built.settings, maxEntriesPerUser: 100 } };
    expect(playoffCreateInputSchema.safeParse(direct).success).toBe(false);
    expect(playoffCreateInputSchema.safeParse({ ...built, settings: { ...built.settings, maxEntriesPerUser: 0 } }).success).toBe(false);
  });

  it('sends no reminder switches: the server reads none for a playoff pool', () => {
    expect('reminders' in (buildPlayoffPayload(base) as Record<string, any>)).toBe(false);
  });
});
