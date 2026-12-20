// @vitest-environment jsdom
//
// Both contact forms said "Message sent!" for months while every message was
// refused and lost. These tests hold the page to what the server answered.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { User } from '../types';

const call = vi.fn();
vi.mock('firebase/functions', () => ({ httpsCallable: (_f: unknown, name: string) => (data: unknown) => call(name, data) }));
vi.mock('../firebase', () => ({ functions: {}, db: {}, auth: {} }));
vi.mock('../components/Header', () => ({ Header: () => null }));
vi.mock('../components/Footer', () => ({ Footer: () => null }));

import { ContactPage } from '../components/ContactPage';
import { HowItWorksPage } from '../components/HowItWorksPage';

const noop = () => {};
const member = (emailVerified: boolean) => ({ id: 'u', name: 'Al', email: 'me@example.com', emailVerified }) as User;

const forms = [
    {
        name: 'Contact page', source: 'contact', topic: 'Technical Issue', sent: /Message sent!/,
        page: (user: User | null) => <ContactPage user={user} onLogin={noop} onLogout={noop} onCreatePool={noop} />,
        placeholders: ['Jane Smith', 'jane@example.com', "Tell us what's on your mind..."],
    },
    {
        name: 'Help Center', source: 'help-center', topic: 'Technical Issue', sent: /Message Sent Successfully!/,
        page: (user: User | null) => (
            <MemoryRouter initialEntries={['/how-it-works?view=contact']}>
                <HowItWorksPage user={user} onOpenAuth={noop} onLogout={noop} onCreatePool={noop} />
            </MemoryRouter>
        ),
        placeholders: ['John Doe', 'john@example.com', 'Detail your question or issue...'],
    },
];

beforeEach(() => { call.mockReset(); window.scrollTo = vi.fn() as never; });
afterEach(cleanup);

describe.each(forms)('$name form', ({ page, source, topic, sent, placeholders }) => {
    const fillAndSend = () => {
        const [name, email, message] = placeholders.map((p) => screen.getByPlaceholderText(p) as HTMLInputElement);
        fireEvent.change(name, { target: { value: 'Visitor' } });
        fireEvent.change(email, { target: { value: 'v@example.com' } });
        fireEvent.change(message, { target: { value: 'Please help' } });
        fireEvent.change(screen.getByRole('combobox'), { target: { value: topic } });
        fireEvent.submit(message.closest('form')!);
        return message;
    };

    it('calls the server, then says sent and clears the form', async () => {
        call.mockResolvedValue({ data: { success: true } });
        render(page(null));
        const message = fillAndSend();
        expect(message.closest('form')!.contains(await screen.findByText(sent))).toBe(true);
        expect(message.value).toBe('');
        expect(call).toHaveBeenCalledTimes(1);
        expect(call.mock.calls[0][0]).toBe('sendContactMessage');
        expect(call.mock.calls[0][1]).toMatchObject({ source, topic, name: 'Visitor', email: 'v@example.com', message: 'Please help', sendCopy: false });
    });

    it('a refusal shows an error with the support address, and keeps what was typed', async () => {
        call.mockRejectedValue(Object.assign(new Error('x'), { code: 'functions/resource-exhausted' }));
        render(page(null));
        const message = fillAndSend();
        const alert = await screen.findByRole('alert');
        // Beside the button. Above the form it was off the screen, unseen.
        expect(message.closest('form')!.contains(alert)).toBe(true);
        expect(alert.textContent).toMatch(/Too many messages/);
        expect(alert.querySelector('a')?.getAttribute('href')).toBe('mailto:support@marchmeleepools.com');
        expect(screen.queryByText(sent)).toBeNull();
        expect(message.value).toBe('Please help');
    });

    it('offers a copy only to a verified account', () => {
        for (const [user, shown] of [[null, 0], [member(false), 0], [member(true), 1]] as const) {
            render(page(user));
            expect(screen.queryAllByLabelText(/Send a copy of this .* to me@example.com/)).toHaveLength(shown);
            cleanup();
        }
    });
});
