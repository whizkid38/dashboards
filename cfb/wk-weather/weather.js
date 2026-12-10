/* wk-weather.js — Game-Day Weather on every outdoor game card (deploy/wk/wk_weather.py serves it at <prefix>/wk-weather/weather.js).
 *
 * A board drops two kinds of placeholder into its own markup and the feed fills them; nothing else changes:
 *   WKWeather.flag({id, away, home, start})   on a game card (the card's top row): one small flag. An alert tier or an NWS
 *                                             warning shows its emoji and label in the tier's colour; an outdoor game with
 *                                             no alert shows the kickoff read (temp · wind). Domes, closed roofs and games
 *                                             the weather pull doesn't cover show nothing. Clicking it opens the game the
 *                                             way the card does and lands on the Weather section.
 *   WKWeather.full({id, away, home, start})   on the matchup page: the whole breakdown the Game-Day Weather board has —
 *                                             alerts and what they mean, the kickoff read, field / park wind, the fitted
 *                                             NFL read or the baseball carry read, phase by phase, hour by hour.
 * Start it once:  WKWeather.start({url: ROOT + "/api/wk/weather"})
 * id = ESPN's event id (NFL, CFB) or the schedule's id (MLB, college baseball) when the board has it; away / home = the
 * full team names; start = ISO start time. A game matches by id first, else by both names and a start within 30 h.
 * On the public copy (window.__WK_SNAP) it reads the one saved answer. If the feed can't load, the placeholders stay hidden.
 */
