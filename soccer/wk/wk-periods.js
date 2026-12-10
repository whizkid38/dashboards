/* wk-periods.js — halves, quarters, periods and first-N innings on a hub's game cards · v1.0.0
   Data: deploy/wk/wk_periods.py (`periods` on a game payload). Every function returns "" when there is nothing to show.
     WKPeriods.line(p, {h, a})   one .gc-line row for the front card: the 1st half / period / first 5
     WKPeriods.table(p, {h, a})  the table for the game page;  WKPeriods.SRC  the line under it */
(function () {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const num = v => typeof v === "number" && isFinite(v);
  const sg = v => num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) : "—";
  const pct = v => num(v) ? (100 * v).toFixed(0) + "%" : "—";
  const pts = v => num(v) ? v.toFixed(Math.abs(v) < 10 ? 2 : 1) : "—";
  const fair = (w, l) => { const q = w / (w + l); if (!(q > 0 && q < 1)) return "—";
    return q > .5 ? "−" + Math.round(100 * q / (1 - q)) : "+" + Math.round(100 * (1 - q) / q); };
  const segs = p => (p && Array.isArray(p.segs)) ? p.segs : [];

  function line(p, t) {
    const s = segs(p).find(x => ["h1", "p1", "f5"].includes(x.id));
    if (!s) return "";
    const homeFav = s.ph >= s.pa;
    return `<div class="gc-line wkp-line" title="Projection only: no odds are pulled for this market. Fair price with a tie refunded.">`
      + `<span>${esc(s.lab)} <b>${esc(t.h)} ${sg(s.sp)}</b></span><span>${esc(s.lab)} total <b>${num(s.tot) ? s.tot.toFixed(1) : "—"}</b></span>`
      + `<span>${esc(s.lab)} win <b>${esc(homeFav ? t.h : t.a)} ${homeFav ? fair(s.ph, s.pa) : fair(s.pa, s.ph)}</b></span></div>`;
  }
  function table(p, t) {
    const S = segs(p);
    if (!S.length) return "";
    const rows = S.map(s => `<tr><td><b>${esc(s.lab)}</b>${s.note ? `<div class="dimtxt" style="font-size:11px;white-space:normal;max-width:340px">⚠ ${esc(s.note)}</div>` : ""}</td>`
      + `<td class="r">${pts(s.a)}</td><td class="r">${pts(s.h)}</td><td class="r"><b>${esc(t.h)} ${sg(s.sp)}</b></td><td class="r"><b>${num(s.tot) ? s.tot.toFixed(1) : "—"}</b></td>`
      + `<td class="r">${pct(s.pa)} <span class="dimtxt">${fair(s.pa, s.ph)}</span></td><td class="r">${pct(s.pt)}</td><td class="r">${pct(s.ph)} <span class="dimtxt">${fair(s.ph, s.pa)}</span></td></tr>`).join("");
    return `<div class="gm-tw" style="overflow-x:auto"><table class="bt-tbl mini wkp-tbl" style="width:100%"><thead><tr><th>Period</th><th class="r">${esc(t.a)}</th><th class="r">${esc(t.h)}</th>`
      + `<th class="r">Fair spread</th><th class="r">Fair total</th><th class="r">${esc(t.a)} win</th><th class="r">Tie</th><th class="r">${esc(t.h)} win</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  const SRC = "Projection only: no odds are pulled for these markets and none is bet. Fair win prices refund a tie. ⚠ = where that period missed in its past-results check.";
  window.WKPeriods = {line, table, SRC, version: "1.0.0"};
})();
