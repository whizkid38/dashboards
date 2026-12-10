/* wk-card.js — the shared full-screen player card for every props board (deploy/wk) · v1.0.0
 *
 * The WhizShap tackles card (NFL_Tackles/blitz/static/pcard/pcard.js) made sport-neutral, so every board on the shared
 * props page gets the same card: Props · Role · Form · Log · History · Schedule.
 *   - wraps the board's showDetail(p): the side panel gets a "Full card" button
 *   - double-click a row (or press F with a row selected) opens it; ← / → step through the board, Esc / Back closes
 * This week's numbers come from the board's own player object (p). History comes from
 *   GET {API}/api/wk/pcard/<id>?name=&team=      (wk_props.py → adapter.player_card(), wk_card.py shapes)
 * A board that ships its own card (WhizShap, Hawkey Shots and Saves inject pcard/pcard.js) keeps it: this script
 * stands down when window.__pcard is set by the time the page has loaded.
 *
 * Which stat a game-log row is read for: p.stat_key (multi-market boards: the market the board is showing), else
 * CFG.pcard.stat_key, else 'val'. p.stat_label names the stat (else CFG.pcard.unit); CFG.pcard.weekly / when_label. Injury adjustments: p.adj = [{who, text}] — shown only when the adapter says the
 * projection really moved for an injury (his own, a teammate's, an opponent's).
 */
