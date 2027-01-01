// Central per-route SEO metadata. Consumed by <RouteSEO /> (mounted once at the
// router root) so every public page gets a unique title/description/canonical
// and structured data without editing each page component.
//
// NOTE: this drives Google (which renders JS) and the build-time prerender.
// Social crawlers (Facebook/Slack/etc.) do NOT run JS — per-page previews for
// them require prerendering these routes or a bot-rewrite. See README/SEO notes.

export const SITE_URL = 'https://www.marchmeleepools.com';
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.png`;

export interface RouteSeo {
    title: string;
    description: string;
    keywords?: string;
    schemas?: object[];
}

const homeSchemas = [
    {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        url: SITE_URL,
        name: 'March Melee Pools',
        description: 'Super Bowl Squares, NFL Playoff Challenge and Side Hustle Props pools online',
        potentialAction: {
            '@type': 'SearchAction',
            target: `${SITE_URL}/browse?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
        },
    },
    {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'March Melee Pools',
        applicationCategory: 'WebApplication',
        operatingSystem: 'Web',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        description: 'Online platform for private football squares, playoff and props pools',
        url: SITE_URL,
    },
    {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
            {
                '@type': 'Question',
                name: "How does a football squares pool work?",
                acceptedAnswer: { '@type': 'Answer', text: "Players claim squares on a 10x10 grid. Numbers are then assigned to each row and column at random. The last digit of each team's score picks the winning square." },
            },
            {
                '@type': 'Question',
                name: "What are Side Hustle Props?",
                acceptedAnswer: { '@type': 'Answer', text: "You write your own question sheet for a game or event. Players submit answers, you mark the correct ones, and the standings update." },
            },
            {
                '@type': 'Question',
                name: "What is the Playoff Challenge?",
                acceptedAnswer: { '@type': 'Answer', text: "You rank all 14 NFL playoff teams. Your teams earn points when they win, and later rounds pay more. You can start one from the pool picker until the playoffs begin." },
            },
        ],
    },
    // Organization is emitted statically in index.html — not repeated here.
];

// Path → metadata. Keys are exact pathnames (no trailing slash except root).
export const SEO_CONFIG: Record<string, RouteSeo> = {
    '/': {
        title: 'Office Football Pools & Super Bowl Squares | March Melee Pools',
        description: 'Run an office football pool with friends, family or coworkers. Explore Super Bowl Squares, playoff picks and custom props, or browse public pools.',
        keywords: 'Super Bowl Squares, football squares, NFL Playoff Challenge, Side Hustle Props, Super Bowl prop bets, Office Football Pools, Online Pool Manager',
        schemas: homeSchemas,
    },
    '/gameday-squares': {
        title: 'Super Bowl Squares & Football Squares Pools - March Melee Pools',
        description: 'Create free Super Bowl squares and football squares pools with automatic random number assignment, live scoring, and per-quarter payouts. Run your office grid in minutes.',
        keywords: 'Super Bowl Squares, football squares, gameday squares, squares pool, office squares grid',
    },
    '/march-madness': {
        title: 'March Madness Bracket Pool Manager | March Melee Pools',
        description: 'Compare scoring options, try a sample bracket and learn how to invite players before the tournament starts.',
        keywords: 'March Madness bracket pool, NCAA bracket challenge, bracket pool host, office bracket pool',
    },
    '/nfl-playoffs': {
        title: 'NFL Playoff Challenge Pool Hosting | March Melee Pools',
        description: 'See how ranked teams and round multipliers determine points, when the field opens and how to follow the standings.',
        keywords: 'NFL playoff pool, NFL Playoff Challenge, playoff ranking pool, playoff pick pool',
    },
    '/pricing': {
        title: 'Sports Pool Hosting Fees & Estimator | March Melee Pools',
        description: 'Compare hosting fees by format and group size, check what counts as an entry and estimate extras before you create a pool.',
        keywords: 'sports pool pricing, pool hosting cost, squares pool fee',
    },
    '/about': {
        title: 'About March Melee Pools',
        description: 'Learn what March Melee Pools provides, who runs each pool and where to get help.',
    },
    '/charity': {
        title: 'Charity Sports Pool Hosting | March Melee Pools',
        description: 'See a fundraiser budget, separate the charity share from prizes and learn what the organizer needs to track.',
        keywords: 'charity sports pool, fundraiser football pool, charity squares',
    },
    '/features': {
        title: 'Sports Pool Commissioner Tools | March Melee Pools',
        description: 'Follow a commissioner from invitations to results with examples of entry tracking and winner explanations.',
        keywords: 'sports pool features, live scoring, pool manager tools',
    },
    '/how-it-works': {
        title: 'Sports Pool Rules & Help Center | March Melee Pools',
        description: 'Find the next step for your role, check the rules for your format and troubleshoot invitations or missing picks.',
        keywords: 'how to run a sports pool, how to host squares, how to run a bracket pool',
    },
    '/browse': {
        title: 'Browse Public Sports Pools | March Melee Pools',
        description: 'Search public listings by game and availability, or learn how to reopen a private invitation.',
        keywords: 'join public sports pool, find squares pool, open bracket pool',
    },
    '/scoreboard': {
        title: 'Live NFL & College Football Scores | March Melee Pools',
        description: 'Follow live NFL, college football and NCAA basketball scores from ESPN. Check final scores and upcoming games, or start a football pool with friends.',
        keywords: 'live NFL scoreboard, NFL scores',
    },
    '/odds/super-bowl-squares': {
        title: 'Super Bowl Squares Odds by Quarter | March Melee Pools',
        description: 'Compare the winning digits at five scoring checkpoints in Super Bowls 50–59. Explore each game, check overtime scores and download the data.',
        keywords: 'Super Bowl squares odds, best squares numbers, squares payout odds',
    },
    '/contact': {
        title: 'Contact March Melee Pools Support',
        description: 'Find out when to contact your commissioner and how to report an account or site issue.',
    },
    '/privacy': {
        title: 'March Melee Pools Privacy Policy',
        description: 'Read the current privacy policy and find the contact listed for privacy questions.',
    },
    '/terms': {
        title: 'March Melee Pools Terms of Service',
        description: 'Read the current terms governing use of March Melee Pools.',
    },
};

// Default for any path not explicitly configured — private/app routes are
// treated as noindex so they never compete in search or get a wrong canonical.
export function getSeoForPath(pathname: string): { seo: RouteSeo; noindex: boolean } {
    const key = pathname !== '/' && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    const seo = SEO_CONFIG[key];
    if (seo) return { seo, noindex: false };
    return {
        seo: {
            title: 'March Melee Pools',
            description: 'Host and manage NFL pools, Super Bowl squares, and March Madness brackets.',
        },
        noindex: true,
    };
}
