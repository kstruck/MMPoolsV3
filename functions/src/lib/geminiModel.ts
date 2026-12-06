/**
 * Which Gemini model the AI Commissioner asks. PURE — no SDK import — so it is
 * unit-testable without `@google/genai`, like every other `lib/` module here.
 *
 * 🛑 WHY THIS EXISTS. Model discovery used to take the FIRST listed name that
 * contained "flash". The provider's list now carries speech, image, live and
 * embedding variants with "flash" in the name (e.g.
 * `gemini-2.5-flash-preview-tts`). A text-to-speech model cannot answer a JSON
 * text prompt, so every AI Commissioner request on such a list failed and the
 * player saw a bare ERROR.
 *
 * The rule now: only a model that lists `generateContent` among its supported
 * methods, and whose name is not a speech / audio / image / live / embedding
 * variant, can be picked.
 */

/** Used when discovery fails or returns nothing usable. */
export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export interface ListedModel {
  name?: unknown;
  supportedGenerationMethods?: unknown;
}

/**
 * Name fragments that mark a model as NOT a plain text model. Matched against
 * the hyphen-separated parts of the name, so `tts` does not match a name that
 * merely contains those letters inside a word.
 */
const NON_TEXT_PARTS = new Set([
  "tts",
  "audio",
  "image",
  "imagen",
  "live",
  "embedding",
  "aqa",
  "veo",
  "robotics",
  "computer",
  "exp",
]);

function nameParts(name: string): string[] {
  return name.toLowerCase().replace(/^models\//, "").split(/[-.]/);
}

/** True when this listed model can answer a text `generateContent` call. */
export function isTextGenerationModel(model: ListedModel): boolean {
  if (typeof model?.name !== "string" || !model.name) return false;
  const methods = model.supportedGenerationMethods;
  // The list endpoint always returns this field. A model without it is not
  // known to support generateContent, so it is not picked.
  if (!Array.isArray(methods) || !methods.includes("generateContent")) return false;
  const parts = nameParts(model.name);
  if (!parts.includes("gemini")) return false;
  return !parts.some((p) => NON_TEXT_PARTS.has(p));
}

/**
 * Pick the model to ask. Prefers a full Flash model (not `8b`, not `lite`),
 * then Flash Lite, then Pro, then any other Gemini text model. Within a tier,
 * a stable model wins over a `preview` one. Returns the name WITHOUT the
 * `models/` prefix, or DEFAULT_GEMINI_MODEL when nothing listed is usable.
 */
export function pickGeminiModel(models: unknown): string {
  if (!Array.isArray(models)) return DEFAULT_GEMINI_MODEL;
  const usable = (models as ListedModel[])
    .filter(isTextGenerationModel)
    .map((m) => (m.name as string).replace(/^models\//, ""));

  const tiers: Array<(parts: string[]) => boolean> = [
    (p) => p.includes("flash") && !p.includes("8b") && !p.includes("lite"),
    (p) => p.includes("flash") && !p.includes("8b"),
    (p) => p.includes("pro"),
    () => true,
  ];
  for (const inTier of tiers) {
    const matches = usable.filter((n) => inTier(nameParts(n)));
    if (matches.length === 0) continue;
    return matches.find((n) => !nameParts(n).includes("preview")) ?? matches[0];
  }
  return DEFAULT_GEMINI_MODEL;
}
