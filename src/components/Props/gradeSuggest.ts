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
}

export interface PropGradeSuggestResult {
    game: { away: string; home: string; awayScore: string; homeScore: string };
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

/** A suggestion, with the question as it was on screen when the suggestion came. */
export interface ShownSuggestion extends PropGradeSuggestion {
    seenText: string;
    seenOptions: string[];
}

const isOpen = (q: QuestionLike | undefined): q is QuestionLike => !!q && q.void !== true && q.correctOption === undefined;

/** The rows of a fresh answer that match an open question on screen now. */
export function shownSuggestions(suggestions: readonly PropGradeSuggestion[], questions: readonly QuestionLike[]): ShownSuggestion[] {
    const byId = new Map(questions.map((q) => [q.id, q]));
    const out: ShownSuggestion[] = [];
    for (const s of suggestions) {
        const q = byId.get(s.questionId);
        if (!isOpen(q)) continue;
        if (s.optionIndex !== null && (s.optionIndex < 0 || s.optionIndex >= q.options.length)) continue;
        out.push({ ...s, seenText: q.text, seenOptions: [...q.options] });
    }
    return out;
}

/**
 * Is a shown suggestion still about the question on screen? No, once the
 * question is graded, void, gone, reworded or its options changed. A row that
 * fails this is removed for good: clearing the grade does not bring it back.
 */
export function suggestionStillValid(row: ShownSuggestion, questions: readonly QuestionLike[]): boolean {
    const q = questions.find((x) => x.id === row.questionId);
    if (!isOpen(q)) return false;
    return q.text === row.seenText && q.options.length === row.seenOptions.length && q.options.every((o, i) => o === row.seenOptions[i]);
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
export function suggestErrorText(err: unknown, fallback = 'That did not work. Try again.'): string {
    const e = (err ?? {}) as { code?: unknown; message?: unknown; details?: unknown };
    const code = typeof e.code === 'string' ? e.code : '';
    const message = typeof e.message === 'string' ? e.message.trim() : '';
    if (!SERVER_WORDS.has(code) || !message || /^internal$/i.test(message)) return fallback;
    const reason = (e.details as { reason?: unknown } | null | undefined)?.reason;
    return typeof reason === 'string' && reason && reason !== 'UNKNOWN' ? `${message} Reason: ${reason}` : message;
}
