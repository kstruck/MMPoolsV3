// AI grading help on the Grading tab (PLAN-PROPS-AI-GRADE-SUGGEST §2.3).
//
// The pure parts: which suggestions may still be shown, why the button is
// off, and what to say when the server refuses. Nothing here grades: a grade
// is written only by `gradeProp`, on a commissioner's click.

export interface PropGradeSuggestion {
    questionId: string;
    /** The option the AI proposes, or null when the facts do not decide it. */
    optionIndex: number | null;
    confidence: 'high' | 'low';
    reason: string;
    /** Sent back with the grade on Accept, so the server grades the question that was read. */
    fingerprint: string;
    /** The question as the server read it. */
    text: string;
    options: string[];
}

export interface PropGradeSuggestResult {
    game: { id: string; linked: boolean; date?: string | null; away: string; home: string; awayScore: string; homeScore: string };
    teamsMatch: boolean | null;
    suggestions: PropGradeSuggestion[];
    tooLong: string[];
    runsLeft: number;
}

interface QuestionLike {
    id: string;
    text: string;
    options: string[];
    correctOption?: number;
    void?: boolean;
}

/** A suggestion that is well formed. It carries the question as the SERVER read it. */
export type ShownSuggestion = PropGradeSuggestion;

const isOpen = (q: QuestionLike | undefined): q is QuestionLike => !!q && q.void !== true && q.correctOption === undefined;

/**
 * The rows of a fresh answer that are well formed: an id, the question the
 * server read, and an answer that is "could not tell" or one of that
 * question's options. Whether a row matches the screen is `suggestionStillValid`,
 * asked on every draw with the questions on screen at that moment — never
 * with a copy held from when the request was sent.
 */
export function shownSuggestions(suggestions: readonly PropGradeSuggestion[]): ShownSuggestion[] {
    const out: ShownSuggestion[] = [];
    const seen = new Set<string>();
    for (const s of suggestions) {
        if (!s || typeof s.questionId !== 'string' || typeof s.text !== 'string' || !Array.isArray(s.options)) continue;
        if (!s.options.every((o) => typeof o === 'string') || seen.has(s.questionId)) continue;
        if (s.optionIndex !== null && !(Number.isInteger(s.optionIndex) && s.optionIndex >= 0 && s.optionIndex < s.options.length)) continue;
        seen.add(s.questionId);
        out.push({ ...s, options: [...s.options] });
    }
    return out;
}

/**
 * Is a suggestion about the question on screen? Yes only when that question
 * is open and is, word for word and option for option, the one the server
 * read. A row that fails is removed for good: clearing the grade, or putting
 * the wording back, does not bring it back.
 */
export function suggestionStillValid(row: ShownSuggestion, questions: readonly QuestionLike[]): boolean {
    const q = questions.find((x) => x.id === row.questionId);
    if (!isOpen(q)) return false;
    return q.text === row.text && q.options.length === row.options.length && q.options.every((o, i) => o === row.options[i]);
}

/** Why the button is off, or null when it may be pressed. */
export function suggestBlockReason(args: { picksClosed: boolean; openQuestions: number; hasGame: boolean; runsLeft: number | null }): string | null {
    if (!args.picksClosed) return 'Lock the pool first. Picks are still open.';
    if (args.openQuestions === 0) return 'Every question is graded.';
    if (!args.hasGame) return 'Pick the game first.';
    if (args.runsLeft !== null && args.runsLeft <= 0) return 'This pool has used all its AI grading runs. Grade the rest by hand.';
    return null;
}

/** A stored game id the helper can use as it is (a squares pool with a props add-on has one). */
export function storedGameId(pool: { gameId?: unknown } | null | undefined): string | null {
    const id = typeof pool?.gameId === 'string' ? pool.gameId : typeof pool?.gameId === 'number' ? String(pool.gameId) : '';
    return /^\d{1,15}$/.test(id) ? id : null;
}

/** `YYYY-MM-DD` in local time for a millisecond time, or null. For the game-day box. */
/** "Feb 14, 2027" for the day a game was played, in the viewer's zone; null when unknown. */
export function gameDayText(iso: unknown): string | null {
    const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
    if (!Number.isFinite(ms)) return null;
    return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function localDayOf(ms: unknown): string | null {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const SERVER_WORDS = new Set([
    'functions/failed-precondition',
    'functions/resource-exhausted',
    'functions/unavailable',
    'functions/invalid-argument',
    'functions/permission-denied',
    'failed-precondition',
    'resource-exhausted',
    'unavailable',
    'invalid-argument',
    'permission-denied',
]);

/**
 * What to show when the helper, or an Accept, is refused. The server writes
 * these sentences for the commissioner, so they are shown as they are. A
 * provider failure carries a short reason code, which is added.
 */
/**
 * The pool's runs left, when a refusal says it. The server sends it when a
 * run was charged and then failed, and when the pool has none left.
 */
export function errorRunsLeft(err: unknown): number | null {
    const left = ((err ?? {}) as { details?: { runsLeft?: unknown } | null }).details?.runsLeft;
    return typeof left === 'number' && Number.isInteger(left) && left >= 0 ? left : null;
}

export function suggestErrorText(err: unknown, fallback = 'That did not work. Try again.'): string {
    const e = (err ?? {}) as { code?: unknown; message?: unknown; details?: unknown };
    const code = typeof e.code === 'string' ? e.code : '';
    const message = typeof e.message === 'string' ? e.message.trim() : '';
    if (!SERVER_WORDS.has(code) || !message || /^internal$/i.test(message)) return fallback;
    const reason = (e.details as { reason?: unknown } | null | undefined)?.reason;
    return typeof reason === 'string' && reason && reason !== 'UNKNOWN' ? `${message} Reason: ${reason}` : message;
}
