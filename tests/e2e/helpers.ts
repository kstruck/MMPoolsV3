import { FIRST_PLAYOFF_KICKOFF_MS } from '../../src/config/playoffSchedule';
import type { Page } from '@playwright/test';

// Full-stack E2E helpers driving the REAL app (registration form, wizard UI,
// createPool/createNFLPool/createBracketPool callables) against local Firebase
// emulators — no mocks, no auth bypass. Each test should call registerFreshUser
// with a unique email so re-runs against a reused (not-restarted) emulator
// don't collide with "email already in use".

export async function registerFreshUser(page: Page, email: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Get Started/i }).click();
  // Ensure Register mode (the modal may default to either mode).
  const nameField = page.locator('input[type="text"]').first();
  if (!(await nameField.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /Don't have an account\? Register/i }).click();
  }
  await page.locator('input[type="text"]').first().fill(`E2E ${email}`);
  await page.locator('input[type="email"]').fill(email);
  // Auth emulator enforces a password policy (upper case + non-alphanumeric
  // required) — a plain lowercase/digits password fails registration silently
  // client-side (a toast/console error, no thrown navigation error), which
  // otherwise manifests downstream as every subsequent step timing out.
  await page.locator('input[type="password"]').fill('TestPass123!');
  await page.getByRole('button', { name: /Create Account/i }).click();
  // Registration redirects to /participant on success.
  await page.waitForURL(/\/participant/, { timeout: 15_000 });
}

/**
 * Promotes a just-registered user to SUPER_ADMIN directly against the local
 * Firestore emulator (admin bypass token — never touches real Firebase).
 *
 * Needed because `canAccessPoolCreation` = `POOLS_OPEN || isSuperAdmin(user)`,
 * and POOLS_OPEN is currently false (pre-season gate) — a normal test user
 * would get redirected away from every /create/:type route. Per the code's
 * own comment, super admins are meant to reach creation flows for internal
 * testing while the season gate is closed; this exercises exactly that path.
 * The app reads `user.role` from a live Firestore listener, so the client
 * gate updates without a reload once this PATCH lands.
 */
async function findUserDocByEmail(email: string): Promise<string | null> {
  const queryBody = {
    structuredQuery: {
      from: [{ collectionId: 'users' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'email' },
          op: 'EQUAL',
          value: { stringValue: email },
        },
      },
    },
  };
  const queryRes = await fetch(
    'http://127.0.0.1:8080/v1/projects/demo-mmp/databases/(default)/documents:runQuery',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify(queryBody),
    },
  );
  const [result] = (await queryRes.json()) as Array<{ document?: { name: string } }>;
  return result?.document ? result.document.name.split('/').pop()! : null;
}

async function readUserRole(uid: string): Promise<string | undefined> {
  const res = await fetch(
    `http://127.0.0.1:8080/v1/projects/demo-mmp/databases/(default)/documents/users/${uid}`,
    { headers: { Authorization: 'Bearer owner' } },
  );
  if (!res.ok) return undefined;
  const doc = (await res.json()) as { fields?: { role?: { stringValue?: string } } };
  return doc.fields?.role?.stringValue;
}

export async function promoteToSuperAdmin(email: string): Promise<void> {
  // Find the user doc by email (written by the real onUserCreated trigger).
  // Retry: the trigger can lag the registration response by a beat, especially
  // for the very first request against a freshly-booted emulator.
  let uid: string | null = null;
  for (let i = 0; i < 10 && !uid; i++) {
    uid = await findUserDocByEmail(email);
    if (!uid) await new Promise((r) => setTimeout(r, 500));
  }
  if (!uid) throw new Error(`promoteToSuperAdmin: no users/{uid} doc found for ${email}`);

  const patch = await fetch(
    `http://127.0.0.1:8080/v1/projects/demo-mmp/databases/(default)/documents/users/${uid}?updateMask.fieldPaths=role`,
    {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { role: { stringValue: 'SUPER_ADMIN' } } }),
    },
  );
  if (!patch.ok) throw new Error(`promoteToSuperAdmin: Firestore PATCH failed ${patch.status}`);

  // Read back to confirm the write actually persisted before returning —
  // don't just trust a 200 from the PATCH.
  for (let i = 0; i < 10; i++) {
    if ((await readUserRole(uid)) === 'SUPER_ADMIN') return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`promoteToSuperAdmin: role never read back as SUPER_ADMIN for uid ${uid}`);
}

