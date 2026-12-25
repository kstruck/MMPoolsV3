// @vitest-environment jsdom
//
// The Help copy is fetched on demand (`src/help/loader.ts`). Every other Help
// spec starts with the copy already loaded; this one covers the cold start.

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { HelpProvider } from '../components/help/HelpPanel';
import { HelpHeaderButton } from '../components/help/HelpHeaderButton';
import { topicAnchorId } from '../components/help/HelpPanel.components';
import { HelpTip } from '../components/ui/HelpTip';
import { HelpRoutePublisher } from '../help/publish';
import { HelpScopeProvider } from '../help/scope';
import { helpRegistry } from '../help/registry';
import { __resetHelpLoad, loadHelpRegistry } from '../help/loader';
import { __resetOverlayStack } from '../components/ui/overlayStack';

// Every fetch goes through this gate, so a spec decides when the copy lands and
// whether it fails.
const gate = { fetches: 0, wait: Promise.resolve() as Promise<void> };
const gatedFetch = async () => {
  gate.fetches += 1;
  await gate.wait;
  return import('../help/registry');
};

// The admin copy has its own import, which the gate does not see. A factory runs
// at the FIRST import of the module, so this says whether that happened.
const admin = vi.hoisted(() => ({ imported: false }));
vi.mock('../help/admin', async (importOriginal) => {
  admin.imported = true;
  return importOriginal();
});

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }),
  });
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  __resetHelpLoad(gatedFetch);
  __resetOverlayStack();
  gate.fetches = 0;
  gate.wait = Promise.resolve();
});
afterEach(cleanup);

/** Hold the next fetch until the spec settles it. */
function holdFetch() {
  let land!: () => void;
  let fail!: () => void;
  gate.wait = new Promise<void>((resolve, reject) => {
    land = resolve;
    fail = () => reject(new Error('chunk 404'));
  });
  gate.wait.catch(() => {});
  return { land, fail };
}

function renderApp(children?: ReactNode, path = '/create/pickem', isAdmin = false) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HelpProvider isAdmin={isAdmin}>
        <HelpScopeProvider poolType="NFL_PICKEM" audience="commissioner">
          <HelpRoutePublisher tab="rules" />
          <HelpHeaderButton />
          {children}
        </HelpScopeProvider>
      </HelpProvider>
    </MemoryRouter>,
  );
}

const panel = () => document.getElementById('help-panel')!;
const isOpen = () => panel().getAttribute('role') === 'dialog';
const pressHelp = () => fireEvent.keyDown(document, { key: '?' });

describe('the help copy is fetched on demand', () => {
  it('is NOT fetched by a page that has no `?` icon and a closed panel', async () => {
    renderApp();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(gate.fetches).toBe(0);
  });

  it('is not fetched early for an admin either, and opens on the admin registry', async () => {
    renderApp(undefined, '/create/pickem', true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(admin.imported).toBe(false);
    expect(gate.fetches).toBe(0);

    pressHelp();
    expect(await screen.findByPlaceholderText('Search help', undefined, { timeout: 4000 })).toBeTruthy();
    expect(admin.imported).toBe(true);
  });

  it('says it is loading, then shows the page and moves focus to the search box', async () => {
    const { land } = holdFetch();
    renderApp();
    pressHelp();
    await screen.findByText('Loading help…');
    // Not the "no guide for this screen" text, which would be untrue.
    expect(panel().textContent).not.toContain('There is no guide');
    await waitFor(() => expect(panel().contains(document.activeElement)).toBe(true));

    land();
    const search = await screen.findByPlaceholderText('Search help');
    expect(panel().textContent).not.toContain('There is no guide');
    await waitFor(() => expect(document.activeElement).toBe(search));
    expect(gate.fetches).toBe(1);
  });

  it('shows a `?` icon once the copy lands', async () => {
    const { land } = holdFetch();
    renderApp(<HelpTip helpId="settings.entryFee" />);
    expect(screen.queryByLabelText('About Entry fee')).toBeNull();
    land();
    expect(await screen.findByLabelText('About Entry fee')).toBeTruthy();
  });
});

describe('a failed fetch', () => {
  it('says so, leaves the page alone, and "Try again" recovers', async () => {
    const { fail } = holdFetch();
    renderApp(<p>the page behind</p>);
    pressHelp();
    await screen.findByText('Loading help…');
    fail();
    const retry = await screen.findByText('Try again');
    expect(screen.getByText('the page behind')).toBeTruthy();

    gate.wait = Promise.resolve();
    retry.focus();
    fireEvent.click(retry);
    expect(await screen.findByPlaceholderText('Search help')).toBeTruthy();
    expect(gate.fetches).toBe(2);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText('Search help')));
  });

  it('never rejects, so no caller can crash the page with it', async () => {
    holdFetch().fail();
    await expect(loadHelpRegistry()).resolves.toBeUndefined();
  });
});

describe('a `?help=` link on a cold load', () => {
  const deepLink = '/create/pickem?help=settings.entryFee';
  const topicCard = () => document.getElementById(topicAnchorId('settings.entryFee'));

  it('waits for the copy, then opens on the topic', async () => {
    const { land } = holdFetch();
    renderApp(undefined, deepLink);
    await screen.findByText('Loading help…');
    land();
    await screen.findByPlaceholderText('Search help');
    await waitFor(() => expect(topicCard()).not.toBeNull());
  });

  it('opens the section that holds the topic, on a page with several sections', async () => {
    const { land } = holdFetch();
    render(
      <MemoryRouter initialEntries={['/pool/abc?tab=rules&help=settings.entryFee']}>
        <HelpProvider isAdmin={false}>
          <HelpScopeProvider poolType="NFL_PICKEM" audience="member">
            <HelpRoutePublisher tab="rules" />
          </HelpScopeProvider>
        </HelpProvider>
      </MemoryRouter>,
    );
    await screen.findByText('Loading help…');
    land();
    await screen.findByPlaceholderText('Search help');
    // The premise: with one section it would open by default and prove nothing.
    expect(helpRegistry.placementsForPage('pool.nfl.rules', { poolType: 'NFL_PICKEM', audience: 'member' }).length).toBeGreaterThan(1);
    await waitFor(() => expect(topicCard()).not.toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(topicCard()));
  });

  it('stays closed when the reader closed the panel while it loaded', async () => {
    const { land } = holdFetch();
    renderApp(undefined, deepLink);
    await screen.findByText('Loading help…');
    fireEvent.click(screen.getByLabelText('Close help'));
    await waitFor(() => expect(isOpen()).toBe(false));
    land();
    await act(async () => {
      await loadHelpRegistry();
    });
    expect(isOpen()).toBe(false);
  });
});
