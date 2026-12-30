// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { WizardStepFinish } from './WizardStepFinish';
import { wantsClaimEmail } from '@shared/squaresClaim';
import type { GameState } from '../../types';

afterEach(cleanup);

/**
 * The create wizard does not send `emailConfirmation`. The server emails those
 * pools, so the organizer's settings page must not say "Don't Send".
 */
describe('the claim email setting', () => {
    it.each([
        [undefined, true], ['', true], ['true', true], ['Email Confirmation', true],
        ['No Email Confirmation', false], ['false', false],
    ])('a stored %s shows what the server does', (emailConfirmation, on) => {
        const pool = { id: 'p', name: 'Pool', emailConfirmation } as unknown as GameState;
        render(<WizardStepFinish gameState={pool} updateConfig={vi.fn()} />);
        expect(wantsClaimEmail(pool)).toBe(on);
        expect((screen.getByLabelText('User Picks Confirmation') as HTMLSelectElement).value)
            .toBe(on ? 'Email Confirmation' : 'No Email Confirmation');
    });
});