/**
 * Put the SUPER_ADMIN role in this page's sign-in token. Call it once, after the
 * page shows the role. `promoteToSuperAdmin` writes the user document only, and
 * the server and the database rules also need the role in the token. The admin
 * page is what puts it there (`useEnsureAdminClaims`).
 */
export async function loadAdminClaim(page: Page): Promise<void> {
  const newToken = page.waitForResponse(/securetoken.*\/token/, { timeout: 60_000 });
  await page.goto('/super-admin');
  await newToken;
  // The dashboard shows only after the page has stored the new token. Leaving
  // before that would take the old token to the next page.
  await page.getByRole('heading', { name: /Super Admin Dashboard/i }).waitFor({ state: 'visible', timeout: 30_000 });
}

/**
 * The role in this page's STORED sign-in token, or 'expired' while the token is
 * out of date. With `expire`, marks the token as out of date first, so the page
 * must ask for a new one.
 */
async function storedTokenRole(page: Page, expire = false): Promise<string | undefined> {
  return page.evaluate((expireIt) => new Promise<string | undefined>((resolve, reject) => {
    const open = indexedDB.open('firebaseLocalStorageDb');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('firebaseLocalStorage', 'readwrite');
      const store = tx.objectStore('firebaseLocalStorage');
      const all = store.getAll();
      let role: string | undefined = 'expired';
      all.onsuccess = () => {
        const row = all.result.find((r) => r.value?.stsTokenManager);
        if (!row) return;
        const token = row.value.stsTokenManager;
        if (expireIt) {
          token.expirationTime = 0;
          store.put(row);
        } else if (token.expirationTime > Date.now()) {
          const body = token.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
          role = JSON.parse(atob(body)).role;
        }
      };
      tx.oncomplete = () => { open.result.close(); resolve(role); };
      tx.onerror = () => reject(tx.error);
    };
  }), expire);
}

/**
 * Undo `promoteToSuperAdmin` AND `loadAdminClaim`: a member again, in the user
 * document and in the sign-in token. A page reload keeps the old token for up to
 * an hour, so it is marked as expired first. Returns when the stored token is a
 * new one with no admin role.
 */
export async function demoteToMember(page: Page, email: string): Promise<void> {
  await setUserRole(email, 'MEMBER');
  const uid = await findUserDocByEmail(email);
  const cleared = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-mmp/accounts:update', {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, customAttributes: '{}' }),
  });
  if (!cleared.ok) throw new Error(`demoteToMember: accounts:update ${cleared.status}`);

  await storedTokenRole(page, true);
  await page.reload();
  await eventually(() => storedTokenRole(page), (role) => role !== 'expired' && role !== 'SUPER_ADMIN',
    `the stored token of ${email} has no admin role`, 30_000);
}

/** Clicks Next repeatedly from wherever the wizard currently is until Review, then accepts TOS. */
export async function advanceToReview(page: Page): Promise<void> {
  const tosLabel = page.locator('label', { hasText: /Terms of Service/i });
  for (let i = 0; i < 8; i++) {
    if (await tosLabel.isVisible().catch(() => false)) break;
    const next = page.getByRole('button', { name: 'Next', exact: true });
    if (!(await next.isVisible().catch(() => false))) break;
    await next.click();
  }
  // The Launch step disables its submit until the player estimate is set
  // (LaunchStep.tsx `estimateSet`; every wizard defaults estimatedPlayers: 0).
  // Diagnosed 2026-08-24: all 7 create-pool tests timed out on a [disabled]
  // "Launch free pool" button with the estimate spinner still at 0.
  const estimate = page.getByRole('spinbutton', { name: /Expected number of players/i });
  if (await estimate.isVisible().catch(() => false)) {
    await estimate.fill('10');
  }
  await tosLabel.locator('input[type="checkbox"]').check();
}

/** Fills #name (must be on the Basics step), then advances to Review and accepts TOS. */
export async function fillBasicsAndAdvanceToReview(page: Page, poolName: string): Promise<void> {
  const name = page.locator('#name');
  await name.waitFor({ state: 'visible', timeout: 15_000 });
  await name.fill(poolName);
  await advanceToReview(page);
}

