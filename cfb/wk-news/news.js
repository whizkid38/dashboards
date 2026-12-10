/* wk-news.js — the Newswire on every game card (deploy/wk/wk_news.py serves it at <prefix>/wk-news/news.js).
 *
 * A board drops two kinds of placeholder into its own markup and the feed fills them; nothing else changes:
 *   WKNews.slot(away, home, {a, h})   on a game card: one line (who's out, how many new stories); click it to open
 *                                     the card's drawer (injury list, goalie, latest stories) without leaving the board
 *   WKNews.full(away, home, {a, h})   on the matchup page: both teams' full injury list, goalie and every story
 * Start it once:  WKNews.start({url: ROOT + "/api/wk/news", hours: 48})
 * away / home are the board's own team keys (WAS, LAK, an ESPN id, a club name ...); the server's `alias` maps them.
 * {a, h} are optional display labels (default: the feed's abbreviation, else the key).
 * Teams with no published injury list (college basketball, college hockey, most soccer) show injury NOTES instead.
 * On the public copy (window.__WK_SNAP) it reads the one saved answer (?hours=N, every team).
 * If the feed can't load, the placeholders stay hidden.
 */
(function () {
  "use strict";
  const W = {url: null, hours: 48, refresh: 120000, data: null, ver: 0, open: new Set(), asked: "", busy: false, failed: false};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const OUT = new Set(["OUT", "IR", "SUSP", "IL"]), DOUBT = new Set(["DOUBT", "Q", "DTD"]);
  const KIND = {INJURY: "INJ", LINEUP: "LINEUP", GOALIE: "GOALIE", MOVE: "MOVE", NEWS: "NEWS"};

  const css = `
.wkn{padding:6px 14px 0}
.wkn[hidden]{display:none}
.wkn-bar{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;gap:8px;cursor:pointer;font:500 11.5px var(--sans,system-ui);color:var(--dim);
  padding:5px 8px;border:1px solid var(--border);border-radius:8px;background:var(--panel,transparent);white-space:nowrap;overflow:hidden}
.wkn-bar:hover,.wkn.on .wkn-bar{border-color:var(--brass)}
.wkn-lbl{font-size:10px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--brass)}
.wkn-t{overflow:hidden;text-overflow:ellipsis}.wkn-t b{color:var(--bright);font-weight:600}
.wkn-t .o{color:var(--red);font-weight:600}.wkn-t .q{color:var(--yellow);font-weight:600}
.wkn-new{margin-left:auto;font-weight:600;color:var(--text)}.wkn-new.hot::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--red);margin-right:5px;vertical-align:1px}
.wkn-car{color:var(--dim);transition:transform .15s}.wkn.on .wkn-car{transform:rotate(180deg)}
.wkn-dr{display:none;margin-top:6px;border:1px solid var(--border);border-radius:8px;background:var(--surface);cursor:default;font-size:12px;color:var(--text)}
.wkn.on .wkn-dr{display:block}
.wkn-tm{padding:8px 10px;border-bottom:1px solid var(--border)}.wkn-tm:last-of-type{border-bottom:0}
.wkn-th{display:flex;align-items:baseline;gap:6px;margin-bottom:4px;font-size:12px}.wkn-th b{font-weight:700;color:var(--bright)}
.wkn-th .nm{color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wkn-gk{margin-left:auto;white-space:nowrap;color:var(--dim)}.wkn-gk b{color:var(--text);font-weight:600}
.wkn-inj{display:flex;flex-wrap:wrap;gap:4px 10px;margin:2px 0 4px}
.wkn-p{white-space:nowrap}.wkn-p small{color:var(--dim)}
.wkn-tag{display:inline-block;font:700 9.5px var(--sans,system-ui);letter-spacing:.04em;padding:1px 5px;border-radius:4px;margin-right:4px;vertical-align:1px;
  background:var(--track);color:var(--dim)}
.wkn-tag.out{background:color-mix(in srgb,var(--red) 16%,transparent);color:var(--red)}
.wkn-tag.q{background:color-mix(in srgb,var(--yellow) 18%,transparent);color:var(--yellow)}
.wkn-tag.k{background:none;border:1px solid var(--border);color:var(--dim)}
.wkn-tag.k.INJURY{border-color:color-mix(in srgb,var(--red) 45%,var(--border));color:var(--red)}
.wkn-tag.k.GOALIE,.wkn-tag.k.LINEUP{border-color:color-mix(in srgb,var(--green) 45%,var(--border));color:var(--green)}
.wkn-ul{list-style:none;margin:2px 0 0;padding:0}
.wkn-ul li{padding:3px 0;line-height:1.35;border-top:1px dashed var(--border)}.wkn-ul li:first-child{border-top:0}
.wkn-ago{font:500 10.5px var(--mono,monospace);color:var(--dim);margin-right:5px}
.wkn-src{color:var(--dim);font-size:11px}.wkn-src a{color:var(--dim);text-decoration:underline dotted}.wkn-src a:hover{color:var(--brass)}
.wkn-none{color:var(--dim);font-style:italic}
.wkn-ft{padding:6px 10px;font-size:10.5px;color:var(--dim);border-top:1px solid var(--border)}
.wkn-full{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.wkn-full[hidden]{display:none}
.wkn-col h4{margin:0 0 6px;font:600 14px var(--sans,system-ui);color:var(--bright)}.wkn-col h4 small{font-weight:500;color:var(--dim);margin-left:6px}
.wkn-col .lab{font-size:10px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--dim);margin:10px 0 4px}
.wkn-it{width:100%;border-collapse:collapse;font-size:12.5px}
.wkn-it td{padding:3px 6px 3px 0;border-bottom:1px solid var(--border);vertical-align:top}
.wkn-it td.d{color:var(--dim);white-space:nowrap}
.wkn-col .wkn-ul li{padding:5px 0}.wkn-col .wkn-ul .bd{display:block;color:var(--dim);font-size:12px;margin-top:1px}
.wkn-msg{color:var(--dim);font-size:12.5px}
`;

  function ago(iso) {
    const t = Date.parse(iso); if (!isFinite(t)) return "";
    const m = Math.max(0, (Date.now() - t) / 60000);
    return m < 1 ? "now" : m < 60 ? Math.round(m) + "m" : m < 48 * 60 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d";
  }
  const hm = iso => { const t = new Date(iso); return isFinite(t) ? t.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"}) : ""; };
  const md = ymd => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(ymd || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", {month: "short", day: "numeric"}) : ""; };
  const shortName = n => { const w = String(n || "").split(" "); return w.length > 1 ? w[0][0] + ". " + w.slice(1).join(" ") : n; };
  const tagCls = t => OUT.has(t) ? "out" : DOUBT.has(t) ? "q" : "";
  const nrm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/'/g, "").replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(w => w && !["jr", "sr", "ii", "iii", "iv"].includes(w)).join(" ");
  const team = code => { const d = W.data; if (!d) return null; const al = d.alias || {}, c = al[code] || al["~" + nrm(code)] || code;
    return (d.teams || {})[c] || {name: "", abbr: "", inj_list: d.inj_default !== false, injuries: [], goalie: null, news: []}; };
  const lbl = (code, given) => given || (team(code) || {}).abbr || code;
  const notes = T => (T.news || []).filter(s => s.tag === "INJURY" && fresh(s, 48)).length;
  const fresh = (s, h) => Date.now() - Date.parse(s.at) < h * 3600000;
  const srcs = s => (s.src || []).map(x => x.u ? `<a href="${esc(x.u)}" target="_blank" rel="noopener noreferrer">${esc(x.n)}</a>` : esc(x.n)).join(" · ");
  const ret = p => p.ret ? `est. back ${md(p.ret)}` : "";
  const official = p => !p.official || p.official === p.status ? "" : /^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(p.official) ? ` · NBA report: ${esc(p.official)}` : ` · ${esc(p.official)}`;
  const goalie = g => g ? `G <b>${esc(g.name)}</b> · ${esc(String(g.status || "").toLowerCase() || "?")}` : "";

  function counts(t) {
    if (t.inj_list === false) { const k = notes(t); return k ? `<span class="q" title="${k} injury note${k === 1 ? "" : "s"} in the last 48 h">${k} inj note${k === 1 ? "" : "s"}</span>` : ""; }
    let o = 0, q = 0;
    (t.injuries || []).forEach(p => { if (OUT.has(p.tag)) o++; else if (DOUBT.has(p.tag)) q++; });
    return `${o ? `<span class="o">${o} out</span>` : ""}${o && q ? " · " : ""}${q ? `<span class="q">${q} q</span>` : ""}${!o && !q ? "none out" : ""}`;
  }

  function slotHTML(a, h, la, lh) {
    const A = team(a), H = team(h); la = lbl(a, la); lh = lbl(h, lh);
    const news = [...new Map([...A.news, ...H.news].map(s => [s.id, s])).values()].sort((x, y) => (y.at > x.at ? 1 : -1));
    const n24 = news.filter(s => fresh(s, 24)).length, hot = news.some(s => fresh(s, 3));
    const bar = `<button type="button" class="wkn-bar" title="Injuries, lineups and news from the Newswire">
      <span class="wkn-lbl">News</span><span class="wkn-t"><b>${esc(la)}</b> ${counts(A)}</span><span class="wkn-t"><b>${esc(lh)}</b> ${counts(H)}</span>
      <span class="wkn-new ${hot ? "hot" : ""}">${n24 ? n24 + " new" : news.length ? "no new" : ""}</span><span class="wkn-car">▾</span></button>`;
    const side = (code, T) => {
      const inj = T.injuries || [], show = inj.slice(0, 8);
      return `<div class="wkn-tm"><div class="wkn-th"><b>${esc(code)}</b><span class="nm">${esc(T.name && T.name !== code ? T.name : "")}</span><span class="wkn-gk">${goalie(T.goalie)}</span></div>
        <div class="wkn-inj">${show.length ? show.map(p => `<span class="wkn-p" title="${esc(p.name + " · " + p.status + (p.type ? " · " + p.type : "") + (p.ret ? " · " + ret(p) : "") + (p.official && p.official !== p.status ? " · NBA report: " + p.official : ""))}"><i class="wkn-tag ${tagCls(p.tag)}">${esc(p.tag)}</i>${esc(shortName(p.name))}${p.type ? ` <small>${esc(p.type.toLowerCase())}</small>` : ""}</span>`).join("")
          + (inj.length > show.length ? `<span class="wkn-p"><small>+${inj.length - show.length} more</small></span>` : "") : `<span class="wkn-none">${T.inj_list === false ? "no published injury list · notes below" : "no one on the injury report"}</span>`}</div>
        <ul class="wkn-ul">${(T.news || []).slice(0, 3).map(s => `<li><span class="wkn-ago">${ago(s.at)}</span><i class="wkn-tag k ${esc(s.tag)}">${esc(KIND[s.tag] || s.tag)}</i>${esc(s.title)} <span class="wkn-src">— ${srcs(s)}</span></li>`).join("")
          || `<li class="wkn-none">nothing in the last ${W.hours} h</li>`}</ul></div>`;
    };
    const src = (W.data || {}).sources || {};
    return bar + `<div class="wkn-dr">${side(la, A)}${side(lh, H)}<div class="wkn-ft">${(W.data || {}).inj_default === false ? "Feed updated " + hm((W.data || {}).generated_at) : "Newswire"}${src.injuries_at ? " · injury list " + hm(src.injuries_at) : ""}${src.nba_report ? " · NBA report " + esc(String(src.nba_report).split("_").slice(1).join(" ").replace(/^0/, "")) : ""} · the matchup page has every story</div></div>`;
  }

  function fullHTML(a, h, la, lh) {
    const col = (code, l) => {
      const T = team(code), inj = T.injuries || [];
      l = lbl(code, l);
      return `<div class="wkn-col"><h4>${esc(l)}<small>${esc(T.name && T.name !== l ? T.name : "")}</small></h4>
        ${T.goalie ? `<div class="lab">Starting goalie</div><div>${esc(T.goalie.name)} <span class="wkn-src">· ${esc(T.goalie.status || "")} (DailyFaceoff)</span></div>` : ""}
        <div class="lab">Injury report${T.inj_list === false ? "" : " · " + inj.length}</div>
        ${T.inj_list === false ? `<div class="wkn-none">No published injury list for this team. Injury notes from the sources below are tagged INJ.</div>` : inj.length ? `<table class="wkn-it"><tbody>${inj.map(p => `<tr><td><i class="wkn-tag ${tagCls(p.tag)}">${esc(p.tag)}</i></td><td>${esc(p.name)} <span class="wkn-src">${esc(p.pos || "")}</span></td>
          <td class="d">${esc(p.type || (p.status && p.status.length > 6 && p.tag !== p.status.toUpperCase() ? p.status : ""))}</td><td class="d">${ret(p)}${official(p)}</td></tr>`).join("")}</tbody></table>` : `<div class="wkn-none">No one on the injury report.</div>`}
        <div class="lab">Latest · last ${W.hours} h · ${(T.news || []).length}</div>
        <ul class="wkn-ul">${(T.news || []).map(s => `<li><span class="wkn-ago" title="${esc(new Date(s.at).toLocaleString())}">${ago(s.at)}</span><i class="wkn-tag k ${esc(s.tag)}">${esc(KIND[s.tag] || s.tag)}</i><b style="font-weight:600;color:var(--bright)">${esc(s.title)}</b>
          ${s.body ? `<span class="bd">${esc(s.body)}</span>` : ""}<span class="wkn-src">${srcs(s)}</span></li>`).join("") || `<li class="wkn-none">Nothing in the last ${W.hours} h.</li>`}</ul></div>`;
    };
    return col(a, la) + col(h, lh);
  }

  function fill() {
    const slots = document.querySelectorAll(".wkn[data-wkn]"), fulls = document.querySelectorAll(".wkn-full[data-wkn-full]");
    if (!slots.length && !fulls.length) return;
    const want = new Set();
    slots.forEach(el => el.dataset.wkn.split("|").forEach(c => c && want.add(c)));
    fulls.forEach(el => el.dataset.wknFull.split("|").forEach(c => c && want.add(c)));
    const asked = new Set(W.asked.split(",").filter(Boolean));
    if (W.url && !W.busy && !W.failed && (window.__WK_SNAP ? !W.data : [...want].some(c => !asked.has(c)))) load(window.__WK_SNAP ? "" : [...new Set([...asked, ...want])].sort().join(","));
    if (!W.data) { slots.forEach(el => el.hidden = true); fulls.forEach(el => { if (el.dataset.wknV !== "msg") { el.dataset.wknV = "msg"; el.innerHTML = `<div class="wkn-msg">${W.failed ? "The Newswire isn't reachable from this board right now." : "Loading the Newswire…"}</div>`; } }); return; }
    slots.forEach(el => {
      if (el.dataset.wknV === String(W.ver)) return;
      const [a, h] = el.dataset.wkn.split("|"), [la, lh] = (el.dataset.wknL || "|").split("|");
      el.dataset.wknV = String(W.ver); el.hidden = false; el.innerHTML = slotHTML(a, h, la, lh);
      el.classList.toggle("on", W.open.has(el.dataset.wkn));
      if (!el.dataset.wknWired) {
        el.dataset.wknWired = "1";
        el.addEventListener("click", e => {          // the card underneath opens the matchup page; the feed keeps its clicks
          e.stopPropagation();
          if (e.target.closest(".wkn-bar")) { const on = el.classList.toggle("on"); if (on) W.open.add(el.dataset.wkn); else W.open.delete(el.dataset.wkn); }
        });
      }
    });
    fulls.forEach(el => {
      if (el.dataset.wknV === String(W.ver)) return;
      const [a, h] = el.dataset.wknFull.split("|"), [la, lh] = (el.dataset.wknL || "|").split("|");
      el.dataset.wknV = String(W.ver); el.hidden = false; el.innerHTML = fullHTML(a, h, la, lh);
    });
  }

  async function load(teams) {
    W.busy = true;
    try {
      const r = await fetch(W.url + "?hours=" + W.hours + (teams ? "&teams=" + encodeURIComponent(teams) : ""), {cache: "no-store"});
      const d = await r.json();
      if (!r.ok || !d || !d.ok) throw new Error((d && d.error) || "HTTP " + r.status);
      W.data = d; W.asked = teams || ""; W.ver++; W.failed = false;
    } catch (e) {
      W.failed = !W.data; if (window.console) console.warn("wk-news:", e.message || e);
    } finally { W.busy = false; }
    fill();
  }

  let pending = false;
  const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; fill(); }); };

  window.WKNews = {
    start(o) {
      Object.assign(W, o || {});
      if (!document.getElementById("wkn-css")) { const s = document.createElement("style"); s.id = "wkn-css"; s.textContent = css; document.head.appendChild(s); }
      new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true});
      if (!window.__WK_SNAP) setInterval(() => { if (!document.hidden && !W.busy) { W.failed = false; load(W.asked); } }, W.refresh);
      schedule();
    },
    slot: (a, h, o) => `<div class="wkn" data-wkn="${esc(a)}|${esc(h)}"${o ? ` data-wkn-l="${esc((o.a || "").replace(/\|/g, "/"))}|${esc((o.h || "").replace(/\|/g, "/"))}"` : ""} hidden></div>`,
    full: (a, h, o) => `<div class="wkn-full" data-wkn-full="${esc(a)}|${esc(h)}"${o ? ` data-wkn-l="${esc((o.a || "").replace(/\|/g, "/"))}|${esc((o.h || "").replace(/\|/g, "/"))}"` : ""}></div>`,
    refresh: () => load(W.asked),
    get data() { return W.data; },
  };
})();
