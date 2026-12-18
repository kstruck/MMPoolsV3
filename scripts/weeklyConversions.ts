// Local read-only report. Run with node --import tsx scripts/weeklyConversions.ts
// and three consecutive GA4 week boundaries (ISO midnights with UTC offsets).
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isTestPool } from '../shared/testPool';

const projectId = 'gridiron-gamble-uzuqo';

export function boundaries(args: string[]) {
    const dates = args.map(s => Date.parse(s));
    if (args.length !== 3 || args.some((s,i) =>
        !/^\d{4}-\d\d-\d\dT00:00:00(Z|[+-]\d\d:\d\d)$/.test(s) ||
        !Number.isFinite(dates[i]) || new Date(s.slice(0,10)).toISOString().slice(0,10) !== s.slice(0,10) ||
        (i > 0 && (Date.parse(s.slice(0,10)) - Date.parse(args[i-1].slice(0,10)) !== 7*86400000 ||
            Math.abs(dates[i] - dates[i-1] - 7*86400000) > 3600000))) ||
        dates[2] > Date.now()) throw Error('Invalid reporting weeks');
    return dates;
}

type Row = Record<string, unknown>;
type Charge = Row & { at: number; id: string };

export function summarize(start: number, end: number, accounts: number[],
    pools: Map<string, {at: number; test: boolean}>, charges: Charge[], sessions: Map<string, Row>) {
    const inside = (at: number) => at >= start && at < end;
    let purchases = 0, cents = 0, unresolved = 0;
    for (const c of charges) {
        if (!inside(c.at) || c.kind !== 'pool' || c.amount === 0) continue;
        // billingChargeDocId uses the session ID. Flag inconsistent live rows instead of losing them.
        if (!c.id.startsWith('cs_live_') && !String(c.stripeSessionId).startsWith('cs_live_')) continue;
        const pool = pools.get(String(c.poolId));
        const session = sessions.get(c.id);
        if (pool?.test || session?.purchaseKind === 'addon') continue;
        if (!pool || !session || session.status !== 'confirmed' || session.doubleCharge ||
            session.purchaseKind !== 'pool' || session.poolId !== c.poolId || c.stripeSessionId !== c.id ||
            typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount <= 0) {
            unresolved++;
            continue;
        }
        purchases++;
        cents += Math.round(c.amount * 100);
    }
    return {
        registrations: accounts.filter(inside).length,
        poolsCreated: [...pools.values()].filter(p => !p.test && inside(p.at)).length,
        confirmedInitialPurchases: purchases, grossUSD: cents / 100, unresolved,
    };
}

async function main() {
    const args = process.argv.slice(2);
    const dates = boundaries(args);
    if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw Error();
    // Reuse the operator's Firebase CLI login. Never log credentials, IDs or user data.
    const require = createRequire(import.meta.url);
    const auth = require('firebase-tools/lib/auth');
    const account = auth.getGlobalDefaultAccount();
    const token = await auth.getAccessToken(account.tokens.refresh_token, account.tokens.scopes || []);
    if (!token.access_token) throw Error();
    const { initializeApp } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    const app = initializeApp({ projectId, credential: { getAccessToken: async () =>
        ({ access_token: token.access_token, expires_in: 300 }) } });
    // Resolve both from the same dependency tree so Firestore recognizes its OAuth client.
    const fromFunctions = createRequire(new URL('../functions/package.json', import.meta.url));
    const { OAuth2Client } = fromFunctions('google-auth-library');
    const client = new OAuth2Client();
    const { Firestore } = fromFunctions('@google-cloud/firestore');
    const db: import('@google-cloud/firestore').Firestore = new Firestore({ projectId, authClient: client });
    client.setCredentials({ access_token: token.access_token });
    const accounts: number[] = [];
    let cursor: string | undefined;
    do {
        const page = await getAuth(app).listUsers(1000, cursor);
        for (const u of page.users) {
            const at = Date.parse(u.metadata.creationTime);
            if (!Number.isFinite(at)) throw Error();
            accounts.push(at);
        }
        cursor = page.pageToken;
    } while (cursor);
    const pools = new Map<string, {at: number; test: boolean}>();
    for (const doc of (await db.collection('pools').select('simRunId', 'season', 'type', 'seasonType', 'isTestPool').get()).docs) {
        pools.set(doc.id, { at: doc.createTime.toMillis(), test: isTestPool(doc.data(), doc.id) });
    }
    const charges = (await db.collection('billingCharges').where('createdAt', '>=', new Date(dates[0]))
        .where('createdAt', '<', new Date(dates[2])).select('kind','amount','poolId','stripeSessionId','createdAt').get())
        .docs.map(d => ({ ...d.data(), id: d.id, at: d.get('createdAt').toMillis() }));
    const sessions = new Map<string, Row>();
    for (const c of charges) {
        if (!c.id.startsWith('cs_live_')) continue;
        const matches = await db.collection('checkoutSessions').where('sessionId','==',c.id)
            .select('purchaseKind','poolId','status','doubleCharge').limit(2).get();
        if (matches.size === 1) sessions.set(c.id, matches.docs[0].data());
    }
    await db.terminate();
    console.log(JSON.stringify([0,1].map(i => ({ from: args[i], untilExclusive: args[i+1],
        ...summarize(dates[i],dates[i+1],accounts,pools,charges,sessions) })), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(() => {
        console.error('Production totals unavailable. Check week boundaries, dependencies and existing Firebase CLI access.');
        process.exitCode = 1;
    });
}
