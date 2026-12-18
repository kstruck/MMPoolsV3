import { describe, expect, it } from 'vitest';
import { boundaries, summarize } from '../scripts/weeklyConversions';

describe('aggregate production conversion checks', () => {
    it('accepts consecutive local weeks across DST and rejects invalid or overlapping dates', () => {
        const dates = ['2025-03-03T00:00:00-07:00','2025-03-10T00:00:00-06:00','2025-03-17T00:00:00-06:00'];
        expect(boundaries(dates)).toEqual(dates.map(Date.parse));
        expect(() => boundaries([dates[0], ...dates.slice(0,2)])).toThrow();
        expect(() => boundaries(['2025-02-31T00:00:00-07:00', ...dates.slice(1)])).toThrow();
        expect(() => boundaries([])).toThrow();
    });
    it('counts once across boundaries, omits tests and separates ambiguous charges', () => {
        const pools = new Map([['p',{at:10,test:false}],['test',{at:10,test:true}]]);
        const charges = ['cs_live_1','cs_live_2','cs_test_3','cs_live_4','cs_live_5','cs_live_6','cs_live_7']
            .map((id,i) => ({ id, stripeSessionId:id, poolId:i===4?'test':'p', at:i===5?20:10,
                amount:12.34, kind:i===6?'bundle':'pool' }));
        const sessions = new Map([['cs_live_1',{poolId:'p',status:'confirmed',purchaseKind:'pool'}],
            ['cs_live_2',{poolId:'p',status:'confirmed',purchaseKind:'addon'}]]);
        charges.push({ ...charges[0], id: 'unexpected-key' });
        const result = summarize(10,20,[9,10,19,20],pools,charges,sessions);
        expect(result).toEqual({ registrations:2, poolsCreated:1, confirmedInitialPurchases:1,
            grossUSD:12.34, unresolved:2 });
    });
});
