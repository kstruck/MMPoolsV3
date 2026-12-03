// SIDE HUSTLE (props) — the rules both the server and the client use
// (PLAN-SIDE-HUSTLE-READY). PURE: no firebase, no zod, no clock of its own.
//
// A props game is either a stand-alone pool (`type: 'PROPS'`) or an add-on on
// another pool type (`props.enabled`). Players buy cards; a card answers every
// question with one option index; the commissioner grades the questions; a
// card's score is the points of the questions it got right.
import { playoffLockDue, playoffMillis } from './playoffRules';

export const PROP_MIN_OPTIONS = 2;
export const PROP_MAX_OPTIONS = 10;
export const PROP_MAX_QUESTIONS = 100;
export const PROP_MAX_POINTS = 100;
export const PROP_MAX_CARDS_PER_PLAYER = 50;

/** A question id as it is stored. It is a map key on every card. */
export const PROP_QUESTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

export interface PropQuestionLike {
  id?: unknown;
  text?: unknown;
  options?: unknown;
  points?: unknown;
  type?: unknown;
  correctOption?: unknown;
  void?: unknown;
}

/**
 * THE ONE OPTION-COUNT RULE. Null when the options are good, else a message a
 * person can read: 2 to 10 options, each with text, no two the same (compared
 * without case or outer spaces).
 */
export function propOptionsProblem(options: unknown): string | null {
  if (!Array.isArray(options)) return 'A question needs a list of answers.';
  if (options.length < PROP_MIN_OPTIONS) return `A question needs at least ${PROP_MIN_OPTIONS} answers.`;
  if (options.length > PROP_MAX_OPTIONS) return `A question can have at most ${PROP_MAX_OPTIONS} answers.`;
  const seen = new Set<string>();
  for (const option of options) {
    if (typeof option !== 'string' || option.trim() === '') return 'Every answer needs text.';
    const key = option.trim().toLowerCase();
    if (seen.has(key)) return `The answer "${option.trim()}" is listed twice.`;
    seen.add(key);
  }
  return null;
}

/** Whole points from 1 to 100; anything else is 1. */
export function propPoints(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= PROP_MAX_POINTS ? value : 1;
}

/** How many cards one player may hold: the stored whole number from 1 to 50, else 1. */
export function resolvePropMaxCards(stored: unknown): number {
  return typeof stored === 'number' && Number.isInteger(stored) && stored >= 1
    ? Math.min(stored, PROP_MAX_CARDS_PER_PLAYER)
    : 1;
}

export interface StoredPropQuestion {
  id: string;
  text: string;
  options: string[];
  points: number;
  type: 'standard' | 'tiebreaker';
  correctOption?: number;
  void?: boolean;
  category?: string;
  categories?: string[];
}

/**
 * Questions as the server stores them at create: every question has a stable
 * id that no other question in the pool has, whole points, trimmed text and
 * options, and NO grade. An id the client sent is kept when it is usable and
 * not already taken; otherwise `makeId` gives one. Throws (a plain Error with
 * a readable message) when a question is not usable.
 */
export function normalizePropQuestions(raw: unknown, makeId: () => string): StoredPropQuestion[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('Questions must be a list.');
  if (raw.length > PROP_MAX_QUESTIONS) throw new Error(`A pool can have at most ${PROP_MAX_QUESTIONS} questions.`);
  const used = new Set<string>();
  return raw.map((entry, index) => {
    const q = (entry ?? {}) as PropQuestionLike & { category?: unknown; categories?: unknown };
    const text = typeof q.text === 'string' ? q.text.trim() : '';
    if (text === '') throw new Error(`Question ${index + 1} needs text.`);
    const problem = propOptionsProblem(q.options);
    if (problem) throw new Error(`Question ${index + 1}: ${problem}`);
    let id = typeof q.id === 'string' && PROP_QUESTION_ID_PATTERN.test(q.id) && !used.has(q.id) ? q.id : '';
    while (id === '' || used.has(id)) id = makeId();
    used.add(id);
    const stored: StoredPropQuestion = {
      id,
      text,
      options: (q.options as string[]).map((o) => o.trim()),
      points: propPoints(q.points),
      type: q.type === 'tiebreaker' ? 'tiebreaker' : 'standard',
    };
    if (typeof q.category === 'string' && q.category.trim() !== '') stored.category = q.category.trim().slice(0, 100);
    if (Array.isArray(q.categories)) {
      const categories = q.categories.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map((c) => c.trim().slice(0, 100)).slice(0, 10);
      if (categories.length > 0) stored.categories = categories;
    }
    return stored;
  });
}

