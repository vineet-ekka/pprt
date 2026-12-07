// PROTOTYPE, throw away. Question: how should the results area be laid out?
// Three variants of the results on the existing "/" page, switchable via ?variant=A|B|C and a floating bar.
// A = current stacked panels, B = wallet sidebar + detail pane, C = one dense ledger table.
// Reuses the page's globals (view, labels, render, esc, total, usd, name, venueBadge, updated, statusNow, showSmall, out).
(() => {
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return; // never shown outside local dev

  const VARIANTS = { A: "Stacked panels", B: "Sidebar + detail", C: "Ledger table" };
  const keys = Object.keys(VARIANTS);
  const current = () => { const v = new URLSearchParams(location.search).get("variant"); return keys.includes(v) ? v : "A"; };
  const short = (w) => labels[w] ? esc(labels[w]) : `<code>${esc(w.slice(0, 4))}…${esc(w.slice(-4))}</code>`;
  const visible = (assets) => assets
    .filter((a) => a.usdValue === "unpriced" || showSmall.checked || a.usdValue >= 1 || a.mint === SOL_MINT)
    .sort((a, b) => (typeof b.usdValue === "number" ? b.usdValue : -1) - (typeof a.usdValue === "number" ? a.usdValue : -1));
  const val = (a) => (typeof a.usdValue === "number" ? usd(a.usdValue) : "unpriced");

  // ---- B: sidebar of Wallets with totals; the selected one (or "All") fills the right pane. ----
  let selected = "all";
  function renderB() {
    const ws = view.order;
    if (selected !== "all" && !ws.includes(selected)) selected = "all";
    const item = (key, labelHtml, amount, sub = "") =>
      `<button type="button" class="pv-item${selected === key ? " on" : ""}" data-pick="${esc(key)}">
        <span class="pv-name">${labelHtml}${sub}</span><span class="pv-amt">${amount}</span></button>`;
    const side = (ws.length > 1 ? item("all", "All Wallets", view.combined ? total(view.combined.totalUsd) : "…") : "") +
      ws.map((w) => {
        const d = view.wallets[w];
        const dots = d ? d.venues.map(venueBadge).join("") : "";
        return item(w, short(w), d ? total(d.totalUsd) : "…", `<span class="pv-dots">${dots}</span>`);
      }).join("");
    let pane;
    if (selected === "all" && ws.length > 1) {
      const c = view.combined;
      pane = c ? `<div class="pv-big">${total(c.totalUsd)}</div>
        <div class="pv-chips">${c.venues.map((v) => `<span>${esc(v.venue)} <b>${total(v.totalUsd)}</b></span>`).join("")}</div>
        ${assetTables(c.assets)}` : "<p>Loading…</p>";
    } else {
      const w = selected === "all" ? ws[0] : selected;
      const d = view.wallets[w];
      const labelInput = `<label>Label <input class="label" data-wallet="${esc(w)}" value="${esc(labels[w] ?? "")}" maxlength="60" placeholder="e.g. Treasury" /></label>`;
      pane = !d ? `${labelInput}<p>Loading…</p>` : `<p class="pv-addr"><code>${esc(w)}</code></p>${labelInput}
        <div class="pv-big">${total(d.totalUsd)}</div>
        ${d.note ? `<p class="note">${esc(d.note)}</p>` : ""}${d.warning ? `<p class="warning">${esc(d.warning)}</p>` : ""}
        ${d.venues.map((v) => `<h3>${venueBadge(v)}${esc(v.venue)}: ${v.status === "red" ? `<span class="error">unavailable</span>` : total(v.totalUsd)} ${updated(v)}</h3>
          ${v.tradingAccounts.map((a) => `<h4>${esc(a.id)}</h4>${assetTables(a.assets)}`).join("")}`).join("")}`;
    }
    return `<div class="pv-b"><nav class="pv-side">${side}</nav><div class="pv-pane">${pane}</div></div>`;
  }

  // ---- C: one flat ledger. Every asset row carries Wallet / Venue / account; group header rows give subtotals. ----
  function renderC() {
    const rows = [];
    for (const w of view.order) {
      const d = view.wallets[w];
      rows.push(`<tr class="pv-w"><th colspan="4">${short(w)}</th><th>${d ? total(d.totalUsd) : "…"}</th></tr>`);
      if (!d) continue;
      for (const v of d.venues) {
        rows.push(`<tr class="pv-v"><td colspan="4">${venueBadge(v)}${esc(v.venue)} ${updated(v)}</td><td>${v.status === "red" ? `<span class="error">unavailable</span>` : total(v.totalUsd)}</td></tr>`);
        for (const acc of v.tradingAccounts) {
          const unpriced = acc.assets.filter((a) => a.usdValue === "unpriced").length;
          for (const a of visible(acc.assets).filter((a) => a.usdValue !== "unpriced")) rows.push(`<tr><td></td><td class="pv-acc">${esc(acc.id)}</td><td title="${esc(a.mint)}">${esc(name(a))}</td><td>${esc(a.amount)}</td><td>${val(a)}</td></tr>`);
          if (unpriced) rows.push(`<tr class="pv-acc"><td></td><td>${esc(acc.id)}</td><td colspan="3">${unpriced} with no known price (not in total)</td></tr>`);
        }
      }
    }
    const grand = view.order.length > 1
      ? `<tfoot><tr><th colspan="4">All Wallets</th><th>${view.combined ? total(view.combined.totalUsd) : "…"}</th></tr></tfoot>` : "";
    return `<table class="pv-c"><thead><tr><th></th><th>Account</th><th>Asset</th><th>Amount</th><th>Value</th></tr></thead>
      <tbody>${rows.join("")}</tbody>${grand}</table>`;
  }

  // Swap only the results rendering; data loading, labels and Portfolios are untouched.
  const original = window.render;
  window.render = function () {
    const v = current();
    if (v === "A" || !view) return original();
    const rejected = view.rejected.map((r) => `<p class="error">Not loaded: <code>${esc(r.address)}</code>: ${esc(r.reason)}</p>`).join("");
    out.innerHTML = rejected + (v === "B" ? renderB() : renderC());
  };
  showSmall.addEventListener("change", () => render()); // the page's own listener holds the original render
  out.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (b) { selected = b.dataset.pick; render(); }
  });

  // ---- Floating switcher ----
  const css = document.createElement("style");
  css.textContent = `
    .pv-bar { position: fixed; bottom: 1rem; left: 50%; transform: translateX(-50%); z-index: 99; display: flex; align-items: center; gap: .5rem;
      background: #FF2E88; color: #fff; padding: .35rem .5rem; border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.25); font: 600 14px system-ui; }
    .pv-bar button { margin: 0; padding: .2rem .7rem; background: #fff; color: #FF2E88; border: 0; border-radius: 999px; }
    .pv-b { display: grid; grid-template-columns: 260px 1fr; gap: 1rem; align-items: start; }
    .pv-side { position: sticky; top: 1rem; display: flex; flex-direction: column; gap: .25rem; }
    .pv-item { margin: 0; display: flex; justify-content: space-between; gap: .5rem; text-align: left; width: 100%;
      background: var(--panel) !important; color: var(--ink) !important; border: 1px solid var(--line) !important; }
    .pv-item.on { border-color: var(--ink) !important; box-shadow: inset 4px 0 0 var(--accent); }
    .pv-name { display: flex; flex-direction: column; overflow: hidden; } .pv-dots .status { margin-right: .2rem; }
    .pv-amt { font-weight: 700; white-space: nowrap; }
    .pv-pane { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 1.5rem; min-width: 0; }
    .pv-big { font-size: 2.6rem; font-weight: 800; letter-spacing: -.03em; margin: .25rem 0 .75rem; }
    .pv-chips span { display: inline-block; margin: 0 .4rem .4rem 0; padding: .2rem .7rem; border-radius: 999px; background: var(--accent-soft); }
    .pv-addr { margin: 0 0 .5rem; color: var(--muted); }
    .pv-c { background: var(--panel); border-radius: var(--radius-lg); overflow: hidden; font-size: .9rem; }
    .pv-c .pv-w th { background: var(--ink); color: #fff; font-size: 1rem; padding: .6rem .5rem; }
    .pv-c .pv-v td { background: var(--accent-soft); font-weight: 700; }
    .pv-c .pv-acc { color: var(--muted); }
    .pv-c tfoot th { font-size: 1.1rem; color: var(--ink); border-top: 2px solid var(--ink); }
    @media (max-width: 700px) { .pv-b { grid-template-columns: 1fr; } .pv-side { position: static; } }`;
  document.head.appendChild(css);

  const bar = document.createElement("div");
  bar.className = "pv-bar";
  const go = (step) => {
    const next = keys[(keys.indexOf(current()) + step + keys.length) % keys.length];
    const u = new URL(location.href); u.searchParams.set("variant", next);
    history.replaceState(null, "", u);
    paint(); render();
  };
  const paint = () => {
    bar.innerHTML = `<button type="button" aria-label="Previous variant">←</button><span>${current()} (${VARIANTS[current()]})</span><button type="button" aria-label="Next variant">→</button>`;
    bar.firstChild.onclick = () => go(-1);
    bar.lastChild.onclick = () => go(1);
  };
  paint();
  document.body.appendChild(bar);
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  });
})();
