import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { SQUARES_FREE_PROMO } from '../config/season';
import { useSquaresFreeOffer } from '../hooks/useSquaresFreeOffer';
import { canAccessPoolCreation, canAccessSquaresCreation } from '../utils/auth';
import type { User } from '../types';

type Props = {
    user: User | null;
    onCreatePool: () => void;
    onCreateSquaresPool: () => void;
};

// Public guides are standalone HTML pages, so use ordinary links.
const guides = [
    ['/nfl-survivor/', 'NFL Survivor'],
    ['/nfl-pickem/', "NFL Pick’em"],
    ['/football-squares-generator/', 'Squares generator'],
    ['/football-squares-payout-calculator/', 'Payout calculator'],
] as const;

function HolidayOffer({ onStart }: { onStart: () => void }) {
    const free = useSquaresFreeOffer();
    if (!free) return null;
    return (
        <button type="button" onClick={onStart}
            className="py-1 text-left text-sm font-bold text-[#ff996b] underline underline-offset-4 hover:text-white">
            Host a Squares pool free through Jan 31
        </button>
    );
}

export function ScoreboardPoolInvite({ user, onCreatePool, onCreateSquaresPool }: Props) {
    // Retire the free claim after Jan 31, at midnight Mountain time even on a tab left open.
    const end = Date.parse('2027-02-01T00:00:00-07:00');
    const [inSeason, setInSeason] = useState(() => Date.now() < end);
    const showOffer = SQUARES_FREE_PROMO && canAccessSquaresCreation(user) && inSeason;
    useEffect(() => {
        if (!showOffer) return;
        let timer: ReturnType<typeof setTimeout>;
        function checkEnd() {
            const left = end - Date.now();
            if (left <= 0) setInSeason(false);
            else timer = setTimeout(checkEnd, Math.min(left, 86400000));
        }
        checkEnd();
        return () => clearTimeout(timer);
    }, [end, showOffer]);

    if (!canAccessPoolCreation(user)) return null;
    return (
        <section aria-labelledby="scoreboard-pool-title"
            className="mb-6 flex flex-col gap-2 rounded-xl bg-[#191915] px-4 py-3 font-body text-[#faf5e9] md:flex-row md:items-center md:justify-between md:gap-5 md:px-6">
            <div>
                <div className="flex flex-wrap items-center gap-x-4">
                    <h2 id="scoreboard-pool-title" className="font-poster text-2xl uppercase leading-tight">Watching with friends?</h2>
                    {showOffer && <HolidayOffer onStart={onCreateSquaresPool} />}
                </div>
                <div className="flex flex-wrap gap-x-4 text-sm">
                    {guides.map(([href, label]) => (
                        <a key={href} href={href} className="py-1 underline underline-offset-4 hover:text-[#ff996b]">{label}</a>
                    ))}
                </div>
            </div>
            <button type="button" onClick={onCreatePool}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-[#ff510e] px-5 font-extrabold text-[#191915] hover:bg-[#ff783e]">
                Create a football pool <ArrowRight size={18} aria-hidden="true" />
            </button>
        </section>
    );
}
