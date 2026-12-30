import { HttpsError } from "firebase-functions/v2/https";

/**
 * PLAN-INVOICE-CHECKOUT-AMOUNT 3.3 and 3.4. A hosting checkout goes on only for
 * an amount that the buyer's screen showed.
 *
 * `expectedTotal` is the total the screen printed, in dollars. `serverPrice` is
 * the quote the server has just computed. They are compared in whole cents, so
 * a float such as 28.999999 is 29.
 *
 * - They differ: refused with `details.reason === 'price-changed'` and the
 *   server's amount, so the screen can show it and ask again.
 * - No `expectedTotal` and something to pay: refused. That request comes from a
 *   page loaded before the screens sent the field. Such a page could print FREE
 *   for an old-style credit, take off "Previous payments", or hold a coupon
 *   that has since ended, and the server cannot tell which. A reload gives the
 *   current screen.
 * - No `expectedTotal` and nothing to pay: allowed. Nothing is charged.
 *
 * Throws before any write. Call it before the free path, the Stripe gate and
 * the reservation transaction.
 */
export function assertShownAmount(expectedTotal: number | undefined, serverPrice: number): void {
    const serverCents = Math.round(serverPrice * 100);
    if (expectedTotal === undefined) {
        if (serverCents > 0) {
            throw new HttpsError(
                "failed-precondition",
                "The price on this page is out of date. Reload the page to see the current price.",
                { reason: "amount-not-confirmed" },
            );
        }
        return;
    }
    if (Math.round(expectedTotal * 100) !== serverCents) {
        throw new HttpsError(
            "failed-precondition",
            `The price changed to $${serverPrice.toFixed(2)}. Check it and confirm again.`,
            { reason: "price-changed", total: serverPrice },
        );
    }
}
