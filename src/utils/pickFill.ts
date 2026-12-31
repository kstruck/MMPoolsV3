import type { NFLGame } from '../types';

/**
 * PICK FILL — a link that pre-fills the Pick'em sheet.
 *
 * `/pool/<id>?tab=picks&week=15&fill=401873124.SF.16_401873125.PHI.15`
 *
 * Built for Kevin's Android Home screen widget, which cannot hold a sign-in and
 * so cannot call `submitNFLPicks`. The widget collects the taps, the link carries
 * them here, and the signed-in member reviews and submits.
 *
 * 🛑 A FILL NEVER SUBMITS. Anybody can write such a link, so it gets exactly the
 * authority of taps on the sheet: it lands in the unsaved draft, and only the
 * member's own press of the save button reaches the server. The server validates
 * that submission as it does any other.
 *
 * One item is `<ESPN game number>.<team>[.<confidence weight>]`; items are joined
 * by `_`. The separators and the alphabet need no URL escaping.
 */
export interface PickFillItem {
  /** `nfl_games` document id, e.g. "espn_401873124". */
  gameId: string;
  team: string;
  weight?: number;
}

/** A week has at most 16 games; anything longer is not one of our links. */
const MAX_ITEMS = 16;
const ITEM = /^(\d{6,12})\.([A-Z]{2,4})(?:\.(\d{1,2}))?$/;

/** The items of a `fill` parameter, or `[]` when ANY part is malformed. */
export function parsePickFill(raw: string | null | undefined): PickFillItem[] {
  if (!raw) return [];
  const parts = raw.split('_');
  if (parts.length > MAX_ITEMS) return [];
  const items: PickFillItem[] = [];
  for (const part of parts) {
    const m = ITEM.exec(part);
    if (!m) return [];
    items.push({ gameId: `espn_${m[1]}`, team: m[2], ...(m[3] ? { weight: Number(m[3]) } : {}) });
  }
  return items;
}

export interface PickFillResult {
  picks: Record<string, string>;
  confidence: Record<string, number>;
  /** Games whose pick came from the link. */
  filled: number;
  /** Items left out: locked, not on this week's slate, or not a team in the game. */
  skipped: number;
}

/**
 * Lay the link's items over the sheet's current picks and weights.
 *
 * A filled pick replaces the one on the sheet: the member tapped it later. A
 * weight is taken only when an open game may still hold it (`availableWeights`)
 * and the link has not used it already; an open game of this week that held the
 * same weight gives it up, because a duplicate blocks the save. Locked games and
 * other weeks are never touched.
 */
export function applyPickFill(
  games: NFLGame[],
  items: PickFillItem[],
  current: { picks: Record<string, string>; confidence: Record<string, number> },
  eligible: (game: NFLGame) => boolean,
  availableWeights: readonly number[],
): PickFillResult {
  const picks = { ...current.picks };
  const confidence = { ...current.confidence };
  const open = new Map(games.filter(eligible).map(g => [g.id, g]));
  const filledIds = new Set<string>();
  const weightOwner = new Map<number, string>();

  for (const { gameId, team, weight } of items) {
    const game = open.get(gameId);
    if (!game || filledIds.has(gameId)) continue;
    if (team !== game.homeTeam?.abbreviation && team !== game.awayTeam?.abbreviation) continue;
    filledIds.add(gameId);
    picks[gameId] = team;
    if (weight !== undefined && availableWeights.includes(weight) && !weightOwner.has(weight)) {
      weightOwner.set(weight, gameId);
      confidence[gameId] = weight;
    }
  }

  for (const id of open.keys()) {
    const owner = weightOwner.get(confidence[id]);
    if (owner !== undefined && owner !== id) delete confidence[id];
  }

  return { picks, confidence, filled: filledIds.size, skipped: items.length - filledIds.size };
}