(function () {
  "use strict";
  const W = {url: null, refresh: 300000, data: null, ver: 0, busy: false, failed: false, jump: null, board: "../weather/"};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const num = v => v !== null && v !== undefined && v !== "" && isFinite(+v);
  const r0 = v => num(v) ? Math.round(+v) : "—";
  const f1 = v => num(v) ? (+v).toFixed(1) : "—";
  const sg = (v, d = 1) => num(v) ? (v > 0 ? "+" : "") + (+v).toFixed(d) : "—";
  const pc = (v, d = 0) => num(v) ? (100 * v).toFixed(d) + "%" : "—";
  const nrm = s => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/'/g, "").replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(Boolean).join(" ");
  const same = (x, y) => !!x && !!y && (x === y || (x.length > 3 && y.length > 3 && (x.startsWith(y + " ") || y.startsWith(x + " "))));
  const RANK = r => r >= 3 ? "r3" : r === 2 ? "r2" : "r1";
  const BALL = s => s === "MLB" || s === "CBB";

  const css = `
.wkw{display:inline-flex;align-items:center;gap:4px;max-width:58%;min-width:0;padding:2px 8px;border-radius:999px;font:600 11px var(--sans,system-ui);
  line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;border:1px solid var(--border);background:var(--track);color:var(--dim)}
.wkw[hidden]{display:none}
.wkw:hover{border-color:var(--brass)}
.wkw .e{font-size:12px;line-height:1}.wkw .t{overflow:hidden;text-overflow:ellipsis}.wkw .n{font-weight:700;opacity:.8}
.wkw.r1{background:var(--yellow-soft,color-mix(in srgb,var(--yellow) 16%,transparent));border-color:color-mix(in srgb,var(--yellow) 45%,var(--border));color:var(--yellow)}
.wkw.r2{background:color-mix(in srgb,color-mix(in srgb,var(--red) 50%,var(--yellow)) 16%,transparent);border-color:color-mix(in srgb,color-mix(in srgb,var(--red) 50%,var(--yellow)) 50%,var(--border));color:color-mix(in srgb,var(--red) 55%,var(--yellow))}
.wkw.r3,.wkw.sev{background:var(--red-soft,color-mix(in srgb,var(--red) 14%,transparent));border-color:color-mix(in srgb,var(--red) 50%,var(--border));color:var(--red)}
.wkw-full{font-size:13px;color:var(--text)}
.wkw-full[hidden]{display:none}
.wkw-msg{color:var(--dim);font-size:12.5px}
.wkw-hd{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin-bottom:12px;color:var(--dim);font-size:12.5px}
.wkw-hd b{color:var(--bright);font-weight:600}.wkw-hd a{margin-left:auto;color:var(--dim);text-decoration:underline dotted}.wkw-hd a:hover{color:var(--brass)}
.wkw-lab{font-size:10.5px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--dim);margin:16px 0 6px}
.wkw-al{display:grid;gap:8px}
.wkw-a{border:1px solid var(--border);border-left:4px solid var(--yellow);border-radius:8px;padding:9px 12px;background:var(--surface)}
.wkw-a.r2{border-left-color:color-mix(in srgb,var(--red) 55%,var(--yellow))}.wkw-a.r3,.wkw-a.sev{border-left-color:var(--red)}
.wkw-a .h{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline}.wkw-a .h b{font-weight:700;color:var(--bright)}.wkw-a .h small{color:var(--dim)}
.wkw-a p{margin:4px 0 0;line-height:1.45;color:var(--text)}
.wkw-ok{border:1px dashed var(--border);border-radius:8px;padding:9px 12px;color:var(--dim)}
.wkw-tiles{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}
.wkw-tile{border:1px solid var(--border);border-radius:8px;padding:8px 11px;background:var(--surface)}
.wkw-tile .k{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dim)}
.wkw-tile .v{font:600 18px var(--display,var(--sans,system-ui));color:var(--bright);margin-top:2px}
.wkw-tile .s{font-size:11.5px;color:var(--dim);margin-top:1px}
.wkw-p{margin:0;line-height:1.5}.wkw-p+.wkw-p{margin-top:6px}
.wkw-tw{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--border);border-radius:8px}
.wkw-tw table{margin:0}.wkw-tw td.r,.wkw-tw th.r{text-align:right}.wkw-tw td{font-family:var(--mono,monospace);font-size:12.5px}
.wkw-tw td:first-child{font-family:var(--sans,system-ui);font-weight:600;color:var(--bright)}
.wkw-tw tr.beyond td{color:var(--dim);font-style:italic}
.wkw-fg{display:flex;flex-wrap:wrap;gap:6px 18px}.wkw-fg span{white-space:nowrap}.wkw-fg b{color:var(--bright);font-weight:600}
.wkw-ft{margin-top:12px;font-size:11.5px;color:var(--dim);line-height:1.5}
.wkw-stale{margin-bottom:10px;font-size:12px;color:var(--red);background:var(--red-soft,transparent);border-radius:6px;padding:5px 9px}
`;

  function find(k) {
    const d = W.data; if (!d || !k) return null;
    const gs = d.games || [];
    if (k.id) { const g = gs.find(x => String(x.game_id) === String(k.id)); if (g) return g; }
    const a = nrm(k.a), h = nrm(k.h), t = Date.parse(k.t);
    if (!a || !h) return null;
    const c = gs.filter(x => { const xa = nrm(x.away), xh = nrm(x.home); return (same(xh, h) && same(xa, a)) || (same(xh, a) && same(xa, h)); })
      .map(x => ({x, dt: isFinite(t) ? Math.abs(Date.parse(x.game_time_utc) - t) : 0})).filter(o => !(o.dt > 30 * 3600000)).sort((p, q) => p.dt - q.dt);
    return c.length ? c[0].x : null;
  }
  const indoor = g => !!g.indoor || !!g.no_data;   // dome, a closed roof, or no forecast hours left: no flag
  const keyOf = el => ({id: el.dataset.wkwId || "", a: el.dataset.wkwA || "", h: el.dataset.wkwH || "", t: el.dataset.wkwT || ""});
  const kstr = k => [k.id, k.a, k.h, k.t].join("|");
  const tierLine = t => `${t.emoji || ""} ${t.label || t.key}${t.reason ? " (" + t.reason + ")" : ""}`;

  function flagHTML(g) {
    const sev = g.severe || [], tiers = (g.tiers || []).slice().sort((x, y) => (y.rank || 0) - (x.rank || 0)), s = g.snapshot || {};
    const read = [num(s.temp_f) ? r0(s.temp_f) + "°F" + (num(s.feels_f) && Math.abs(s.feels_f - s.temp_f) >= 3 ? " (feels " + r0(s.feels_f) + "°)" : "") : "",
      num(s.wind_mph) ? "wind " + r0(s.wind_mph) + (num(s.gust_mph) ? "–" + r0(s.gust_mph) : "") + " mph " + (s.wind_compass || "") : "",
      num(s.rain_pct) ? r0(s.rain_pct) + "% precip" : ""].filter(Boolean).join(" · ");
    const tip = [...sev.map(a => "⚠ " + (a.headline || a.event)), ...tiers.map(tierLine), read, g.lead || s.lead ? "forecast " + (s.lead || "") : ""].filter(Boolean).join("\n");
    if (sev.length) return {cls: "sev", html: `<span class="e">⛈️</span><span class="t">${esc(sev[0].event || "Severe weather")}</span>${sev.length + tiers.length > 1 ? `<span class="n">+${sev.length + tiers.length - 1}</span>` : ""}`, tip};
    if (tiers.length) { const t = tiers[0];
      return {cls: RANK(t.rank || 1), html: `<span class="e">${esc(t.emoji || "🌦️")}</span><span class="t">${esc(t.label || t.key)}</span>${tiers.length > 1 ? `<span class="n">+${tiers.length - 1}</span>` : ""}`, tip}; }
    if (!num(s.temp_f) && !num(s.wind_mph)) return null;
    const icon = num(s.snow_inhr) && s.snow_inhr > 0 ? "🌨️" : num(s.rain_pct) && s.rain_pct >= 50 ? "🌧️" : num(s.rain_pct) && s.rain_pct >= 25 ? "🌦️" : num(s.wind_mph) && s.wind_mph >= 12 ? "💨" : "🌤️";
    return {cls: "", html: `<span class="e">${icon}</span><span class="t">${r0(s.temp_f)}° · ${r0(s.wind_mph)} mph</span>`, tip: "No weather alert · " + tip};
  }

  // ── the full breakdown ──
  const tzTime = (iso, tz) => { const t = new Date(iso); if (!isFinite(t)) return "";
    try { return t.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit", timeZone: tz || undefined}); } catch (e) { return t.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"}); } };
  const ago = iso => { const t = Date.parse(iso); if (!isFinite(t)) return ""; const m = Math.max(0, (Date.now() - t) / 60000);
    return m < 1 ? "just now" : m < 60 ? Math.round(m) + " min ago" : m < 48 * 60 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
  const tile = (k, v, s) => `<div class="wkw-tile"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
  const tw = (head, rows) => `<div class="wkw-tw"><table class="bt-tbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const feels = h => num(h.feels_like_f) ? h.feels_like_f : num(h.feels_f) ? h.feels_f : num(h.wind_chill_f) ? h.wind_chill_f : num(h.heat_index_f) ? h.heat_index_f : null;
  const rate = v => num(v) && v > 0 ? (+v).toFixed(2) : "0";

  function fullHTML(g) {
    const s = g.snapshot || {}, fm = g.forecast_meta || {}, fo = g.field_orientation, nm = g.nfl_model, ball = BALL(g.sport);
    const roof = g.roof && g.roof !== "open" ? g.roof : g.roof === "open" ? "open air" : "";
    const hd = `<div class="wkw-hd"><span><b>${esc(g.venue || "")}</b>${g.home_location ? " · " + esc(g.home_location) : ""}</span>${roof ? `<span>${esc(roof)}</span>` : ""}
      <span>${esc(g.start_local || g.status_detail || "")}</span>${s.lead ? `<span>forecast at ${esc(s.lead)}</span>` : ""}
      ${fm.fetched_at ? `<span title="${esc(new Date(fm.fetched_at).toLocaleString())}">pulled ${esc(ago(fm.fetched_at))}</span>` : ""}
      <a href="${esc(W.board)}" target="_blank" rel="noopener">Game-Day Weather board ↗</a></div>`;
    if (indoor(g)) return hd + `<div class="wkw-ok">${esc(g.no_data || "Indoors")}${g.roof_note && !String(g.no_data || "").includes(g.roof_note) ? " · " + esc(g.roof_note) : ""}. ${g.indoor || /roof/i.test(g.no_data || "") ? "Weather doesn't reach the field, so the card carries no weather flag." : "Nothing left to forecast for this game."}</div>`;
    let h = hd;
    if (g.stale) h += `<div class="wkw-stale">⚠️ Last good forecast${g.stale_at ? " from " + esc(ago(g.stale_at)) : ""}: the latest fetch failed and is retrying.</div>`;
    if (g.roof_note) h += `<div class="wkw-p" style="margin-bottom:10px"><b>Roof:</b> ${esc(g.roof_note)}</div>`;

    // alerts
    const sev = g.severe || [], tiers = (g.tiers || []).slice().sort((x, y) => (y.rank || 0) - (x.rank || 0));
    h += `<div class="wkw-lab">Alerts · ${sev.length + tiers.length}</div>`;
    h += sev.length || tiers.length ? `<div class="wkw-al">${sev.map(a => `<div class="wkw-a sev"><div class="h">⛈️ <b>${esc(a.event)}</b><small>National Weather Service${a.expires ? " · until " + esc(tzTime(a.expires, g.tz)) : ""}</small></div><p>${esc(a.headline || "")}</p></div>`).join("")}
      ${tiers.map(t => `<div class="wkw-a ${RANK(t.rank || 1)}"><div class="h">${esc(t.emoji || "")} <b>${esc(t.label || t.key)}</b><small>${esc(t.reason || "")}</small></div>${t.impact ? `<p>${esc(t.impact)}</p>` : ""}</div>`).join("")}</div>`
      : `<div class="wkw-ok">No weather alert for this game: every reading is under the alert thresholds the weather bots use.</div>`;

    // the kickoff read
    const fl = num(s.feels_f) && Math.abs(s.feels_f - s.temp_f) >= 1 ? `feels ${r0(s.feels_f)}°${s.feels_type ? " (" + esc(String(s.feels_type).replace(/_/g, " ")) + ")" : ""}` : "";
    h += `<div class="wkw-lab">${ball ? "First pitch" : "Kickoff"} read</div><div class="wkw-tiles">
      ${tile("Temperature", num(s.temp_f) ? r0(s.temp_f) + "°F" : "—", fl)}
      ${tile("Wind", num(s.wind_mph) ? r0(s.wind_mph) + " mph" : "—", `${num(s.gust_mph) ? "gusts " + r0(s.gust_mph) + " · " : ""}from ${esc(s.wind_compass || "—")}`)}
      ${tile("Precipitation", num(s.rain_pct) ? r0(s.rain_pct) + "%" : "—", `${rate(s.rain_inhr)} in/hr rain${num(s.snow_inhr) && s.snow_inhr > 0 ? " · " + rate(s.snow_inhr) + " in/hr snow" : ""}`)}
      ${tile("Humidity", num(s.humidity) ? r0(s.humidity) + "%" : "—", "")}
      ${g.pace && num(g.pace.total_min) ? tile("Game length", Math.round(g.pace.total_min) + " min", `${g.pace.delay_min ? "+" + g.pace.delay_min + " min delay · " : ""}${esc({prior: "typical length", live: "live pace"}[g.pace.source] || g.pace.source || "")}${g.pace.postpone_risk ? " · postponement risk" : ""}`) : ""}</div>`;

    // field wind (football) / park wind (baseball)
    if (fo && !ball) {
      h += `<div class="wkw-lab">Wind on this field</div>${(fo.detail && fo.detail.length ? fo.detail : [fo.short]).filter(Boolean).map(x => `<p class="wkw-p">${esc(x)}</p>`).join("")}
        <div class="wkw-fg" style="margin-top:8px"><span>Along the field <b>${r0(Math.abs(fo.max_along_mph ?? fo.along_mph))} mph</b></span><span>Across <b>${r0(Math.abs(fo.max_cross_mph ?? fo.cross_mph))} mph</b></span>
        ${fo.headwind_end ? `<span>Into the <b>${esc(fo.headwind_end)}</b> end zone</span>` : ""}${num(fo.azimuth) ? `<span>Field axis <b>${r0(fo.azimuth)}°</b> <small>(${esc(fo.confidence || "")})</small></span>` : ""}${fo.at ? `<span>Peak at <b>${esc(fo.at)}</b>${fo.phase_span ? " (" + esc(fo.phase_span) + ")" : ""}</span>` : ""}</div>`;
    }
    if (ball && (g.baseball_wind || g.impact)) {
      const bw = g.baseball_wind || {}, im = g.impact || {};
      h += `<div class="wkw-lab">Wind and carry at this park</div>${im.text ? `<p class="wkw-p">${esc(im.text)}</p>` : ""}
        <div class="wkw-fg" style="margin-top:8px">${bw.in_out_label ? `<span>In / out <b>${esc(bw.in_out_label)}</b></span>` : ""}${bw.lr_label ? `<span>Left / right <b>${esc(bw.lr_label)}</b></span>` : ""}
        ${num(im.net_ft) ? `<span>Fly-ball carry <b>${sg(im.net_ft, 0)} ft</b></span>` : ""}${num(im.hr_pct) ? `<span>Home runs <b>${sg(im.hr_pct, 0)}%</b>${num(im.hr_min) && num(im.hr_max) ? ` <small>(${sg(im.hr_min, 0)} to ${sg(im.hr_max, 0)}% over the game)</small>` : ""}</span>` : ""}
        ${num(im.runs_pct) ? `<span>Runs <b>${sg(im.runs_pct, 1)}%</b></span>` : ""}${num(im.xbh_pct) ? `<span>Extra-base hits <b>${sg(im.xbh_pct, 1)}%</b></span>` : ""}</div>
        ${im.wind_known === false ? `<div class="wkw-ft">This park's centre-field bearing isn't measured yet, so wind direction relative to the field is unknown.</div>` : ""}`;
    }
    if (nm) {
      const fg = nm.fg || {}, fc = nm.fg_calm || {};
      h += `<div class="wkw-lab">What the history says (NFL fit)</div><div class="wkw-fg">
        <span>Totals lean <b>${sg(nm.totals_lean_pts, 1)} pts</b></span><span>Completion % <b>${sg(nm.comp_pct_delta, 1)}</b></span>
        ${["35", "45", "52"].filter(k => num(fg[k])).map(k => `<span>FG ${k} yd <b>${pc(fg[k])}</b> <small>(calm ${pc(fc[k])})</small></span>`).join("")}</div>
        <div class="wkw-ft">Fitted on ${esc(nm.n ?? "—")} games in the ${esc(nm.wind_bin || "")} mph wind bin, ${esc(nm.seasons || "")}. It reads total wind, not direction; the field read above has direction.</div>`;
    }

    // phase by phase
    const ph = (g.phases || []).filter(p => p && p.label);
    if (ph.length) {
      h += `<div class="wkw-lab">${ball ? "Inning by inning" : "Quarter by quarter"}</div>` + tw(
        `<th>${ball ? "Span" : "Period"}</th><th>Time</th><th class="r">Temp</th><th class="r">Feels</th><th class="r">Wind</th><th class="r">Gust</th><th>From</th>${ball ? "" : `<th class="r">Along</th><th class="r">Across</th>`}<th class="r">Precip</th><th class="r">Rain in/hr</th><th class="r">Snow in/hr</th>`,
        ph.map(p => `<tr class="${p.beyond_forecast ? "beyond" : ""}"><td>${esc(p.label)}</td><td>${esc(tzTime(p.start_utc, g.tz))}</td><td class="r">${r0(p.temp_f)}°</td><td class="r">${num(feels(p)) ? r0(feels(p)) + "°" : "—"}</td>
          <td class="r">${r0(p.wind_mph)}</td><td class="r">${r0(p.gust_mph)}</td><td>${esc(p.compass || "")}</td>${ball ? "" : `<td class="r">${r0(Math.abs(p.along_mph))}</td><td class="r">${r0(Math.abs(p.cross_mph))}</td>`}
          <td class="r">${num(p.rain_pct) ? r0(p.rain_pct) + "%" : "—"}</td><td class="r">${rate(p.rain_inhr)}</td><td class="r">${rate(p.snow_inhr)}</td></tr>`).join(""));
    }

    // hour by hour
    const hs = g.hours || [];
    if (hs.length) {
      const bx = ball && hs.some(x => num(x.hr_pct));
      h += `<div class="wkw-lab">Hour by hour · ${hs.length}</div>` + tw(
        `<th>Hour</th><th>${ball ? "Inning" : "Period"}</th><th class="r">Temp</th><th class="r">Feels</th><th class="r">Wind</th><th class="r">Gust</th><th>From</th>${ball ? (bx ? `<th class="r">In/out</th><th class="r">HR %</th>` : "") : `<th class="r">Along</th><th class="r">Across</th>`}<th class="r">Precip</th><th class="r">Rain in/hr</th><th class="r">Snow in/hr</th><th class="r">Humidity</th>`,
        hs.map(x => `<tr><td>${esc(x.display_time || tzTime(x.time_utc, g.tz))}</td><td>${esc(x.phase_span || x.inning_span || "")}</td><td class="r">${r0(x.temp_f)}°</td><td class="r">${num(feels(x)) ? r0(feels(x)) + "°" : "—"}</td>
          <td class="r">${r0(x.wind_mph)}</td><td class="r">${r0(x.gust_mph)}</td><td>${esc(x.compass || "")}</td>
          ${ball ? (bx ? `<td class="r">${sg(x.in_out_mph, 0)}</td><td class="r">${sg(x.hr_pct, 0)}</td>` : "") : `<td class="r">${num(x.along_mph) ? r0(Math.abs(x.along_mph)) : "—"}</td><td class="r">${num(x.cross_mph) ? r0(Math.abs(x.cross_mph)) : "—"}</td>`}
          <td class="r">${num(x.rain_pct) ? r0(x.rain_pct) + "%" : "—"}</td><td class="r">${rate(x.rain_inhr)}</td><td class="r">${rate(x.snow_inhr)}</td><td class="r">${num(x.humidity) ? r0(x.humidity) + "%" : "—"}</td></tr>`).join(""));
    }
    h += `<div class="wkw-ft">°F, mph, inches per hour. Wind "from" is the direction it blows from${ball ? "; in/out is toward (+) or from (−) centre field" : "; along / across are relative to this stadium's measured field axis"}.
      ${fm.lead_hours != null ? `Forecast ${f1(fm.lead_hours)} h before the start` : ""}${fm.missing_hours ? `, ${esc(fm.missing_hours)} hour${fm.missing_hours === 1 ? "" : "s"} missing` : ""}.
      Open-Meteo forecast, National Weather Service warnings. Same data as the Game-Day Weather board and the Discord weather alerts, refreshed every 10 minutes near game time, hourly otherwise.</div>`;
    return h;
  }

  function fill() {
    const flags = document.querySelectorAll(".wkw[data-wkw]"), fulls = document.querySelectorAll(".wkw-full[data-wkw]");
    if (!flags.length && !fulls.length) return;
    if (W.url && !W.data && !W.busy && !W.failed) load();
    if (!W.data) { flags.forEach(el => el.hidden = true);
      fulls.forEach(el => { if (el.dataset.wkwV !== "msg") { el.dataset.wkwV = "msg"; el.innerHTML = `<div class="wkw-msg">${W.failed ? "The weather feed isn't reachable from this board right now." : "Loading the weather…"}</div>`; } }); return; }
    flags.forEach(el => {
      if (el.dataset.wkwV === String(W.ver)) return;
      el.dataset.wkwV = String(W.ver);
      const g = find(keyOf(el)), fl = g && !indoor(g) ? flagHTML(g) : null;
      if (!fl) { el.hidden = true; el.innerHTML = ""; return; }
      el.className = "wkw " + fl.cls; el.title = fl.tip + "\nClick for the full weather breakdown"; el.innerHTML = fl.html; el.hidden = false;
      if (!el.dataset.wkwWired) { el.dataset.wkwWired = "1"; el.addEventListener("click", () => { W.jump = kstr(keyOf(el)); }); }   // bubbles on: the card opens the game
    });
    fulls.forEach(el => {
      if (el.dataset.wkwV === String(W.ver)) return;
      el.dataset.wkwV = String(W.ver);
      const k = keyOf(el), g = find(k);
      el.innerHTML = g ? fullHTML(g) : `<div class="wkw-msg">The weather pull doesn't cover this game (it covers the NFL, FBS and FCS college football, MLB and D-I college baseball, for the next few days).</div>`;
      el.hidden = false;
      if (W.jump && W.jump === kstr(k)) { W.jump = null; const t = el.closest("[id]") || el; setTimeout(() => t.scrollIntoView({behavior: "smooth", block: "start"}), 60); }
    });
  }

  async function load() {
    W.busy = true;
    try {
      const r = await fetch(W.url, {cache: "no-store"});
      const d = await r.json();
      if (!r.ok || !d || !d.ok) throw new Error((d && d.error) || "HTTP " + r.status);
      W.data = d; W.ver++; W.failed = false;
    } catch (e) {
      W.failed = !W.data; if (window.console) console.warn("wk-weather:", e.message || e);
    } finally { W.busy = false; }
    fill();
  }

  let pending = false;
  const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; fill(); }); };
  const attrs = o => { o = o || {}; return `data-wkw="1" data-wkw-id="${esc(o.id || "")}" data-wkw-a="${esc(o.away || "")}" data-wkw-h="${esc(o.home || "")}" data-wkw-t="${esc(o.start || "")}"`; };

  window.WKWeather = {
    start(o) {
      Object.assign(W, o || {});
      if (!document.getElementById("wkw-css")) { const s = document.createElement("style"); s.id = "wkw-css"; s.textContent = css; document.head.appendChild(s); }
      new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true});
      if (!window.__WK_SNAP) setInterval(() => { if (!document.hidden && !W.busy) { W.failed = false; load(); } }, W.refresh);
      schedule();
    },
    flag: o => `<span class="wkw" ${attrs(o)} hidden></span>`,
    full: o => `<div class="wkw-full" ${attrs(o)}></div>`,
    refresh: () => load(),
    get data() { return W.data; },
    version: "1.0.0",
  };
})();
