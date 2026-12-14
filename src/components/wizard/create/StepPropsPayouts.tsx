import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { PROP_MAX_PAYOUT_PLACES, propPayoutsProblem } from '@shared/propsRules';

const inputCls = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-[color:var(--text)] outline-none focus:ring-2 focus:ring-indigo-500';

const placeName = (i: number): string => (['1st', '2nd', '3rd'][i] ?? `${i + 1}th`);

/**
 * Who gets what share of the pot, by place. Stored as `props.payouts`: a list
 * of percentages that add up to 100. The list is display only: the pool page
 * shows each winner's share, and the commissioner pays it.
 */
export function StepPropsPayouts() {
  const { control } = useFormContext();
  const cost = Number(useWatch({ control, name: 'props.cost' }) ?? 0);

  return (
    <div>
      <h3 className="mb-1 text-lg font-bold text-[color:var(--text)]">Payouts</h3>
      <p className="mb-5 text-sm text-muted">
        {cost > 0
          ? 'The share of the pot for each place. The places must add up to 100%. You pay the winners; this site does not hold entry fees.'
          : 'This pool is free, so there is no pot. You can leave this as it is.'}
      </p>
      <Controller
        control={control}
        name="props.payouts"
        render={({ field }) => {
          const places: number[] = Array.isArray(field.value) ? field.value : [100];
          const total = places.reduce((sum, p) => sum + (Number(p) || 0), 0);
          const problem = propPayoutsProblem(places);
          const set = (next: number[]) => field.onChange(next);
          return (
            <div>
              <div className="space-y-2">
                {places.map((percent, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <label htmlFor={`payout-${i}`} className="w-12 text-sm font-semibold text-[color:var(--text)]">{placeName(i)}</label>
                    <input
                      id={`payout-${i}`}
                      type="number"
                      min={0}
                      max={100}
                      className={inputCls}
                      value={Number.isFinite(percent) ? percent : ''}
                      onChange={(e) => set(places.map((p, j) => (j === i ? Number(e.target.value) : p)))}
                    />
                    <span className="text-sm text-muted">%</span>
                    <button
                      type="button"
                      disabled={places.length <= 1}
                      onClick={() => set(places.filter((_, j) => j !== i))}
                      className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={places.length >= PROP_MAX_PAYOUT_PLACES}
                onClick={() => set([...places, Math.max(0, 100 - total)])}
                className="mt-3 rounded-md border border-line px-4 py-1.5 text-sm font-semibold text-[color:var(--text)] hover:bg-cream disabled:opacity-40"
              >
                + Add place
              </button>
              <p className={`mt-3 text-sm ${problem ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`} role={problem ? 'alert' : undefined} data-testid="props-payout-total">
                {problem ?? `Total: ${total}%`}
              </p>
            </div>
          );
        }}
      />
    </div>
  );
}
