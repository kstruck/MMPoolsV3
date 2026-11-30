import React, { useEffect } from 'react';
import { Bell, CheckCircle, Clock, Sparkles, Trash2, MapPin } from 'lucide-react';
import type { GameState } from '../../types';

interface WizardStepRemindersProps {
    gameState: GameState;
    updateConfig: (updates: Partial<GameState>) => void;
}

export const WizardStepReminders: React.FC<WizardStepRemindersProps> = ({ gameState, updateConfig }) => {
    // Safe access with defaults to prevent crashes
    const defaultReminders = {
        payment: { enabled: false, graceMinutes: 60, repeatEveryHours: 24, notifyUsers: false, autoRelease: false, autoReleaseHours: 24 },
        lock: { enabled: true, scheduleMinutes: [60, 30, 15], lockAt: undefined as number | undefined },
        winner: { enabled: true, channels: ['email'] as ('email' | 'in-app')[], includeDigits: true, includeCharityImpact: true }
    };

    const safeReminders = {
        payment: { ...defaultReminders.payment, ...(gameState.reminders?.payment || {}) },
        lock: { ...defaultReminders.lock, ...(gameState.reminders?.lock || {}) },
        winner: { ...defaultReminders.winner, ...(gameState.reminders?.winner || {}) }
    };

    // Auto-set lock time to 15 minutes before kickoff when game is linked and no lockAt is set
    useEffect(() => {
        if (gameState.scores.startTime && !gameState.reminders?.lock?.lockAt) {
            const startTime = new Date(gameState.scores.startTime).getTime();
            const lockAt15MinsBefore = startTime - (15 * 60 * 1000); // 15 minutes before
            updateConfig({
                reminders: {
                    ...safeReminders,
                    lock: { ...safeReminders.lock, enabled: true, lockAt: lockAt15MinsBefore }
                }
            });
        }
    }, [gameState.scores.startTime]); // eslint-disable-line react-hooks/exhaustive-deps


    return (
        <div className="space-y-6 animate-in slide-in-from-right duration-200">
            <div className="bg-surface border border-line rounded-xl p-6">
                <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-2 flex items-center gap-2">
                    <Bell size={20} className="text-gold-700 dark:text-gold-400" /> Payment Reminders
                </h3>
                <p className="text-muted text-sm mb-6">Automate follow-ups for unpaid squares.</p>

                <div className="space-y-4">
                    <label className="flex items-center justify-between cursor-pointer p-3 bg-card rounded-lg border border-line hover:border-navy-600 transition-colors">
                        <div>
                            <span className="font-display font-bold uppercase text-[color:var(--text)] block">Enable Auto-Reminders</span>
                            <span className="text-xs text-faint">System checks every 15 mins for unpaid reservations.</span>
                        </div>
                        <input
                            type="checkbox"
                            checked={safeReminders.payment.enabled}
                            onChange={(e) => updateConfig({ reminders: { ...safeReminders, payment: { ...safeReminders.payment, enabled: e.target.checked } } })}
                            className="size-6 rounded-[5px] border-[1.5px] border-line bg-page checked:bg-navy-800 checked:border-navy-800 accent-navy-800 focus:ring-navy-600"
                        />
                    </label>

                    {safeReminders.payment.enabled && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-2">
                            <div>
                                <label htmlFor="wizardstepreminders-grace-period-minutes-64" className="block font-display font-bold uppercase text-[12px] tracking-[0.08em] text-[color:var(--text)] mb-1.5">Grace Period (Minutes)</label>
                                <input id="wizardstepreminders-grace-period-minutes-64"
                                    type="number"
                                    value={safeReminders.payment.graceMinutes}
                                    onChange={(e) => updateConfig({ reminders: { ...safeReminders, payment: { ...safeReminders.payment, graceMinutes: parseInt(e.target.value) || 0 } } })}
                                    className="num w-full rounded-md border-[1.5px] border-line bg-page px-3.5 py-2.5 font-body text-[15px] text-[color:var(--text)] transition-colors focus:border-navy-600 focus:bg-surface focus:outline-none"
                                />
                                <p className="text-[10px] text-faint mt-1">Wait time after reservation before detailed reminder.</p>
                            </div>
                            <div>
                                <label htmlFor="wizardstepreminders-repeat-every-hours-74" className="block font-display font-bold uppercase text-[12px] tracking-[0.08em] text-[color:var(--text)] mb-1.5">Repeat Every (Hours)</label>
                                <input id="wizardstepreminders-repeat-every-hours-74"
                                    type="number"
                                    value={safeReminders.payment.repeatEveryHours}
                                    onChange={(e) => updateConfig({ reminders: { ...safeReminders, payment: { ...safeReminders.payment, repeatEveryHours: parseInt(e.target.value) || 0 } } })}
                                    className="num w-full rounded-md border-[1.5px] border-line bg-page px-3.5 py-2.5 font-body text-[15px] text-[color:var(--text)] transition-colors focus:border-navy-600 focus:bg-surface focus:outline-none"
                                />
                                <p className="text-[10px] text-faint mt-1">Frequency of follow-up emails.</p>
                            </div>

                            {/* Notify Users Toggle */}
                            <label className="md:col-span-2 flex items-center gap-3 cursor-pointer p-3 bg-card rounded-lg border border-line">
                                <input
                                    type="checkbox"
                                    checked={safeReminders.payment.notifyUsers}
                                    onChange={(e) => updateConfig({ reminders: { ...safeReminders, payment: { ...safeReminders.payment, notifyUsers: e.target.checked } } })}
                                    className="size-5 rounded-[5px] border-[1.5px] border-line bg-page checked:bg-navy-800 checked:border-navy-800 accent-navy-800 focus:ring-navy-600"
                                />
                                <span className="text-sm text-muted">Also email the <strong className="text-[color:var(--text)]">Participants</strong> directly (not just Host summary)</span>
                            </label>

                            {/* Auto-Release Configuration */}
                            <div className="md:col-span-2 pt-4 border-t border-line mt-2">
                                <label className="flex items-center justify-between p-2 mb-2">
                                    <div>
                                        <span className="font-display font-bold uppercase text-muted block flex items-center gap-2">
                                            <Trash2 size={14} /> Auto-Release Unpaid Squares
                                        </span>
                                        {/* NOT AVAILABLE, and it never was: the job that would do
                                            this has never released a square, and running it as written
                                            could release one that was paid for (PLAN-SQUARES-REOPEN K6).
                                            It can be switched OFF if an older pool has it on, not on. */}
                                        <span className="text-xs text-faint" data-testid="auto-release-note">
                                            Not available yet. Unpaid squares are not released automatically — release one yourself on the Players tab.
                                        </span>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={safeReminders.payment.autoRelease}
                                        disabled={!safeReminders.payment.autoRelease}
                                        onChange={(e) => updateConfig({ reminders: { ...safeReminders, payment: { ...safeReminders.payment, autoRelease: e.target.checked } } })}
                                        className="size-5 rounded-[5px] border-[1.5px] border-line bg-page checked:bg-brandred-600 checked:border-brandred-600 accent-brandred-600 focus:ring-brandred-500"
                                    />
                                </label>

                                {safeReminders.payment.autoRelease && (
                                    <div className="pl-4 animate-in fade-in">
                                        <label className="block font-display font-bold uppercase text-[12px] tracking-[0.08em] text-[color:var(--text)] mb-1.5">Release After (Hours)</label>
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="number"
                                                value={safeReminders.payment.autoReleaseHours || 24}
                                                onChange={(e) => updateConfig({ reminders: { ...safeReminders, payment: { ...safeReminders.payment, autoReleaseHours: parseInt(e.target.value) || 0 } } })}
                                                className="num w-24 rounded-md border-[1.5px] border-line bg-page px-3.5 py-2.5 font-body text-[15px] text-[color:var(--text)] transition-colors focus:border-brandred-500 focus:outline-none"
                                            />
                                            <span className="text-xs text-faint">hours from reservation time.</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <div className="bg-surface border border-line rounded-xl p-6">
                <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-2 flex items-center gap-2">
                    <Clock size={20} className="text-brandred-600" /> Auto-Lock & Number Generation
                </h3>
                <p className="text-muted text-sm mb-6">Automatically lock the grid and reveal numbers.</p>

                <div className="space-y-4">
                    <label className="flex items-center gap-2 cursor-pointer p-2 hover:bg-surface rounded mb-2 border border-transparent hover:border-line transition-ui">
                        <input
                            type="checkbox"
                            checked={safeReminders.lock.enabled}
                            onChange={(e) => updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, enabled: e.target.checked } } })}
                            className="size-5 rounded-[5px] border-[1.5px] border-line bg-page checked:bg-navy-800 checked:border-navy-800 accent-navy-800 focus:ring-navy-600"
                        />
                        <div>
                            <span className="text-sm font-display font-bold uppercase text-[color:var(--text)] block">Enable Auto-Lock System</span>
                            <span className="text-xs text-faint">If disabled, the pool will NEVER auto-lock.</span>
                        </div>
                    </label>

                    <div className={`bg-card p-4 rounded-lg border border-line ${!safeReminders.lock.enabled ? 'opacity-50 pointer-events-none grayscale' : ''}`}>
                        <label htmlFor="wizardstepreminders-trigger-time-160" className="block font-display font-bold uppercase text-[12px] tracking-[0.08em] text-[color:var(--text)] mb-2">Trigger Time</label>
                        <select id="wizardstepreminders-trigger-time-160"
                            className="w-full rounded-md border-[1.5px] border-line bg-page px-3.5 py-3 font-body text-[15px] text-[color:var(--text)] mb-4 cursor-pointer transition-colors focus:border-navy-600 focus:bg-surface focus:outline-none"
                            onChange={(e) => {
                                const val = e.target.value;
                                if (val === 'manual') {
                                    updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, lockAt: undefined } } });
                                } else if (val === 'custom') {
                                    // Default to Game Start Time if available, otherwise Now + 1 Hour
                                    let defaultTime = new Date();
                                    if (gameState.scores.startTime) {
                                        defaultTime = new Date(gameState.scores.startTime);
                                    } else {
                                        defaultTime.setMinutes(defaultTime.getMinutes() + 60);
                                    }
                                    updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, enabled: true, lockAt: defaultTime.getTime() } } });
                                } else {
                                    const offsetMins = parseInt(val);
                                    if (gameState.scores.startTime) {
                                        const start = new Date(gameState.scores.startTime).getTime();
                                        updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, enabled: true, lockAt: start - (offsetMins * 60 * 1000) } } });
                                    }
                                }
                            }}
                            value={
                                !safeReminders.lock.lockAt ? 'manual' :
                                    gameState.scores.startTime && Math.abs(safeReminders.lock.lockAt - (new Date(gameState.scores.startTime).getTime() - 3600000)) < 10000 ? '60' :
                                        gameState.scores.startTime && Math.abs(safeReminders.lock.lockAt - (new Date(gameState.scores.startTime).getTime() - 1800000)) < 10000 ? '30' :
                                            gameState.scores.startTime && Math.abs(safeReminders.lock.lockAt - (new Date(gameState.scores.startTime).getTime() - 900000)) < 10000 ? '15' :
                                                gameState.scores.startTime && Math.abs(safeReminders.lock.lockAt - (new Date(gameState.scores.startTime).getTime() - 300000)) < 10000 ? '5' :
                                                    'custom'
                            }
                        >
                            <option value="manual">Manual (I will click 'Lock')</option>
                            <option value="60" disabled={!gameState.scores.startTime}>1 Hour Before Kickoff</option>
                            <option value="30" disabled={!gameState.scores.startTime}>30 Minutes Before Kickoff</option>
                            <option value="15" disabled={!gameState.scores.startTime}>15 Minutes Before Kickoff</option>
                            <option value="5" disabled={!gameState.scores.startTime}>5 Minutes Before Kickoff</option>
                            <option value="custom">Custom Date & Time...</option>
                        </select>

                        {safeReminders.lock.lockAt && (
                            <div className="animate-in fade-in slide-in-from-top-2 border-t border-line pt-4 mt-2">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="wizardstepreminders-date-205" className="text-[10px] text-faint uppercase font-display font-bold tracking-[0.08em] mb-1 block">Date</label>
                                        <input id="wizardstepreminders-date-205"
                                            type="date"
                                            value={(() => {
                                                // Fix: Use LOCAL date, not UTC (toISOString uses UTC)
                                                const d = new Date(safeReminders.lock.lockAt);
                                                const year = d.getFullYear();
                                                const month = String(d.getMonth() + 1).padStart(2, '0');
                                                const day = String(d.getDate()).padStart(2, '0');
                                                return `${year}-${month}-${day}`;
                                            })()}
                                            onChange={(e) => {
                                                if (!e.target.value) return;
                                                const [y, m, d] = e.target.value.split('-').map(Number);
                                                const current = new Date(safeReminders.lock.lockAt!);
                                                current.setFullYear(y);
                                                current.setMonth(m - 1);
                                                current.setDate(d);
                                                updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, lockAt: current.getTime() } } });
                                            }}
                                            className="num w-full rounded-md border-[1.5px] border-line bg-page px-3.5 py-2.5 font-body text-[15px] text-[color:var(--text)] outline-none transition-colors focus:border-navy-600 focus:bg-surface"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] text-faint uppercase font-display font-bold tracking-[0.08em] mb-1 block">Time</label>
                                        <div className="flex bg-page border-[1.5px] border-line rounded-md px-1">
                                            <select
                                                className="num bg-transparent text-[color:var(--text)] outline-none text-center font-bold font-mono py-2 flex-1"
                                                value={(() => {
                                                    let h = new Date(safeReminders.lock.lockAt!).getHours();
                                                    if (h === 0) h = 12;
                                                    else if (h > 12) h -= 12;
                                                    return h;
                                                })()}
                                                onChange={(e) => {
                                                    const newH = parseInt(e.target.value);
                                                    const current = new Date(safeReminders.lock.lockAt!);
                                                    const isPM = current.getHours() >= 12;
                                                    let h = newH;
                                                    if (isPM && newH !== 12) h += 12;
                                                    if (!isPM && newH === 12) h = 0;
                                                    current.setHours(h);
                                                    updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, lockAt: current.getTime() } } });
                                                }}
                                            >
                                                {Array.from({ length: 12 }, (_, i) => i + 1).map(h => <option key={h} value={h} className="bg-surface text-[color:var(--text)]">{h}</option>)}
                                            </select>
                                            <span className="py-2 text-faint num">:</span>
                                            <select
                                                className="num bg-transparent text-[color:var(--text)] outline-none text-center font-bold font-mono py-2 flex-1"
                                                value={Math.floor(new Date(safeReminders.lock.lockAt).getMinutes() / 5) * 5}
                                                onChange={(e) => {
                                                    const m = parseInt(e.target.value);
                                                    const current = new Date(safeReminders.lock.lockAt!);
                                                    current.setMinutes(m);
                                                    updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, lockAt: current.getTime() } } });
                                                }}
                                            >
                                                {Array.from({ length: 12 }, (_, i) => i * 5).map(m => <option key={m} value={m} className="bg-surface text-[color:var(--text)]">{m.toString().padStart(2, '0')}</option>)}
                                            </select>
                                            <select
                                                className="bg-transparent text-navy-600 dark:text-gold-400 outline-none font-bold py-2 pl-2"
                                                value={new Date(safeReminders.lock.lockAt).getHours() >= 12 ? 'PM' : 'AM'}
                                                onChange={(e) => {
                                                    const isPM = e.target.value === 'PM';
                                                    const current = new Date(safeReminders.lock.lockAt!);
                                                    let h = current.getHours();
                                                    if (isPM && h < 12) h += 12;
                                                    if (!isPM && h >= 12) h -= 12;
                                                    current.setHours(h);
                                                    updateConfig({ reminders: { ...safeReminders, lock: { ...safeReminders.lock, lockAt: current.getTime() } } });
                                                }}
                                            >
                                                <option value="AM" className="bg-surface text-[color:var(--text)]">AM</option>
                                                <option value="PM" className="bg-surface text-[color:var(--text)]">PM</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                                <p className="text-[10px] text-[#0F7B4A] mt-2 flex items-center gap-1">
                                    <CheckCircle size={10} /> Grid will automatically lock and numbers will be generated at this time.
                                </p>
                                <p className="text-[10px] text-faint mt-1 flex items-center gap-1">
                                    <MapPin size={10} className="shrink-0" /> Times shown in your local timezone: <span className="num font-mono text-muted">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span> <br />
                                    (Server Time: <span className="num">{new Date().toLocaleTimeString([], { timeZoneName: 'short' })}</span>)
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <div className="bg-surface border border-line rounded-xl p-6">
                <h3 className="font-display font-bold uppercase text-xl text-[color:var(--text)] mb-2 flex items-center gap-2">
                    <Sparkles size={20} className="text-gold-700 dark:text-gold-400" /> Winner Announcements
                </h3>
                <p className="text-muted text-sm mb-6">Instant alerts when a quarter closes.</p>
                <div className="space-y-4">
                    <label className="flex items-center justify-between cursor-pointer p-3 bg-card rounded-lg border border-line hover:border-navy-600 transition-colors">
                        <div>
                            <span className="font-display font-bold uppercase text-[color:var(--text)] block">Enable Winner Emails</span>
                            <span className="text-xs text-faint">Auto-email all participants when a winner is calculated.</span>
                        </div>
                        <input
                            type="checkbox"
                            checked={safeReminders.winner.enabled}
                            onChange={(e) => updateConfig({ reminders: { ...safeReminders, winner: { ...safeReminders.winner, enabled: e.target.checked } } })}
                            className="size-6 rounded-[5px] border-[1.5px] border-line bg-page checked:bg-navy-800 checked:border-navy-800 accent-navy-800 focus:ring-navy-600"
                        />
                    </label>
                    {safeReminders.winner.enabled && (
                        <div className="grid grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-2 p-3 bg-card rounded-lg border border-line">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={safeReminders.winner.includeDigits}
                                    onChange={(e) => updateConfig({ reminders: { ...safeReminders, winner: { ...safeReminders.winner, includeDigits: e.target.checked } } })}
                                    className="size-5 rounded-[5px] bg-page border-[1.5px] border-line checked:bg-navy-800 checked:border-navy-800 accent-navy-800"
                                />
                                <span className="text-sm text-muted">Include Winning Digits</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={safeReminders.winner.includeCharityImpact}
                                    onChange={(e) => updateConfig({ reminders: { ...safeReminders, winner: { ...safeReminders.winner, includeCharityImpact: e.target.checked } } })}
                                    className="size-5 rounded-[5px] bg-page border-[1.5px] border-line checked:bg-navy-800 checked:border-navy-800 accent-navy-800"
                                />
                                <span className="text-sm text-muted">Include Charity Impact</span>
                            </label>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
