import * as admin from "firebase-admin";

import { GameState } from "../types";
import { sendEmail } from "../reminders";
import { renderEmailHtml, escapeHtml } from "../emailStyles";
import { plainEmail } from "../schemas/reminderWaitlist";
import { readPaymentHandles } from "../shared/paymentHandles";
import { venmoProfileUrl } from "../shared/safeUrl";
import { wantsClaimEmail } from "../shared/squaresClaim";
import { scoreEventStrategy, hybridWeights, squaresPot, toCents, type PayoutPool } from "../shared/squaresPayouts";
import { takeQuota, HOUR_MS, DAY_MS } from "./callerQuota";
import { SITE_ORIGIN } from "./siteConfig";

/** Claim emails one network address can cause in an hour. */
export const CLAIM_EMAILS_PER_IP_HOUR = 20;
/** The pool's organizer types in other people's squares: one full grid. */
export const CLAIM_EMAILS_PER_ORGANIZER_HOUR = 100;
/** Claim emails one inbox can receive in a day. */
export const CLAIM_EMAILS_PER_INBOX_DAY = 10;

const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

function rulesHtml(pool: GameState, cost: number): string {
    const rules = [`Cost per square: ${money(cost)}`];
    const strategy = scoreEventStrategy(pool as PayoutPool);
    if (strategy === "equal_split") {
        rules.push("Every score pays: all score changes share the pot equally");
    } else if (strategy === "hybrid") {
        const w = hybridWeights(pool as PayoutPool);
        rules.push(`Every score pays: final ${w.final}%, halftime ${w.halftime}%, all other scores ${w.events}%`);
    } else {
        rules.push("Winners at the end of each quarter");
        rules.push(pool.ruleVariations?.quarterlyRollover
            ? "An unsold prize rolls into the next quarter"
            : "Unsold prizes do not roll over");
    }
    if (pool.ruleVariations?.reverseWinners) rules.push("Reverse winners: the square with the digits swapped shares each prize");
    if (pool.charity?.enabled) rules.push(`Charity: ${pool.charity.percentage}% of the pot goes to ${pool.charity.name || "charity"}`);
    return `<h3>Pool rules</h3><ul>${rules.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`;
}

function paymentHtml(pool: GameState, total: number): string {
    if (total <= 0) return "";
    const { venmo, ...others } = readPaymentHandles(pool as Parameters<typeof readPaymentHandles>[0]);
    const labels = { zelle: "Zelle", cashapp: "Cash App", paypal: "PayPal", googlePay: "Google Pay" } as const;
    const lines = venmo
        ? [`<strong>Venmo:</strong> <a href="${escapeHtml(venmoProfileUrl(venmo))}">@${escapeHtml(venmo.replace(/^@/, ""))}</a>`]
        : [];
    for (const [key, label] of Object.entries(labels) as [keyof typeof labels, string][]) {
        if (others[key]) lines.push(`<strong>${label}:</strong> ${escapeHtml(others[key])}`);
    }
    if (typeof pool.paymentInstructions === "string" && pool.paymentInstructions.trim()) {
        lines.push(escapeHtml(pool.paymentInstructions.trim()).replace(/\r?\n/g, "<br/>"));
    }
    return lines.length ? `<h3>How to pay the organizer</h3><p>${lines.join("<br/>")}</p>` : "";
}

/** Everything in here is typed by a person somewhere, so everything is escaped. */
export function renderClaimEmail(poolId: string, pool: GameState, squareIds: number[], playerName: string): string {
    const cost = toCents(Number(pool.costPerSquare));
    const total = squaresPot({ costPerSquare: cost, squares: squareIds.map(() => ({ owner: playerName })) }).gross;
    const count = `${squareIds.length} square${squareIds.length === 1 ? "" : "s"}`;
    return renderEmailHtml(
        "You're in the game!",
        `<p>Hi ${escapeHtml(playerName)},</p>
         <p>You claimed <strong>${count}</strong> in <strong>${escapeHtml(pool.name)}</strong>.</p>
         <p><strong>Your squares:</strong> ${squareIds.map((id) => `#${id}`).join(", ")}<br/>
         <strong>Total due:</strong> ${money(total)}</p>
         ${paymentHtml(pool, total)}
         ${rulesHtml(pool, cost)}`,
        `${SITE_ORIGIN}/pool/${encodeURIComponent(poolId)}`,
        "View Pool",
    );
}

/**
 * One email for one claim, to the address typed with it.
 *
 * NEVER THROWS. The squares are already reserved when this runs, so an email
 * problem must not be reported to the player as a failed claim.
 *
 * `reserveSquares` is public and the address is typed, so without the limits
 * this is an open mailer. Over a limit the claim stands and the email is skipped.
 */
export async function sendClaimEmail(db: admin.firestore.Firestore, claim: {
    poolId: string;
    pool: GameState;
    squareIds: number[];
    playerName: string;
    typedEmail: string | undefined;
    /** The signed-in caller's own address, when the sign-in proves it. */
    verifiedEmail: string | null;
    ip: string;
    /** The uid of the pool's organizer, when the organizer is the caller. */
    organizerUid: string | null;
}): Promise<void> {
    try {
        const { poolId, pool, squareIds, playerName, typedEmail, verifiedEmail, ip, organizerUid } = claim;
        if (squareIds.length === 0 || !wantsClaimEmail(pool)) return;
        const to = plainEmail.safeParse(typedEmail);
        if (!to.success) return;

        const allowed = await takeQuota(db, [
            organizerUid
                ? { bucket: "claim-email:organizer", key: organizerUid, max: CLAIM_EMAILS_PER_ORGANIZER_HOUR, windowMs: HOUR_MS }
                : { bucket: "claim-email:ip", key: ip, max: CLAIM_EMAILS_PER_IP_HOUR, windowMs: HOUR_MS },
            { bucket: "claim-email:to", key: to.data, max: CLAIM_EMAILS_PER_INBOX_DAY, windowMs: DAY_MS },
        ]);
        if (!allowed) {
            console.warn(`[squares] claim email skipped in pool ${poolId}: over the limit`);
            return;
        }
        // A receipt to the caller's own proven address goes out even after an
        // unsubscribe. A typed address proves nothing: there the opt-out wins, or
        // a stranger could mail somebody who asked us to stop.
        const isOwnAddress = verifiedEmail?.toLowerCase() === to.data.toLowerCase();
        await sendEmail(
            db, to.data, `Your squares in ${pool.name}`,
            renderClaimEmail(poolId, pool, squareIds, playerName),
            { poolId, reason: "SQUARES_CLAIMED", ...(isOwnAddress ? { transactional: true } : {}) },
        );
    } catch (err) {
        console.error("[squares] claim email failed", err);
    }
}
