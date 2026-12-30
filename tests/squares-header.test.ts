// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { Root } from 'react-dom/client';

// This entry point mounts its own roots, outside Testing Library. Unmount them
// while jsdom still exists so HelpPanel's exit timer and subscriptions stop.
const roots: Root[] = [];
vi.mock('react-dom/client', async importOriginal => {
    const client = await importOriginal<typeof import('react-dom/client')>();
    return {
        ...client,
        createRoot(...args: Parameters<typeof client.createRoot>) {
            const root = client.createRoot(...args);
            roots.push(root);
            return root;
        },
    };
});
afterEach(() => {
    for (const root of roots.splice(0)) root.unmount();
    vi.unstubAllGlobals();
});

const fake = vi.hoisted(() => ({
    user: null as null | { id: string; name: string; role: string },
    auth: { currentUser: null as null | { uid: string } },
    change: () => {},
    profile: (_snapshot: { data: () => { role: string } }) => {},
    stop: vi.fn(),
    ref: vi.fn(),
}));
vi.mock('../src/firebase', () => ({ auth: fake.auth, db: {} }));
vi.mock('firebase/auth', () => ({
    onAuthStateChanged: (_auth: unknown, callback: () => void) => {
        fake.change = callback;
        callback();
        return () => {};
    },
}));
vi.mock('firebase/firestore', () => ({
    doc: fake.ref,
    onSnapshot: (_ref: unknown, callback: typeof fake.profile) => {
        fake.profile = callback;
        return fake.stop;
    },
}));
vi.mock('../src/services/authService', () => ({
    authService: { getCurrentUser: () => fake.user },
}));

it('shows the shared account menus, listens only to the current profile and resets on logout', async () => {
    document.body.innerHTML = '<div id="site-header"></div><div id="site-footer"></div>';
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
    await import('../scripts/squares-header');
    const header = () => document.querySelector('header')?.textContent;
    await vi.waitFor(() => expect(header()).toContain('Get Started'));
    expect(fake.ref).not.toHaveBeenCalled();
    fake.auth.currentUser = { uid: 'fixture' };
    fake.user = { id: 'fixture', name: 'Casey', role: 'MEMBER' };
    fake.change();
    await vi.waitFor(() => expect(header()).toContain('Casey'));
    expect(fake.ref).toHaveBeenCalledExactlyOnceWith({}, 'users', 'fixture');
    fake.profile({ data: () => ({ role: 'COMMISSIONER' }) });
    await vi.waitFor(() => expect(header()).toContain('My Pools'));
    fake.profile({ data: () => ({ role: 'SUPER_ADMIN' }) });
    await vi.waitFor(() => expect(header()).toContain('SUPER_ADMIN'));
    fake.user = fake.auth.currentUser = null;
    fake.change();
    fake.profile({ data: () => ({ role: 'SUPER_ADMIN' }) });
    await vi.waitFor(() => expect(header()).toContain('Get Started'));
    expect(fake.stop).toHaveBeenCalledOnce();
    expect(header()).not.toContain('Casey');
    expect(roots).toHaveLength(2);
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
});
