// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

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
    vi.unstubAllGlobals();
});
