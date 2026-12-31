// @vitest-environment jsdom
//
// (Opt-in, same convention as helpPanel.test.tsx and headerNav.test.tsx — the
// repo default is the node environment and must stay that way.)
/**
 * "Choose Your Game" — which cards sit where (Kevin, 2026-12-02).
 *
 * The NFL season is past halfway, so Pick'em, Survivor and Margin moved to
 * "Offseason Pools" and Bracket + Playoff Challenge took their places at the
 * top. Bracket stays locked for now; Squares is the one open card in the top
 * grid. Read from the rendered DOM, so the order is what paints.
 *
 * The Playoff Challenge card is a real button since PLAN-PLAYOFF-CHALLENGE-READY
 * C2: disabled while `PLAYOFF_CREATION_OPEN` is false, except for a super admin.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ThemeProvider } from '../contexts/ThemeContext';
import { CreatePoolSelection } from '../components/CreatePoolSelection';
import { PLAYOFF_CREATION_OPEN } from '../config/season';

// CreatePoolSelection renders the real <Header>, which imports authService for
// the "resend verification" strip — that pulls in src/firebase.ts and a live
// getAuth(). Irrelevant to card order; same mock headerNav.test.tsx uses.
vi.mock('../services/authService', () => ({
  authService: { resendVerification: vi.fn().mockResolvedValue(undefined) },
}));

const playoffs = vi.hoisted(() => ({ started: false }));
vi.mock('../hooks/usePlayoffsStarted', () => ({ usePlayoffsStarted: () => playoffs.started }));

const EXPECTED = [
  'March Madness Bracket', 'Playoff Challenge', 'Gameday Squares',
  'Side Hustle (Props Only)',
  "Weekly Pick'em", 'Survivor Pool', 'Margin Pool',
];

const noop = () => {};

const renderSelection = (user: unknown = null) =>
  render(
    <MemoryRouter initialEntries={['/create']}>
      <ThemeProvider>
        <CreatePoolSelection
          onSelectSquares={noop}
          onSelectBracket={noop}
          onSelectPlayoff={noop}
          onSelectProps={noop}
          user={user as never}
          isManager={false}
          onOpenAuth={noop}
          onLogout={noop}
          onCreatePool={noop}
        />
      </ThemeProvider>
    </MemoryRouter>,
  );

beforeAll(() => {
  // jsdom ships no matchMedia; ThemeProvider reads it for the OS preference.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

beforeEach(() => { vi.clearAllMocks(); playoffs.started = false; });
afterEach(cleanup);

describe('CreatePoolSelection — card order and locks', () => {
  it('renders Bracket, Playoff, Squares, Props, then the three season-long pools', () => {
    const { container } = renderSelection();
    const found = Array.from(container.querySelectorAll('h3')).map((h) => (h.textContent ?? '').trim()).filter((x) => EXPECTED.includes(x));
    expect(found).toEqual(EXPECTED);
  });

  it('keeps every locked game out of any button', () => {
    const { container } = renderSelection();
    const locked = ['March Madness Bracket', "Weekly Pick'em", 'Survivor Pool', 'Margin Pool'];
    const headings = Array.from(container.querySelectorAll('h3')).filter((h) => locked.includes((h.textContent ?? '').trim()));
    expect(headings.length).toBe(locked.length);
    headings.forEach((h) => {
      expect(h.closest('button')).toBeNull();
      expect(h.closest('.cursor-not-allowed')).not.toBeNull();
    });
  });

  const playoffCard = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('h3')).find((h) => (h.textContent ?? '').trim() === 'Playoff Challenge')?.closest('button') ?? null;

  it('the Playoff Challenge card closes for a member at the first kickoff, not for a super admin', () => {
    playoffs.started = true;
    const card = playoffCard(renderSelection({ id: 'u1', name: 'Pat Doe', email: 'pat@example.com', role: 'MEMBER' }).container);
    expect(card?.disabled).toBe(true);
    expect(card?.textContent).toContain('Closed: the playoffs have started');
    cleanup();
    expect(playoffCard(renderSelection({ id: 'u2', name: 'Pat Doe', email: 'pat@example.com', role: 'SUPER_ADMIN' }).container)?.disabled).toBe(false);
  });

  // Follows the switch, so that flipping `PLAYOFF_CREATION_OPEN` is a one-line
  // change: closed = disabled and "Coming Soon"; open = the setup button.
  it('the Playoff Challenge card follows the creation switch', () => {
    const card = playoffCard(renderSelection().container);
    expect(card).not.toBeNull();
    expect(card?.disabled).toBe(!PLAYOFF_CREATION_OPEN);
    expect(card?.textContent).toContain(PLAYOFF_CREATION_OPEN ? 'Setup Playoff Challenge' : 'Coming Soon');
    expect(card?.textContent).not.toContain('December');
  });

  it('a super admin can start one while it is closed, to test it before it is sold', () => {
    const card = playoffCard(renderSelection({ id: 'sa', role: 'SUPER_ADMIN', name: 'Sam Admin', email: 'sa@example.com' }).container);
    expect(card?.disabled).toBe(false);
    expect(card?.textContent).toContain('Setup Playoff Challenge');
  });
});
