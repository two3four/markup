// ==UserScript==
// @name         Towbook Area Alert
// @namespace    towbook-area-alert
// @version      1.10
// @description  On Towbook dispatching: marks every ticket's pickup address as PRIMARY area, SECONDARY area or OUTSIDE, pops up an alert when a new ticket comes in, and alerts on tickets with a $0 balance, so the dispatcher can decide what to do.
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
    ['Bowie'], ['Beltsville'], ['Chesapeake Beach'], ['Clinton'], ['College Park'], ['Crofton'], ['Crownsville'],
    ['Davidsonville'], ['Deale'], ['Edgewater'], ['Fort Washington', 'Ft Washington'], ['Greater Landover', 'Landover'],
    ['Hyattsville'], ['Laurel'], ['Mayo'], ['Owings'], ['Shady Side', 'Shadyside'],
    ['Suitland-Silver Hill', 'Suitland', 'Silver Hill', 'Suitlandsilver Hills'], ['Upper Marlboro'],
    ['District Heights', 'District Height'], ['Dunkirk'], ['Bladensburg', 'Bladen'], ['Croom'], ['Temple Hills'],
    ['Oxon Hill', 'Oxon Hills'], ['Rosaryville'], ['Cheltenham'], ['Marlton'], ['Patuxent Research Refuge'],
    ['Greenbelt', 'Green Belt'], ['Forestville'], ['Morningside', 'Morning Side'], ['Hillcrest Heights'],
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

  // Vehicle makes we don't tow (bikes). A ticket whose vehicle name has one of these gets a red tag and a pop-up.
  const NO_TOW = ['Kawasaki'];
  const NO_TOW_RE = new RegExp('\\b(' + NO_TOW.join('|') + ')\\b', 'i');

  const COLORS = { PRIMARY: '#1b9e4b', SECONDARY: '#e08a00', OUTSIDE: '#d62828', ZERO: '#7b2cbf' };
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
    // the state is DC (Washington, DC): always outside, whatever the town or street name says
    const states = String(text).match(/\b(MD|DC|VA|D\.C\.?|Maryland|Virginia|District of Colu?o?mbia)\b/gi);
    if (states && /^(dc|d\.c\.?|district of)/i.test(states[states.length - 1])) return null;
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
      const text = [...el.childNodes].filter(n => !(n.classList && (n.classList.contains('taa-badge') || n.classList.contains('taa-ztag') || n.classList.contains('taa-bike')))).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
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
      const tones = area === 'PRIMARY' ? [880, 1175] : area === 'SECONDARY' ? [660, 660] : area === 'ZERO' ? [523, 784, 523] : [330, 262];
      tones.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.22); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.2); o.start(ctx.currentTime + i * 0.22); o.stop(ctx.currentTime + i * 0.22 + 0.21); });
    } catch (e) {}
  }
  function closeAllBtn() {
    const b = box(); let c = document.getElementById('taa-closeall');
    const n = [...b.children].filter(x => x !== c).length;
    if (n >= 2 && !c) { c = document.createElement('button'); c.id = 'taa-closeall'; c.textContent = 'Close all'; c.style.cssText = 'align-self:flex-end;font:12px Segoe UI;padding:2px 10px;cursor:pointer;border-radius:6px;border:1px solid #bbb;background:#fff'; c.onclick = () => { b.innerHTML = ''; }; b.prepend(c); }
    if (n < 2 && c) c.remove();
  }
  function desktopNote(title, body) { // a Windows notification, so the alert is seen when Towbook isn't the window in front
    try {
      if (localStorage.getItem('taa_desk') !== '1' || !('Notification' in window) || Notification.permission !== 'granted') return;
      if (!document.hidden && document.hasFocus()) return;
      const n = new Notification(title, { body, requireInteraction: true, tag: 'taa-' + title + body });
      n.onclick = () => { window.focus(); n.close(); };
    } catch (e) {}
  }
  function alertNew(f) {
    if (f.unknown) COLORS.UNKNOWN = '#555';
    const area = f.unknown ? 'UNKNOWN' : f.res ? f.res.area : 'OUTSIDE';
    const t = document.createElement('div');
    t.style.cssText = `background:#fff;border-left:8px solid ${COLORS[area]};border-radius:8px;box-shadow:0 6px 24px #0005;padding:10px 12px;font:13px/1.4 Segoe UI,Arial,sans-serif;color:#222;cursor:pointer`;
    const h = document.createElement('div'); h.style.cssText = `font-weight:800;color:${COLORS[area]};font-size:14px`;
    h.textContent = 'New ticket · ' + (f.unknown ? 'AREA UNKNOWN (no pickup address on the ticket)' : f.res ? `${area} AREA (${f.res.town})` : 'OUTSIDE OUR AREAS');
    const p = document.createElement('div'); p.textContent = f.text;
    const s = document.createElement('div'); s.style.cssText = 'color:#777;font-size:11px;margin-top:4px'; s.textContent = 'Click to close';
    t.append(h, p, s); t.onclick = () => { t.remove(); closeAllBtn(); };
    box().append(t); closeAllBtn(); // every pop-up stays until it is clicked
    beep(area);
    desktopNote(h.textContent, f.text);
  }

  // ---------- small panel: what the colours mean, sound on/off ----------
  function panel() {
    if (document.getElementById('taa-panel')) return;
    const p = document.createElement('div'); p.id = 'taa-panel';
    p.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:2147483646;background:#fff;border:1px solid #ccc;border-radius:8px;padding:6px 10px;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 2px 10px #0003;display:flex;gap:8px;align-items:center';
    const dot = (c, t) => `<span style="display:inline-flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:${c}"></span>${t}</span>`;
    p.innerHTML = `<b>Areas</b>${dot(COLORS.PRIMARY, 'Primary')}${dot(COLORS.SECONDARY, 'Secondary')}${dot(COLORS.OUTSIDE, 'Outside')}${dot(COLORS.ZERO, '$0 balance')}<button id="taa-sound" style="font:12px Segoe UI;padding:1px 6px;cursor:pointer"></button><button id="taa-desk" style="font:12px Segoe UI;padding:1px 6px;cursor:pointer" title="Also show alerts as Windows notifications when Towbook is not the window in front"></button><button id="taa-test" style="font:12px Segoe UI;padding:1px 6px;cursor:pointer" title="Shows a sample pop-up and plays the sound">Test pop-up</button>`;
    document.body.append(p);
    const b = p.querySelector('#taa-sound');
    const show = () => { b.textContent = localStorage.getItem('taa_sound') === '0' ? '🔇 Sound off' : '🔔 Sound on'; };
    b.onclick = () => { localStorage.setItem('taa_sound', localStorage.getItem('taa_sound') === '0' ? '1' : '0'); show(); };
    show();
    const dk = p.querySelector('#taa-desk');
    const showDk = () => { const on = localStorage.getItem('taa_desk') === '1' && 'Notification' in window && Notification.permission === 'granted'; dk.textContent = on ? '🖥 Windows alerts on' : '🖥 Windows alerts off'; };
    dk.onclick = async () => {
      if (localStorage.getItem('taa_desk') === '1') localStorage.setItem('taa_desk', '0');
      else if ('Notification' in window) { const r = await Notification.requestPermission(); localStorage.setItem('taa_desk', r === 'granted' ? '1' : '0'); if (r !== 'granted') alert('Windows notifications are blocked for Towbook. Allow them with the icon at the left of the address bar, then click again.'); }
      showDk();
    };
    showDk();
    p.querySelector('#taa-test').onclick = () => alertNew({ res: { area: 'PRIMARY', town: 'Bowie' }, text: 'Test pop-up: this is how a new ticket alert looks' });
  }

  // ---------- tickets with a $0 balance ----------
  // Finds the balance as a "Balance" column, a "Balance" label with the amount beside/under it, or "Balance: $0.00".
  const zeroSeen = new Set(JSON.parse(sessionStorage.getItem('taa_zero_seen') || '[]'));
  let firstZero = true;
  const BAL_RE = /^balance( due)?\s*:?$/i;
  const money = t => { const s = String(t || '').replace(/[\s$,()]/g, '').replace(/^-/, ''); return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : null; };
  const ownText = el => [...el.childNodes].filter(n => !(n.classList && n.classList.contains('taa-badge'))).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  const ticketOf = el => el.closest('tr, li, [class*="ticket" i], [class*="call" i], [class*="job" i], [class*="card" i]') || (el.parentElement && el.parentElement.parentElement) || el;
  function ticketText(t) { // the ticket's text, its pieces separated by " · "
    const c = t.cloneNode(true); c.querySelectorAll('.taa-badge').forEach(b => b.remove());
    const parts = []; const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { const s = n.textContent.replace(/\s+/g, ' ').trim(); if (s) parts.push(s); }
    return parts.join(' · ').slice(0, 200);
  }
  function scanBalances() {
    const spots = [];
    const add = (el, ticket) => { if (!spots.some(s => s.el === el)) spots.push({ el, ticket }); };
    // 1) a "Balance" column in a table
    for (const table of document.querySelectorAll('table')) {
      let head = null, col = -1;
      for (const tr of table.querySelectorAll('tr')) { const i = [...tr.children].findIndex(c => BAL_RE.test(ownText(c))); if (i >= 0) { head = tr; col = i; break; } }
      if (col < 0) continue;
      for (const tr of table.querySelectorAll('tr')) { if (tr === head) continue; const c = tr.children[col]; if (c && money(ownText(c)) === 0) add(c, tr); }
    }
    // 2) a "Balance" label with the amount beside or under it, or "Balance: $0.00" in one piece
    for (const el of document.body.querySelectorAll('*')) {
      if (el.children.length > 2 || el.closest('script, style, .taa-badge, #taa-panel, #taa-toasts, thead, th')) continue;
      const t = ownText(el); if (!t || t.length > 60) continue;
      let valEl = null;
      if (BAL_RE.test(t)) {
        levels: for (let p = el, up = 0; p && up < 2; p = p.parentElement, up++)
          for (let n = p.nextElementSibling; n; n = n.nextElementSibling) { const v = ownText(n) || n.textContent.trim(); if (v) { if (money(v) === 0) valEl = n; break levels; } }
      } else {
        const m = t.match(/^balance( due)?\s*:?\s*(-?\$?\s*[\d,]+(\.\d+)?)$/i);
        if (m && money(m[2]) === 0) valEl = el;
      }
      if (!valEl) continue;
      const cell = valEl.closest('td'); if (cell && spots.some(s => s.el === cell)) continue;
      add(valEl, ticketOf(valEl));
    }
    // mark them; take the mark off tickets whose balance is no longer $0
    const keep = new Set();
    for (const s of spots) {
      const inside = /^(TD|TH|LI|DIV|P|DD|DT)$/.test(s.el.tagName);
      let b = inside ? s.el.querySelector(':scope > .taa-zero') : (s.el.nextElementSibling && s.el.nextElementSibling.classList.contains('taa-zero') ? s.el.nextElementSibling : null);
      if (!b) {
        b = document.createElement('span'); b.className = 'taa-badge taa-zero'; b.textContent = '$0 BALANCE'; b.title = 'Towbook Area Alert: this ticket has a $0 balance';
        b.style.cssText = `display:inline-block;margin:2px 0 2px 6px;padding:1px 7px;border-radius:10px;font:700 11px/16px Segoe UI,Arial,sans-serif;color:#fff;background:${COLORS.ZERO};white-space:nowrap;vertical-align:middle`;
        if (inside) s.el.append(b); else s.el.after(b);
      }
      keep.add(b);
      if (s.ticket && s.ticket !== document.body && s.ticket.style.boxShadow !== `inset 5px 0 0 ${COLORS.ZERO}`) { s.ticket.style.boxShadow = `inset 5px 0 0 ${COLORS.ZERO}`; s.ticket.dataset.taaZero = '1'; }
    }
    document.querySelectorAll('.taa-zero').forEach(b => { if (!keep.has(b)) b.remove(); });
    document.querySelectorAll('[data-taa-zero]').forEach(t => { if (!spots.some(s => s.ticket === t)) { t.style.boxShadow = ''; delete t.dataset.taaZero; } });
    // alert: all of them when the page opens, then each new one
    const fresh = [];
    for (const s of spots) { const sig = ticketText(s.ticket || s.el); if (!zeroSeen.has(sig)) { zeroSeen.add(sig); fresh.push(sig); } }
    if (fresh.length) alertZero(fresh, firstZero);
    sessionStorage.setItem('taa_zero_seen', JSON.stringify([...zeroSeen].slice(-500)));
    firstZero = false;
  }
  function alertZeroLike(title, list) {
    const t = document.createElement('div');
    t.style.cssText = `background:#fff;border-left:8px solid ${COLORS.MANY};border-radius:8px;box-shadow:0 6px 24px #0005;padding:10px 12px;font:13px/1.4 Segoe UI,Arial,sans-serif;color:#222;cursor:pointer`;
    const h = document.createElement('div'); h.style.cssText = `font-weight:800;color:${COLORS.MANY};font-size:14px`; h.textContent = title; t.append(h);
    for (const x of list.slice(0, 8)) { const p = document.createElement('div'); p.style.cssText = 'margin-top:3px;border-top:1px solid #eee;padding-top:3px'; p.textContent = x.slice(0, 170); t.append(p); }
    if (list.length > 8) { const m = document.createElement('div'); m.textContent = `…and ${list.length - 8} more`; t.append(m); }
    t.onclick = () => { t.remove(); closeAllBtn(); }; box().append(t); closeAllBtn();
    beep(list.some(x => x.startsWith('Primary')) ? 'PRIMARY' : 'SECONDARY');
    desktopNote(title, list.slice(0, 3).join('\n'));
  }
  function alertZero(list, summary) {
    const t = document.createElement('div');
    t.style.cssText = `background:#fff;border-left:8px solid ${COLORS.ZERO};border-radius:8px;box-shadow:0 6px 24px #0005;padding:10px 12px;font:13px/1.4 Segoe UI,Arial,sans-serif;color:#222;cursor:pointer`;
    const h = document.createElement('div'); h.style.cssText = `font-weight:800;color:${COLORS.ZERO};font-size:14px`;
    h.textContent = summary && list.length > 1 ? `💲 ${list.length} tickets have a $0 balance` : '💲 Ticket with a $0 balance';
    t.append(h);
    for (const x of list.slice(0, 5)) { const p = document.createElement('div'); p.style.cssText = 'margin-top:3px;border-top:1px solid #eee;padding-top:3px'; p.textContent = x.slice(0, 160); t.append(p); }
    if (list.length > 5) { const m = document.createElement('div'); m.textContent = `…and ${list.length - 5} more (marked in purple)`; t.append(m); }
    const s = document.createElement('div'); s.style.cssText = 'color:#777;font-size:11px;margin-top:4px'; s.textContent = 'Click to close';
    t.append(s); t.onclick = () => { t.remove(); closeAllBtn(); };
    box().append(t); closeAllBtn(); // stays until closed
    beep('ZERO');
    desktopNote(h.textContent, list.slice(0, 3).join('\n'));
  }

  // ---------- Towbook's dispatch board ----------
  // A ticket:  .content > .content-top > ul.details1 > li (div.title "Tow Source" + div.text "10805 TYRONE DR, UPPER MARLBORO MD 20772") …
  // The area goes in as one more field ("Area") right after Tow Source; a $0 Balance field turns purple.
  const PICKUP_RE = /^(tow source|pickup|pick up|pickup location|pickup address|tow from|location|service location|incident location|breakdown location|address)$/i;
  const fieldLi = (ul, re) => [...ul.children].find(li => li.tagName === 'LI' && !li.classList.contains('taa-area') && re.test(((li.querySelector(':scope > .title') || {}).textContent || '').trim()));
  const fieldText = li => { const t = li && li.querySelector(':scope > .text'); return t ? ownText(t) : ''; };
  const TAG = c => `color:#fff;background:${c};font-weight:700;border-radius:10px;padding:0 8px;display:inline-block;white-space:nowrap`;
  const callSeen = new Set(JSON.parse(sessionStorage.getItem('taa_calls') || '[]'));
  const bikeSeen = new Set(JSON.parse(sessionStorage.getItem('taa_bikes') || '[]'));
  let firstBoard = callSeen.size === 0; // after a reload in the same tab the calls seen before are remembered, so new ones still pop up
  const firstSight = new Map();          // call → when it first showed up (to wait for its address)
  function scanBoard() {
    document.querySelectorAll('.taa-badge').forEach(b => b.remove()); // labels from the general mode (e.g. on Destination)
    const fresh = [], zeroNow = [], bikesNow = [];
    for (const ul of document.querySelectorAll('ul.details1')) {
      const ticket = ul.closest('.content') || ul.parentElement;
      const pick = fieldLi(ul, PICKUP_RE);
      const addr = fieldText(pick);
      const res = addr ? areaOf(addr) : null;
      const area = res ? res.area : (addr ? 'OUTSIDE' : '');
      // the Area field
      let li = ul.querySelector(':scope > li.taa-area');
      if (pick && area) {
        const label = res ? `${area === 'PRIMARY' ? 'Primary' : 'Secondary'} · ${res.town}` : 'Outside area';
        if (!li) { li = document.createElement('li'); li.className = 'col-narrow taa-area'; li.innerHTML = '<div class="title" title="Area">Area</div><div class="text"></div>'; }
        if (li.previousElementSibling !== pick) pick.after(li);
        const tx = li.querySelector('.text');
        if (tx.textContent !== label) { tx.textContent = label; tx.title = label + ' (Towbook Area Alert)'; }
        if (tx.getAttribute('style') !== TAG(COLORS[area])) tx.setAttribute('style', TAG(COLORS[area]));
      } else if (li) li.remove();
      // the Balance field
      const bal = fieldLi(ul, /^balance( due)?$/i);
      const btx = bal && bal.querySelector(':scope > .text');
      // Towbook leaves the Balance blank (li.no-value) when nothing is owed, so blank counts as $0 too
      const braw = btx ? ownText(btx) : null;
      const isZero = !!btx && (braw === '' || money(braw) === 0);
      let ztag = btx && btx.querySelector(':scope > .taa-ztag');
      if (isZero && !ztag) {
        ztag = document.createElement('span'); ztag.className = 'taa-ztag'; ztag.textContent = '$0';
        ztag.title = '$0 balance (Towbook Area Alert)'; ztag.setAttribute('style', TAG(COLORS.ZERO) + (braw ? ';margin-left:6px' : ''));
        btx.append(ztag);
      }
      if (!isZero && ztag) ztag.remove();
      if (ticket) { const want = isZero ? `inset 5px 0 0 ${COLORS.ZERO}` : ''; if (ticket.style.boxShadow !== want) ticket.style.boxShadow = want; }
      // which call it is (Towbook's call number from its Modify link)
      const idEl = ticket && ticket.querySelector('[id^="callEditorLink_"]');
      const id = idEl ? idEl.id.replace('callEditorLink_', '') : addr;
      const vehicle = ticket && ticket.querySelector('.big-text') ? ownText(ticket.querySelector('.big-text')) : '';
      const info = { id, res, text: [vehicle, addr].filter(Boolean).join(' · ') };
      // calls already on the board when the page opens: no pop-up. A new call: pop-up once its pickup address is filled in
      // (Towbook often draws the ticket first and fills the address a moment later).
      if (id && !callSeen.has(id)) {
        if (!firstSight.has(id)) firstSight.set(id, Date.now());
        if (firstBoard) callSeen.add(id);
        else if (addr) { callSeen.add(id); fresh.push(info); }
        else if (Date.now() - firstSight.get(id) > 20000) { callSeen.add(id); fresh.push({ ...info, unknown: true, text: info.text || 'Call ' + id }); }
      }
      // a bike (Kawasaki…): red tag next to the vehicle name, pop-up once per call (also for ones already on the board)
      const vEl = ticket && ticket.querySelector('.big-text');
      const bike = vehicle.match(NO_TOW_RE);
      let btag = vEl && vEl.querySelector(':scope > .taa-bike');
      if (bike && vEl && !btag) { btag = document.createElement('span'); btag.className = 'taa-bike'; btag.textContent = "🏍 BIKE – we don't tow"; btag.title = bike[1] + ' is a bike (Towbook Area Alert)'; btag.setAttribute('style', TAG(COLORS.OUTSIDE) + ';margin-left:8px;font-size:12px;vertical-align:middle'); vEl.append(btag); }
      if (!bike && btag) btag.remove();
      if (bike && id && !bikeSeen.has(id)) { bikeSeen.add(id); bikesNow.push(info.text || vehicle); }
      if (isZero && !zeroSeen.has('call:' + id)) { zeroSeen.add('call:' + id); zeroNow.push(info.text || 'Call ' + id); }
    }
    if (fresh.length > 4) { // many at once (e.g. a filter or tab changed): one combined pop-up
      COLORS.MANY = '#1d4ed8';
      alertZeroLike(`New tickets · ${fresh.length} at once`, fresh.map(f => (f.unknown ? 'Area unknown' : f.res ? `${f.res.area === 'PRIMARY' ? 'Primary' : 'Secondary'} · ${f.res.town}` : 'Outside') + ' — ' + f.text));
    } else fresh.forEach(alertNew);
    if (zeroNow.length) alertZero(zeroNow, firstBoard);
    if (bikesNow.length) { COLORS.MANY = COLORS.OUTSIDE; alertZeroLike(bikesNow.length > 1 ? `🏍 ${bikesNow.length} bike tickets – we don't tow bikes` : "🏍 Bike ticket – we don't tow bikes", bikesNow); }
    sessionStorage.setItem('taa_bikes', JSON.stringify([...bikeSeen].slice(-500)));
    sessionStorage.setItem('taa_calls', JSON.stringify([...callSeen].slice(-1000)));
    sessionStorage.setItem('taa_zero_seen', JSON.stringify([...zeroSeen].slice(-500)));
    firstBoard = false;
  }

  function tick() {
    if (!document.body) return;
    panel();
    if (document.querySelector('ul.details1')) scanBoard(); // the dispatch board
    else { scan(); scanBalances(); }                        // any other page: general mode
  }
  tick();
  let busy = false;
  const safeTick = () => { if (busy) return; busy = true; try { tick(); } finally { busy = false; } };
  // in a background tab Chrome slows timers down to once a minute, so check straight away there
  new MutationObserver(() => { if (document.hidden) { clearTimeout(tick._t); if (Date.now() - (safeTick.at || 0) > 500) { safeTick.at = Date.now(); safeTick(); } tick._t = setTimeout(safeTick, 600); } else { clearTimeout(tick._t); tick._t = setTimeout(safeTick, 400); } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(tick, 3000);
  window.__towbookAreaOf = areaOf; // for testing
})();
