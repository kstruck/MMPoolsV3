import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PLAYOFF_CREATION_OPEN, POOLS_OPEN } from '../src/config/season';
import { canAccessPlayoffCreation, canAccessPoolCreation } from '../src/utils/auth';
import type { User } from '../src/types';

/**
 * THE PLAYOFF CHALLENGE CREATION GATE (PLAN-PLAYOFF-CHALLENGE-READY C2).
 *
 * Before this switch the pool picker showed a dead card reading "Opens
 * December 2026" while `/create/playoff` was open to anyone who typed the
 * address. The card and the route now read one function.
 *
 * The expectations follow the constant, so this file stays true on the day
 * `PLAYOFF_CREATION_OPEN` is flipped; what it pins is that there is ONE gate
 * and that every entry point asks it.
 */

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

const member = { id: 'u1', role: 'MEMBER' } as unknown as User;
const superAdmin = { id: 'u2', role: 'SUPER_ADMIN' } as unknown as User;

describe('the playoff creation gate', () => {
  it('follows its own switch for everyone but a super admin', () => {
    expect(canAccessPlayoffCreation(member)).toBe(PLAYOFF_CREATION_OPEN && canAccessPoolCreation(member));
    expect(canAccessPlayoffCreation(null)).toBe(PLAYOFF_CREATION_OPEN && POOLS_OPEN);
  });

  it('lets a super admin through while closed, so the pool can be tested before it is sold', () => {
    expect(canAccessPlayoffCreation(superAdmin)).toBe(true);
  });

  it('is a switch of its own, declared in config/season.ts', () => {
    expect(read('src/config/season.ts')).toMatch(/export const PLAYOFF_CREATION_OPEN = (true|false);/);
    expect(read('src/utils/auth.ts')).toContain(
      'return (PLAYOFF_CREATION_OPEN && canAccessPoolCreation(user)) || isSuperAdmin(user);',
    );
  });
});

describe('every playoff creation entry point consults the playoff gate', () => {
  it('the /create/playoff route asks the playoff gate, not the master one', () => {
    const app = read('src/App.tsx');
    const from = app.indexOf('<Route path="/create/playoff"');
    expect(from).toBeGreaterThan(-1);
    const route = app.slice(from, from + 400);
    expect(route).toContain('user && canAccessPlayoffCreation(user) ? (');
    expect(route).not.toContain('canAccessPoolCreation(user)');
  });

  it('the pool-type picker drives the playoff card from the playoff gate', () => {
    const sel = read('src/components/CreatePoolSelection.tsx');
    expect(sel).toContain('const canCreatePlayoff = canAccessPlayoffCreation(user) && !playoffsStarted;');
    expect(sel).toContain('onClick={canCreatePlayoff ? onSelectPlayoff : undefined}');
    expect(sel).toContain('disabled={!canCreatePlayoff}');
    expect(sel).toContain("{canCreatePlayoff ? <>Setup Playoff Challenge <ArrowRight size={14} /></> : playoffsStarted ? 'Closed: the playoffs have started' : 'Coming Soon'}");
  });

  it('every way in closes for members at the first kickoff, and the route does not', () => {
    const gate = 'const playoffsStarted = usePlayoffsStarted() && !isSuperAdmin(user);';
    expect(read('src/components/CreatePoolSelection.tsx')).toContain(gate);
    const landing = read('src/components/NFLPlayoffsLanding.tsx');
    expect(landing).toContain(gate);
    expect(landing).toContain('canCreate={canAccessPlayoffCreation(user) && !playoffsStarted}');
    expect(read('src/components/LandingPage.tsx')).toContain('NFL_PLAYOFFS !== false && !playoffsStarted;');
    // A re-render of the route must not close the wizard on a payment retry.
    expect(read('src/App.tsx')).not.toContain('usePlayoffsStarted');
  });

  it('the wizard stops at the no-deploy switch before its first step', () => {
    const wizard = read('src/components/wizard/create/CreatePlayoffPool.tsx');
    expect(wizard).toContain("<PoolTypeGate type={hasPool ? undefined : 'NFL_PLAYOFFS'}>");
    expect(wizard).toContain('</PoolTypeGate>');
  });

  it('the card no longer carries a fixed opening date or a feature the pool does not have', () => {
    const sel = read('src/components/CreatePoolSelection.tsx');
    expect(sel).not.toContain('Opens December');
    expect(sel.toLowerCase()).not.toContain('underdog seed');
  });
});
