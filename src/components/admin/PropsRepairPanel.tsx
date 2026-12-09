import React, { useState } from 'react';
import { dbService, type PropsRepairResult } from '../../services/dbService';
import { useToast } from '../ui/Toast';
import { repairPoolLine } from './propsRepairReport';

/**
 * Super Admin control for `repairPropsPools` (PLAN-SIDE-HUSTLE-READY). The
 * server writes nothing on a dry run. "Apply" stays off until a dry run of the
 * same target has been read, and asks first.
 */
export const PropsRepairPanel: React.FC = () => {
    const toast = useToast();
    const [poolId, setPoolId] = useState('');
    const [busy, setBusy] = useState(false);
    const [report, setReport] = useState<PropsRepairResult | null>(null);
    /** The target the dry run on screen was for. Apply is allowed for that target only. */
    const [reportTarget, setReportTarget] = useState<string | null>(null);
    /** Where the page on screen started (the server pages stand-alone pools by id). */
    const [pageStart, setPageStart] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);

    const target = poolId.trim();
    const canApply = !busy && report !== null && report.dryRun && reportTarget === target && report.needingRepair > 0;

    const run = async (apply: boolean, startAfter: string | undefined = undefined) => {
        if (apply) {
            if (!canApply) return;
            const ok = await toast.confirm({
                title: 'Apply the repair?',
                message: `This writes to ${report!.needingRepair} pool(s). It changes question ids, card answers, scores and card counts.`,
                danger: true,
            });
            if (!ok) return;
        }
        setBusy(true);
        setError(null);
        try {
            // Apply writes the SAME page the dry run on screen read.
            const from = apply ? pageStart : startAfter;
            const result = await dbService.repairPropsPools({ apply, ...(target ? { poolId: target } : {}), ...(from ? { startAfter: from } : {}) });
            setReport(result);
            setReportTarget(target);
            setPageStart(from);
            if (apply) toast.success(`Repair applied to ${result.needingRepair} pool(s).`);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'The repair did not run.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="bg-card p-6 rounded-xl border border-line shadow-card">
            <h3 className="text-xl font-display font-bold uppercase tracking-[0.05em] mb-1">Repair old Side Hustle pools</h3>
            <p className="text-sm text-muted mb-4">
                For pools made before questions had ids. Do a dry run first: it writes nothing and shows what would change.
                Leave the pool id empty to check stand-alone pools (one page at a time). An add-on on another pool type needs its pool id.
            </p>
            <div className="flex flex-col md:flex-row gap-2">
                <input
                    className="flex-1 bg-surface border border-line p-2 rounded font-body text-[color:var(--text)]"
                    aria-label="Pool id (optional)"
                    placeholder="Pool id (optional)"
                    value={poolId}
                    onChange={(e) => setPoolId(e.target.value)}
                />
                <button
                    type="button"
                    onClick={() => run(false)}
                    disabled={busy}
                    className="bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-white px-4 py-2 rounded font-display font-bold uppercase tracking-[0.05em]"
                >
                    Dry run
                </button>
                <button
                    type="button"
                    onClick={() => run(true)}
                    disabled={!canApply}
                    className="bg-brandred-600 hover:bg-brandred-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2 rounded font-display font-bold uppercase tracking-[0.05em]"
                >
                    Apply
                </button>
            </div>
            {error && <p className="text-sm text-brandred-500 mt-3" role="alert">{error}</p>}
            {report && (
                <div className="mt-4 text-sm" data-testid="props-repair-report">
                    <p className="font-bold text-[color:var(--text)]">
                        {report.dryRun ? 'Dry run' : 'Applied'}: {report.scanned} pool(s) checked, {report.needingRepair} {report.dryRun ? 'need a repair' : 'repaired'}.
                    </p>
                    <ul className="mt-2 space-y-1 text-muted">
                        {report.pools.map((pool) => <li key={pool.poolId}>{repairPoolLine(pool)}</li>)}
                        {report.skipped.filter((s) => !s.changed).map((pool) => <li key={`s-${pool.poolId}`}>{repairPoolLine(pool)}</li>)}
                    </ul>
                    {report.nextStartAfter && (
                        <p className="mt-2 text-muted">
                            More pools remain after this page.{' '}
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => run(false, report.nextStartAfter ?? undefined)}
                                className="underline font-bold text-navy-700 dark:text-gold-400 disabled:opacity-50"
                            >
                                Dry run the next page
                            </button>
                        </p>
                    )}
                </div>
            )}
        </div>
    );
};
