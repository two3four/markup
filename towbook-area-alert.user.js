// ==UserScript==
// @name         Towbook Area Alert
// @namespace    towbook-area-alert
// @version      1.2
// @description  On Towbook dispatching: marks every ticket's pickup address as PRIMARY area, SECONDARY area or OUTSIDE, and pops up an alert when a new ticket comes in, so the dispatcher can decide what to do.
// @match        https://app.towbook.com/*
// @updateURL    https://two3four.github.io/markup/towbook-area-alert.user.js
// @downloadURL  https://two3four.github.io/markup/towbook-area-alert.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ---------- AREAS (edit here; spelling, spaces, dashes and capitals don't matter) ----------
  // Each line: the town as written in the list, then other spellings that mean the same place.
  const PRIMARY = [
    ['Bowie'], ['Chesapeake Beach'], ['Clinton'], ['College Park'], ['Crofton'], ['Crownsville'],
    ['Davidsonville'], ['Deale'], ['Edgewater'], ['Fort Washington', 'Ft Washington'], ['Greater Landover', 'Landover'],
    ['Hyattsville'], ['Laurel'], ['Mayo'], ['Owings'], ['Shady Side', 'Shadyside'],
    ['Suitland-Silver Hill', 'Suitland', 'Silver Hill', 'Suitlandsilver Hills'], ['Upper Marlboro'],
    ['District Heights', 'District Height'], ['Dunkirk'], ['Bladensburg', 'Bladen'], ['Croom'], ['Temple Hills'],
    ['Oxon Hill', 'Oxon Hills'], ['Rosaryville'], ['Cheltenham'], ['Marlton'], ['Patuxent Research Refuge'],
    ['Greenbelt', 'Green Belt'], ['Forestville'], ['Morningside', 'Morning Side'], ['Hillcrest Heights'],
    ['Washington DC', 'District of Columbia', 'District of Colombia'],
  ];
  const SECONDARY = [
    ['Fort Meade', 'Ft Meade'], ['Severn'], ['Gambrills'], ['Odenton'], ['Parole'], ['Arnold', 'Amold'],
    ['Cape St Claire', 'Cape Saint Claire'], ['Whitehall Manor'], ['Annapolis'], ['Severna Park'], ['Millersville'],
    ['Arden on the Severn', 'Arden on the Serven'], ['Herald Harbor'], ['Amberfield', 'Amberfeild'],
    ['Rolling Hills', 'Rollings Hills'], ['Honeysuckle Ridge'], ['Dellwood'], ['Accokeek'], ['Brandywine'],
    ['Baden', 'Bande'], ['Dellight Actionvillage'], ['Waldorf'],
  ];
  // (Fort Washington was in both lists: it counts as PRIMARY (confirmed by the user).)
  // -------------------------------------------------------------------------------------------

  const COLORS = { PRIMARY: '#1b9e4b', SECONDARY: '#e08a00', OUTSIDE: '#d62828' };
  const squash = s => String(s || '').toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bfort\b/g, 'ft').replace(/[^a-z0-9]+/g, '');
  const TOWNS = [];
  for (const [area, list] of [['PRIMARY', PRIMARY], ['SECONDARY', SECONDARY]])
    for (const names of list) for (const n of names) {
      const key = squash(n);
      if (key.length >= 4 && !TOWNS.some(t => t.key === key)) TOWNS.push({ key, area, town: names[0] });
    }
  TOWNS.sort((a, b) => b.key.length - a.key.length); // "Severna Park" before "Severn"

  // Which area is this address in? Uses the town nearest the end (the street comes before the town:
  // "12 Laurel Ln, Annapolis, MD" is Annapolis, not Laurel).
  function areaOf(text) {
    const parts = String(text).split(',').map(s => s.trim()).filter(Boolean);
    // 1) the part just before the state / ZIP, e.g. "Annapolis" in "12 Laurel Ln, Annapolis, MD 21401"
    for (let i = parts.length - 1; i >= 0; i--) {
      const k = squash(parts[i].replace(/\b(md|dc|va|maryland|virginia)\b.*$/i, '').replace(/\d{5}(-\d{4})?/g, ''));
      if (!k) continue;
      const t = TOWNS.find(t => k === t.key || k.endsWith(t.key) && k.length - t.key.length <= 2);
      if (t) return t;
      if (i < parts.length - 1 || parts.length === 1) break;
    }
    // 2) otherwise: the town written last in the text
    const s = squash(text); let best = null, at = -1;
    for (const t of TOWNS) { const i = s.lastIndexOf(t.key); if (i > at) { at = i; best = t; } }
    if (best) return best;
    if (/\bD\.?C\.?\b/.test(text) && /washington/i.test(text) && !/f(or)?t\.?\s*washington/i.test(text)) return { area: 'PRIMARY', town: 'Washington DC' };
    return null;
  }
  // a pickup address: has a number and a state or a ZIP code
  const looksLikeAddress = t => /\d/.test(t) && (/\b\d{5}(-\d{4})?\b/.test(t) || /,\s*(MD|DC|VA|Maryland|Virginia)\b/i.test(t) || /\b(MD|DC|VA)\s+\d{5}\b/.test(t));

  // ---------- marking the tickets ----------
  const seen = new Set(JSON.parse(sessionStorage.getItem('taa_seen') || '[]'));
  let firstScan = true;
  function badge(res) {
    const b = document.createElement('span');
    b.className = 'taa-badge';
    const area = res ? res.area : 'OUTSIDE';
    b.textContent = res ? `${area} · ${res.town}` : 'OUTSIDE AREA';
    b.title = 'Towbook Area Alert';
    b.style.cssText = `display:inline-block;margin:2px 0 2px 6px;padding:1px 7px;border-radius:10px;font:700 11px/16px Segoe UI,Arial,sans-serif;color:#fff;background:${COLORS[area]};white-space:nowrap;vertical-align:middle`;
    return b;
  }
  function scan() {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    for (let el = walker.currentNode; el; el = walker.nextNode()) {
      if (el.children.length > 2 || el.closest('script, style, select, option, textarea, .taa-badge, #taa-panel, #taa-toasts')) continue;
      if (el.querySelector && el.querySelector('div, table, ul, li, tr, td, p')) continue; // smallest boxes only
      if (el.querySelector('.taa-badge') && !el.querySelector(':scope > .taa-badge')) continue; // holds a badge further down
      const text = [...el.childNodes].filter(n => !(n.classList && n.classList.contains('taa-badge'))).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
      if (text.length < 8 || text.length > 220) continue;
      const res = areaOf(text);
      if (!res && !looksLikeAddress(text)) continue;
      if (!res && !/\d/.test(text)) continue;
      if (res && !/\d|,/.test(text)) continue; // a town name alone (a menu, a filter): not a ticket address
      const key = res ? res.area + res.town : 'OUT';
      // table cells, list items and blocks get the badge inside (keeps the table intact); small inline bits get it right after
      const inside = /^(TD|TH|LI|DIV|P|DD|DT)$/.test(el.tagName);
      const old = inside ? el.querySelector(':scope > .taa-badge') : (el.nextElementSibling && el.nextElementSibling.classList.contains('taa-badge') ? el.nextElementSibling : null);
      if (old && old.dataset.key === key && old.dataset.text === text) continue;
      if (old) old.remove();
      if (!inside && el.parentElement && el.parentElement.querySelector(':scope > .taa-badge')) continue;
      const b = badge(res); b.dataset.key = key; b.dataset.text = text;
      if (inside) el.append(b); else el.after(b);
      found.push({ text, res });
    }
    for (const f of found) {
      if (seen.has(f.text)) continue;
      seen.add(f.text);
      if (!firstScan) alertNew(f);
    }
    sessionStorage.setItem('taa_seen', JSON.stringify([...seen].slice(-500)));
    firstScan = false;
  }

  // ---------- alerts for new tickets ----------
  function box() {
    let t = document.getElementById('taa-toasts');
    if (!t) { t = document.createElement('div'); t.id = 'taa-toasts'; t.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;max-width:380px'; document.body.append(t); }
    return t;
  }
  function beep(area) {
    if (localStorage.getItem('taa_sound') === '0') return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const tones = area === 'PRIMARY' ? [880, 1175] : area === 'SECONDARY' ? [660, 660] : [330, 262];
      tones.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.22); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.2); o.start(ctx.currentTime + i * 0.22); o.stop(ctx.currentTime + i * 0.22 + 0.21); });
    } catch (e) {}
  }
  function alertNew(f) {
    const area = f.res ? f.res.area : 'OUTSIDE';
    const t = document.createElement('div');
    t.style.cssText = `background:#fff;border-left:8px solid ${COLORS[area]};border-radius:8px;box-shadow:0 6px 24px #0005;padding:10px 12px;font:13px/1.4 Segoe UI,Arial,sans-serif;color:#222;cursor:pointer`;
    const h = document.createElement('div'); h.style.cssText = `font-weight:800;color:${COLORS[area]};font-size:14px`;
    h.textContent = 'New ticket · ' + (f.res ? `${area} AREA (${f.res.town})` : 'OUTSIDE OUR AREAS');
    const p = document.createElement('div'); p.textContent = f.text;
    const s = document.createElement('div'); s.style.cssText = 'color:#777;font-size:11px;margin-top:4px'; s.textContent = 'Click to close';
    t.append(h, p, s); t.onclick = () => t.remove();
    box().append(t);
    if (area !== 'PRIMARY') setTimeout(() => t.remove(), 60000); // primary stays until closed
    beep(area);
  }

  // ---------- small panel: what the colours mean, sound on/off ----------
  function panel() {
    if (document.getElementById('taa-panel')) return;
    const p = document.createElement('div'); p.id = 'taa-panel';
    p.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:2147483646;background:#fff;border:1px solid #ccc;border-radius:8px;padding:6px 10px;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 2px 10px #0003;display:flex;gap:8px;align-items:center';
    const dot = (c, t) => `<span style="display:inline-flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:${c}"></span>${t}</span>`;
    p.innerHTML = `<b>Areas</b>${dot(COLORS.PRIMARY, 'Primary')}${dot(COLORS.SECONDARY, 'Secondary')}${dot(COLORS.OUTSIDE, 'Outside')}<button id="taa-sound" style="font:12px Segoe UI;padding:1px 6px;cursor:pointer"></button>`;
    document.body.append(p);
    const b = p.querySelector('#taa-sound');
    const show = () => { b.textContent = localStorage.getItem('taa_sound') === '0' ? '🔇 Sound off' : '🔔 Sound on'; };
    b.onclick = () => { localStorage.setItem('taa_sound', localStorage.getItem('taa_sound') === '0' ? '1' : '0'); show(); };
    show();
  }

  function tick() { if (!document.body) return; panel(); scan(); }
  tick();
  new MutationObserver(() => { clearTimeout(tick._t); tick._t = setTimeout(tick, 400); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(tick, 3000);
  window.__towbookAreaOf = areaOf; // for testing
})();