/** Is this pool a props game at all: a stand-alone pool, or an add-on that is switched on. */
export function poolHasProps(pool: { type?: unknown; props?: { enabled?: unknown } | null } | null | undefined): boolean {
  if (!pool) return false;
  return pool.type === 'PROPS' || pool.props?.enabled === true;
}

/**
 * Are picks closed? Locked by the commissioner (or the auto-lock job), or — on
 * a stand-alone pool — at or past its lock time. An add-on has no lock time of
 * its own: it closes when its host pool locks.
 */
export function propPicksClosed(
  pool: { type?: unknown; isLocked?: unknown; lockDate?: unknown } | null | undefined,
  nowMs: number,
): boolean {
  if (!pool) return true;
  if (pool.isLocked === true) return true;
  if (pool.type !== 'PROPS') return false;
  const lockAt = playoffMillis(pool.lockDate);
  return lockAt !== null && nowMs >= lockAt;
}

/** For the auto-lock job: the same verdicts as the Playoff Challenge lock. */
export function propLockDue(lockDate: unknown, nowMs: number): 'none' | 'invalid' | 'waiting' | 'due' {
  return playoffLockDue(lockDate, nowMs);
}

/** A stored question's id, or null when it has none that can be a card key. */
export function propQuestionId(question: PropQuestionLike | null | undefined): string | null {
  const id = question?.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

/**
 * Null when `answers` is a full card for `questions`: one whole option index
 * in range for EVERY question, and no key that is not a question. Else a
 * message. A pool whose questions carry no ids cannot take a card at all.
 */
export function validatePropAnswers(answers: unknown, questions: readonly PropQuestionLike[]): string | null {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return 'Answers are missing.';
  if (questions.length === 0) return 'This pool has no questions yet.';
  const given = answers as Record<string, unknown>;
  const ids = new Set<string>();
  for (const question of questions) {
    const id = propQuestionId(question);
    if (id === null || ids.has(id)) return 'This pool needs a repair before it can take cards. Tell the commissioner.';
    ids.add(id);
    const count = Array.isArray(question.options) ? question.options.length : 0;
    const answer = given[id];
    if (answer === undefined || answer === null) return 'Answer every question.';
    if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer >= count) {
      return 'One of the answers is not an option of its question.';
    }
  }
  for (const key of Object.keys(given)) {
    if (!ids.has(key)) return 'One of the answers is for a question this pool does not have.';
  }
  return null;
}

/** Is this question graded (and not void)? */
export function propQuestionGraded(question: PropQuestionLike): boolean {
  return question.void !== true && typeof question.correctOption === 'number';
}

/**
 * A card's score: the points of every graded question it got right. A void
 * question scores for nobody. Always a full recompute, so it is the same
 * number however many times it runs.
 */
export function scorePropCard(answers: unknown, questions: readonly PropQuestionLike[]): number {
  const given = (answers && typeof answers === 'object' ? answers : {}) as Record<string, unknown>;
  let score = 0;
  for (const question of questions) {
    const id = propQuestionId(question);
    if (id === null || !propQuestionGraded(question)) continue;
    if (given[id] === question.correctOption) score += propPoints(question.points);
  }
  return score;
}

/** A tiebreaker value that can be used: a finite number. 0 is a real value. */
export function propTiebreakerValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export interface RankedPropCard<T> {
  card: T;
  rank: number;
  /** Distance from the actual tiebreaker, or null when it is not known or the card has none. */
  tiebreakerDiff: number | null;
}

/**
 * The leaderboard order. Score, highest first. Then — only when the actual
 * tiebreaker value is known — closest to it; a card with no tiebreaker comes
 * after the cards that have one. Cards still level SHARE a rank, and the next
 * rank skips (1, 1, 3). The order among level cards is the order given.
 */
