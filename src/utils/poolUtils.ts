import type { GameState } from '../types';

/**
 * Returns the appropriate pool type display name based on the game context.
 * 
 * NFL:
 *   - Regular Season (seasonType 2) → "Game Day Squares"
 *   - Playoffs Wild Card/Divisional (seasonType 3, week 1-2) → "Playoff Game Day Squares"
 *   - Conference Championship (seasonType 3, week 3) → "Conference Championship Squares"
 *   - Super Bowl (seasonType 3, week 4 or 5) → "Super Bowl Squares"
 *
 * The Super Bowl has TWO week numbers on purpose. ESPN gave it week 5 while
 * the Pro Bowl held week 4 (the 2025 season). For the 2026 season ESPN lists
 * Super Bowl LXI as week 4 and week 5 is empty (measured 2026-12-31). The Pro
 * Bowl is not a game a squares pool can be on, so week 4 never means it here.
 *
 * College:
 *   - Regular Season → "Game Day Squares"
 *   - Playoffs (not championship) → "NCAA Playoff Squares"
 *   - National Championship → "NCAA Championship Squares"
 */
/** The ESPN postseason week numbers the Super Bowl has had. See the note above. */
export const NFL_SUPER_BOWL_ESPN_WEEKS: readonly number[] = [4, 5];

/** The parts of an ESPN scoreboard event that can name the Pro Bowl. */
interface NamedEspnEvent {
    id: string;
    name?: string;
    shortName?: string;
    competitions?: { notes?: { headline?: string }[] }[];
}

/**
 * The events of a Super Bowl search (weeks 4 and 5 together): each event once,
 * and never the Pro Bowl. In a season where ESPN lists the Pro Bowl as week 4,
 * the search finds it beside the Super Bowl, so it is removed by name.
 */
export function superBowlEvents<T extends NamedEspnEvent>(events: readonly T[]): T[] {
    const seen = new Set<string>();
    return events.filter((e) => {
        if (seen.has(e.id)) return false;
        seen.add(e.id);
        return !isProBowlEvent(e);
    });
}

/**
 * True for an ESPN scoreboard event that is the Pro Bowl, by its name or its
 * note. Both game pickers leave it out: it is not a game a squares pool can be
 * on, and its week number would label the pool as the Super Bowl.
 * Reads raw feed data, so every part may be missing or the wrong type.
 */
export function isProBowlEvent(event: unknown): boolean {
    const text = (v: unknown): string => (typeof v === 'string' ? v : '');
    const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
    const e = (event && typeof event === 'object' ? event : {}) as Record<string, unknown>;
    const headlines = list(e.competitions).flatMap((c) =>
        list((c as { notes?: unknown } | null)?.notes).map((n) => text((n as { headline?: unknown } | null)?.headline)),
    );
    return /pro bowl/i.test([text(e.name), text(e.shortName), ...headlines].join(' '));
}

export function getPoolTypeName(pool: GameState): string {
    const league = pool.league || 'nfl';
    const seasonType = pool.seasonType || '2'; // Default to regular season
    const week = pool.week || 1;

    // Regular season or preseason → Game Day Squares
    if (seasonType === '1' || seasonType === '2') {
        return 'Game Day Squares';
    }

    // Postseason (seasonType === '3')
    if (league === 'nfl') {
        switch (week) {
            case 1: // Wild Card
            case 2: // Divisional
                return 'Playoff Game Day Squares';
            case 3: // Conference Championship
                return 'Conference Championship Squares';
            case 4: // Super Bowl, as ESPN numbers it for the 2026 season
            case 5: // Super Bowl, as ESPN numbered it while the Pro Bowl held week 4
                return 'Super Bowl Squares';
            default:
                return 'Playoff Game Day Squares';
        }
    }

    // College (NCAA)
    if (league === 'college' || league === 'ncaa') {
        // Week 1-4 are bowl games / CFP semifinals, Week 5+ is National Championship
        // This is a simplification - CFP structure varies year to year
        if (week >= 4) {
            return 'NCAA Championship Squares';
        }
        return 'NCAA Playoff Squares';
    }

    // Fallback
    return 'Game Day Squares';
}