/** Clicks the final submit button and waits for navigation to /pool/:id. */
export async function submitAndExpectPoolCreated(page: Page, submitLabelPattern: RegExp): Promise<string> {
  await page.getByRole('button', { name: submitLabelPattern }).click();
  await page.waitForURL(/\/pool\/[a-zA-Z0-9]+/, { timeout: 15_000 });
  const match = page.url().match(/\/pool\/([a-zA-Z0-9]+)/);
  if (!match) throw new Error(`Did not navigate to a pool URL; landed on ${page.url()}`);
  return match[1];
}

// ---------------------------------------------------------------------------
// Reading what the app actually wrote. A test that only looks at the page can
// be satisfied by a page that shows the right thing over the wrong document.
// ---------------------------------------------------------------------------

type FsValue = Record<string, unknown>;

/** Firestore's REST wire format -> a plain value. */
function decode(v: FsValue): unknown {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (((v.arrayValue as { values?: FsValue[] }).values) ?? []).map(decode);
  if ('mapValue' in v) return decodeFields(((v.mapValue as { fields?: Record<string, FsValue> }).fields) ?? {});
  return undefined;
}

function decodeFields(fields: Record<string, FsValue>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));
}

const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-mmp/databases/(default)/documents';

/** One document from the emulator, read with the admin bypass token. Null if it does not exist. */
/**
 * A lock time the playoff wizard takes today. Until the first Wild Card kickoff
 * it refuses anything later, so that is the kickoff; after it, a week from now.
 */
export function playoffLock(): { lock: Date; beforeKickoff: boolean } {
  const beforeKickoff = Date.now() < FIRST_PLAYOFF_KICKOFF_MS;
  const lock = new Date(beforeKickoff ? FIRST_PLAYOFF_KICKOFF_MS : Date.now() + 7 * 24 * 3600 * 1000);
  lock.setSeconds(0, 0);
  return { lock, beforeKickoff };
}

/** A Date as a `datetime-local` value, in this machine's time zone (the browser's too). */
export function localInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function readDoc(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`readDoc ${path}: ${res.status}`);
  const doc = (await res.json()) as { fields?: Record<string, FsValue> };
  return decodeFields(doc.fields ?? {});
}

/** Merge fields into a document on the emulator (admin bypass) — for config a test needs set. */
export async function patchDoc(path: string, fields: Record<string, FsValue>, mask: string[]): Promise<void> {
  const qs = mask.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join('&');
  const res = await fetch(`${FIRESTORE}/${path}?${qs}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`patchDoc ${path}: ${res.status}`);
}

/** The ids of the documents in one collection on the emulator. */
export async function listDocs(path: string): Promise<string[]> {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  if (!res.ok) throw new Error(`listDocs ${path}: ${res.status}`);
  const body = (await res.json()) as { documents?: Array<{ name: string }> };
  return (body.documents ?? []).map((d) => d.name.split('/').pop()!);
}

/** Delete one document on the emulator. A document that is not there is not an error. */
export async function deleteDoc(path: string): Promise<void> {
  const res = await fetch(`${FIRESTORE}/${path}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  if (!res.ok && res.status !== 404) throw new Error(`deleteDoc ${path}: ${res.status}`);
}

/** Set a user's stored role on the emulator, for example to put a promoted test user back to MEMBER. */
export async function setUserRole(email: string, role: string): Promise<void> {
  const uid = await findUserDocByEmail(email);
  if (!uid) throw new Error(`setUserRole: no users/{uid} doc found for ${email}`);
  await patchDoc(`users/${uid}`, { role: { stringValue: role } }, ['role']);
}

/** Polls until `read` returns something `ok` accepts; returns it. For writes that land a beat after a click. */
export async function eventually<T>(read: () => Promise<T>, ok: (v: T) => boolean, what: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T = await read();
  while (!ok(last)) {
    if (Date.now() > deadline) throw new Error(`eventually: ${what} — last value ${JSON.stringify(last)?.slice(0, 400)}`);
    await new Promise((r) => setTimeout(r, 300));
    last = await read();
  }
  return last;
}

