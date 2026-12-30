(() => {
  // shared/squaresPayouts.ts
  var PERIODS = ["q1", "half", "q3", "final"];
  var SQUARES_RULES_SINCE_MS = Date.UTC(2026, 10, 10);
  function toCents(n) {
    return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  }
  var num = (v) => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  function squaresPot(pool) {
    const sold = (pool.squares ?? []).filter((s) => !!s && !!s.owner).length;
    const gross = toCents(sold * num(pool.costPerSquare));
    const pct = pool.charity?.enabled ? Math.min(100, Math.max(0, num(pool.charity.percentage))) : 0;
    const charity = Math.floor(gross * (pct / 100));
    return { sold, gross, charity, net: toCents(gross - charity) };
  }
  function scoreEventStrategy(pool) {
    if (!pool.ruleVariations?.scoreChangePayout) return null;
    return pool.ruleVariations.scoreChangePayoutStrategy === "equal_split" ? "equal_split" : "hybrid";
  }
  function hybridWeights(pool) {
    const w = pool.ruleVariations?.scoreChangeHybridWeights;
    const final = Math.min(100, num(w?.final) > 0 ? num(w?.final) : 40);
    const halftime = Math.min(100 - final, num(w?.halftime) > 0 ? num(w?.halftime) : 20);
    return { final, halftime, events: Math.max(0, 100 - final - halftime) };
  }
  function periodPercent(pool, period) {
    const strategy = scoreEventStrategy(pool);
    if (strategy === "equal_split") return 0;
    if (strategy === "hybrid") {
      const w = hybridWeights(pool);
      return period === "final" ? w.final : period === "half" ? w.halftime : 0;
    }
    return Math.max(0, num(pool.payouts?.[period]));
  }
  function periodBase(pool, period) {
    return toCents(squaresPot(pool).net * periodPercent(pool, period) / 100);
  }

  // docs/seo-release/estimate.mjs
  function charityCents(grossCents, percent) {
    return Math.floor(grossCents * percent / 1e4) * 100;
  }
  function estimate(sold, price, percent, split) {
    const gross = sold * Math.round(price * 100);
    const cut = charityCents(gross, percent);
    const net = gross - cut;
    const prizes = split.map((weight) => Math.floor((net * weight + 50) / 100));
    return { gross, cut, net, prizes, remainder: net - prizes.reduce((a, b) => a + b, 0) };
  }

  // docs/seo-release/payout-preview.js
  var byId = (id) => document.getElementById(id);
  var value = (id) => byId(id).valueAsNumber;
  var dollars = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n / 100);
  var onForm = (id, render) => {
    const form = byId(id);
    if (!form) return;
    form.addEventListener("input", render);
    form.addEventListener("reset", () => setTimeout(render, 0));
    form.addEventListener("submit", (event) => event.preventDefault());
    render();
  };
  onForm("pot", () => {
    const out = byId("breakdown");
    document.querySelectorAll("[data-prize]").forEach((el) => el.textContent = "\u2014");
    const split = [1, 2, 3, 4].map((i) => value("q" + i));
    if (!byId("pot").checkValidity()) {
      out.textContent = "Use 0\u2013100 whole squares, a valid price and whole percentages from 0 to 100.";
      return;
    }
    if (split.reduce((sum, n) => sum + n, 0) !== 100) {
      out.textContent = "The four percentages must add up to 100%.";
      return;
    }
    const pool = {
      squares: Array.from({ length: value("sold") }, () => ({ owner: "sample" })),
      costPerSquare: value("price"),
      charity: { enabled: true, percentage: value("share") },
      payouts: Object.fromEntries(PERIODS.map((period, i) => [period, split[i]]))
    };
    const pot = squaresPot(pool);
    const cents = (n) => Math.round(n * 100);
    const { gross, cut, net, prizes, remainder } = estimate(value("sold"), value("price"), value("share"), split);
    const differs = cut !== cents(pot.charity) || PERIODS.some((period, i) => prizes[i] !== cents(periodBase(pool, period)));
    const parts = document.querySelectorAll("[data-prize]");
    parts.forEach((cell, i) => cell.textContent = dollars(prizes[i]));
    out.textContent = "Gross " + dollars(gross) + " \xB7 Charity " + dollars(cut) + " \xB7 Prize pool " + dollars(net) + " \xB7 " + (remainder < 0 ? "Over budget after rounding " : "Remaining after rounding ") + dollars(Math.abs(remainder)) + (differs ? " \u2014 This estimate differs from the current pool calculation. Check your pool\u2019s recorded amounts before paying prizes." : "");
  });
  byId("pot").hidden = false;
  byId("fallback").hidden = true;
})();
