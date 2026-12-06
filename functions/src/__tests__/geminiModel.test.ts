import { describe, it, expect } from 'vitest';
import { pickGeminiModel, isTextGenerationModel, DEFAULT_GEMINI_MODEL } from '../lib/geminiModel';

/**
 * The AI Commissioner answered every question with a bare ERROR because model
 * discovery took the first name containing "flash" — a text-to-speech model
 * that cannot answer a text prompt.
 */
const text = (name: string) => ({ name: `models/${name}`, supportedGenerationMethods: ['generateContent', 'countTokens'] });

describe('pickGeminiModel', () => {
  it('skips a TTS model listed before the text model (the production fault)', () => {
    expect(pickGeminiModel([
      text('gemini-2.5-flash-preview-tts'),
      text('gemini-2.5-flash'),
    ])).toBe('gemini-2.5-flash');
  });

  it('skips audio, image, live and embedding variants', () => {
    expect(pickGeminiModel([
      text('gemini-2.5-flash-native-audio-preview'),
      text('gemini-2.5-flash-image'),
      text('gemini-2.0-flash-live-001'),
      { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
      text('gemini-2.5-pro'),
    ])).toBe('gemini-2.5-pro');
  });

  it('skips a model that does not list generateContent', () => {
    expect(pickGeminiModel([
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['bidiGenerateContent'] },
      { name: 'models/gemini-2.0-flash' },
      text('gemini-2.5-pro'),
    ])).toBe('gemini-2.5-pro');
  });

  it('prefers full Flash over Flash Lite and 8b, and stable over preview', () => {
    expect(pickGeminiModel([
      text('gemini-1.5-flash-8b'),
      text('gemini-2.5-flash-lite'),
      text('gemini-3-flash-preview'),
      text('gemini-2.5-flash'),
    ])).toBe('gemini-2.5-flash');
  });

  it('falls back to Flash Lite when there is no full Flash', () => {
    expect(pickGeminiModel([text('gemini-2.5-pro'), text('gemini-2.5-flash-lite')])).toBe('gemini-2.5-flash-lite');
  });

  it('strips the models/ prefix', () => {
    expect(pickGeminiModel([text('gemini-2.0-flash')])).toBe('gemini-2.0-flash');
  });

  it('returns the default for nothing usable or malformed input', () => {
    expect(pickGeminiModel([text('gemini-2.5-flash-preview-tts')])).toBe(DEFAULT_GEMINI_MODEL);
    expect(pickGeminiModel([])).toBe(DEFAULT_GEMINI_MODEL);
    expect(pickGeminiModel(undefined)).toBe(DEFAULT_GEMINI_MODEL);
    expect(pickGeminiModel([null, 7, { name: 3 }])).toBe(DEFAULT_GEMINI_MODEL);
  });
});

describe('isTextGenerationModel', () => {
  it('rejects non-Gemini models', () => {
    expect(isTextGenerationModel(text('imagen-4.0-generate-001'))).toBe(false);
    expect(isTextGenerationModel(text('gemma-3-27b-it'))).toBe(false);
  });
});
