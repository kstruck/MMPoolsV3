// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { PlayoffPayoutCard } from './PlayoffPayoutCard';
import type { PlayoffPool } from '../../types';

const pool = (payouts: unknown) =>
  ({ id: 'p1', settings: { entryFee: 10, payouts } } as unknown as PlayoffPool);

describe('PlayoffPayoutCard', () => {
  afterEach(cleanup);

  it('shows the bonus payouts the commissioner set, with their amounts', () => {
    render(
      <PlayoffPayoutCard
        pool={pool({ places: [{ rank: 1, percentage: 80 }], bonuses: [{ name: 'Last place', percentage: 20 }, { name: 'Unused', percentage: 0 }] })}
        paidEntriesCount={10}
      />,
    );
    expect(screen.getByText('1st Place')).toBeTruthy();
    expect(screen.getByText('$80')).toBeTruthy();
    expect(screen.getByText('Last place')).toBeTruthy();
    expect(screen.getByText('$20')).toBeTruthy();
    expect(screen.queryByText('Unused')).toBeNull();
  });

  it('says "winner takes all" only when the pool sets no payout at all', () => {
    render(<PlayoffPayoutCard pool={pool({ places: [], bonuses: [{ name: 'Last place', percentage: 100 }] })} paidEntriesCount={3} />);
    expect(screen.getByText('Last place')).toBeTruthy();
    expect(screen.queryByText(/Winner Takes All/)).toBeNull();
    cleanup();
    render(<PlayoffPayoutCard pool={pool({ places: [], bonuses: [] })} paidEntriesCount={3} />);
    expect(screen.getByText(/Winner Takes All/)).toBeTruthy();
  });

  it('renders with no bonuses stored', () => {
    render(<PlayoffPayoutCard pool={pool({ places: [{ rank: 1, percentage: 100 }] })} paidEntriesCount={2} />);
    expect(screen.getByText('1st Place')).toBeTruthy();
  });
});
