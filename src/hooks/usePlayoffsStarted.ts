import { useEffect, useState } from 'react';
import { FIRST_PLAYOFF_KICKOFF_MS } from '../config/playoffSchedule';
import { now as serverNow, syncServerClock } from '../utils/serverClock';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Only the last day before the kickoff and the first day after it need the
 * server's clock. Outside them the device's is good enough, and the home page
 * does not call `getServerTime` for every visitor all season.
 */
const isNear = () => Math.abs(Date.now() - FIRST_PLAYOFF_KICKOFF_MS) < DAY_MS;
const hasStarted = () => (isNear() ? serverNow() : Date.now()) >= FIRST_PLAYOFF_KICKOFF_MS;

/**
 * Has the first Wild Card game kicked off? Members cannot start a Playoff
 * Challenge after it: they would rank teams while watching them play. Turns
 * true on an open page too.
 *
 * This only labels and disables the way in. `playoffWizardSchema` is what stops
 * a launch, and the server refuses a new pool once the season has a result. The
 * `/create/playoff` route does not ask it on purpose: that would close the
 * wizard on a commissioner who is paying for a pool that already exists.
 */
export function usePlayoffsStarted(): boolean {
  const [started, setStarted] = useState(hasStarted);
  useEffect(() => {
    const check = () => setStarted(hasStarted());
    if (isNear()) void syncServerClock().then(check);
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, []);
  return started;
}
