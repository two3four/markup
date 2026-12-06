// ==UserScript==
// @name         Atlas Logo Finder
// @namespace    atlas-logo-finder
// @version      1.1
// @description  For the Atlas markup editor: finds the building's logo and the management company's logo (apartments.com, the building's own website, the company's website) and hands them to the editor.
// @match        https://two3four.github.io/markup/*
// @grant        GM_xmlhttpRequest
// @connect      *
// @updateURL    https://two3four.github.io/markup/atlas-logo-finder.user.js
// @downloadURL  https://two3four.github.io/markup/atlas-logo-finder.user.js
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';
  const VERSION = '1.1';
  // tell the editor this helper is installed
  try { document.documentElement.dataset.atlasLogo = VERSION; } catch (e) {}

  // ---------------------------------------------------------------- web requests (any site; the editor page itself can't)
  function get(url, asBlob) {
    return new Promise((res, rej) => GM_xmlhttpRequest({
      method: 'GET', url, timeout: 15000,
      responseType: asBlob ? 'blob' : undefined,
      headers: { 'Accept': asBlob ? 'image/avif,image/webp,image/svg+xml,image/*,*/*;q=0.8' : 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' },
      onload: r => {
        if (r.status < 200 || r.status >= 400) return rej(new Error('HTTP ' + r.status));
        const type = ((r.responseHeaders || '').match(/content-type:\s*([^\r\n;]+)/i) || [])[1] || '';
        res({ body: asBlob ? r.response : r.responseText, url: r.finalUrl || url, type: type.toLowerCase() });
      },
      onerror: () => rej(new Error('network error')),
      ontimeout: () => rej(new Error('timed out')),
    }));
  }
  const parse = html => new DOMParser().parseFromString(html, 'text/html');
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
  const abs = (u, base) => { try { return new URL(u, base).href; } catch (e) { return ''; } };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const words = s => norm(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(w => w.length > 1 && !/^(the|at|of|and|apartments?|apts?|bid|\d+)$/.test(w));

  // ---------------------------------------------------------------- web search (DuckDuckGo, then Bing)
  let lastDdg = 0;
  async function search(q) {
    const out = [];
    const wait = 1500 - (Date.now() - lastDdg); if (wait > 0) await new Promise(r => setTimeout(r, wait)); // DuckDuckGo blocks quick bursts
    lastDdg = Date.now();
    try {
      const r = await get('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q));
      for (const a of parse(r.body).querySelectorAll('a.result__a')) {
        let h = a.getAttribute('href') || '';
        const m = h.match(/[?&]uddg=([^&]+)/); if (m) h = decodeURIComponent(m[1]);
        if (/^https?:\/\//.test(h) && !/duckduckgo\.com\/y\.js|[?&]ad_/.test(h)) out.push(h);
      }
    } catch (e) {}
    if (out.length) return out.slice(0, 10);
    try {
      const r = await get('https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q));
      for (const a of parse(r.body).querySelectorAll('a.result-link, a[rel="nofollow"]')) {
        let h = a.getAttribute('href') || '';
        const m = h.match(/[?&]uddg=([^&]+)/); if (m) h = decodeURIComponent(m[1]);
        if (/^https?:\/\//.test(h) && !/duckduckgo\.com/.test(h)) out.push(h);
      }
    } catch (e) {}
    if (out.length) return out.slice(0, 10);
    try {
      const r = await get('https://www.bing.com/search?setlang=en&cc=US&q=' + encodeURIComponent(q));
      for (const a of parse(r.body).querySelectorAll('li.b_algo h2 a')) {
        let h = a.getAttribute('href') || '';
        const m = h.match(/bing\.com\/ck\/a\?.*[?&]u=a1([^&]+)/);
        if (m) { try { h = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')); } catch (e) {} }
        if (/^https?:\/\//.test(h)) out.push(h);
      }
    } catch (e) {}
    return out.slice(0, 10);
  }
  // listing / social / directory sites: not a building's or company's own website
  const NOT_OWN = /(^|\.)(apartments|zillow|trulia|realtor|rent|rentals|apartmentguide|apartmentlist|apartmentratings|apartmentfinder|apartmenthomeliving|hotpads|zumper|padmapper|redfin|forrent|rentable|rentcafe|rentpath|renthop|rentberry|realtyhop|homes|movoto|point2homes|myapartmentmap|uniapartments|loopnet|costar|showmojo|corporatehousing|yelp|facebook|instagram|linkedin|twitter|x|youtube|tiktok|pinterest|google|bing|duckduckgo|mapquest|bbb|yellowpages|niche|walkscore|craigslist|wikipedia|indeed|glassdoor|zoominfo|bizapedia|opencorporates|manta|dnb|crunchbase|airbnb|vrbo|booking|tripadvisor|expedia|hotels|nextdoor|reddit|apartmentsearch|apartmentshowcase|offcampushousing|sublet)\.(com|org|net|io|co)$/i;
  const isOwn = u => { const h = host(u); return !!h && !NOT_OWN.test(h) && !/\.(gov|edu)$/.test(h); };

  // ---------------------------------------------------------------- logos on a page
  const JUNK = /sprite|social|facebook|twitter|instagram|linkedin|youtube|pinterest|tiktok|equal[-_ ]?housing|\beho\b|\bada\b|wheelchair|accessib|pet[-_]friendly|badge|award|google[-_]?play|app[-_]?store|tripadvisor|yelp|\bbbb\b|payment|visa|mastercard|spinner|loading|placeholder|blank\.gif|pixel|tracking|1x1|arrow|chevron|close|hamburger|menu-icon|search-icon|avatar|emoji|flag|captcha|cookie|onetrust|realpage|\brp[-_]?logo|rentpay|resident[-_ ]?portal|powered[-_ ]?by|yardi|entrata|appfolio/i;
  function logosOnPage(doc, base, nameWords) {
    const c = new Map(); // url -> candidate
    const add = (u, score, how) => {
      u = abs(u, base); if (!u || !/^(https?:|data:image\/)/.test(u) || JUNK.test(u)) return;
      const o = c.get(u); if (!o || o.score < score) c.set(u, { url: u, score, how });
    };
    const hasName = t => nameWords.length && nameWords.some(w => t.includes(w));
    // structured data: "logo"
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const walk = o => { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (/^logo$/i.test(k)) { if (typeof v === 'string') add(v, 9, 'site data'); else if (v && v.url) add(v.url, 9, 'site data'); } else walk(v); } };
        walk(JSON.parse(s.textContent));
      } catch (e) {}
    }
    for (const m of doc.querySelectorAll('[itemprop="logo"]')) add(m.getAttribute('content') || m.getAttribute('src') || m.getAttribute('href'), 8, 'site data');
    // images marked as logo / brand, best in the header or linking home
    const origin = (() => { try { return new URL(base).origin; } catch (e) { return ''; } })();
    let n = 0;
    for (const img of doc.querySelectorAll('img')) {
      if (++n > 400) break;
      let src = img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || '';
      const ss = img.getAttribute('srcset') || img.getAttribute('data-srcset');
      if (ss) { const best = ss.split(',').map(x => x.trim().split(/\s+/)).sort((a, b) => parseFloat(b[1] || '1') - parseFloat(a[1] || '1'))[0]; if (best && best[0]) src = best[0]; }
      if (!src || /^data:image\/gif/.test(src)) continue;
      let ctx = [img.className, img.id, img.alt, img.title, src].join(' ');
      for (let p = img.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) ctx += ' ' + (p.className && p.className.baseVal === undefined ? p.className : '') + ' ' + (p.id || '');
      ctx = ctx.toLowerCase();
      if (JUNK.test(ctx)) continue;
      let score = 0;
      if (/logo|brand/.test(ctx)) score += 6;
      if (img.closest('header, nav, [class*="header" i], [id*="header" i], [class*="navbar" i]')) score += 2;
      const home = img.closest('a'); if (home) { const h = home.getAttribute('href') || ''; if (h === '/' || h === './' || h === origin || h === origin + '/' || /^\/(index|home)?(\.\w+)?$/.test(h)) score += 2; }
      if (hasName((img.alt || '').toLowerCase()) || hasName(src.toLowerCase())) score += 2;
      if (score >= 4) add(src, score, 'logo on the website');
    }
    // inline SVG logos
    for (const svg of doc.querySelectorAll('svg')) {
      const box = svg.closest('[class*="logo" i], [id*="logo" i], a[aria-label]');
      if (!box || JUNK.test((box.className || '') + ' ' + (box.id || ''))) continue;
      if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const xml = new XMLSerializer().serializeToString(svg);
      if (xml.length > 1500 && xml.length < 400000) add('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml), 5, 'logo drawing on the website');
    }
    // background-image logos
    for (const el of doc.querySelectorAll('[class*="logo" i][style*="background"], [id*="logo" i][style*="background"]')) {
      const m = (el.getAttribute('style') || '').match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/); if (m) add(m[1], 5, 'logo on the website');
    }
    // icons and the share picture (weaker)
    for (const l of doc.querySelectorAll('link[rel~="apple-touch-icon"], link[rel~="apple-touch-icon-precomposed"]')) add(l.getAttribute('href'), 3, 'site icon');
    for (const l of doc.querySelectorAll('link[rel~="icon"]')) { const sz = parseInt((l.getAttribute('sizes') || '').split('x')[0], 10) || 0; const h = l.getAttribute('href') || ''; if (sz >= 96 || /\.svg(\?|$)/i.test(h)) add(h, 2, 'site icon'); }
    const og = doc.querySelector('meta[property="og:image"], meta[name="og:image"]'); if (og) add(og.getAttribute('content'), 2, 'share picture');
    return [...c.values()].sort((a, b) => b.score - a.score);
  }

  // ---------------------------------------------------------------- download a logo and check it looks like one
  const blobToDataURL = b => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
  function sizeOf(dataUrl) { return new Promise(res => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth || 300, h: i.naturalHeight || 150 }); i.onerror = () => res(null); i.src = dataUrl; }); }
  async function fetchLogo(cand) {
    let dataUrl;
    if (cand.url.startsWith('data:')) dataUrl = cand.url;
    else {
      const r = await get(cand.url, true);
      const type = (r.type || (r.body && r.body.type) || '').toLowerCase();
      if (!/^image\//.test(type) && !/\.(png|jpe?g|gif|webp|svg|avif|ico)(\?|$)/i.test(cand.url)) return null;
      if (!r.body || r.body.size < 200 || r.body.size > 8e6) return null;
      let blob = r.body;
      if (!blob.type || blob.type === 'application/octet-stream') blob = new Blob([blob], { type: /\.svg(\?|$)/i.test(cand.url) ? 'image/svg+xml' : 'image/png' });
      dataUrl = await blobToDataURL(blob);
    }
    const sz = await sizeOf(dataUrl); if (!sz) return null;
    let score = cand.score;
    if (sz.w < 40 && sz.h < 40) return null;              // too small to use
    const ar = sz.w / sz.h;
    if (sz.w >= 1200 && sz.h >= 700 && ar > 1.2 && ar < 2.2) score -= 4; // looks like a photo, not a logo
    if (ar > 1.5 && ar < 8) score += 1;                   // wide: typical logo
    if (sz.w < 120 && sz.h < 120) score -= 1;             // small icon
    return { src: dataUrl, w: sz.w, h: sz.h, score };
  }
  // ---------------------------------------------------------------- the three places to look
  async function fromApartmentsCom(q, say) {
    say('Looking on apartments.com…');
    let urls = await search('site:apartments.com ' + q.building + ' ' + q.address);
    let page = urls.find(u => /^https:\/\/www\.apartments\.com\/[^/]+\/[a-z0-9]+\/?(\?|$)/i.test(u));
    if (!page) { urls = await search(q.building + ' ' + q.city + ' apartments.com'); page = urls.find(u => /^https:\/\/www\.apartments\.com\/[^/]+\/[a-z0-9]+\/?(\?|$)/i.test(u)); }
    if (!page) return { note: 'apartments.com: listing not found' };
    let r; try { r = await get(page); } catch (e) { return { note: 'apartments.com: could not open the listing (' + e.message + ')' }; }
    const doc = parse(r.body);
    if (/access denied|verify you are human|captcha|pardon our interruption/i.test(doc.title + ' ' + (doc.body ? doc.body.textContent.slice(0, 2000) : '')) || !doc.querySelector('h1'))
      return { note: 'apartments.com asked to check you are human: skipped (open the listing yourself if you need it)', page };
    // management company on the listing (name, its logo, its website)
    let mgmtName = '', mgmtSite = '';
    const mgmtBox = [...doc.querySelectorAll('[class*="management" i], [class*="Management" i], [data-tag*="management" i], section, div')]
      .find(el => el.children.length < 40 && /property manag|managed by|management company/i.test(el.textContent || '') && el.querySelector('img, a[href^="http"]'));
    if (mgmtBox) {
      const img = mgmtBox.querySelector('img');
      mgmtName = norm((img && img.alt) || (mgmtBox.querySelector('h2, h3, h4, strong, b, .name, [class*="name" i]') || {}).textContent || '').replace(/\s*logo$/i, '');
      const a = [...mgmtBox.querySelectorAll('a[href^="http"]')].find(x => !/apartments\.com/i.test(x.href)); if (a) mgmtSite = a.href;
    }
    const propSite = (() => { const a = [...doc.querySelectorAll('a[href^="http"]')].find(x => /property website|visit (the )?property website|official website/i.test(x.textContent + ' ' + (x.title || '') + ' ' + (x.getAttribute('aria-label') || '')) && !/apartments\.com/i.test(x.href)); return a ? a.href : ''; })();
    // the management company's logo: apartments.com always shows it at the top of a listing
    //   <img class="stickyHeaderPmcLogo" alt="Property Management Company Logo" src="https://images1.apartments.com/…/kmg-prestige-logo.png">
    const pmc = [];
    for (const i of doc.querySelectorAll('img.stickyHeaderPmcLogo, img[class*="PmcLogo" i], img[class*="pmc-logo" i], img[alt*="Property Management Company" i]')) {
      const u = abs(i.getAttribute('src') || i.getAttribute('data-src') || '', r.url);
      if (u && !pmc.includes(u)) pmc.push(u);
    }
    // its name from the picture's file name when the listing gives no name ("kmg-prestige-logo.png" -> "kmg prestige")
    if (!mgmtName && pmc[0]) { const m = pmc[0].match(/\/([^/?#]+?)(?:[-_]?logo)?\.(png|jpe?g|gif|webp|svg)(\?|$)/i); if (m) mgmtName = m[1].replace(/[-_]+/g, ' ').trim(); }
    const all = logosOnPage(doc, r.url, words(q.building)).map(c => ({ ...c, page }))
      .filter(c => !pmc.includes(c.url))
      .filter(c => /^https:\/\/images\d*\.apartments\.com\//i.test(c.url)); // listing pictures only, not apartments.com's own logo
    const companyLogos = pmc.map(u => ({ url: u, score: 20, how: 'management company logo on apartments.com', page })), buildingLogos = [];
    for (const c of all) {
      const inMgmt = mgmtBox && [...mgmtBox.querySelectorAll('img')].some(i => c.url === abs(i.getAttribute('src') || i.getAttribute('data-src') || '', r.url));
      (inMgmt || /manag|company|corp/i.test(c.url) ? companyLogos : buildingLogos).push(c);
    }
    if (mgmtBox) for (const i of mgmtBox.querySelectorAll('img')) { const u = abs(i.getAttribute('src') || i.getAttribute('data-src') || '', r.url); if (u && !companyLogos.some(c => c.url === u)) companyLogos.push({ url: u, score: 8, how: 'management company on the listing', page }); }
    return { page, mgmtName, mgmtSite, propSite, buildingLogos: buildingLogos.map(c => ({ ...c, score: c.score + 1, how: 'apartments.com listing' })), companyLogos };
  }
  async function openSite(site) {
    const root = (() => { try { const u = new URL(site); return u.origin + '/'; } catch (e) { return site; } })();
    const r = await get(root);
    return { doc: parse(r.body), url: r.url };
  }
  async function siteLogos(site, nameWords) {
    const { doc, url } = await openSite(site);
    return logosOnPage(doc, url, nameWords).map(c => ({ ...c, page: url }));
  }
  // "Professionally managed by …" on the building's site: a link to the management company
  function managedByLink(doc, base, companyWords) {
    const me = host(base);
    for (const a of doc.querySelectorAll('a[href^="http"]')) {
      const h = host(a.href); if (!h || h === me || !isOwn(a.href)) continue;
      const own = norm([a.textContent, a.title, a.getAttribute('aria-label'), ...[...a.querySelectorAll('img')].map(i => i.alt)].join(' ')).toLowerCase();
      const around = norm((a.parentElement && a.parentElement.textContent) || '').toLowerCase().slice(0, 300);
      if (/manag/.test(own + ' ' + around) || (companyWords.length && companyWords.some(w => own.includes(w) || h.includes(w)))) return a.href;
    }
    return '';
  }
  // is this page really that company? its name on the page, and property-management words
  function looksLikeCompany(doc, name) {
    const text = (doc.title + ' ' + (doc.body ? doc.body.textContent : '')).replace(/\s+/g, ' ').slice(0, 60000);
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, ch => '\\' + ch);
    return new RegExp('\\b' + esc + '\\b', 'i').test(text) && /property|apartment|residential|real estate|management|communities|leasing|multifamily|multi-family/i.test(text);
  }
  // does this page belong to the building? most of its name's words are on the page
  function looksLikeBuilding(doc, building) {
    const text = (doc.title + ' ' + (doc.body ? doc.body.textContent : '')).toLowerCase().replace(/\s+/g, ' ').slice(0, 80000);
    const ws = norm(building).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(w => w && !/^(the|at|of|and|apartments?|apts?)$/.test(w));
    if (!ws.length) return false;
    const hit = ws.filter(w => new RegExp('\\b' + w + '\\b').test(text)).length;
    return hit >= Math.max(1, Math.ceil(ws.length * 0.7));
  }
  // likely addresses of the building's own site: lansing74apartments.com, lansing74.com …
  function guessSites(building) {
    const all = norm(building).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]+/g, '').split(' ').filter(w => w && w !== 'the');
    const core = all.filter(w => !/^(apartments?|apts?|homes|living|residences)$/.test(w));
    if (!core.length) return [];
    const a = all.join(''), c = core.join('');
    return [...new Set([a + '.com', c + 'apartments.com', c + '.com', c + 'apts.com', c + 'living.com', 'live' + c + '.com', a + '.net'])].map(d => 'https://www.' + d + '/');
  }
  async function officialSite(q, hint, say) {
    say('Looking for the building\'s own website…');
    const tryOne = async (u, check) => {
      try {
        const { doc, url } = await openSite(u);
        if (check && !looksLikeBuilding(doc, q.building)) return null;
        return { site: url, logos: logosOnPage(doc, url, words(q.building)).map(c => ({ ...c, page: url })), managedBy: managedByLink(doc, url, words(q.company)) };
      } catch (e) { return null; }
    };
    if (hint && isOwn(hint)) { const r = await tryOne(hint, false); if (r) return r; }
    for (const u of guessSites(q.building)) { const r = await tryOne(u, true); if (r) return r; }
    const tried = new Set();
    for (const qq of [q.building + ' ' + q.city + ' apartments', '"' + q.building + '" ' + q.city]) {
      const bw = words(q.building);
      const urls = (await search(qq)).filter(isOwn).sort((a, b) => bw.filter(w => host(b).includes(w)).length - bw.filter(w => host(a).includes(w)).length);
      for (const u of urls) {
        const root = (() => { try { return new URL(u).origin; } catch (e) { return ''; } })();
        if (!root || tried.has(root) || tried.size >= 6) continue;
        tried.add(root);
        const r = await tryOne(u, true); if (r) return r;
      }
    }
    return { note: 'building website: not found' };
  }
  async function companySite(q, name, hints, say) {
    if (!name && !hints.length) return { note: 'company: no name given' };
    say('Looking for the company' + (name ? ' "' + name + '"' : '') + '…');
    // the links the building's own pages give first, then a web search; each one is checked
    let urls = hints.filter(u => u && isOwn(u));
    if (name) {
      const all = norm(name).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]+/g, '').split(' ').filter(w => w && !/^(the|llc|inc|co|corp|company|ltd)$/.test(w));
      const core = all.filter(w => !/^(property|properties|management|mgmt|group|residential|realty|services|communities|living)$/.test(w));
      const a = all.join(''), c = core.join('');
      const guesses = new Set([a + '.com']);
      if (c && c !== a) for (const tail of ['.com', 'pm.com', 'management.com', 'properties.com', 'propertymanagement.com', 'residential.com', 'communities.com', 'living.com', 'group.com']) guesses.add(c + tail);
      urls.push(...[...guesses].map(d => 'https://www.' + d + '/'));
    }
    if (name) for (const qq of [`"${name}" property management ${q.city}`, `"${name}" apartments management company`]) {
      if (urls.length >= 6) break;
      const cw = words(name);
      const found = (await search(qq)).filter(isOwn);
      urls.push(...found.filter(u => cw.some(w => host(u).includes(w))), ...found);
    }
    const tried = new Set();
    for (const u of urls) {
      const root = (() => { try { return new URL(u).origin; } catch (e) { return ''; } })();
      if (!root || tried.has(root) || tried.size >= 14) continue;
      tried.add(root);
      try {
        const { doc, url } = await openSite(u);
        const fromHint = hints.includes(u) && !!u;
        if (!fromHint && name && !looksLikeCompany(doc, name)) continue;
        return { site: url, logos: logosOnPage(doc, url, words(name)).map(c => ({ ...c, page: url })) };
      } catch (e) {}
    }
    return { note: 'company website: not found' + (name && name.length <= 4 ? ' (try the full company name instead of "' + name + '")' : '') };
  }

  // ---------------------------------------------------------------- the editor asks
  const cache = new Map();
  async function find(req, reply) {
    const q = {
      building: norm(req.building).replace(/\s+bid\s*\d*$/i, ''),
      address: norm(req.address),
      company: norm(req.company),
    };
    const parts = q.address.split(',').map(norm).filter(Boolean).filter(p => !/^(united states( of america)?|usa|us|canada)$/i.test(p));
    q.city = parts.length >= 2 ? (parts[parts.length - 2] + ' ' + parts[parts.length - 1].replace(/\d{5}(-\d{4})?/, '')).trim() : q.address;
    const key = JSON.stringify(q);
    if (cache.has(key)) return reply({ type: 'atlas-logo-result', ...cache.get(key) });
    const say = text => reply({ type: 'atlas-logo-progress', text });
    const notes = [];
    const apt = await fromApartmentsCom(q, say).catch(e => ({ note: 'apartments.com: ' + e.message }));
    if (apt.note) notes.push(apt.note);
    const companyName = q.company || apt.mgmtName || '';
    const own = await officialSite(q, apt.propSite, say).catch(e => ({ note: 'building website: ' + e.message }));
    const comp = await companySite(q, companyName.length <= 4 && apt.mgmtName ? apt.mgmtName : companyName, [apt.mgmtSite, own.managedBy], say).catch(e => ({ note: 'company website: ' + e.message }));
    if (own.note) notes.push(own.note);
    if (comp.note) notes.push(comp.note);
    say('Downloading the logos…');
    const tag = (list, extra) => (list || []).map(c => ({ ...c, score: c.score + extra }));
    const bCands = [...tag(apt.buildingLogos, 0).map(c => ({ ...c, src0: 'apartments.com' })), ...tag(own.logos, 1).map(c => ({ ...c, src0: own.site ? host(own.site) : 'building website' }))].sort((a, b) => b.score - a.score);
    const cCands = [...tag(apt.companyLogos, 1).map(c => ({ ...c, src0: 'apartments.com' })), ...tag(comp.logos, 0).map(c => ({ ...c, src0: comp.site ? host(comp.site) : 'company website' }))].sort((a, b) => b.score - a.score);
    const pull = async (cands, kind) => {
      const out = [];
      for (const c of cands.slice(0, 7)) {
        try { const l = await fetchLogo(c); if (l && !out.some(o => o.src === l.src)) out.push({ ...l, kind, source: c.src0, how: c.how, page: c.page || '' }); } catch (e) {}
      }
      return out.sort((a, b) => b.score - a.score);
    };
    const [building, company] = await Promise.all([pull(bCands, 'building'), pull(cCands, 'company')]);
    const result = { building, company, companyName, notes, sites: { apartments: apt.page || '', building: own.site || '', company: comp.site || '' } };
    cache.set(key, result);
    reply({ type: 'atlas-logo-result', ...result });
  }
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'atlas-logo-find') return;
    const id = e.data.id;
    const reply = msg => window.postMessage({ ...msg, id }, location.origin);
    find(e.data, reply).catch(err => reply({ type: 'atlas-logo-result', building: [], company: [], notes: ['Something went wrong: ' + err.message] }));
  });
})();
