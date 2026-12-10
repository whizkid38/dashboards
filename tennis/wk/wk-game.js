/* wk-game.js — the fleet game card's shared pieces · v1.0.0 (2026-12-07, owner: one layout across every sport).
   Styles: wk-game.css. One function draws the Win chance bar for every hub, so a change here reaches every board.

   WKGame.bar({a: {lab, p}, h: {lab, p}, d: {p}?, final, label, title})
     a / h   the away (left) and home (right) side: lab = short name or code, p = win probability 0-1.
             Soccer lists home first: pass the home side as `a` and the away side as `h` (left / right on the card).
     d       optional draw share (3-way): drawn in the middle of the bar with a centred "draw" label under it.
     final   true once the game has started or finished: the label reads "Pre-game win chance".
     label   override the label (e.g. "Market win chance" where there is no game model; "Pre-match win chance").
     title   tooltip for the whole bar.
   Returns "" when either side has no probability.
   WKGame.fair(p)  fair American odds in the fleet format: p > 0.5 -> -round(100p/(1-p)), p < 0.5 -> +round(100(1-p)/p),
                   p = 0.5 -> +100; "" outside (0, 1). */
(function () {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const num = v => v !== null && v !== undefined && v !== "" && isFinite(+v);
  const pct = p => num(p) ? Math.round(100 * p) + "%" : "—";
  function fair(p) {
    if (!num(p)) return "";
    p = +p;
    if (!(p > 0 && p < 1)) return "";
    if (Math.abs(p - 0.5) < 1e-9) return "+100";
    return p > 0.5 ? "-" + Math.round(100 * p / (1 - p)) : "+" + Math.round(100 * (1 - p) / p);
  }
  const tag = (p, pre) => { const v = fair(p); return v ? `<small class="fair${pre ? " pre" : ""}" title="fair American odds">${v}</small>` : ""; };
  function bar(o) {
    o = o || {};
    const a = o.a || {}, h = o.h || {}, d = o.d || null;
    if (!num(a.p) || !num(h.p)) return "";
    const pa = +a.p, ph = +h.p, pd = d && num(d.p) ? +d.p : null;
    const top = Math.max(pa, ph, pd ?? -1);
    const fa = pa === top ? "fav" : "", fh = ph === top && pa !== top ? "fav" : "", fd = pd !== null && pd === top && pa !== top && ph !== top ? "fav" : "";
    const label = o.label || (o.final ? "Pre-game win chance" : "Win chance");
    const seg = (cls, p) => `<i class="${cls}" style="width:${(100 * p).toFixed(2)}%"></i>`;
    return `<div class="gc-wp"${o.title ? ` title="${esc(o.title)}"` : ""}><span class="wl">${esc(label)}</span>`
      + `<b class="${fa}">${esc(a.lab)} ${pct(pa)}${tag(pa)}</b>`
      + `<div class="bar">${seg(fa, pa)}${pd !== null ? seg(fd, pd) : ""}${seg(fh, ph)}</div>`
      + `<b class="${fh}">${tag(ph, true)}${pct(ph)} ${esc(h.lab)}</b>`
      + (pd !== null ? `<span class="dl ${fd}">draw ${pct(pd)}${tag(pd)}</span>` : "")
      + `</div>`;
  }
  window.WKGame = {bar, fair, version: "1.0.0"};
})();
