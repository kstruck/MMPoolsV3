// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { WizardStepBrandingAdmin } from './WizardStepBrandingAdmin';
import type { GameState } from '../../types';

afterEach(cleanup);

/**
 * The "Pool Theme" picker is gone from the squares manager's branding step
 * (Kevin, 2026-12-11). It saved `themeId` on the pool and no page ever read
 * that field to draw anything, so every theme looked the same.
 *
 * These tests hold the removal, and hold that the two controls that DO change
 * the pool page (logo, background colour) are still on the step. The source
 * half (AdminPanel and the summary step) is in
 * `tests/theme-picker-removed.test.ts`.
 */
const pool = (over: Partial<GameState> = {}): GameState =>
    ({ id: 'pool-1', name: 'Test Pool', ...over }) as GameState;

/*
 * The removed picker drew itself only when it was handed a non-empty theme
 * list. So every render here still hands the step that list and a select
 * handler, the way AdminPanel used to. The props are not on the component's
 * type any more, hence the cast. If the picker markup ever comes back, these
 * props make it render and the tests below fail (codex r2).
 */
const legacyThemeProps = {
    availableThemes: [{
        id: 'theme-abc',
        name: 'Midnight Gold',
        description: 'A dark theme',
        colors: { background: '#000', primary: '#111', secondary: '#222', success: '#333' },
        grid: { cellBackground: '#444', cellBackgroundAlt: '#555', cellBorder: '#666' },
    }],
    handleThemeSelect: vi.fn(),
} as object;

const renderStep = (gameState: GameState, updateConfig = vi.fn(), handleLogoUpload = vi.fn()) => {
    render(
        <WizardStepBrandingAdmin
            {...legacyThemeProps}
            gameState={gameState}
            updateConfig={updateConfig}
            handleLogoUpload={handleLogoUpload}
        />,
    );
    return updateConfig;
};

describe('WizardStepBrandingAdmin — no theme picker', () => {
    it('shows no theme control, with or without a saved themeId', () => {
        for (const gameState of [pool(), pool({ themeId: 'theme-abc' })]) {
            renderStep(gameState);
            expect(screen.queryByText(/Pool Theme/i)).toBeNull();
            expect(screen.queryByText(/Classic Dark/i)).toBeNull();
            expect(screen.queryByText(/color theme/i)).toBeNull();
            expect(screen.queryByText(/Midnight Gold/)).toBeNull();
            cleanup();
        }
    });

    it('no button on the step writes themeId', () => {
        const updateConfig = renderStep(pool({ themeId: 'theme-abc', branding: { logoUrl: 'https://example.test/l.png' } } as Partial<GameState>));
        for (const button of screen.getAllByRole('button')) fireEvent.click(button);
        // The step has buttons (remove logo, reset colour), so the loop above ran.
        expect(updateConfig).toHaveBeenCalled();
        for (const [updates] of updateConfig.mock.calls) {
            expect(Object.keys(updates)).not.toContain('themeId');
        }
    });

    it('keeps the logo upload and the background colour', () => {
        const handleLogoUpload = vi.fn();
        const updateConfig = renderStep(pool(), vi.fn(), handleLogoUpload);
        const fileInput = screen.getByText(/Upload Logo/).querySelector('input[type="file"]');
        expect(fileInput).not.toBeNull();
        fireEvent.change(fileInput!, { target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] } });
        expect(handleLogoUpload).toHaveBeenCalledTimes(1);
        expect(screen.getByText(/Background color/)).toBeTruthy();
        fireEvent.click(screen.getByText('Reset to Default'));
        expect(updateConfig).toHaveBeenCalledWith({ branding: { backgroundColor: '#0f172a' } });
    });
});
