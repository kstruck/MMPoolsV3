/**
 * Does the invitation page (`/join/:poolId`) enroll a visitor in this pool?
 *
 * Only the NFL season formats. `joinNFLPool` is their join. A Squares, Bracket,
 * Props or Playoff pool is entered on the pool's own page, so the invitation
 * page opens that page and never calls the NFL join for it.
 *
 * A pool with no `type` is an old Squares pool, so it is not joined here.
 */
const JOINED_ON_THE_JOIN_PAGE: ReadonlySet<string> = new Set(['NFL_PICKEM', 'NFL_SURVIVOR', 'NFL_MARGIN']);

export function joinsOnJoinPage(pool: { type?: unknown } | null | undefined): boolean {
  return typeof pool?.type === 'string' && JOINED_ON_THE_JOIN_PAGE.has(pool.type);
}
