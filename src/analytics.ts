/**
 * Google Analytics start-up. It was an inline script in index.html, the only one
 * on the page, and so the only reason our own code needed `script-src
 * 'unsafe-inline'`. The gtag.js loader stays in index.html; it reads this queue
 * whichever of the two runs first.
 */
declare global {
    interface Window { dataLayer?: unknown[] }
}

export const GA_ID = 'G-V051BTG0JZ';

export function startAnalytics(): void {
    const queue = (window.dataLayer = window.dataLayer || []);
    // gtag.js only accepts the `arguments` object itself. An array is ignored.
    function gtag(..._args: unknown[]) {
        // eslint-disable-next-line prefer-rest-params
        queue.push(arguments);
    }
    gtag('js', new Date());
    gtag('config', GA_ID);
}
