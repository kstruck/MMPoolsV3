import { describe, it, expect } from 'vitest';
import { buildPropsPayload } from './buildPropsPayload';
import { propsCreateInputSchema } from '@shared/schemas';

const base: Record<string, unknown> = {
  type: 'PROPS', name: 'SB Props', isPublic: true,
  homeTeam: 'Chiefs', awayTeam: 'Eagles', theme: 'default',
  lockDate: '2027-02-14T18:30',
  managerName: '', contactEmail: '',
  paymentHandles: { venmo: '@me', zelle: '', cashapp: '', paypal: '', googlePay: '' },
  paymentInstructions: '',
  branding: { logoUrl: '', primaryColor: '', secondaryColor: '' },
  props: {
    cost: 5, maxCards: 3,
    questions: [
      { text: 'Coin toss?', options: ['Heads', 'Tails'] },
      { text: '', options: ['', ''] }, // empty -> dropped
    ],
  },
};

describe('buildPropsPayload', () => {
  it('sends the payout places, and the schema refuses places that do not add up to 100', () => {
    const good = buildPropsPayload({ ...base, props: { ...(base.props as object), payouts: [60, 40, 0] } }) as Record<string, any>;
    expect(good.props.payouts).toEqual([60, 40]);
    // codex r4: the position is the place. A 0% place in the middle stays.
    const second = buildPropsPayload({ ...base, props: { ...(base.props as object), payouts: [0, 100, 0] } }) as Record<string, any>;
    expect(second.props.payouts).toEqual([0, 100]);
    expect(propsCreateInputSchema.safeParse(second).success).toBe(true);
    expect(propsCreateInputSchema.safeParse(good).success).toBe(true);

    const bad = buildPropsPayload({ ...base, props: { ...(base.props as object), payouts: [50, 30] } }) as Record<string, any>;
    const result = propsCreateInputSchema.safeParse(bad);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toMatch(/must add up to 100%/);
  });

  it('a payload with no payout places still passes (winner takes all)', () => {
    const p = buildPropsPayload(base) as Record<string, any>;
    expect(p.props.payouts).toBeUndefined();
    expect(propsCreateInputSchema.safeParse(p).success).toBe(true);
  });

  it('produces a PROPS payload passing the schema gate', () => {
    const p = buildPropsPayload(base) as Record<string, any>;
    expect(p.type).toBe('PROPS');
    expect(p.props.cost).toBe(5);
    expect(p.props.maxCards).toBe(3);
    expect(propsCreateInputSchema.safeParse(p).success).toBe(true);
  });

  it('drops empty questions and trims option lists', () => {
    const p = buildPropsPayload(base) as Record<string, any>;
    expect(p.props.questions.length).toBe(1);
    expect(p.props.questions[0].text).toBe('Coin toss?');
    expect(p.props.questions[0].options).toEqual(['Heads', 'Tails']);
  });

  // PLAN-SIDE-HUSTLE-READY item 1: a card stores its answers BY question id.
  // This builder sent none, so every answer landed under one key.
  it('gives every question its own id and points, and keeps an id it was given', () => {
    const p = buildPropsPayload({
      ...base,
      props: {
        cost: 5, maxCards: 1,
        questions: [
          { text: 'A?', options: ['1', '2'] },
          { text: 'B?', options: ['1', '2', '3'], points: 3 },
          { id: 'mine', text: 'C?', options: ['1', '2'] },
        ],
      },
    }) as Record<string, any>;
    const [a, b, c] = p.props.questions;
    expect(a.id).toMatch(/^q_[a-f0-9]{12}$/);
    expect(b.id).toMatch(/^q_[a-f0-9]{12}$/);
    expect(a.id).not.toBe(b.id);
    expect(c.id).toBe('mine');
    expect([a.points, b.points, c.points]).toEqual([1, 3, 1]);
    expect(propsCreateInputSchema.safeParse(p).success).toBe(true);
  });

  it('sends the lock time as milliseconds; with none the schema refuses the payload', () => {
    const p = buildPropsPayload(base) as Record<string, any>;
    expect(p.lockDate).toBe(new Date('2027-02-14T18:30').getTime());
    const none = buildPropsPayload({ ...base, lockDate: '' }) as Record<string, any>;
    expect('lockDate' in none).toBe(false);
    expect(propsCreateInputSchema.safeParse(none).success).toBe(false);
  });

  it('dual-writes legacy handles', () => {
    const p = buildPropsPayload(base) as Record<string, any>;
    expect(p.venmo).toBe('@me');
    expect(p.paymentHandles.venmo).toBe('@me');
  });

  it('carries top-level launch fields (estimatedPlayers + addons) the server reads for free/trial', () => {
    const p = buildPropsPayload({
      ...base,
      estimatedPlayers: 12,
      addons: { aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: true },
    }) as Record<string, any>;
    expect(p.estimatedPlayers).toBe(12);
    expect(p.addons.customBranding).toBe(true);
    expect(propsCreateInputSchema.safeParse(p).success).toBe(true);
  });

  it('omits estimatedPlayers when blank/0 and defaults all addons to false', () => {
    const p = buildPropsPayload(base) as Record<string, any>;
    expect('estimatedPlayers' in p).toBe(false);
    expect(p.addons).toEqual({ aiCommissioner: false, smsNotifications: false, whatIfSimulator: false, customBranding: false });
  });
  // The setup step keeps the picked game and the lock choice in the form
  // (Kevin, 2026-12-04). Neither is the pool's: the teams and the lock time are.
  it('sends the teams and the lock time of a picked game, and not the picker state', () => {
    const out = buildPropsPayload({
      name: 'P', props: { cost: 0, maxCards: 1, payouts: [100], questions: [] },
      homeTeam: 'Detroit Lions', awayTeam: 'Green Bay Packers', lockDate: '2026-12-06T12:55',
      pickedGame: { id: '401', kickoff: 1 }, lockChoice: '5',
    }) as Record<string, unknown>;
    expect(out.homeTeam).toBe('Detroit Lions');
    expect(out.awayTeam).toBe('Green Bay Packers');
    expect(out.lockDate).toBe(new Date('2026-12-06T12:55').getTime());
    expect('pickedGame' in out).toBe(false);
    expect('lockChoice' in out).toBe(false);
    // The picked game's id and league ARE sent (PLAN-PROPS-AI-GRADE-ASSIST):
    // the AI grading helper reads that game's box score.
    expect(out.gameId).toBe('401');
    expect(out.league).toBe('nfl');
  });
  it('sends college for a picked college game, and no game for a typed matchup', () => {
    const base2 = { name: 'P', props: { cost: 0, maxCards: 1, payouts: [100], questions: [] }, lockDate: '2026-12-06T12:55' };
    const college = buildPropsPayload({ ...base2, pickedGame: { id: '402', kickoff: 1, league: 'college' } }) as Record<string, unknown>;
    expect(college.gameId).toBe('402');
    expect(college.league).toBe('college');
    const typed = buildPropsPayload({ ...base2, homeTeam: 'A', awayTeam: 'B', pickedGame: null }) as Record<string, unknown>;
    expect(typed.gameId).toBeUndefined();
    expect(typed.league).toBeUndefined();
  });
});
