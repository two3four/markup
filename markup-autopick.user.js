// ==UserScript==
// @name         Markup Queue Auto-Pick
// @namespace    markup-autopick
// @version      4.14
// @description  Adds a "Mark up" button beside "Google Maps" that opens the Atlas markup editor for the job. Auto-clicks "+" on Markup Queue rows whose Notes contain an https link, only when no open row is already Raheel's. "Get job" in the editor: finds a person's job in progress and sends it to the editor. On Google Maps opened by the editor: turns Labels off and sends the screenshot back to the editor. Refreshes without full page reload and logs every new job it sees.
// @match        https://kensgs.azurewebsites.net/*
// @match        https://www.google.com/maps/*
// @updateURL    https://two3four.github.io/markup/markup-autopick.user.js
// @downloadURL  https://two3four.github.io/markup/markup-autopick.user.js
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';
  // ======== Google Maps opened by the markup editor (link has ?atlas=1) ========
  // 1) switch the map's Labels off  2) after a screenshot (Win+Shift+S), send it to the editor and close this tab
  if (/(^|\.)google\./.test(location.hostname)) {
    if (!/[?&]atlas=1\b/.test(location.search)) return; // other Google Maps pages: do nothing
    const EDITOR = 'https://two3four.github.io';
    // labels off (the switch is in the Layers panel; it is in the page even when the panel is closed)
    const t0 = Date.now();
    const lab = setInterval(() => {
      const b = document.querySelector('button[role=checkbox][jsaction*="layerswitcher.intent.labels"]');
      if (b && b.getAttribute('aria-checked') === 'true') { b.click(); clearInterval(lab); }
      else if (b || Date.now() - t0 > 30000) clearInterval(lab);
    }, 400);
    // the screenshot: the snipping tool takes the focus away; when it comes back, look for a new picture on the clipboard
    const sig = async blob => { const a = new Uint8Array(await blob.slice(0, 65536).arrayBuffer()); let h = blob.size; for (let i = 0; i < a.length; i += 7) h = (h * 31 + a[i]) >>> 0; return h + ':' + blob.size; };
    async function clipImage() {
      for (const it of await navigator.clipboard.read()) { const t = it.types.find(x => x.startsWith('image/')); if (t) return it.getType(t); }
      return null;
    }
    // what is on the clipboard when the map opens (the first time, Chrome asks to allow it once)
    let before = null, away = false, sent = false;
    async function baseline() { try { const b = await clipImage(); before = b ? await sig(b) : ''; } catch (e) {} }
    (async () => { for (let i = 0; i < 40 && !document.hasFocus(); i++) await new Promise(r => setTimeout(r, 250)); await baseline(); })();
    window.addEventListener('blur', () => { away = true; });
    window.addEventListener('focus', async () => {
      if (!away || sent) return; away = false;
      if (before === null) { await baseline(); return; } // no starting point yet: the next screenshot counts
      let img = null;
      for (const wait of [300, 900, 1500]) { // the picture can reach the clipboard a moment after the focus comes back
        await new Promise(r => setTimeout(r, wait));
        try { img = await clipImage(); } catch (e) { return; } // clipboard not allowed: Ctrl+V in the editor still works
        if (img && (await sig(img)) !== before) break;
        img = null;
      }
      if (!img) return;
      if (!window.opener) { before = await sig(img); return; }
      sent = true;
      window.opener.postMessage({ type: 'atlas-shot', blob: img }, EDITOR);
      try { window.opener.focus(); } catch (e) {}
      setTimeout(() => window.close(), 300);
    });
    return;
  }
  const START_HASH = location.hash; // "#atlas-fetch=<name>&sig=..." when the markup editor asks for a job

  // ---- know when the site is really "live" ----
  // After a page load the table is shown BEFORE the site's live connection (WebSocket) is up.
  // Clicks in that time do nothing, and menu clicks cause full page reloads. So: watch the WebSocket.
  const pageStart = Date.now();
  let wsOpen = false, wsSince = 0;
  try {
    const W = window.WebSocket;
    const Hooked = function (...args) {
      const ws = new W(...args);
      ws.addEventListener('open', () => { wsOpen = true; wsSince = Date.now(); });
      ws.addEventListener('close', () => { wsOpen = false; });
      return ws;
    };
    Hooked.prototype = W.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { Hooked[k] = W[k]; });
    window.WebSocket = Hooked;
  } catch (e) {}
  // live = WebSocket open for 0.6 s (or, if no WebSocket was ever seen, 8 s after load)
  const siteLive = () => (wsOpen && Date.now() - wsSince > 600) || (!wsSince && Date.now() - pageStart > 8000);

  // ---- "Mark up" button: catch the Google Maps link the site opens, send it to the markup editor ----
  const EDITOR_URL = 'https://two3four.github.io/markup/';
  const isMaps = u => /^https:\/\/(www\.google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(String(u || ''));
  let grab = null; // { job, until } while a Mark up click waits for the site to open Google Maps
  const editorLink = (job, maps, addr, mc) => EDITOR_URL + '#job=' + encodeURIComponent(job || 'Job') + (maps ? '&maps=' + encodeURIComponent(maps) : '') + (addr ? '&addr=' + encodeURIComponent(addr) : '') + (mc ? '&mc=' + encodeURIComponent(mc) : '');
  function openEditor(job, maps, addr) {
    let mc = '';
    if (job && typeof job === 'object') { addr = job.addr; mc = job.mc || localStorage.getItem('map_mc_' + String(job.name || '').toLowerCase()) || ''; job = job.name; }
    const url = editorLink(job, maps, addr, mc);
    return origOpen.call(window, url, 'atlas-markup-editor'); // one editor tab, reused for every job
  }
  const origOpen = window.open;
  window.open = function (url, ...rest) {
    const u = url == null ? '' : String(url);
    if (isMaps(u)) {
      localStorage.setItem('map_lastmaps', u);
      if (grab && Date.now() < grab.until) { const g = grab; grab = null; return openEditor(g.job, u); }
    }
    return origOpen.call(window, url, ...rest);
  };
  // links (<a href=google maps>) too
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (a && isMaps(a.href)) {
      localStorage.setItem('map_lastmaps', a.href);
      if (grab && Date.now() < grab.until) { const g = grab; grab = null; e.preventDefault(); e.stopPropagation(); openEditor(g.job, a.href); }
    }
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main);
  else main();

  function main() {

  // ---------- SETTINGS ----------
  const MY_NAME      = 'raheel';  // lowercase; auto-pick is for Raheel only: any open row with this name blocks picking
  const CODE_SHA     = '03bcf0dd76886b4efb6bc33066b9d08045dbd0f00a0aa8eea086f66a74746148'; // fingerprint of the code; other names sent by the editor must be signed with it
  const EDITOR_ORIGIN = 'https://two3four.github.io';
  const REFRESH_MODE = 'nav';     // 'nav'  = jump to "My Markup Queue" and back (forces the server to reload the list)
                                  // 'flip' = flip Show Completed on/off (lighter, but may not fetch new jobs)
  const REFRESH_MS   = 1000;      // how often to refresh
  const LINK_RE      = /https?:\/\/|kensgs\.|kensjobfiles\./i; // Notes count as a link job if they contain any of these
  const PICK         = 'oldest';  // 'oldest' (bottom of list) or 'newest' (top)
  const LOCK_MS      = 15000;     // after a pick, wait this long before picking again
  // ------------------------------

  const KEY_ON = 'map_on', KEY_LOCK = 'map_lock', KEY_SEEN = 'map_seen', KEY_LOG = 'map_log';
  let on = localStorage.getItem(KEY_ON) !== '0';
  let busy = false;
  let lastTableAt = 0;

  const onQueuePage = () => /\/MarkupQueue/i.test(location.pathname);
  const norm = s => (s || '').replace(/\s+/g, ' ').trim();
  const now = () => new Date().toLocaleTimeString();

  // ---- badge (click = ON/OFF) + LOG button ----
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:99999;display:flex;gap:6px;font:13px/1.3 Segoe UI,sans-serif';
  const badge = document.createElement('div');
  badge.style.cssText = 'padding:8px 12px;border-radius:8px;color:#fff;cursor:pointer;box-shadow:0 2px 8px #0005;max-width:340px';
  badge.title = 'Click to turn auto-pick on/off';
  badge.onclick = () => { on = !on; localStorage.setItem(KEY_ON, on ? '1' : '0'); status(on ? 'Turned ON' : 'Turned OFF'); };
  const logBtn = document.createElement('div');
  logBtn.textContent = 'LOG';
  logBtn.style.cssText = 'padding:8px 10px;border-radius:8px;background:#1565c0;color:#fff;cursor:pointer;box-shadow:0 2px 8px #0005';
  logBtn.title = 'Show new jobs seen and who had them';
  logBtn.onclick = () => {
    const log = JSON.parse(localStorage.getItem(KEY_LOG) || '[]');
    const cell = localStorage.getItem('map_lastcell');
    const text = (log.length ? log.slice(-25).reverse().join('\n') : 'No new jobs seen yet.') +
                 (cell ? '\n\n--- last "+" cell code (copied to clipboard) ---\n' + cell : '');
    if (cell) { try { navigator.clipboard.writeText(cell); } catch (e) {} }
    alert(text);
    if ((log.length || cell) && confirm('Clear the log?')) {
      localStorage.removeItem(KEY_LOG);
      localStorage.removeItem('map_lastcell');
    }
  };
  wrap.append(logBtn, badge);
  document.body.appendChild(wrap);
  function status(msg) {
    badge.style.background = on ? '#2e7d32' : '#757575';
    badge.textContent = (on ? 'AUTO-PICK ON — ' : 'AUTO-PICK OFF — ') + msg;
  }
  function addLog(line) {
    const log = JSON.parse(localStorage.getItem(KEY_LOG) || '[]');
    log.push(now() + '  ' + line);
    localStorage.setItem(KEY_LOG, JSON.stringify(log.slice(-100)));
    console.log('[auto-pick]', line);
  }

  // ---- sidebar links + Show Completed switch ----
  function link(text) {
    return [...document.querySelectorAll('a')].find(a => norm(a.textContent).toLowerCase() === text.toLowerCase());
  }
  function findToggle() {
    const labels = [...document.querySelectorAll('label, span, div, p')]
      .filter(el => /^show completed$/i.test(norm(el.textContent)));
    for (const lab of labels) {
      let box = lab.parentElement;
      for (let i = 0; i < 3 && box; i++, box = box.parentElement) {
        const sw = box.querySelector('input[type="checkbox"], [role="switch"], .rz-switch, .form-switch input, .switch');
        if (sw) return sw;
      }
    }
    return null;
  }
  function toggleIsOn(sw) {
    // Radzen switch: the visible state is the "rz-switch-checked" class (hidden input can be stale)
    const rz = sw.classList.contains('rz-switch') ? sw : sw.closest('.rz-switch');
    if (rz) return rz.classList.contains('rz-switch-checked');
    if (sw.matches('input')) return sw.checked;
    if (sw.getAttribute('aria-checked') != null) return sw.getAttribute('aria-checked') === 'true';
    const inner = sw.querySelector('input[type="checkbox"]');
    if (inner) return inner.checked;
    return /checked|active|\bon\b/i.test(sw.className);
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (fn()) return true; await wait(50); }
    return false;
  }

  // wait until the page stops changing (Blazor draws the table in several passes)
  let lastMutation = Date.now();
  new MutationObserver(() => { lastMutation = Date.now(); }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  async function waitStable(quietMs, maxMs) {
    const end = Date.now() + maxMs;
    while (Date.now() < end && Date.now() - lastMutation < quietMs) await wait(30);
  }

  let lastRefreshEnd = 0;
  const GAP_MS = 400; // time the script gets to read and click between refreshes

  async function refreshTable() {
    // NO page jumps while a click is being processed: jumping away cancels the pick on the server
    if (!on || busy || pending || fetchTab || !onQueuePage()) return;
    if (!siteLive()) return;                   // menu clicks before the site is live = full page reloads
    if (Date.now() - lastRefreshEnd < GAP_MS) return;
    busy = true;
    try {
      const away = link('My Markup Queue'), back = link('Markup Queue');
      if (REFRESH_MODE === 'nav' && away && back) {
        away.click();
        await waitFor(() => !onQueuePage(), 1500);
        await wait(30);
        (link('Markup Queue') || back).click();
        await waitFor(() => onQueuePage() && document.querySelector('table tbody tr'), 4000);
        await waitStable(150, 2000); // let the rows (and their "+" buttons) finish drawing
      } else {
        const sw = findToggle();
        if (!sw) { status('Show Completed switch not found'); return; }
        if (!toggleIsOn(sw)) sw.click();
        await wait(400);
        const sw2 = findToggle();
        if (sw2 && toggleIsOn(sw2)) sw2.click();
        await wait(300);
      }
    } finally {
      busy = false;
      lastRefreshEnd = Date.now();
      scan();
    }
  }

  // ---- table reading ----
  function findColumns(table) {
    for (const tr of table.querySelectorAll('tr')) {
      const cells = [...tr.children].map(c => norm(c.textContent));
      const idx = re => cells.findIndex(t => re.test(t));
      const col = { notes: idx(/^notes$/i), person: idx(/markup\s*per/i), created: idx(/^created/i), subject: idx(/^subject/i), addr: idx(/address|location/i), done: idx(/^completed$/i), doneAt: idx(/markup\s*complete/i), header: tr };
      if (col.notes >= 0 && col.person >= 0) return col;
    }
    return null;
  }
  // icon words that Radzen / Material icons render as text (e.g. <i class="rzi">add</i>)
  const PLUS_WORDS = /^(\+|plus|add_task|add\w*|\w*_add)$/i; // this site shows the "add_task" icon
  function findPlus(cell) {
    // 1) the real button whose icon is "add_task" (this is what the site listens to)
    for (const b of cell.querySelectorAll('button, a, [role="button"]')) {
      if (PLUS_WORDS.test(norm(b.textContent))) return b;
    }
    // 2) an icon -> its button
    for (const el of cell.querySelectorAll('i, svg')) {
      if (PLUS_WORDS.test(norm(el.textContent))) return el.closest('button, a, [role="button"]') || el;
    }
    for (const el of cell.querySelectorAll('button, a, [role="button"], i, svg')) {
      const t = norm(el.textContent);
      const cls = (el.getAttribute('class') || '').toLowerCase();
      if (PLUS_WORDS.test(t) || /plus|\badd\b|add-|-add/.test(cls)) return el.closest('button, a, [role="button"]') || el;
    }
    // fallback: no person name in the cell, but there is something clickable -> that is the "+"
    const txt = norm(cell.textContent);
    if (!txt || PLUS_WORDS.test(txt)) {
      const btn = cell.querySelector('button, a, [role="button"], [onclick], i, svg');
      if (btn) return btn.closest('button, a, [role="button"]') || btn;
    }
    return null;
  }

  // full mouse sequence, like a real click
  function realClick(el) {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', o));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', o));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.click();
  }

  // the Markup Person cell of a job row right now
  function cellFor(key) {
    for (const table of document.querySelectorAll('table')) {
      const col = findColumns(table);
      if (!col || col.created < 0 || col.subject < 0) continue;
      for (const tr of table.querySelectorAll('tr')) {
        const cells = tr.children;
        if (cells.length <= Math.max(col.person, col.created, col.subject)) continue;
        const k = norm(cells[col.created].textContent) + ' | ' + norm(cells[col.subject].textContent);
        if (k === key) return cells[col.person];
      }
    }
    return null;
  }

  // everything inside the "+" cell we can click, best first
  function clickTargets(cell, first) {
    const list = [];
    const add = el => { if (el && !list.includes(el)) list.push(el); };
    add(first);
    if (first) add(first.closest('button, a, [role="button"]'));
    cell.querySelectorAll('button, a, [role="button"], [onclick], i, svg, span, div').forEach(add);
    add(cell);
    return list;
  }

  // a pick in progress: keep clicking until the row shows Raheel or someone else
  let pending = null; // { key, tries, at }
  // the server can be slow: give each click 1.5 s to show "Raheel" before clicking again
  // the first click often doesn't stick, the 2nd does -> 2nd click after 0.3 s, later ones after 1.5 s
  const MAX_TRIES = 4, RETRY_MS = 1500, FIRST_RETRY_MS = 300, PENDING_MAX_MS = 6000;
  // a full page reload makes the "+" clickable again, so use it when clicks don't stick
  let reloading = false;
  function hardReload(why) {
    if (reloading) return;
    reloading = true; on = false; // stop this page from clicking again while it unloads
    addLog('RELOAD: ' + why);
    pending = null;
    status('reloading page…');
    location.reload();
  }
  function checkPending() {
    const cell = cellFor(pending.key);
    const who = cell ? norm(cell.textContent) : '';
    if (who.toLowerCase().includes(MY_NAME)) {
      localStorage.setItem('map_job', pending.key.split(' | ').slice(1).join(' | ')); localStorage.setItem('map_addr', pending.addr || '');
      addLog('CONFIRMED: ' + pending.key + '  (after ' + pending.tries + ' click' + (pending.tries > 1 ? 's' : '') + ')');
      pending = null; return status('GOT IT ✔');
    }
    if (!cell) return status('checking (page refreshing)…'); // row not drawn yet during a refresh
    if (who && !PLUS_WORDS.test(who) && /[a-z]{3}/i.test(who)) {
      addLog('LOST: ' + pending.key + '  →  ' + who);
      pending = null; return status('lost it to ' + (who || 'someone'));
    }
    if (Date.now() - pending.at < (pending.tries === 1 ? FIRST_RETRY_MS : RETRY_MS)) return status('clicked, checking…');
    if (pending.tries >= MAX_TRIES) {
      return hardReload(pending.key + '  + still there after ' + pending.tries + ' clicks');
    }
    // retry on the real button again (fresh copy), not on wrapper spans
    const t = findPlus(cell) || clickTargets(cell, null)[0];
    realClick(t);
    pending.tries++; pending.at = Date.now();
    addLog('RETRY ' + pending.tries + ': clicked <' + t.tagName.toLowerCase() + ' class="' + (t.getAttribute('class') || '') + '">');
    status('retrying click ' + pending.tries + '…');
  }

  function scan() {
    if (!onQueuePage()) return;
    if (fetchTab) return status('getting the job for the markup editor…');
    if (!on) return status('idle');
    if (busy) return;

    const rc = document.getElementById('components-reconnect-modal');
    if (rc && /failed|rejected/i.test(rc.className)) { status('connection lost, reloading…'); location.reload(); return; }

    // Show Completed is not touched or checked any more: completed rows are skipped one by one below

    const seen = JSON.parse(localStorage.getItem(KEY_SEEN) || '{}');
    const firstRun = Object.keys(seen).length === 0;
    let mine = false, sawTable = false, seenChanged = false;
    let nRows = 0, nOpen = 0, nLink = 0, nPlus = 0, mineWho = '';
    const candidates = [];

    for (const table of document.querySelectorAll('table')) {
      const col = findColumns(table);
      if (!col) continue;
      sawTable = true;
      for (const tr of table.querySelectorAll('tr')) {
        if (tr === col.header) continue;
        const cells = tr.children;
        if (cells.length <= Math.max(col.notes, col.person)) continue;
        const notes   = norm(cells[col.notes].textContent);
        const person  = norm(cells[col.person].textContent);
        const created = col.created >= 0 ? norm(cells[col.created].textContent) : '';
        const subject = col.subject >= 0 ? norm(cells[col.subject].textContent) : '';
        if (!created && !subject) continue;
        nRows++;

        // skip rows already marked Completed (even if the page shows them by mistake)
        if (col.done >= 0) {
          const dc = cells[col.done];
          const sw = dc && dc.querySelector('input[type="checkbox"], [role="switch"], .rz-switch, .switch');
          if (sw && toggleIsOn(sw)) continue;
        }
        // also completed if the "Markup Completed" column has a date/time in it
        if (col.doneAt >= 0 && cells[col.doneAt] && /\d/.test(norm(cells[col.doneAt].textContent))) continue;

        // log every job the first time we see it, with who had it at that moment
        const key = created + ' | ' + subject;
        if (!seen[key]) {
          seen[key] = 1; seenChanged = true;
          if (!firstRun) {
            const isLink = LINK_RE.test(notes);
            addLog('NEW: ' + key + '  →  ' + (person || '(empty)') + (isLink ? '  [link]' : '') +
                   '  plusFound=' + !!findPlus(cells[col.person]));
            // save the Markup Person cell's code so we can see exactly what the "+" is
            if (!person || !/[a-z]{3}/i.test(person)) {
              localStorage.setItem('map_lastcell', cells[col.person].outerHTML.slice(0, 1500));
            }
          }
        }

        nOpen++;
        if (person.toLowerCase().includes(MY_NAME)) { mine = true; mineWho = subject.slice(0, 25); }
        const plusHere = findPlus(cells[col.person]);
        if (plusHere) nPlus++;
        if (LINK_RE.test(notes)) {
          nLink++;
          if (plusHere) candidates.push({ plus: plusHere, key, addr: col.addr >= 0 && col.addr !== col.subject && cells[col.addr] ? norm(cells[col.addr].textContent) : "" });
        }
      }
    }
    if (seenChanged) localStorage.setItem(KEY_SEEN, JSON.stringify(seen));
    // diagnostics shown in the green box: rows read / open rows / link rows / "+" found / who blocked
    const diag = 'rows ' + nRows + ', open ' + nOpen + ', link ' + nLink + ', + ' + nPlus + ', link+ ' + candidates.length +
                 (mineWho ? ', mine: ' + mineWho : '');

    if (!sawTable) return status('table not found yet…');
    lastTableAt = Date.now();
    if (!siteLive()) return status('waiting for site to connect…  [' + diag + ']');
    if (pending) return checkPending();
    if (mine) return status(MY_NAME.replace(/\b\w/g, c => c.toUpperCase()) + ' already has one — not picking  [' + diag + ']');

    if (candidates.length) {
      const c = PICK === 'oldest' ? candidates[candidates.length - 1] : candidates[0];
      realClick(c.plus);
      pending = { key: c.key, addr: c.addr, tries: 1, at: Date.now(), start: Date.now() };
      addLog('PICKED: ' + c.key + '  clicked <' + c.plus.tagName.toLowerCase() + ' class="' + (c.plus.getAttribute('class') || '') + '">');
      status('PICKED — checking…');
      setTimeout(scan, FIRST_RETRY_MS + 20);
      return;
    }
    status('watching — nothing to pick  [' + diag + ']');
  }

  // watchdog: never stay stuck
  setInterval(() => {
    if (!on || !onQueuePage()) return;
    if (pending && Date.now() - pending.start > PENDING_MAX_MS) return hardReload('stuck checking ' + pending.key);
    if (lastTableAt && !busy && Date.now() - lastTableAt > 15000) hardReload('no table update for 15 s');
  }, 500);

  // ---- the "✏ Mark up" button beside the site's "Google Maps" button ----
  // a labelled value on the page, e.g. the Account panel:  ADDRESS / 5500 Kaynorth Rd, Lansing, MI 48911
  // (the label can be any element: <p class="rz-text-overline">, <label>, <span>, <th>, <dt> …)
  function pageField(re) {
    const val = n => n ? norm(n.value != null && n.value !== '' && /INPUT|TEXTAREA|SELECT/.test(n.tagName) ? n.value : n.textContent) : '';
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length > 1 || el.closest('.atlas-mk, #map-wrap, script, style')) continue;
      if (!re.test(norm(el.textContent))) continue;
      const box = el.parentElement && el.parentElement.querySelector('input, textarea');
      if (box && norm(box.value)) return norm(box.value);
      // the value right after the label, or after the label's box (1-2 levels up)
      for (let p = el, up = 0; p && up < 3; p = p.parentElement, up++) {
        for (let n = p.nextElementSibling; n; n = n.nextElementSibling) {
          const v = val(n);
          if (v && v.length < 200) return v;
        }
      }
    }
    return '';
  }
  // the job's subject (building name) and address: from fields on this page if there are any, else what auto-pick last got
  const MC_RE = /^(management company( \(mc\))?|mc|management|property management):?$/i;
  const ADDR_RE = /^(address|location|site address|property address|street address):?$/i;
  // the building name heading of the panel that has the Address, e.g. Account:  <h5 class="rz-text-h5"><b>Lansing 74 Apartments</b></h5>
  function panelName() {
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length > 1 || !ADDR_RE.test(norm(el.textContent))) continue;
      for (let p = el.parentElement, up = 0; p && up < 8; p = p.parentElement, up++) {
        const h = p.querySelector('h1, h2, h3, h4, h5, h6, .rz-text-h5, .rz-text-h4, .rz-text-h6');
        if (h && norm(h.textContent)) return norm(h.textContent);
      }
    }
    return '';
  }
  function jobName() { return panelName() || pageField(/^subject:?$/i) || localStorage.getItem('map_job') || 'Job'; }
  function jobInfo() {
    const name = jobName();
    let addr = pageField(ADDR_RE);
    if (!addr || addr === name) addr = localStorage.getItem('map_addr_' + name.toLowerCase()) || (name === localStorage.getItem('map_job') ? (localStorage.getItem('map_addr') || '') : '');
    if (addr) localStorage.setItem('map_addr_' + name.toLowerCase(), addr); // remembered for Get job
    const mc = pageField(MC_RE) || localStorage.getItem('map_mc_' + name.toLowerCase()) || '';
    if (mc) localStorage.setItem('map_mc_' + name.toLowerCase(), mc);
    return { name, addr, mc };
  }
  const hasPencil = el => !!(el.nextElementSibling && el.nextElementSibling.classList.contains('atlas-mk'));
  function addMarkupButtons() {
    for (const t of document.querySelectorAll('.rz-button-text')) {
      if (norm(t.textContent).toLowerCase() !== 'google maps') continue;
      const mapsBtn = t.closest('button, a, [role="button"]'); if (!mapsBtn || hasPencil(mapsBtn)) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'atlas-mk'; b.textContent = '✏ Mark up';
      b.title = 'Open this job in the Atlas markup editor (with its Google Maps link)';
      b.style.cssText = 'margin-left:6px;padding:6px 12px;border:0;border-radius:4px;background:#e01b24;color:#fff;font-weight:600;cursor:pointer';
      b.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        const job = jobInfo();
        if (mapsBtn.tagName === 'A' && isMaps(mapsBtn.href)) { openEditor(job, mapsBtn.href); addLog('MARK UP: ' + job.name + '  (link)'); return; }
        grab = { job, until: Date.now() + 5000 };
        realClick(mapsBtn); // the site works out the Maps link and calls window.open -> caught above
        addLog('MARK UP: ' + job.name + '  (asked the site for the Maps link)');
        setTimeout(() => { // the site never opened Maps (or opened it another way): open the editor anyway
          if (grab) { grab = null; openEditor(job, null); addLog('MARK UP: no Maps link caught, editor opened without it'); }
        }, 5000);
      });
      mapsBtn.after(b);
    }
    // the "architecture" (Add Markups) button in a queue row: a ✏ beside it opens that job in the editor.
    // The row has no address, so the ✏ opens the site's screen for that job and reads ADDRESS there.
    for (const icon of document.querySelectorAll('i.rzi, i.rz-button-icon-left')) {
      if (norm(icon.textContent).toLowerCase() !== 'architecture') continue;
      if (!icon.closest('tr') || icon.closest('nav, aside, .rz-sidebar, .rz-panel-menu')) continue; // rows only, not the side menu
      const siteBtn = icon.closest('button, a, [role="button"]') || icon; if (hasPencil(siteBtn)) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'atlas-mk'; b.textContent = '✏';
      b.title = 'Open this job in the Atlas markup editor';
      b.style.cssText = 'margin-left:4px;padding:4px 8px;border:0;border-radius:4px;background:#e01b24;color:#fff;font-weight:600;cursor:pointer;vertical-align:middle';
      b.addEventListener('click', async e => {
        e.preventDefault(); e.stopPropagation();
        const row = rowInfo(siteBtn.closest('tr')) || jobInfo();
        const known = row.addr || localStorage.getItem('map_addr_' + row.name.toLowerCase()) || '';
        // open the editor now (a window opened later would be blocked as a pop-up), then add the address
        const w = openEditor({ name: row.name, addr: known }, null);
        if (known) { addLog('MARK UP: ' + row.name + '  @ ' + known); return; }
        b.textContent = '⏳'; b.disabled = true;
        const before = pageField(ADDR_RE), t0 = Date.now();
        realClick(siteBtn); // the site's screen for this job shows the Account panel with ADDRESS
        let got = null;
        while (!got && Date.now() - t0 < 10000) {
          await new Promise(r => setTimeout(r, 300));
          const a = pageField(ADDR_RE), n = panelName();
          if (a && (a !== before || sameName(n, row.name))) got = { name: n || row.name, addr: a, mc: pageField(MC_RE) };
          else { // or a new tab of the site showed it (shared through localStorage)
            try { const p = JSON.parse(localStorage.getItem('map_lastpanel') || 'null'); if (p && p.at >= t0 && p.addr) got = p; } catch (x) {}
          }
        }
        b.textContent = '✏'; b.disabled = false;
        if (!got) { addLog('MARK UP: ' + row.name + '  (no ADDRESS found on the job screen)'); return; }
        localStorage.setItem('map_addr_' + row.name.toLowerCase(), got.addr);
        if (got.mc) localStorage.setItem('map_mc_' + row.name.toLowerCase(), got.mc);
        try { if (w && !w.closed) w.location.href = editorLink(got.name, null, got.addr, got.mc); else openEditor(got, null); } catch (x) { openEditor(got, null); }
        addLog('MARK UP: ' + got.name + '  @ ' + got.addr);
      });
      siteBtn.after(b);
    }
  }
  const sameName = (a, b) => { a = norm(a).toLowerCase(); b = norm(b).toLowerCase(); return !!a && !!b && (a.includes(b) || b.includes(a)); };
  let lastPanel = '';
  setInterval(() => {
    const addr = pageField(ADDR_RE); if (!addr) return;
    const name = panelName(), mc = pageField(MC_RE); const k = name + '|' + addr + '|' + mc; if (k === lastPanel) return;
    lastPanel = k;
    if (name) localStorage.setItem('map_addr_' + name.toLowerCase(), addr);
    if (name && mc) localStorage.setItem('map_mc_' + name.toLowerCase(), mc);
    localStorage.setItem('map_lastpanel', JSON.stringify({ name, addr, mc, at: Date.now() }));
  }, 700);
  // subject (building name) and address of a table row, using that table's header row
  function rowInfo(tr) {
    if (!tr) return null;
    const table = tr.closest('table'); if (!table) return null;
    let head = null;
    for (const r of table.querySelectorAll('tr')) { if (r.querySelector('th') || /subject/i.test(r.textContent)) { head = r; break; } }
    if (!head || head === tr) return null;
    const names = [...head.children].map(c => norm(c.textContent));
    const at = re => names.findIndex(t => re.test(t));
    const cells = tr.children, val = i => (i >= 0 && cells[i] ? norm(cells[i].textContent) : '');
    const name = val(at(/^subject/i)) || val(at(/^(building|property|project|site)\b/i));
    if (!name) return null;
    const addr = val(at(/address|location/i));
    return { name, addr: addr !== name ? addr : '' };
  }
  addMarkupButtons();
  new MutationObserver(() => { clearTimeout(addMarkupButtons._t); addMarkupButtons._t = setTimeout(addMarkupButtons, 150); })
    .observe(document.body, { childList: true, subtree: true });
  setInterval(addMarkupButtons, 1000);

  // ---- "Get job" from the markup editor ----
  // The editor opens this page as  MarkupQueue#atlas-fetch=<name>&sig=<signature made with the code>.
  // Find that person's open job and send its name back to the editor, then close this tab.
  const sha256 = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
  var fetchTab = /[#&]atlas-fetch=/.test(START_HASH);
  let fetchReq = null; // { who, rid, start }
  function tellEditor(msg) { try { if (window.opener) window.opener.postMessage(msg, EDITOR_ORIGIN); } catch (e) {} }
  function finishFetch() { fetchReq = null; setTimeout(() => { try { if (window.opener) window.close(); } catch (e) {} }, 800); }
  async function startFetch(hash) {
    const fp = new URLSearchParams(String(hash || '').slice(1));
    const who = norm(fp.get('atlas-fetch') || '').toLowerCase(), rid = fp.get('rid') || '';
    if (!who) return;
    fetchTab = true; fetchReq = null;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    const ok = who === MY_NAME || (await sha256(who + '|' + CODE_SHA)) === (fp.get('sig') || '');
    if (!ok) { addLog('GET JOB: refused the name "' + who + '" (not set with the code)'); tellEditor({ type: 'atlas-badsig', who, rid }); finishFetch(); return; }
    fetchReq = { who, rid, start: Date.now() };
    addLog('GET JOB: looking for ' + who + "'s job in progress");
  }
  if (fetchTab) startFetch(START_HASH);
  // the editor asks again while this tab is still open (only the link changes, the page doesn't reload)
  window.addEventListener('hashchange', () => { if (/[#&]atlas-fetch=/.test(location.hash)) startFetch(location.hash); });
  // the open (not completed) row whose Markup Person has this name
  function findJobFor(who) {
    for (const table of document.querySelectorAll('table')) {
      const col = findColumns(table);
      if (!col || col.subject < 0) continue;
      for (const tr of table.querySelectorAll('tr')) {
        if (tr === col.header) continue;
        const cells = tr.children;
        if (cells.length <= Math.max(col.person, col.subject)) continue;
        if (col.done >= 0) { const sw = cells[col.done] && cells[col.done].querySelector('input[type="checkbox"], [role="switch"], .rz-switch, .switch'); if (sw && toggleIsOn(sw)) continue; }
        if (col.doneAt >= 0 && cells[col.doneAt] && /\d/.test(norm(cells[col.doneAt].textContent))) continue;
        if (norm(cells[col.person].textContent).toLowerCase().includes(who)) {
          return { subject: norm(cells[col.subject].textContent), addr: col.addr >= 0 && col.addr !== col.subject && cells[col.addr] ? norm(cells[col.addr].textContent) : '', created: col.created >= 0 ? norm(cells[col.created].textContent) : '' };
        }
      }
    }
    return null;
  }
  setInterval(() => {
    if (!fetchReq || !onQueuePage()) return;
    const j = findJobFor(fetchReq.who);
    if (j && j.subject) {
      tellEditor({ type: 'atlas-job', who: fetchReq.who, rid: fetchReq.rid, job: j.subject, addr: j.addr || localStorage.getItem('map_addr_' + j.subject.toLowerCase()) || '', mc: localStorage.getItem('map_mc_' + j.subject.toLowerCase()) || '' });
      addLog('GET JOB: sent "' + j.subject + '" (' + fetchReq.who + ') to the editor');
      status('job sent to the markup editor ✔');
      try { window.opener && window.opener.focus(); } catch (e) {}
      return finishFetch();
    }
    // give the table time to load, then say there is none
    if (Date.now() - fetchReq.start > (lastTableAt ? 8000 : 30000)) {
      tellEditor({ type: 'atlas-nojob', who: fetchReq.who, rid: fetchReq.rid });
      addLog('GET JOB: no job in progress for ' + fetchReq.who);
      status('no job in progress for ' + fetchReq.who);
      finishFetch();
    }
  }, 700);

  status('starting…');
  setInterval(refreshTable, REFRESH_MS);
  setInterval(scan, 500);
  new MutationObserver(() => { clearTimeout(scan._t); scan._t = setTimeout(scan, 80); })
    .observe(document.body, { childList: true, subtree: true });
  } // end main
})();
