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

  // docs/seo-release/tools.js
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
  if (byId("print")) {
    byId("print").hidden = false;
    byId("print").addEventListener("click", () => window.print());
  }
  onForm("labels", () => {
    for (const id of ["title", "across", "down"]) {
      const label = byId(id + "-text");
      label.textContent = byId(id).value.trim() || label.dataset.blank;
    }
  });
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
    const [gross, cut, net] = [pot.gross, pot.charity, pot.net].map(cents);
    const prizes = PERIODS.map((period) => cents(periodBase(pool, period)));
    const remainder = net - prizes.reduce((a, b) => a + b, 0);
    const parts = document.querySelectorAll("[data-prize]");
    parts.forEach((cell, i) => cell.textContent = dollars(prizes[i]));
    out.textContent = "Gross " + dollars(gross) + " \xB7 Charity " + dollars(cut) + " \xB7 Prize pool " + dollars(net) + " \xB7 " + (remainder < 0 ? "Over budget after rounding " : "Remaining after rounding ") + dollars(Math.abs(remainder));
  });
  onForm("frequency", () => {
    const key = byId("period").value, rows = JSON.parse(byId("scores").textContent);
    const frequency = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const pair = row[key].map((score) => score % 10).join("\u2013");
      frequency.set(pair, (frequency.get(pair) || 0) + 1);
    }
    byId("pairs").replaceChildren(...Array.from(frequency, ([pair, count]) => {
      const li = document.createElement("li");
      li.textContent = pair + " appeared " + count + " of " + rows.length + " times (" + 100 * count / rows.length + "%).";
      return li;
    }));
  });
  onForm("quote", () => {
    const people = value("people"), rates = JSON.parse(byId("examples").textContent);
    byId("estimate").textContent = byId("quote").checkValidity() ? "Example base fee for " + people + " players \xB7 " + dollars(100 * rates[byId("format").value][people - 1]) : "Choose a whole number from 1 to 250.";
  });
  onForm("confidence", () => {
    const ranks = [1, 2, 3].map((i) => value("weight" + i));
    byId("points").textContent = new Set(ranks).size === 3 && byId("confidence").checkValidity() ? ranks[0] + ranks[2] + " of 6 points. The second pick lost." : "Use each weight once, from 1 to 3.";
  });
  onForm("searchForm", () => {
    const pool = byId("filter").value;
    let found = 0;
    document.querySelectorAll("[data-game]").forEach((el) => {
      el.hidden = pool !== "All" && pool !== el.dataset.game;
      if (!el.hidden) found++;
    });
    byId("result-count").textContent = found ? found + " sample listings" : "No matches. Reset filters to see all listings.";
  });
  onForm("forecast", () => {
    const rank = value("rank");
    byId("score").textContent = byId("forecast").checkValidity() ? rank * Number(byId("factor").value) + " points for a win. A loss adds zero." : "Enter a rank from 1 to 14.";
  });
  onForm("party", () => {
    byId("card").textContent = byId("party").checkValidity() ? "Sample ready. A real entry still needs a server confirmation." : "Choose three answers and a tiebreaker. Nothing is saved.";
  });
})();
