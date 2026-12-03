// @vitest-environment jsdom
//
// (Opt-in, same convention as helpPanel.test.tsx and headerNav.test.tsx — the
// repo default is the node environment and must stay that way.)
/**
 * "Choose Your Game" — which cards sit where (Kevin, 2026-12-02).
 *
 * The NFL season is past halfway, so Pick'em, Survivor and Margin moved to
 * "Offseason Pools" and Bracket + Playoff Challenge took their places at the
 * top. Bracket and Playoff stay locked for now; Squares is the one open card
 * in the top grid. Read from the rendered DOM, so the order is what paints.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ThemeProvider } from '../contexts/ThemeContext';
import { CreatePoolSelection } from '../components/CreatePoolSelection';

// CreatePoolSelection renders the real <Header>, which imports authService for
// the "resend verification" strip — that pulls in src/firebase.ts and a live
// getAuth(). Irrelevant to card order; same mock headerNav.test.tsx uses.
vi.mock('../services/authService', () => ({
  authService: { resendVerification: vi.fn().mockResolvedValue(undefined) },
}));

const EXPECTED = [
  'March Madness Bracket', 'Playoff Challenge', 'Gameday Squares',
  'Side Hustle (Props Only)',
  "Weekly Pick'em", 'Survivor Pool', 'Margin Pool',
];

const noop = () => {};

const renderSelection = () =>
  render(
    <MemoryRouter initialEntries={['/create']}>
      <ThemeProvider>
        <CreatePoolSelection
          onSelectSquares={noop}
          onSelectBracket={noop}
          onSelectPlayoff={noop}
          onSelectProps={noop}
          user={null}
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

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('CreatePoolSelection — card order and locks', () => {
  it('renders Bracket, Playoff, Squares, Props, then the three season-long pools', () => {
    const { container } = renderSelection();
    const found = Array.from(container.querySelectorAll('h3')).map((h) => (h.textContent ?? '').trim()).filter((x) => EXPECTED.includes(x));
    expect(found).toEqual(EXPECTED);
  });

  it('keeps every locked game out of any button', () => {
    const { container } = renderSelection();
    const locked = ['March Madness Bracket', 'Playoff Challenge', "Weekly Pick'em", 'Survivor Pool', 'Margin Pool'];
    const headings = Array.from(container.querySelectorAll('h3')).filter((h) => locked.includes((h.textContent ?? '').trim()));
    expect(headings.length).toBe(locked.length);
    headings.forEach((h) => {
      expect(h.closest('button')).toBeNull();
      expect(h.closest('.cursor-not-allowed')).not.toBeNull();
    });
  });
});