export function rankPropCards<T extends { score?: unknown; tiebreakerVal?: unknown }>(
  cards: readonly T[],
  actualTiebreaker: unknown,
): RankedPropCard<T>[] {
  const actual = propTiebreakerValue(actualTiebreaker);
  const rows = cards.map((card, index) => {
    const guess = propTiebreakerValue(card.tiebreakerVal);
    return {
      card,
      index,
      score: typeof card.score === 'number' && Number.isFinite(card.score) ? card.score : 0,
      tiebreakerDiff: actual !== null && guess !== null ? Math.abs(guess - actual) : null,
    };
  });
  const diffKey = (diff: number | null) => (diff === null ? Number.POSITIVE_INFINITY : diff);
  const compare = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
    if (a.score !== b.score) return b.score - a.score;
    if (actual === null) return 0;
    const da = diffKey(a.tiebreakerDiff);
    const dbb = diffKey(b.tiebreakerDiff);
    if (da === dbb) return 0;
    return da < dbb ? -1 : 1;
  };
  rows.sort((a, b) => compare(a, b) || a.index - b.index);
  const ranked: RankedPropCard<T>[] = [];
  rows.forEach((row, position) => {
    const level = position > 0 && compare(rows[position - 1], row) === 0;
    ranked.push({ card: row.card, rank: level ? ranked[position - 1].rank : position + 1, tiebreakerDiff: row.tiebreakerDiff });
  });
  return ranked;
}

export interface PropKeyRepair {
  /** The questions with an id on every one. */
  questions: Array<Record<string, unknown>>;
  /** Old card key to new question id. Empty when no card key can be mapped. */
  rekey: Record<string, string>;
  /** How many questions got a new id. */
  assigned: number;
  /** True when more than one question had no id: an old card key cannot say which it meant. */
  ambiguous: boolean;
}

/**
 * REPAIR for pools saved without question ids. Every question with no usable
 * id (or with an id another question already has) gets one, and `points` is
 * filled in. The old wizard keyed every answer of such a question under the
 * text "undefined" — so with exactly ONE such question that key can be moved
 * to the new id; with more than one, the cards hold one answer for several
 * questions and nothing can tell which (`ambiguous`).
 */
export function repairPropQuestionIds(questions: unknown, makeId: () => string): PropKeyRepair {
  const list = Array.isArray(questions) ? questions : [];
  const used = new Set<string>();
  const fresh: string[] = [];
  const repaired = list.map((entry) => {
    const q = { ...((entry ?? {}) as Record<string, unknown>) };
    const current = typeof q.id === 'string' && q.id !== '' && !used.has(q.id) ? q.id : '';
    let id = current;
    if (id === '') {
      do { id = makeId(); } while (used.has(id));
      fresh.push(id);
    }
    used.add(id);
    q.id = id;
    q.points = propPoints(q.points);
    return q;
  });
  return {
    questions: repaired,
    rekey: fresh.length === 1 ? { undefined: fresh[0] } : {},
    assigned: fresh.length,
    ambiguous: fresh.length > 1,
  };
}

/** The most places a Side Hustle pool can pay. */
export const PROP_MAX_PAYOUT_PLACES = 10;

/**
 * Null when the payout places (`props.payouts`: percent of the pot by place)
 * are good: each from 0 to 100, and 100 in total. None stored is good, and
 * means winner takes all. Else a message for the person. One rule for the
 * create wizard, the edit screen and the create schema.
 */
export function propPayoutsProblem(payouts: unknown): string | null {
  if (payouts === undefined || payouts === null) return null;
  if (!Array.isArray(payouts)) return 'Payouts must be a list of percentages.';
  if (payouts.length === 0) return null;
  if (payouts.length > PROP_MAX_PAYOUT_PLACES) return `A pool can pay at most ${PROP_MAX_PAYOUT_PLACES} places.`;
  let total = 0;
  for (const p of payouts) {
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 100) return 'Each place needs a percentage from 0 to 100.';
    total += p;
  }
  return Math.abs(total - 100) < 0.001 ? null : `The places add up to ${Math.round(total * 100) / 100}%. They must add up to 100%.`;
}
