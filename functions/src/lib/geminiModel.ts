/**
 * Which Gemini model the AI Commissioner asks. PURE — no SDK import — so it is
 * unit-testable, the same reason every other `lib/` module here is pure.
 *
 * 🛑 WHY THIS EXISTS. `generateAIResponse` used to take the FIRST model whose
 * name held "flash". On 2026-12-06 the provider's list put
 * `gemini-2.5-flash-preview-tts` first, so a Props insight request was sent to
 * a text-to-speech model (production log, `onAIRequest`, 17:47Z). The commissioner
 * needs a model that writes JSON text, so a name match alone is not enough.
 */

/** One entry of the provider's `GET /v1beta/models` response, as far as we read it. */
export interface GeminiModelEntry {
    name?: unknown;
    supportedGenerationMethods?: unknown;
}

/**
 * Words in a model name that mean "not a text model": speech, pictures, audio,
 * embeddings, the realtime API, and the special-purpose previews. `8b` is kept
 * from the old rule (the small model gave poor answers).
 */
const NOT_A_TEXT_MODEL = ['tts', 'image', 'audio', 'embedding', 'live', 'robotics', 'computer-use', '8b'];

const isTextModel = (entry: GeminiModelEntry): entry is GeminiModelEntry & { name: string } => {
    if (typeof entry?.name !== 'string') return false;
    const name = entry.name.toLowerCase();
    if (!name.includes('gemini')) return false;
    if (NOT_A_TEXT_MODEL.some((word) => name.includes(word))) return false;
    // When the provider says which calls a model takes, believe it. When the
    // field is absent, the name rules above are all there is.
    const methods = entry.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes('generateContent')) return false;
    return true;
};

/** Lower is better: Flash, then Flash-Lite, then Pro, then any other Gemini. */
const tier = (name: string): number => {
    if (name.includes('flash')) return name.includes('lite') ? 1 : 0;
    if (name.includes('pro')) return 2;
    return 3;
};

/** A released model before a preview or an experiment of the same tier. */
const isPreview = (name: string): boolean => name.includes('preview') || name.includes('exp');

/**
 * The model to ask, without the `models/` prefix, or `null` when the list holds
 * no text model (the caller then keeps its fallback).
 *
 * Among equals the provider's own order decides, as it did before.
 */
export function pickGeminiModel(models: unknown): string | null {
    if (!Array.isArray(models)) return null;
    const names = (models as GeminiModelEntry[]).filter(isTextModel).map((m) => m.name);
    let best: string | null = null;
    let bestRank = Number.POSITIVE_INFINITY;
    for (const name of names) {
        const lower = name.toLowerCase();
        const rank = tier(lower) * 2 + (isPreview(lower) ? 1 : 0);
        if (rank < bestRank) {
            best = name;
            bestRank = rank;
        }
    }
    return best === null ? null : best.replace(/^models\//, '');
}
