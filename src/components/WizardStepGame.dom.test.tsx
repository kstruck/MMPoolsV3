// @vitest-environment jsdom
//
// WHY jsdom: the defect is in what the game finder ASKS ESPN for when the
// commissioner picks "Super Bowl" and clicks Search. ESPN has listed the Super
// Bowl as postseason week 5 (while the Pro Bowl held week 4) and as week 4
// (the 2026 season, measured 2026-12-31). A pure-function test cannot see
// which weeks are requested, or what is shown when one request fails.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { GameState } from '../types';
import { WizardStepGame } from './WizardStepGame';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

const game = (id: string, awayAbbr: string, homeAbbr: string, headline?: string) => ({
    id,
    date: FUTURE,
    name: `${awayAbbr} at ${homeAbbr}`,
    competitions: [{
        ...(headline ? { notes: [{ headline }] } : {}),
        competitors: [
            { homeAway: 'home', team: { id: `${id}h`, displayName: homeAbbr, logo: '', abbreviation: homeAbbr } },
            { homeAway: 'away', team: { id: `${id}a`, displayName: awayAbbr, logo: '', abbreviation: awayAbbr } },
        ],
    }],
});

const ok = (events: unknown[]) => ({ ok: true, json: async () => ({ events }) });
const failed = { ok: false, json: async () => ({}) };

/** Stubs `fetch` with one answer per ESPN week. Returns the weeks that were asked for, in order. */
function stubEspn(byWeek: Record<string, unknown>): string[] {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const week = new URL(url).searchParams.get('week') ?? '';
        asked.push(week);
        return byWeek[week] ?? ok([]);
    }));
    return asked;
}

/** Opens the finder, picks a week, clicks Search. */
function search(league: 'nfl' | 'college', weekLabel: string) {
    render(<WizardStepGame gameState={{ league } as unknown as GameState} updateConfig={() => {}} onNext={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /find game/i }));
    const weekSelect = screen.getAllByRole('combobox')[2] as HTMLSelectElement;
    const option = Array.from(weekSelect.options).find((o) => o.textContent === weekLabel);
    if (!option) throw new Error(`no week option "${weekLabel}"`);
    fireEvent.change(weekSelect, { target: { value: option.value } });
    fireEvent.click(screen.getByRole('button', { name: /search/i }));
}

describe('WizardStepGame — the Super Bowl search', () => {
    it('offers one Super Bowl choice for the NFL and no Pro Bowl', () => {
        render(<WizardStepGame gameState={{ league: 'nfl' } as unknown as GameState} updateConfig={() => {}} onNext={() => {}} />);
        fireEvent.click(screen.getByRole('button', { name: /find game/i }));
        const labels = Array.from((screen.getAllByRole('combobox')[2] as HTMLSelectElement).options).map((o) => o.textContent);
        expect(labels).toEqual(['Wild Card', 'Divisional', 'Conf. Champ', 'Super Bowl']);
    });

    it('asks ESPN for week 4 and week 5, and shows the Super Bowl but not the Pro Bowl', async () => {
        const asked = stubEspn({
            '4': ok([game('pb', 'NFC', 'AFC', 'Pro Bowl Games')]),
            '5': ok([game('sb', 'PHI', 'KC', 'Super Bowl')]),
        });
        search('nfl', 'Super Bowl');
        await waitFor(() => expect(screen.getByText('PHI')).toBeTruthy());
        expect([...asked].sort()).toEqual(['4', '5']);
        expect(screen.queryByText('AFC')).toBeNull();
    });

    it('keeps the week 4 game when the week 5 request fails', async () => {
        stubEspn({ '4': ok([game('sb', 'PHI', 'KC', 'Super Bowl LXI')]), '5': failed });
        search('nfl', 'Super Bowl');
        await waitFor(() => expect(screen.getByText('PHI')).toBeTruthy());
    });

    it('keeps the week 5 game when the week 4 request fails', async () => {
        stubEspn({ '4': failed, '5': ok([game('sb', 'PHI', 'KC', 'Super Bowl')]) });
        search('nfl', 'Super Bowl');
        await waitFor(() => expect(screen.getByText('PHI')).toBeTruthy());
    });

    it('shows no game when both requests fail', async () => {
        const asked = stubEspn({ '4': failed, '5': failed });
        search('nfl', 'Super Bowl');
        await waitFor(() => expect(asked).toHaveLength(2));
        await waitFor(() => expect(screen.getByText('No future games found.')).toBeTruthy());
    });

    it('an earlier NFL round asks for its own week only', async () => {
        const asked = stubEspn({ '3': ok([game('cc', 'BUF', 'BAL')]) });
        search('nfl', 'Conf. Champ');
        await waitFor(() => expect(screen.getByText('BUF')).toBeTruthy());
        expect(asked).toEqual(['3']);
    });

    it('college week 5 is still on offer and asks for week 5 only', async () => {
        const asked = stubEspn({ '5': ok([game('natty', 'OSU', 'UGA')]) });
        search('college', '5');
        await waitFor(() => expect(screen.getByText('OSU')).toBeTruthy());
        expect(asked).toEqual(['5']);
    });
});
