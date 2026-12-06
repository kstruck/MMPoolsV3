import { describe, it, expect } from 'vitest';
import { pickGeminiModel } from '../lib/geminiModel';

const text = (name: string) => ({ name, supportedGenerationMethods: ['generateContent', 'countTokens'] });

describe('pickGeminiModel', () => {
    it('does not pick the speech model that production picked on 2026-12-06', () => {
        // The order of the production list that day: the TTS preview came first.
        const models = [
            text('models/gemini-2.5-flash-preview-tts'),
            text('models/gemini-2.5-flash'),
            text('models/gemini-2.5-pro'),
        ];
        expect(pickGeminiModel(models)).toBe('gemini-2.5-flash');
    });

    it('skips picture, audio, embedding, realtime and 8b models', () => {
        const models = [
            text('models/gemini-2.5-flash-image'),
            text('models/gemini-2.5-flash-native-audio-latest'),
            text('models/gemini-embedding-001'),
            text('models/gemini-2.5-flash-live-preview'),
            text('models/gemini-1.5-flash-8b'),
            text('models/gemini-2.0-flash'),
        ];
        expect(pickGeminiModel(models)).toBe('gemini-2.0-flash');
    });

    it('skips a model the provider says does not take generateContent', () => {
        const models = [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['bidiGenerateContent'] },
            text('models/gemini-2.5-pro'),
        ];
        expect(pickGeminiModel(models)).toBe('gemini-2.5-pro');
    });

    it('accepts an entry with no method list on its name alone', () => {
        expect(pickGeminiModel([{ name: 'models/gemini-2.5-flash' }])).toBe('gemini-2.5-flash');
    });

    it('prefers Flash to Flash-Lite to Pro, whatever the order', () => {
        const models = [text('models/gemini-2.5-pro'), text('models/gemini-2.5-flash-lite'), text('models/gemini-2.5-flash')];
        expect(pickGeminiModel(models)).toBe('gemini-2.5-flash');
        expect(pickGeminiModel(models.slice(0, 2))).toBe('gemini-2.5-flash-lite');
    });

    it('prefers a released model to a preview of the same tier', () => {
        const models = [text('models/gemini-3-flash-preview'), text('models/gemini-2.5-flash')];
        expect(pickGeminiModel(models)).toBe('gemini-2.5-flash');
    });

    it('takes a preview when the tier has no released model', () => {
        const models = [text('models/gemini-2.5-pro'), text('models/gemini-3-flash-preview')];
        expect(pickGeminiModel(models)).toBe('gemini-3-flash-preview');
    });

    it('keeps the provider order among equals', () => {
        const models = [text('models/gemini-2.5-flash'), text('models/gemini-2.0-flash')];
        expect(pickGeminiModel(models)).toBe('gemini-2.5-flash');
    });

    it('returns null when there is no text model, or the list is not a list', () => {
        expect(pickGeminiModel([text('models/gemini-2.5-flash-preview-tts'), text('models/text-bison-001')])).toBeNull();
        expect(pickGeminiModel([])).toBeNull();
        expect(pickGeminiModel(undefined)).toBeNull();
        expect(pickGeminiModel([{ name: 42 }, null])).toBeNull();
    });
});
