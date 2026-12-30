#!/usr/bin/env node
// Census for PLAN-NFL-JOIN-TYPE-GUARD decision G3 — READ-ONLY. Prints TOTALS
// ONLY: no pool id, no user id, no name, no email.
//
// Question: how many Member Records (`pools/{id}/members/{uid}`) sit on a pool
// that is NOT an NFL season pool? `joinNFLPoolInternal` wrote one for a pool of
// any type until the type guard, so such a record is a candidate wrong
// enrollment. It is a CANDIDATE only: this script cannot tell which code path
// wrote a record.
//
// Second question: how many pools have a missing or unknown `type`? The guard
// refuses those, so a real NFL pool among them would stop accepting joins.
//
//   GOOGLE_APPLICATION_CREDENTIALS=<key.json> node functions/scripts/censusNonNflMembers.mjs
// or against the emulator with FIRESTORE_EMULATOR_HOST set. Never writes.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const admin = require('firebase-admin');
if (process.env.FIRESTORE_EMULATOR_HOST) admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-mmp' });
else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) admin.initializeApp({ credential: admin.credential.applicationDefault(), projectId: process.env.GCLOUD_PROJECT || 'gridiron-gamble-uzuqo' });
else { console.error('Set GOOGLE_APPLICATION_CREDENTIALS (or FIRESTORE_EMULATOR_HOST). This script never writes.'); process.exit(2); }
const db = admin.firestore();

const NFL = new Set(['NFL_PICKEM', 'NFL_SURVIVOR', 'NFL_MARGIN']);
const KNOWN = new Set(['SQUARES', 'BRACKET', 'NFL_PLAYOFFS', 'PROPS', ...NFL]);

const snap = await db.collection('pools').select('type', 'simRunId', 'isTestPool', 'season', 'participantIds').get();

const rows = new Map(); // label -> totals
const row = (label) => {
  if (!rows.has(label)) rows.set(label, { pools: 0, testPools: 0, poolsWithMembers: 0, memberDocs: 0, participantRole: 0, memberDocsNotInParticipantIds: 0, looksNfl: 0 });
  return rows.get(label);
};

for (const doc of snap.docs) {
  const d = doc.data();
  const type = typeof d.type === 'string' ? d.type : null;
  const label = type === null ? '(missing type)' : KNOWN.has(type) ? type : '(unknown type)';
  const r = row(label);
  r.pools += 1;
  if (doc.id.startsWith('sim-') || d.simRunId || d.isTestPool === true) r.testPools += 1;
  if (NFL.has(type)) continue; // an NFL pool's Member Records are expected
  // A typeless pool that carries an NFL `season` is the one the guard could hurt.
  if (label !== type && d.season != null) r.looksNfl += 1;
  const members = await doc.ref.collection('members').select('role').get();
  if (members.size === 0) continue;
  r.poolsWithMembers += 1;
  r.memberDocs += members.size;
  const ids = new Set(Array.isArray(d.participantIds) ? d.participantIds : []);
  for (const m of members.docs) {
    // Pool creation writes the owner's own record for every pool type; the NFL
    // join is the path that stamps role PARTICIPANT.
    if (m.get('role') === 'PARTICIPANT') r.participantRole += 1;
    if (!ids.has(m.id)) r.memberDocsNotInParticipantIds += 1;
  }
}

console.log(`pools scanned ${snap.size} | ${new Date().toISOString()}`);
console.log('type | pools | of which test | non-NFL pools with a Member Record | Member Records | of which role PARTICIPANT | of which uid not in participantIds | typeless with a season');
for (const [label, r] of [...rows.entries()].sort()) {
  console.log(`${label} | ${r.pools} | ${r.testPools} | ${NFL.has(label) ? 'n/a' : r.poolsWithMembers} | ${NFL.has(label) ? 'n/a' : r.memberDocs} | ${NFL.has(label) ? 'n/a' : r.participantRole} | ${NFL.has(label) ? 'n/a' : r.memberDocsNotInParticipantIds} | ${r.looksNfl}`);
}
console.log('Read-only. A role-PARTICIPANT Member Record on a non-NFL pool is a CANDIDATE wrong enrollment, not a proven one.');