(function () {
  'use strict';
  if (window.__wkcard) return;
  window.__wkcard = true;

  const VERSION = '1.1.2';      // 1.1.0 (2026-11-30): Evaluate a line on the Props tab; 1.1.1: also when a hub opens the card;
                                // 1.1.2 (2026-12-08): cfg.pcard.pronoun ('he' default, 'she' for the women's boards)
  const BASE = location.pathname.replace(/\/[^\/]*$/, '');
  const TABS = [['props', 'Props'], ['role', 'Role'], ['form', 'Form'], ['log', 'Log'], ['history', 'History'], ['schedule', 'Schedule']];
  const S = { p: null, last: null, pid: null, data: null, err: null, tab: 'props', line: null, scope: 'cur', open: false, req: 0, fromBoard: true, opts: {}, ev: null };
  const CACHE = new Map();
  const CACHE_MS = 5 * 60 * 1000;

  // ── formatting ────────────────────────────────────────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ok = v => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
  const f = (v, d = 1) => ok(v) ? Number(v).toFixed(d) : '–';
  const pct = (v, d = 0) => ok(v) ? (Number(v) * 100).toFixed(d) + '%' : '–';
  const odds = o => ok(o) ? (Number(o) > 0 ? '+' : '') + Math.round(Number(o)) : '–';
  const sg = (v, d = 1) => ok(v) ? (Number(v) > 0 ? '+' : '') + Number(v).toFixed(d) : '–';
  const fairOdds = p => !ok(p) || p <= 0 || p >= 1 ? null : (p >= 0.5 ? -Math.round(100 * p / (1 - p)) : Math.round(100 * (1 - p) / p));
  const evCls = v => !ok(v) ? '' : (v > 0 ? 'pc-pos-ev' : 'pc-neg-ev');
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  const fmtV = (v, fm) => {
    if (v === null || v === undefined || v === '') return '–';
    if (fm === 'text') return esc(v);
    if (fm === 'pct') return pct(v, 0);
    if (fm === 'int') return f(v, 0);
    if (ok(v)) { const n = Number(v); return fm && /^n\d$/.test(fm) ? n.toFixed(+fm[1]) : (Number.isInteger(n) ? String(n) : n.toFixed(1)); }
    return esc(v);
  };

  // the board's globals (wk-props.js is a classic script: its top-level bindings are shared)
  // standalone (a hub page: wkcard.open(p, {cfg, api})) brings its own config; on the props board it is wk-props.js's CFG
  const cfg = () => { if (S.opts.cfg) return S.opts.cfg; try { return CFG || {}; } catch (_) { return {}; } };
  const PC = () => cfg().pcard || {};
  const PRONOUNS = { he: { s: 'he', o: 'him', p: 'his', P: 'His' }, she: { s: 'she', o: 'her', p: 'her', P: 'Her' } };
  const PN = () => PRONOUNS[PC().pronoun] || PRONOUNS.he;    // the card's words for the player
  const statName = () => (cfg().product || {}).stat || 'stat';
  const UNIT = () => (S.p && S.p.stat_label) || PC().unit || statName();
  const weekly = () => PC().weekly != null ? !!PC().weekly : (cfg().product || {}).period === 'week';
  const WHEN = () => PC().when_label || (weekly() ? 'This week' : 'Today');
  const sport = () => ((cfg().product || {}).name_a || '') + ((cfg().product || {}).name_b || '');

  // ── state from the board's player object ─────────────────────────────────
  const statKey = p => (p && (p.stat_key || (p.x || {}).stat_key)) || PC().stat_key || 'val';
  const linesOf = p => Object.keys(p.lines || {}).map(Number).filter(x => !Number.isNaN(x)).sort((a, b) => a - b);
  function primaryLine(p) {
    if (p._primary && ok(p._primary.line)) return Number(p._primary.line);
    const ls = linesOf(p); const c = Math.floor(p.proj || 0) + 0.5;
    if (!ls.length) return c;
    return ls.reduce((b, x) => Math.abs(x - c) < Math.abs(b - c) ? x : b, ls[0]);
  }
  const rowsOf = p => (p._rows || []).slice();
  function bestAt(p, side, line) {
    const r = rowsOf(p).filter(r => String(r.side).toLowerCase() === side && Number(r.line) === Number(line));
    return r.sort((a, b) => (b.ev_pct ?? -99) - (a.ev_pct ?? -99))[0] || null;
  }
  const pOver = (p, line) => { const v = (p.lines || {})[String(line)] ?? (p.lines || {})[Number(line).toFixed(1)]; return ok(v) ? Number(v) : null; };

  // ── log helpers ───────────────────────────────────────────────────────────
  const logRows = () => (S.data && S.data.log) || [];
  const sv = r => { const v = r[statKey(S.p)]; return ok(v) ? Number(v) : null; };
  const pv = r => { const pr = r.proj; if (pr == null) return null; if (typeof pr === 'object') { const v = pr[statKey(S.p)]; return ok(v) ? Number(v) : null; } return ok(pr) ? Number(pr) : null; };
  const scoped = sc => logRows().filter(r => sc === 'both' || r.scope === sc);
  const games = rows => rows.filter(r => r.played !== false && sv(r) !== null);
  const usageCols = () => (S.data && S.data.usage) || [];
  const U0 = () => usageCols()[0] || null;
  function rate(rows, line) {
    const g = games(rows);
    if (!g.length) return null;
    const over = g.filter(r => sv(r) > line).length;
    const u = U0();
    return { n: g.length, over, pct: over / g.length, avg: avg(g.map(sv)), use: u ? avg(g.filter(r => ok(r[u.key])).map(r => +r[u.key])) : null };
  }
  const lab = r => r.label || (r.date ? String(r.date).slice(5).replace('-', '/') : '');

  // ── DOM scaffolding ───────────────────────────────────────────────────────
  let ov, topEl, wrap;
  function build() {
    ov = document.createElement('div');
    ov.id = 'pcard'; ov.className = 'wkc'; ov.hidden = true; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = `
      <div class="pc-top">
        <button type="button" data-a="close" title="Back to the board (Esc)">&larr; Board</button>
        <span class="pc-crumb"><span data-r="sport"></span> &middot; <b>Player card</b></span>
        <span class="pc-sp"></span>
        <span class="pc-kbd">&larr; &rarr; to step through the board</span>
        <button type="button" data-a="prev" title="Previous player (&larr;)">&lsaquo;</button>
        <span class="pc-pos" data-r="pos"></span>
        <button type="button" data-a="next" title="Next player (&rarr;)">&rsaquo;</button>
        <button type="button" data-a="close" title="Close (Esc)">&times;</button>
      </div>
      <div class="pc-scroll"><div class="pc-wrap"></div></div>`;
    document.body.appendChild(ov);
    topEl = ov.querySelector('.pc-top');
    wrap = ov.querySelector('.pc-wrap');
    ov.addEventListener('click', onClick);
    ov.addEventListener('input', evInput);
    ov.addEventListener('keydown', evKey);
  }
  function onClick(e) {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'close') close();
    else if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'tab') { S.tab = a.dataset.v; renderBody(); }
    else if (act === 'line') { S.line = Number(a.dataset.v); renderBody(); renderStrip(); }
    else if (act === 'scope') { S.scope = a.dataset.v; renderBody(); }
    else if (act === 'evgo') evRun();
    else if (act === 'evsign') { const e2 = S.ev; if (e2) { e2[a.dataset.v + 'Neg'] = !e2[a.dataset.v + 'Neg']; a.textContent = e2[a.dataset.v + 'Neg'] ? '\u2212' : '+'; } }
    else if (act === 'evstep') { const e2 = S.ev; if (e2) { e2.line = Math.max(0.5, snapLine((ok(e2.line) ? Number(e2.line) : 0) + Number(a.dataset.v))); e2.lineTxt = undefined; e2.res = null; e2.err = null; renderBody(); } }
    else if (act === 'evboard') { const e2 = S.ev; if (e2) { evBoard(e2, S.p); e2.res = null; e2.err = null; renderBody(); } }
    else if (act === 'evfill') evFill(Number(a.dataset.v));
  }

  // ── board rows (prev / next) ──────────────────────────────────────────────
  const boardRows = () => [...document.querySelectorAll('#tbody > tr[data-idx]')];
  const selIdx = () => boardRows().findIndex(t => t.classList.contains('sel'));
  function step(d) {
    const r = boardRows(); const i = selIdx(); const j = i + d;
    if (i < 0 || j < 0 || j >= r.length) return;
    r[j].click();
    r[j].scrollIntoView({ block: 'nearest' });
  }
  function posLabel() {
    const r = boardRows(); const i = S.fromBoard ? selIdx() : -1;
    topEl.querySelector('[data-r=pos]').textContent = i >= 0 ? `${i + 1} / ${r.length}` : '';
    topEl.querySelector('[data-a=prev]').disabled = i <= 0;
    topEl.querySelector('[data-a=next]').disabled = i < 0 || i >= r.length - 1;
    topEl.querySelector('[data-r=sport]').textContent = sport();
    const hub = !!S.opts.cfg;                     // opened from a hub: no board to step through
    ['.pc-kbd', '[data-a=prev]', '[data-a=next]', '[data-r=pos]'].forEach(q => { const el = topEl.querySelector(q); if (el) el.style.display = hub ? 'none' : ''; });
  }

  // ── open / close ──────────────────────────────────────────────────────────
  function open(p, opts = {}) {
    if (!p) return;
    if (!ov) build();
    const same = S.pid === String(p.id) && (S.opts.api || '') === (opts.api || '');
    S.opts = { cfg: opts.cfg || null, api: opts.api || null, params: opts.params || null, evaluate: opts.evaluate || null };
    S.p = p; S.pid = String(p.id); S.fromBoard = opts.fromBoard !== false && !opts.cfg;
    if (opts.tab) S.tab = opts.tab;
    if (!same) { S.line = opts.line != null ? Number(opts.line) : primaryLine(p); S.data = null; S.err = null; S.ev = null; }
    else if (opts.line != null) S.line = Number(opts.line);
    else if (!linesOf(p).includes(S.line) && p._primary) S.line = primaryLine(p);     // market switched under the card
    if (!S.open) {
      S.open = true; ov.hidden = false; document.body.classList.add('pc-lock');
      try { history.pushState({ wkcard: true }, '', location.pathname + location.search + '#card'); } catch (_) { /* file:// */ }
    }
    if (!same) ov.querySelector('.pc-scroll').scrollTop = 0;
    render();
    if (!same || !S.data) load();
  }
  function close(fromPop) {
    if (!S.open) return;
    S.open = false; ov.hidden = true; document.body.classList.remove('pc-lock');
    if (!fromPop && history.state && history.state.wkcard) history.back();
  }
  window.addEventListener('popstate', () => { if (S.open) close(true); });
  document.addEventListener('keydown', e => {
    if (window.__pcard) return;
    const t = e.target; if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!S.open) {
      const onBoard = document.getElementById('page-projections')?.classList.contains('active');
      if ((e.key === 'f' || e.key === 'F') && S.last && onBoard) { e.preventDefault(); open(S.last); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight' || e.key === 'j') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'k') { e.preventDefault(); step(-1); }
    else if (/^[1-6]$/.test(e.key)) { S.tab = TABS[+e.key - 1][0]; renderBody(); }
  });
  document.addEventListener('dblclick', e => {
    if (window.__pcard) return;
    const tr = e.target.closest && e.target.closest('#tbody > tr[data-idx]');
    if (tr && S.last) { e.preventDefault(); open(S.last); }
  });

  async function load() {
    const pid = S.pid, id = ++S.req, p = S.p;
    const ck = (S.opts.api || '') + '|' + pid;
    const hit = CACHE.get(ck);
    if (hit && Date.now() - hit.t < CACHE_MS) { S.data = hit.d; render(); return; }
    try {
      const q = new URLSearchParams({ name: p.name || '', team: p.team || '', ...(S.opts.params || {}) });
      const url = S.opts.api ? `${S.opts.api}/${encodeURIComponent(pid)}?${q}` : `${BASE}/api/wk/pcard/${encodeURIComponent(pid)}?${q}`;
      const r = await fetch(url, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || (r.status === 404 ? 'game log and history are not on this copy of the board' : 'HTTP ' + r.status));
      CACHE.set(ck, { t: Date.now(), d: j });
      if (id === S.req) { S.data = j; S.err = null; render(); }
    } catch (err) {
      if (id === S.req) { S.err = String(err.message || err); render(); }
    }
  }

  // ── render ────────────────────────────────────────────────────────────────
  function render() {
    if (!S.open || !S.p) return;
    posLabel();
    wrap.innerHTML = `<div class="pc-hero" data-r="hero"></div><div class="pc-strip" data-r="strip"></div>
      <div class="pc-tabs" role="tablist" data-r="tabs"></div><div class="pc-body" data-r="body"></div>`;
    renderHero(); renderStrip(); renderBody();
  }
  const $ = r => wrap.querySelector(`[data-r=${r}]`);
  function nextGame() { const s = (S.data && S.data.schedule) || []; return s[0] || null; }
  function whenText(g) {
    if (!g || !g.date) return '';
    const d = new Date(g.date);
    if (Number.isNaN(d.getTime())) return String(g.date);
    const hasTime = String(g.date).length > 10;
    return (g.label ? g.label + ' · ' : '') + d.toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }) + (hasTime ? ' · ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
  }
  function renderHero() {
    const p = S.p, b = (S.data && S.data.bio) || {};
    const shot = b.headshot ? `<img src="${esc(b.headshot)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${esc(initials(p.name))}'}))">`
      : `<span>${esc(initials(p.name))}</span>`;
    const st = p.status || {};
    const stCls = /out|r/i.test(st.kind || '') ? 'r' : /q|y/i.test(st.kind || '') ? 'y' : 'g';
    const chips = [(st.label ? `<span class="pc-pill ${stCls}">${esc(st.label)}</span>` : ''),
      (adjOf(p).length ? `<span class="pc-pill y" title="the projection is adjusted for injury news — see Role">injury-adjusted</span>` : ''),
      (p.overridden ? `<span class="pc-pill v">✎ override</span>` : ''),
      (p._hasEv ? `<span class="pc-pill g">EV play</span>` : '')]
      .concat((p.chips || []).map(c => `<span class="pc-pill ${c.kind === 'brass' ? 'b' : ''}">${esc(c.label)}</span>`)).join('');
    const g = nextGame();
    const sub = [p.pos ? `<b>${esc(p.pos)}</b>` : '', p.pos_group && p.pos_group !== p.pos ? esc(p.pos_group) : '', esc(p.team || ''),
      ok(b.number) ? '#' + esc(b.number) : '', ok(p.gp) && p.gp > 0 ? `${esc(p.gp)} games in model` : ''].filter(Boolean).join('<span class="pc-dot">·</span>');
    $('hero').innerHTML = `
      <div class="pc-shot">${shot}</div>
      <div style="min-width:0">
        <div class="pc-name" role="heading" aria-level="1">${esc(p.name)}</div>
        <div class="pc-sub">${sub}</div>
        <div class="pc-bio">${b.line ? esc(b.line) : (S.data ? '' : '&nbsp;')}</div>
      </div>
      <div class="pc-game">
        <div class="pc-match">${esc(p.matchup || '')}</div>
        <div class="pc-when">${esc(whenText(g))}</div>
        <div class="pc-chips">${chips}</div>
      </div>`;
  }

  function renderStrip() {
    const p = S.p, L = S.line;
    const o = bestAt(p, 'over', L), u = bestAt(p, 'under', L);
    const po = pOver(p, L);
    const cur = rate(scoped('cur'), L), l10 = rate(games(scoped('both')).slice(0, 10), L);
    const priceTile = (lb, r) => `<div class="pc-tile"><div class="pc-tl">${lb} ${f(L, 1)}</div>
      <div class="pc-tv">${r && ok(r.odds) ? odds(r.odds) : '–'}</div>
      <div class="pc-ts">${r ? `${esc(r.book || '')} · <b class="${evCls(r.ev_pct)}">EV ${sg(r.ev_pct, 1)}%</b>${r.qualifies ? ' · <b class="pc-pos-ev">play</b>' : ''}` : 'not priced'}</div></div>`;
    const ut = PC().usage_proj;                              // {key:'x.exp_min', label:'Proj. minutes', sub:'x.min_note'}
    const uv = ut ? getK(p, ut.key) : null;
    const useTile = ut ? `<div class="pc-tile"><div class="pc-tl">${esc(ut.label)}</div><div class="pc-tv">${fmtV(uv, ut.fmt || 'n1')}</div>
        <div class="pc-ts">${ut.sub ? esc(getK(p, ut.sub) ?? '') : (U0() && l10 && ok(l10.use) ? `last 10 avg ${f(l10.use, 1)}` : '')}</div></div>`
      : `<div class="pc-tile"><div class="pc-tl">Season avg</div><div class="pc-tv">${cur ? f(cur.avg, 1) : (S.data ? '–' : '…')}</div><div class="pc-ts">${cur ? `${cur.n} games this season` : esc(UNIT())}</div></div>`;
    const adjN = adjOf(p).length;
    $('strip').innerHTML = `
      <div class="pc-tile lead"><div class="pc-tl">Our projection · ${esc(UNIT())}</div>
        <div class="pc-tv">${f(p.proj, 2)}</div>
        <div class="pc-ts">${ok(p.med) ? `median ${f(p.med, 0)} · ` : ''}${ok(p.p10) ? `P10–P90 ${f(p.p10, 0)}–${f(p.p90, 0)}` : ''}${p.overridden ? ` · <b>override</b> (model ${f(p.lambda_model, 2)})` : ''}${adjN ? ` · <b class="pc-red" style="cursor:pointer" data-a="tab" data-v="role">injury-adjusted ▸</b>` : ''}</div></div>
      <div class="pc-tile"><div class="pc-tl">Line ${f(L, 1)}</div>
        <div class="pc-tv">${pct(po, 0)} <span style="font-size:13px" class="pc-muted">over</span></div>
        <div class="pc-ts">fair ${odds(fairOdds(po))} / ${odds(fairOdds(po == null ? null : 1 - po))}</div></div>
      ${priceTile('Best over', o)}${priceTile('Best under', u)}
      ${useTile}
      <div class="pc-tile"><div class="pc-tl">Form vs ${f(L, 1)}</div>
        <div class="pc-tv">${l10 ? `${l10.over}/${l10.n}` : (S.data ? '–' : '…')}</div>
        <div class="pc-ts">${l10 ? `last ${l10.n} · avg ${f(l10.avg, 1)}` : 'last 10'}${cur ? ` · season ${pct(cur.pct)}` : ''}</div></div>`;
  }
  function getK(p, key) {
    if (!key) return null;
    let v = p; for (const k of String(key).split('.')) { if (v == null) return null; v = v[k]; }
    return v;
  }

  function renderBody() {
    const d = S.data || {};
    const counts = { props: rowsOf(S.p).length, log: games(scoped('cur')).length, history: ((d.plays || []).length) + ((d.pending || []).length), schedule: (d.schedule || []).length, role: adjOf(S.p).length ? '!' : 0 };
    $('tabs').innerHTML = TABS.map(([k, lb], i) => `<button type="button" class="pc-tab" role="tab" data-a="tab" data-v="${k}" aria-selected="${S.tab === k}" title="${i + 1}">${lb}${counts[k] ? `<span class="pc-n"${k === 'role' ? ' style="color:var(--yellow,#8A5D05);font-weight:700"' : ''}>${counts[k]}</span>` : ''}</button>`).join('');
    const body = $('body');
    const needsData = S.tab !== 'props' && S.tab !== 'role';
    let warn = '';
    if (S.err) warn = `<div class="pc-warn">History didn't load: ${esc(S.err)}. ${esc(WHEN())}'s numbers are from the board.</div>`;
    if (needsData && !S.data && !S.err) { body.innerHTML = `<div class="pc-loading"><span class="pc-spin"></span>Loading game log and history…</div>`; return; }
    const fn = { props: tabProps, role: tabRole, form: tabForm, log: tabLog, history: tabHistory, schedule: tabSchedule }[S.tab];
    const foc = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.e : null;
    try { body.innerHTML = warn + fn(); } catch (e) { console.error('[wk-card]', e); body.innerHTML = warn + `<div class="pc-empty">This section hit an error: ${esc(e.message)}</div>`; }
    if (foc) { const el = body.querySelector(`[data-e="${foc}"]`); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) { /* not a text field */ } } }
  }

  const sec = (title, note, inner) => `<div class="pc-sec"><h3>${title}</h3>${note ? `<p class="pc-note">${note}</p>` : ''}${inner}</div>`;
  const kitHTML = (name, p) => { if (S.opts.cfg) return ''; try { const fn = window[name]; return typeof fn === 'function' ? fn(p) : ''; } catch (_) { return ''; } };
  const mini = (k, v, s, cls = '') => `<div class="pc-mini"><div class="k">${k}</div><div class="v ${cls}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  function lineChips(withBook) {
    const p = S.p, prim = primaryLine(p);
    let ls = linesOf(p); if (!ls.includes(S.line)) ls = ls.concat([S.line]).sort((a, b) => a - b);
    if (ls.length > 13) { const c = ls.indexOf(S.line), a = Math.max(0, Math.min(c - 6, ls.length - 13)); ls = ls.slice(a, a + 13); }   // a window around the line
    return `<div class="pc-chiprow"><span class="lbl">Line</span>${ls.map(L =>
      `<button type="button" class="pc-chip" data-a="line" data-v="${L}" aria-pressed="${S.line === L}">${f(L, 1)}${withBook && prim === L && p._primary ? '<span class="bk">book</span>' : ''}</button>`).join('')}</div>`;
  }

  // ── injury adjustments (p.adj) ────────────────────────────────────────────
  const WHO = { self: 'self', own: 'self', teammate: 'Teammate', team: 'Teammate', opponent: 'Opponent', opp: 'Opponent', lineup: 'Lineup', goalie: 'Goalie' };
  const adjOf = p => ((p && p.adj && p.adj.length) ? p.adj : (p === S.p && S.data && S.data.adj) || []);   // a hub sends it with the card
  function adjHTML(p) {
    const a = adjOf(p).filter(x => x && x.text);
    if (!a.length) return '';
    return `<div class="pc-adj"><h4>Adjusted for injury news</h4><ul>${a.map(x => `<li><span class="w">${esc(WHO[x.who] === 'self' ? PN().P + ' status' : WHO[x.who] || x.who || 'Note')}</span>${esc(x.text)}${x.effect ? ` <b>${esc(x.effect)}</b>` : ''}</li>`).join('')}</ul>
      <div class="pc-adj-foot">The projection above already includes this. If the news changes (${PN().s} is ruled in or out, a teammate returns or is ruled out), it is off until the model re-runs — adjust for it.</div></div>`;
  }
  window.wkAdjHTML = adjHTML;

  // ── Props ─────────────────────────────────────────────────────────────────
  function tabProps() {
    const p = S.p;
    const rows = rowsOf(p).sort((a, b) => Number(a.line) - Number(b.line) || String(a.side).localeCompare(String(b.side)));
    const tbl = rows.length ? `<div class="pc-tw"><table class="pc-t"><thead><tr>
        <th>Prop</th><th>Ours</th><th>Fair</th><th>Edge</th><th>Kelly</th><th>Best price</th><th>Books</th><th>Good to</th><th class="l">Status</th></tr></thead><tbody>
      ${rows.map(r => {
        const st = r.qualifies ? '<span class="pc-pill g">EV play</span>'
          : r.started ? '<span class="pc-pill">started</span>' : r.stale ? '<span class="pc-pill y">stale ⏱</span>'
          : r.blocked ? `<span class="pc-pill y" title="${esc(r.blocked_note || '')}">⚑ ${esc(String(r.skip_reason || 'blocked').replace(/_/g, ' '))}</span>`
          : r.skip_reason ? `<span class="pc-muted">${esc(String(r.skip_reason).replace(/_/g, ' '))}</span>` : '<span class="pc-muted">—</span>';
        return `<tr class="${r.qualifies ? 'pc-q' : ''}"${evUrl() ? ` data-a="evfill" data-v="${Number(r.line)}" title="Load this line into Evaluate a line"` : ''}><td class="b">${String(r.side).toLowerCase() === 'over' ? 'Over' : 'Under'} ${f(r.line, 1)}</td>
          <td>${pct(r.model_prob, 1)}</td><td>${pct(r.fair_prob, 1)} <span class="pc-muted">${odds(fairOdds(r.fair_prob))}</span></td>
          <td class="${evCls(r.ev_pct)}"><b>${sg(r.ev_pct, 1)}%</b></td><td>${ok(r.kelly_pct) && r.kelly_pct > 0 ? f(r.kelly_pct, 2) + '%' : '–'}</td>
          <td class="b">${odds(r.odds)} <span class="pc-muted" style="font-weight:400">${esc(r.book || '')}</span></td>
          <td>${esc(r.n_books ?? '–')}</td><td>${odds(r.good_to)}</td><td class="l">${st}</td></tr>`;
      }).join('')}</tbody></table></div>` : `<div class="pc-empty">No prices on the board for ${PN().o} right now — the ladder below is the model alone.</div>`;
    const pend = (S.data && S.data.pending) || [];
    const pendTbl = pend.length ? sec(`Logged plays on ${PN().o} <span class="pc-muted" style="letter-spacing:0">(${pend.length})</span>`, 'From the bet log, waiting on the grader.', playsTable(pend, true)) : '';
    const kL = kitHTML('ladderHTML', p), kD = kitHTML('distHTML', p);
    const ladderSec = kL ? `<div class="pc-sec pc-kit">${kL}</div>` : sec('Line ladder', 'Model P(over) at every line.', ownLadder(p));
    const distSec = kD ? `<div class="pc-sec pc-kit">${kD}</div>` : '';
    return adjHTML(p) + pendTbl + sec(`${esc(WHEN())}'s props <span class="pc-muted" style="letter-spacing:0">(${rows.length})</span>`, `Every line the board priced for ${PN().o}, at the best price across books. Green edge = +EV; only <b>EV play</b> rows are logged and graded.`, tbl)
      + evalSec()
      + `<div class="pc-grid2">${ladderSec}${distSec}</div>`
      + (decompHTML(p) ? sec('What moves the projection', PC().decomp_note || 'The usage and rate rows behind the projection, and the multipliers applied to it (1.000 = neutral).', decompHTML(p)) : '');
  }
  // ── Evaluate a line (v1.1.0) ──────────────────────────────────────────────
  // Any line at any price, priced on the server with the sport's own math: GET {BASE}/api/wk/evaluate, the route the
  // side panel's "Evaluate a line" already uses (wk_props.py -> adapter.evaluate()), so the card, the side panel and the
  // board agree. A hub that opens the card on .../api/wk/pcard (wk_props.mount_card) gets the sibling .../api/wk/evaluate
  // that mount_card adds; any other standalone page can pass its own route: wkcard.open(p, {..., evaluate: url}).
  // No route (features.evaluate === false, a standalone card on another API) -> no section. Public copy
  // (window.__WK_SNAP): the section says the tool runs live and shows no inputs.
  function evUrl() {
    if (S.opts.evaluate) return S.opts.evaluate;
    if (S.opts.api) return /\/api\/wk\/pcard$/.test(S.opts.api) ? S.opts.api.replace(/\/pcard$/, '/evaluate') : null;
    if (S.opts.cfg) return null;
    return (cfg().features || {}).evaluate === false ? null : `${BASE}/api/wk/evaluate`;
  }
  const snapLine = v => Math.round(Number(v) * 2) / 2;
  function evBoard(e, p) {            // the best board price each side at e.line, when the board has that line
    let hit = false;
    for (const side of ['over', 'under']) {
      const r = bestAt(p, side, e.line);
      if (r && ok(r.odds)) { const o = Math.round(Number(r.odds)); e[side] = String(Math.abs(o)); e[side + 'Neg'] = o < 0; hit = true; }
    }
    return hit;
  }
  function evInit(p) {
    const e = { pid: String(p.id), line: ok(S.line) ? Number(S.line) : primaryLine(p), over: '', under: '', overNeg: true, underNeg: true, res: null, err: null, busy: false, req: 0 };
    evBoard(e, p);
    return e;
  }
  const evPrice = (e, side) => { const d = String(e[side] || '').replace(/\D/g, ''); return d ? (e[side + 'Neg'] ? -1 : 1) * Number(d) : null; };
  function evalSec() {
    const p = S.p;
    if (!evUrl()) return '';
    if (window.__WK_SNAP) return sec('Evaluate a line', 'Pricing a line you type runs live on the Pi. This public copy is a saved snapshot, so the tool is not on it.', '');
    if (!S.ev || S.ev.pid !== String(p.id)) S.ev = evInit(p);
    const e = S.ev;
    const price = (side, lab) => `<label class="pc-evf"><span>${lab}</span><span class="pc-evp">
        <button type="button" class="pc-evsg" data-a="evsign" data-v="${side}" title="Switch between minus and plus" aria-label="${lab}: switch between minus and plus">${e[side + 'Neg'] ? '−' : '+'}</button>
        <input class="pc-in" data-e="${side}" type="text" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="115" aria-label="${lab}" value="${esc(e[side])}"></span></label>`;
    const board = bestAt(p, 'over', e.line) || bestAt(p, 'under', e.line);
    return `<div class="pc-sec" data-r="evsec"><h3>Evaluate a line</h3><p class="pc-note">Any ${esc(UNIT())} line, any price you can get. It is priced with the same math as the board: our probability, the fair price, EV and Kelly. Leave a side blank to skip it${rowsOf(p).length ? '; tap a row above to load it' : ''}.</p>
      <div class="pc-evl">
        <label class="pc-evf"><span>Line</span><span class="pc-evp">
          <button type="button" class="pc-evsg" data-a="evstep" data-v="-0.5" aria-label="Line down a half">−</button>
          <input class="pc-in" data-e="line" type="text" inputmode="decimal" autocomplete="off" maxlength="6" aria-label="Line" value="${esc(e.lineTxt != null ? e.lineTxt : f(e.line, 1))}">
          <button type="button" class="pc-evsg" data-a="evstep" data-v="0.5" aria-label="Line up a half">+</button></span></label>
        ${price('over', 'Over price')}${price('under', 'Under price')}
        <div class="pc-evb"><button type="button" class="pc-evgo" data-a="evgo">Calculate EV</button>${board ? '<button type="button" class="pc-chip" data-a="evboard">Board prices</button>' : ''}</div>
      </div><div data-r="evout">${evOut()}</div></div>`;
  }
  function evOut() {
    const e = S.ev; if (!e) return '';
    if (e.busy) return '<div class="pc-loading"><span class="pc-spin"></span>Pricing…</div>';
    if (e.err) return `<div class="pc-warn" style="margin-bottom:0">${esc(e.err)}</div>`;
    const d = e.res; if (!d) return '';
    const bar = ok(d.bar) ? Number(d.bar) : 5;
    const V = { play: ['EV play', 'g'], check: ['check the flag', 'y'], thin: ['under the bar', ''], pass: ['pass', ''] };
    const sides = d.sides || [];
    const verdict = s => s.verdict || (!ok(s.ev) ? null : (s.flags || []).some(fl => fl.block) && s.ev >= bar ? 'check' : s.ev >= bar ? 'play' : s.ev > 0 ? 'thin' : 'pass');
    const hasGT = sides.some(s => ok(s.good_to));
    const rows = sides.map(s => {
      const has = ok(s.odds), vk = verdict(s), v = V[vk];
      const pill = has && v ? `<span class="pc-pill ${v[1]}">${v[0]}</span>` : '';
      return `<tr class="${has && vk === 'play' ? 'pc-q' : ''}"><td class="b">${s.side === 'over' ? 'Over' : 'Under'} ${f(d.line, 1)}<span class="pc-evm">${has ? `at ${odds(s.odds)} ${pill}` : 'no price typed'}</span></td>
        <td>${pct(s.p_win, 1)}</td><td>${odds(s.fair)}</td><td class="b pc-evw">${has ? odds(s.odds) : '<span class="pc-muted">–</span>'}</td>
        <td class="${has ? evCls(s.ev) : ''}">${has ? `<b>${sg(s.ev, 1)}%</b>` : '<span class="pc-muted">–</span>'}</td>
        <td>${has && ok(s.kelly_pct) && s.kelly_pct > 0 ? f(s.kelly_pct, 2) + '%' : '–'}</td>${hasGT ? `<td>${odds(s.good_to)}</td>` : ''}
        <td class="l pc-evw">${pill || '<span class="pc-muted">—</span>'}</td></tr>`;
    }).join('');
    const flags = sides.flatMap(s => (s.flags || []).map(fl => `<div class="pc-evflag ${fl.block ? 'blk' : ''}"><b>${s.side === 'over' ? 'Over' : 'Under'}${fl.block ? ' · blocked' : ''}</b> ${esc(fl.text)}</div>`)).join('');
    const foot = [d.lam_label, ok(d.p_push) && d.p_push > 0 ? `push ${pct(d.p_push, 1)}` : null, ok(d.hold_pct) ? `book hold ${f(d.hold_pct, 1)}%` : null,
      `EV play at ${f(bar, 0)}% or more`, hasGT ? 'Good to = the worst price that still clears the bar' : null].filter(Boolean).map(esc).join(' · ');
    return `<div class="pc-tw"><table class="pc-t pc-evt"><thead><tr><th>Side</th><th>Ours</th><th>Fair</th><th class="pc-evw">Your price</th><th>EV</th><th>Kelly</th>${hasGT ? '<th>Good to</th>' : ''}<th class="l pc-evw">Verdict</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${flags}<p class="pc-note" style="margin:10px 0 0">${foot}${(d.notes || []).length ? '<br>' + d.notes.map(esc).join('<br>') : ''}<br>Priced now, on the board's latest numbers.</p>`;
  }
  function evPaint() {
    const out = wrap && wrap.querySelector('[data-r=evout]'); if (out) out.innerHTML = evOut();
    const li = wrap && wrap.querySelector('[data-e=line]'); if (li && S.ev && document.activeElement !== li) li.value = f(S.ev.line, 1);
  }
  function evInput(ev) {
    const t = ev.target, k = t && t.dataset ? t.dataset.e : null, e = S.ev;
    if (!k || !e) return;
    if (k === 'line') { e.lineTxt = t.value; const v = parseFloat(String(t.value).replace(',', '.')); if (Number.isFinite(v) && v > 0) e.line = v; return; }
    const raw = String(t.value);
    if (/[-−]/.test(raw)) e[k + 'Neg'] = true; else if (/\+/.test(raw)) e[k + 'Neg'] = false;
    const dig = raw.replace(/\D/g, '');
    e[k] = dig;
    if (dig !== raw) { t.value = dig; const b = t.parentNode.querySelector('[data-a=evsign]'); if (b) b.textContent = e[k + 'Neg'] ? '−' : '+'; }
  }
  function evKey(ev) {
    const t = ev.target; if (!t || !t.dataset || !t.dataset.e) return;
    if (ev.key === 'Enter') { ev.preventDefault(); evRun(); } else if (ev.key === 'Escape') { ev.preventDefault(); t.blur(); }
  }
  function evFill(line) {             // a row of the props table was tapped: load its line and the board's prices, then price it
    if (window.__WK_SNAP || !S.p || !ok(line) || !evUrl()) return;
    if (!S.ev || S.ev.pid !== String(S.p.id)) S.ev = evInit(S.p);
    const e = S.ev; e.line = Number(line); e.lineTxt = undefined; e.over = ''; e.under = ''; evBoard(e, S.p);
    renderBody();
    const s2 = wrap.querySelector('[data-r=evsec]'); if (s2 && s2.scrollIntoView) s2.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    evRun();
  }
  async function evRun() {
    const e = S.ev, url = evUrl(); if (!e || !S.p || !url) return;
    const line = snapLine(e.line), over = evPrice(e, 'over'), under = evPrice(e, 'under');
    e.res = null; e.lineTxt = undefined;
    e.err = !(line > 0) ? 'Enter a line, like 2.5.'
      : over == null && under == null ? 'Enter the price for at least one side, like −115 or +120.'
      : [over, under].some(v => v != null && Math.abs(v) < 100) ? 'American prices are 100 or more: −115, +120.' : null;
    if (e.err) { evPaint(); return; }
    e.line = line; e.busy = true; const id = ++e.req; evPaint();
    try {
      const q = new URLSearchParams({ player: e.pid, line: String(line), ...(S.opts.params || {}) });
      if (over != null) q.set('over', String(over));
      if (under != null) q.set('under', String(under));
      try { if (!S.opts.evaluate && typeof viewingPeriod !== 'undefined' && viewingPeriod) q.set('period', viewingPeriod); } catch (_) { /* standalone */ }
      const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}${q}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) throw new Error(d.error || (r.status === 404 ? 'the evaluate route is not on this server' : 'HTTP ' + r.status));
      if (id !== e.req || S.ev !== e) return;
      e.res = d; e.err = null;
    } catch (x) {
      if (id !== e.req || S.ev !== e) return;
      e.err = String(x.message || x).replace(/^Bad: /, '');
    }
    e.busy = false; evPaint();
  }
  function ownLadder(p) {
    return `<table class="pc-t"><thead><tr><th>Line</th><th>P(over)</th><th>Fair O</th><th>Fair U</th></tr></thead><tbody>${linesOf(p).map(L => {
      const v = pOver(p, L); return `<tr><td class="b">${f(L, 1)}</td><td>${pct(v, 1)}</td><td>${odds(fairOdds(v))}</td><td>${odds(fairOdds(v == null ? null : 1 - v))}</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  function boardRowsHTML(items, p) {
    const fmtB = (v, fm) => { if (S.opts.cfg) return fmtV(v, fm); try { return typeof fmt === 'function' ? fmt(v, fm, p) : fmtV(v, fm); } catch (_) { return fmtV(v, fm); } };
    return (items || []).map(c => ({ c, v: getK(p, c.key && c.key.startsWith('line:') ? null : c.key) }))
      .filter(({ c, v }) => v !== null && v !== undefined && v !== '' && !(c.fmt === 'warn' && !v))
      .map(({ c, v }) => mini(esc(String(c.label).replace(/<[^>]+>/g, '')), fmtB(v, c.fmt), '')).join('');
  }
  function decompHTML(p) {
    const D = cfg().detail || {};
    const minis = boardRowsHTML(D.usage, p);
    const fs = (p.factors || []).filter(fc => ok(fc.value));
    const fac = fs.map(fc => {
      const d = Number(fc.value) - 1, w = Math.min(Math.abs(d) / 0.15, 1) * 50;
      const col = d >= 0 ? 'var(--green,#1C7444)' : 'var(--red,#AE3328)';
      const pos = d >= 0 ? `left:50%;width:${w}%` : `left:${50 - w}%;width:${w}%`;
      return `<div class="pc-fac"><span title="${esc(fc.label)}">${esc(String(fc.label).replace(/_/g, ' '))}</span><div class="t"><span class="c"></span><span class="f" style="${pos};background:${col}"></span></div><span class="n">×${f(fc.value, 3)}</span></div>`;
    }).join('');
    if (!minis && !fac) return '';
    return (minis ? `<div class="pc-minis">${minis}</div>` : '') + fac;
  }

  // ── Role ──────────────────────────────────────────────────────────────────
  function tabRole() {
    const p = S.p, D = cfg().detail || {};
    const ctx = boardRowsHTML(D.context, p), use = boardRowsHTML(D.usage, p);
    const st = p.status || {};
    const injMini = (st.label || p.injury) ? mini('Injury', esc(p.injury || st.label || '—'), st.raw && st.raw !== p.injury ? esc(st.raw) : '') : '';
    const tonight = (ctx || use || injMini) ? `<div class="pc-minis">${use}${ctx}${injMini}</div>` : '<div class="pc-empty">The board carries no usage rows for this sport.</div>';
    const thisWeek = sec(esc(WHEN()), 'What the model expects.', adjHTML(p) + tonight);
    const lg = logRows();
    if (!S.data && !S.err) return thisWeek + `<div class="pc-loading"><span class="pc-spin"></span>Loading recent usage…</div>`;
    const cur = games(scoped('cur'));
    const uc = usageCols();
    const season = cur.length ? `<div class="pc-minis">
      ${mini(`${esc(UNIT())} / G`, f(avg(cur.map(sv)), 2), `${cur.length} games this season`)}
      ${uc.map(u => { const vs = cur.filter(r => ok(r[u.key])).map(r => +r[u.key]); return vs.length ? mini(`${esc(u.label)} / G`, fmtV(avg(vs), u.fmt === 'pct' ? 'pct' : 'n1'), `${vs.length} games`) : ''; }).join('')}
      ${mini('High / low', `${f(Math.max(...cur.map(sv)), 0)} / ${f(Math.min(...cur.map(sv)), 0)}`, 'this season')}</div>` : '<div class="pc-empty">No games yet this season.</div>';
    const u = U0();
    let chart = '';
    if (u) {
      const last = games(lg).filter(r => ok(r[u.key])).slice(0, 17).reverse();
      const ut = PC().usage_proj, ref = ut ? getK(p, ut.key) : null;
      chart = last.length ? sec(esc(u.label), `Last ${last.length} games${ok(ref) ? `; dashed line is ${esc(WHEN().toLowerCase())}'s projected ${esc(u.label.toLowerCase())}` : ''}.`,
        `<div class="pc-tw">${barChart(last.map(r => ({ v: +r[u.key] || 0, top: fmtV(r[u.key], u.fmt === 'pct' ? 'pct' : 'n0'), l1: (r.home === false ? '@' : '') + (r.opp || ''), l2: lab(r), color: 'var(--navy-ink,#14233A)', op: 0.85 })), { h: 200, ref: ok(ref) ? Number(ref) : null, refLab: 'proj ' + f(ref, 0), minW: 560, fmt: u.fmt === 'pct' ? (v => Math.round(v * 100) + '%') : null })}</div>`) : '';
    }
    return `<div class="pc-grid2">${thisWeek}${sec('This season', '', season)}</div>` + chart;
  }

  // ── Form ──────────────────────────────────────────────────────────────────
  function tabForm() {
    const L = S.line, lg = logRows();
    if (!games(lg).length) return lineChips(true) + `<div class="pc-empty">No games logged for ${PN().o} yet.</div>`;
    const both = games(scoped('both'));
    const m = (lb, rr) => mini(lb, rr ? pct(rr.pct) : '–', rr ? `${rr.over}/${rr.n} over · avg ${f(rr.avg, 1)}` : 'no games');
    const minis = `<div class="pc-minis">${m('Last 5', rate(both.slice(0, 5), L))}${m('Last 10', rate(both.slice(0, 10), L))}${m('Last 20', rate(both.slice(0, 20), L))}${m('This season', rate(scoped('cur'), L))}${m('Last season', rate(scoped('prev'), L))}</div>`;
    const last = both.slice(0, 20).reverse();
    const chart = barChart(last.map(r => ({
      v: sv(r) || 0, top: String(sv(r) ?? '–'), l1: (r.home === false ? '@' : '') + (r.opp || ''), l2: lab(r),
      color: sv(r) > L ? 'var(--green,#1C7444)' : 'var(--red,#AE3328)', op: sv(r) > L ? 0.9 : 0.55, mark: pv(r)
    })), { h: 220, ref: L, refLab: 'line ' + f(L, 1), minW: 560 });
    const opp = S.p.opp, u = U0();
    const useMed = u ? median(both.filter(r => ok(r[u.key])).map(r => +r[u.key])) : null;
    const rest = r => ok(r.rest) ? +r.rest : null;
    const splits = [
      ['Home', both.filter(r => r.home === true)], ['Away', both.filter(r => r.home === false)],
      [`vs ${esc(opp || '—')}`, opp ? both.filter(r => r.opp === opp) : []],
      ...(both.some(r => r.started != null) ? [['Started', both.filter(r => r.started === true)], ['Off the bench', both.filter(r => r.started === false)]] : []),
      ...(u && ok(useMed) ? [[`${esc(u.label)} ≥ ${fmtV(useMed, u.fmt === 'pct' ? 'pct' : 'n0')}`, both.filter(r => ok(r[u.key]) && +r[u.key] >= useMed)], [`${esc(u.label)} < ${fmtV(useMed, u.fmt === 'pct' ? 'pct' : 'n0')}`, both.filter(r => ok(r[u.key]) && +r[u.key] < useMed)]] : []),
      ...(both.some(r => r.fav != null) ? [['Team favoured', both.filter(r => r.fav === true)], ['Team underdog', both.filter(r => r.fav === false)]] : []),
      ...(both.some(r => rest(r) != null) ? [[weekly() ? 'Short rest (< 7 days)' : 'No rest (back-to-back)', both.filter(r => rest(r) != null && rest(r) < (weekly() ? 7 : 2))], ['Rested', both.filter(r => rest(r) != null && rest(r) >= (weekly() ? 7 : 2))]] : []),
    ].filter(([, rr]) => rr.length).map(([lb, rr]) => { const x = rate(rr, L); return `<tr><td>${lb}</td><td>${x ? x.n : 0}</td><td class="b">${x ? f(x.avg, 2) : '–'}</td><td>${x ? pct(x.pct) : '–'}</td>${u ? `<td>${x && ok(x.use) ? fmtV(x.use, u.fmt === 'pct' ? 'pct' : 'n1') : '–'}</td>` : ''}</tr>`; }).join('');
    return lineChips(true) + minis
      + sec(`Last ${last.length} games vs ${f(L, 1)}`, 'Green = over, red = under; ◆ = what the model projected that game (where a projection file covers it).', `<div class="pc-tw">${chart}</div>`)
      + sec('Splits', 'This season and last, against the selected line. Small cells are noise — read the n.', `<div class="pc-tw"><table class="pc-t"><thead><tr><th>Split</th><th>GP</th><th>Avg ${esc(UNIT())}</th><th>Over ${f(L, 1)}</th>${u ? `<th>${esc(u.label)}</th>` : ''}</tr></thead><tbody>${splits}</tbody></table></div>`);
  }

  // ── Log ───────────────────────────────────────────────────────────────────
  function tabLog() {
    const L = S.line, d = S.data || {};
    const chips = `<div class="pc-chiprow"><span class="lbl">Season</span>${[['cur', 'This season'], ['prev', 'Last season'], ['both', 'Both']].map(([k, l]) => `<button type="button" class="pc-chip" data-a="scope" data-v="${k}" aria-pressed="${S.scope === k}">${l}</button>`).join('')}</div>`;
    const rows = scoped(S.scope);
    if (!rows.length) return chips + lineChips(false) + '<div class="pc-empty">No games logged for this span.</div>';
    const sk = statKey(S.p);
    const cols = (d.log_cols || []).length ? d.log_cols : [{ key: sk, label: UNIT() }];
    const ncol = cols.length + 5;
    let lastSeason = null;
    const body = rows.map(r => {
      let div = '';
      if (S.scope === 'both' && r.season !== lastSeason) { lastSeason = r.season; div = `<tr class="pc-div"><td colspan="${ncol}">${esc(r.season)}${r.scope === 'cur' ? ' · this season' : ''}</td></tr>`; }
      const v = sv(r), played = r.played !== false && v !== null;
      const res = played ? (v > L ? '<span class="pc-hit">O</span>' : v === L ? '<span class="pc-muted">P</span>' : '<span class="pc-miss">U</span>') : '<span class="pc-muted">—</span>';
      return div + `<tr class="${played ? '' : 'pc-dim'}"><td>${esc(lab(r))}</td><td>${esc((r.date || '').slice(5, 10).replace('-', '/'))}</td><td class="l">${r.home === false ? '@' : 'vs'} ${esc(r.opp || '')}${r.note ? ` <span class="pc-muted">${esc(r.note)}</span>` : ''}</td>
        ${cols.map(c => `<td class="${c.key === sk ? 'b' : ''}">${fmtV(r[c.key], c.fmt)}</td>`).join('')}
        <td>${f(pv(r), 2)}</td><td>${res}</td></tr>`;
    }).join('');
    return chips + lineChips(false) + sec('Game log', `Every stored game, newest first. O/U is against ${f(L, 1)} ${esc(UNIT())}; Proj is what the model said that game.`,
      `<div class="pc-tw"><table class="pc-t"><thead><tr><th>${weekly() ? 'Wk' : 'G'}</th><th>Date</th><th class="l">Opp</th>${cols.map(c => `<th>${esc(c.label)}</th>`).join('')}<th>Proj</th><th>${f(L, 1)}</th></tr></thead><tbody>${body}</tbody></table></div>`);
  }

  // ── History ───────────────────────────────────────────────────────────────
  function playsTable(plays, pending) {
    return `<div class="pc-tw"><table class="pc-t"><thead><tr><th>${weekly() ? 'Wk' : 'Date'}</th><th class="l">Play</th><th>Price</th><th>EV</th><th>Kelly</th><th>Proj</th><th>Actual</th><th>${pending ? 'Status' : 'Result'}</th>${pending ? '' : '<th>Units</th><th>CLV</th>'}</tr></thead><tbody>
      ${plays.map(r => `<tr><td>${esc(r.period || r.date || '')}</td><td class="l b">${String(r.side).toLowerCase() === 'over' ? 'Over' : 'Under'} ${f(r.line, 1)}${r.market ? ` <span class="pc-muted" style="font-weight:400">${esc(r.market)}</span>` : ''}</td>
        <td>${odds(r.odds)} <span class="pc-muted">${esc(r.book || '')}</span></td><td class="pc-pos-ev">${sg(r.ev_pct, 1)}%</td><td>${ok(r.kelly_pct) ? f(r.kelly_pct, 2) + '%' : '–'}</td>
        <td>${f(r.proj, 2)}</td><td class="b">${r.actual ?? '–'}</td>
        ${pending ? `<td><span class="pc-pill">${esc(r.state || 'pending')}</span></td>`
        : `<td>${r.result === 'win' ? '<span class="pc-pill g">W</span>' : r.result === 'loss' ? '<span class="pc-pill r">L</span>' : `<span class="pc-pill">${esc((r.result || 'P').toString().slice(0, 4))}</span>`}</td>
          <td class="${(r.units || 0) >= 0 ? 'pc-pos-ev' : 'pc-red'}"><b>${sg(r.units, 2)}</b></td><td class="${evCls(r.clv)}">${ok(r.clv) ? sg(r.clv, 1) : '–'}</td>`}</tr>`).join('')}</tbody></table></div>`;
  }
  function tabHistory() {
    const d = S.data || {}, ps = d.plays_summary;
    const acc = games(logRows()).filter(r => pv(r) !== null);
    const a = acc.length ? (() => { const e = acc.map(r => pv(r) - sv(r)); return { n: acc.length, mae: avg(e.map(Math.abs)), bias: avg(e), pm: avg(acc.map(pv)), am: avg(acc.map(sv)) }; })() : null;
    const model = `<div class="pc-minis">
      ${mini('Games graded', a ? a.n : '0', 'projection vs actual, from the projection files')}
      ${mini('MAE', a ? f(a.mae, 2) : '–', `${esc(UNIT())} per game`)}
      ${mini('Bias', a ? sg(a.bias, 2) : '–', a ? (a.bias > 0 ? `we run high on ${PN().o}` : `we run low on ${PN().o}`) : '')}
      ${mini('Avg proj / actual', a ? `${f(a.pm, 2)} / ${f(a.am, 2)}` : '–', '')}
      ${mini('EV plays', ps && ps.n ? `${ps.w}-${ps.l}${ps.p ? '-' + ps.p : ''}` : '0', 'settled qualifying plays')}
      ${mini('Units', ps && ps.n ? sg(ps.units, 2) + 'u' : '–', ps && ok(ps.roi) ? `ROI ${sg(ps.roi * 100, 1)}% (flat 1u)` : 'flat 1u', ps && ps.n ? (ps.units >= 0 ? 'pc-pos-ev' : 'pc-red') : '')}
      ${mini('CLV', ps && ok(ps.clv) ? sg(ps.clv, 2) : '–', 'vs the close')}</div>`;
    const last = acc.slice(0, 20).reverse();
    const accChart = last.length ? barChart(last.map(r => ({ v: sv(r), top: String(sv(r)), l1: (r.home === false ? '@' : '') + (r.opp || ''), l2: lab(r), color: 'var(--border2,#CDC4B0)', op: 1, mark: pv(r) })), { h: 200, minW: 520 })
      : `<div class="pc-empty">${PC().no_proj_history ? esc(PC().no_proj_history) : `No projection files cover ${PN().p} recent games yet.`}</div>`;
    const plays = d.plays || [], pend = d.pending || [];
    const sk = statKey(S.p), seasons = {};
    games(logRows()).forEach(r => { const k = r.season ?? '—'; (seasons[k] = seasons[k] || []).push(r); });
    const uc = usageCols();
    const car = Object.entries(seasons).sort((x, y) => String(y[0]).localeCompare(String(x[0])));
    const ctbl = car.length ? `<div class="pc-tw"><table class="pc-t"><thead><tr><th>Season</th><th class="l">Team</th><th>GP</th><th>${esc(UNIT())}</th><th>Per game</th>${uc.map(u => `<th>${esc(u.label)} / G</th>`).join('')}<th>High</th></tr></thead><tbody>
      ${car.map(([s, rr]) => { const tot = rr.reduce((t, r) => t + sv(r), 0); return `<tr><td>${esc(s)}</td><td class="l">${esc([...new Set(rr.map(r => r.team).filter(Boolean))].join(' / ') || S.p.team || '')}</td><td>${rr.length}</td><td class="b">${f(tot, Number.isInteger(tot) ? 0 : 1)}</td><td class="b">${f(tot / rr.length, 2)}</td>
        ${uc.map(u => { const vs = rr.filter(r => ok(r[u.key])).map(r => +r[u.key]); return `<td>${vs.length ? fmtV(avg(vs), u.fmt === 'pct' ? 'pct' : 'n1') : '–'}</td>`; }).join('')}<td>${f(Math.max(...rr.map(sv)), 0)}</td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="pc-empty">No games on record.</div>';
    const notes = (d.notes || []).length ? `<div class="pc-note" style="margin-top:-6px">${d.notes.map(esc).join('<br>')}</div>` : '';
    void sk;
    return sec(`Our model on ${PN().o}`, `Projections vs what ${PN().s} did, and every settled qualifying EV play (flat 1u).`, model)
      + sec('Projected vs actual', `Bars = actual ${esc(UNIT())}, ◆ = the model's projection that game.`, `<div class="pc-tw">${accChart}</div>`)
      + (pend.length ? sec(`Pending plays <span class="pc-muted" style="letter-spacing:0">(${pend.length})</span>`, 'Logged, not graded yet.', playsTable(pend, true)) : '')
      + sec(`Graded EV plays <span class="pc-muted" style="letter-spacing:0">(${plays.length})</span>`, '', plays.length ? playsTable(plays, false) : '<div class="pc-empty">No settled EV plays on him yet.</div>')
      + sec('By season', 'From the stored game log.', ctbl) + notes;
  }

  // ── Schedule ──────────────────────────────────────────────────────────────
  function tabSchedule() {
    const s = (S.data && S.data.schedule) || [];
    if (!s.length) return sec('Upcoming', '', `<div class="pc-empty">${esc((S.data && S.data.schedule_note) || `No upcoming games on file for ${PN().p} team.`)}</div>`);
    const both = games(scoped('both')), L = S.line;
    const extra = (S.data && S.data.schedule_cols) || [];
    const rows = s.map(g => {
      const x = rate(both.filter(r => r.opp === g.opp), L);
      const d = g.date ? new Date(g.date) : null, good = d && !Number.isNaN(d.getTime()), hasTime = String(g.date || '').length > 10;
      return `<tr><td>${esc(g.label || '')}</td><td>${good ? d.toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }) : esc(g.date || '–')}</td><td>${good && hasTime ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '–'}</td>
        <td class="l b">${g.home === false ? '@' : 'vs'} ${esc(g.opp || '')}</td>${extra.map(c => `<td>${fmtV(g[c.key], c.fmt)}</td>`).join('')}
        <td>${x ? x.n : 0}</td><td>${x ? f(x.avg, 2) : '–'}</td><td>${x ? `${x.over}/${x.n}` : '–'}</td></tr>`;
    }).join('');
    return sec('Upcoming', `Right columns: ${PN().p} own games against that team (this season + last), against ${f(L, 1)}.`,
      `<div class="pc-tw"><table class="pc-t"><thead><tr><th></th><th>Date</th><th>Time</th><th class="l">Opponent</th>${extra.map(c => `<th>${esc(c.label)}</th>`).join('')}<th>Met</th><th>Avg</th><th>Over ${f(L, 1)}</th></tr></thead><tbody>${rows}</tbody></table></div>`);
  }

  // ── tiny SVG charts (the tackles card's) ──────────────────────────────────
  function frame(n, o) {
    const padR = ok(o.ref) ? 78 : 10, W = Math.max(o.minW || 480, n * 50 + 40 + padR), H = o.h || 200, padL = 30, padT = 18, padB = 36;
    return { W, H, padL, padR, padT, padB, iw: W - padL - padR, ih: H - padT - padB };
  }
  function axis(F, max, fm) {
    const ticks = []; const stepV = max <= 1 ? 0.25 : max <= 5 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : max <= 60 ? 10 : Math.ceil(max / 5 / 10) * 10;
    for (let v = 0; v <= max + 1e-9; v += stepV) {
      const y = F.padT + F.ih - (v / max) * F.ih;
      ticks.push(`<line x1="${F.padL}" x2="${F.W - F.padR}" y1="${y}" y2="${y}" style="stroke:var(--border,#E4DED1)" stroke-width="1"/><text x="${F.padL - 6}" y="${y + 3.5}" text-anchor="end" font-size="10">${fm ? fm(v) : v}</text>`);
    }
    return ticks.join('');
  }
  function barChart(bars, o = {}) {
    const n = bars.length; if (!n) return '';
    const F = frame(n, o);
    const vals = bars.map(b => Number(b.v) || 0).concat(bars.map(b => Number(b.mark) || 0)).concat([Number(o.ref) || 0]);
    const top0 = Math.max(...vals) * 1.15;
    const max = top0 <= 1 ? 1 : Math.max(1, Math.ceil(top0));
    const bw = F.iw / n, w = Math.min(26, bw * 0.68);
    const y = v => F.padT + F.ih - (v / max) * F.ih;
    let s = axis(F, max, o.fmt);
    bars.forEach((b, i) => {
      const cx = F.padL + bw * i + bw / 2, v = Number(b.v) || 0, top = y(v);
      s += `<rect x="${cx - w / 2}" y="${top}" width="${w}" height="${Math.max(0, F.padT + F.ih - top)}" rx="3" style="fill:${b.color || 'var(--navy-ink,#14233A)'};opacity:${b.op ?? 1}"><title>${esc(b.l2 || '')} ${esc(b.l1 || '')}: ${esc(b.top || v)}</title></rect>`;
      const myy = ok(b.mark) ? y(Number(b.mark)) : null;
      const ly = myy != null && Math.abs(myy - top) < 14 ? Math.min(top, myy - 6) - 4 : top - 4;
      if (b.top) s += `<text x="${cx}" y="${ly}" text-anchor="middle" font-size="10" font-weight="600" style="fill:var(--bright,#101C2E)">${esc(b.top)}</text>`;
      if (ok(b.mark)) s += `<path d="M${cx} ${myy - 5}L${cx + 5} ${myy}L${cx} ${myy + 5}L${cx - 5} ${myy}Z" style="fill:var(--brass,#A8843F);stroke:var(--card,#fff)" stroke-width="1.5"><title>projected ${f(b.mark, 2)}</title></path>`;
      if (b.l1) s += `<text x="${cx}" y="${F.H - 20}" text-anchor="middle" font-size="10" font-weight="600">${esc(b.l1)}</text>`;
      if (b.l2) s += `<text x="${cx}" y="${F.H - 7}" text-anchor="middle" font-size="9">${esc(b.l2)}</text>`;
    });
    if (ok(o.ref)) { const ry = y(Number(o.ref)); s += `<line x1="${F.padL}" x2="${F.W - F.padR}" y1="${ry}" y2="${ry}" style="stroke:var(--bright,#101C2E)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${F.W - F.padR + 6}" y="${ry + 3.5}" text-anchor="start" font-size="10" font-weight="600" style="fill:var(--bright,#101C2E)">${esc(o.refLab || '')}</text>`; }
    return `<svg class="pc-chart" viewBox="0 0 ${F.W} ${F.H}" style="min-width:${Math.min(F.W, o.minW || 480)}px;max-width:${F.W}px;margin:0 auto" role="img">${s}</svg>`;
  }

  // ── hook into the board ───────────────────────────────────────────────────
  const ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/></svg>';
  function addButton() {
    const ds = document.querySelector('#d-content .ds');
    if (!ds || ds.querySelector('.pc-open-btn')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pc-open-btn'; b.title = 'Open the full player card (F, or double-click the row)';
    b.innerHTML = ICON + 'Full card';
    b.addEventListener('click', e => { e.stopPropagation(); open(S.last); });
    ds.appendChild(b);
  }
  function hook() {
    const orig = window.showDetail;
    if (typeof orig !== 'function') return false;
    if (orig.__wkcard) return true;
    const wrapped = function (p) {
      const r = orig.apply(this, arguments);
      try {
        if (p && p.id != null) {
          S.last = p; addButton();
          if (S.open && S.fromBoard) open(p);
        }
      } catch (e) { console.warn('[wk-card]', e); }
      return r;
    };
    wrapped.__wkcard = true;
    window.showDetail = wrapped;
    return true;
  }
  function init() {
    if (window.__pcard) return;                 // the board injected its own card (WhizShap, Hawkey): it wins
    build();
    let tries = 0;
    (function retry() { if (!hook() && ++tries < 50) setTimeout(retry, 200); })();
    if (location.hash === '#card') { try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { /* noop */ } }
  }
  // wait for every script on the page (a sport's own pcard.js is injected after this file)
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);

  window.wkcard = { open: (p, opts) => open(p || S.last, opts), close: () => close(), version: VERSION };
})();
