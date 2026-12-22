/* ==========================================================================
   RRB 45-Day Study App — application logic
   No frameworks, no build step at runtime. Data: ./data/*.json
   Single-file fallback: window.__BOOK__ holds index + days + glossary.
   ========================================================================== */
(() => {
  'use strict';

  const KEY = 'rrb45_v1';
  const SINGLE = !!window.__BOOK__;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const LET = ['A', 'B', 'C', 'D'];
  const FONTS = [
    { label: 'छोटा', px: 15.5 },
    { label: 'सामान्य', px: 17 },
    { label: 'बड़ा', px: 18.5 },
    { label: 'बहुत बड़ा', px: 20.5 },
  ];

  /* ---------------------------------------------------------------------
     State
     --------------------------------------------------------------------- */
  const DEFAULT_STATE = {
    version: 1,
    settings: { font: 1, pinOn: false, pinHash: null },
    days: {},
    stats: { inlineTotal: 0, inlineCorrect: 0 },
    attempts: [],
    lastDay: 1,
    activeTest: null,
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function loadState() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    const s = clone(DEFAULT_STATE);
    if (raw && typeof raw === 'object') {
      s.settings = Object.assign(s.settings, raw.settings || {});
      s.days = raw.days && typeof raw.days === 'object' ? raw.days : {};
      s.stats = Object.assign(s.stats, raw.stats || {});
      s.attempts = Array.isArray(raw.attempts) ? raw.attempts : [];
      s.lastDay = Number(raw.lastDay) || 1;
      s.activeTest = raw.activeTest || null;
    }
    if (!Number.isInteger(s.settings.font) || s.settings.font < 0 || s.settings.font > 3) {
      s.settings.font = 1;
    }
    return s;
  }

  let S = loadState();
  let saveTimer = null;
  let storageWarned = false;

  function save(now = false) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (now) { writeState(); return; }
    saveTimer = setTimeout(writeState, 350);
  }

  function writeState() {
    saveTimer = null;
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) {
      if (!storageWarned) {
        storageWarned = true;
        const msg = (e && e.name === 'SecurityError')
          ? 'प्रगति सेव करने के लिए Chrome से Downloads वाली फाइल खोलें'
          : 'डेटा सुरक्षित नहीं हो सका (स्टोरेज भरा है)';
        toast(msg, 3800);
      }
    }
  }

  /* ---------------------------------------------------------------------
     Data
     --------------------------------------------------------------------- */
  let INDEX = null;
  let GLOSS = [];
  let GLOSS_MAP = new Map();
  let GLOSS_ORDER = [];
  let DAYS = new Map();
  let QBANK = null;
  let QBANK_MAP = new Map();
  let currentDay = null;
  let currentView = 'home';
  let routeSeq = 0;
  let pendingDictQuery = '';

  async function fetchJSON(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${url} → ${res.status}`);
    return res.json();
  }

  function buildGlossaryMap() {
    GLOSS_MAP = new Map();
    GLOSS.forEach((g, i) => {
      GLOSS_MAP.set(g.term.toLowerCase(), i);
      g.match.forEach((m) => {
        const k = m.toLowerCase();
        if (!GLOSS_MAP.has(k)) GLOSS_MAP.set(k, i);
      });
    });
    GLOSS_ORDER = GLOSS.map((_, i) => i)
      .sort((a, b) => GLOSS[a].term.localeCompare(GLOSS[b].term, 'hi'));
  }

  async function loadDay(n) {
    if (DAYS.has(n)) return DAYS.get(n);
    let d;
    if (SINGLE) {
      d = window.__BOOK__.days[n] || window.__BOOK__.days[String(n)];
    } else {
      d = await fetchJSON(`./data/day${String(n).padStart(2, '0')}.json`);
    }
    if (!d) throw new Error('दिन का डेटा नहीं मिला');
    DAYS.set(n, d);
    return d;
  }

  async function loadQBank() {
    if (QBANK) return QBANK;
    if (SINGLE) {
      QBANK = window.__BOOK__.qbank || [];
    } else {
      QBANK = await fetchJSON('./data/qbank.json');
    }
    QBANK_MAP = new Map(QBANK.map((q) => [`${q.d}:${q.n}`, q]));
    return QBANK;
  }

  function prefetchDay(n) {
    if (!n || n < 1 || n > 45 || DAYS.has(n)) return;
    const conn = navigator.connection;
    if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
    const run = () => loadDay(n).catch(() => {});
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1200);
  }

  /* ---------------------------------------------------------------------
     Small helpers
     --------------------------------------------------------------------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function pct(a, b) { return b ? Math.round((a / b) * 100) : 0; }
  function fmtScore(v) {
    const r = Math.round(v * 100) / 100;
    return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, '');
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${pad2(m)}:${pad2(s)}`;
  }
  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleDateString('hi-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return ''; }
  }
  function short(s, n = 46) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }
  function dayState(n) {
    n = String(n);
    if (!S.days[n] || typeof S.days[n] !== 'object') S.days[n] = {};
    const d = S.days[n];
    if (!d.answers || typeof d.answers !== 'object') d.answers = {};
    if (!d.results || typeof d.results !== 'object') d.results = {};
    return d;
  }
  function daysDone() {
    return Object.keys(S.days).filter((k) => S.days[k] && S.days[k].done).length;
  }
  function nextDay() {
    for (let i = 1; i <= 45; i++) {
      if (!(S.days[String(i)] && S.days[String(i)].done)) return i;
    }
    return 45;
  }
  function accuracyInline() {
    return S.stats.inlineTotal ? pct(S.stats.inlineCorrect, S.stats.inlineTotal) : 0;
  }
  function bestScorePct() {
    if (!S.attempts.length) return null;
    return Math.max(...S.attempts.map((a) => pct(Math.max(0, a.score), a.max)));
  }
  function toast(msg, ms = 2600) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), ms);
  }
  function go(path) {
    const h = '#' + path;
    if (location.hash === h) route();
    else location.hash = h;
  }

  /* ---------------------------------------------------------------------
     Modal
     --------------------------------------------------------------------- */
  let lastFocus = null;

  function openModal(html, opts = {}) {
    const m = $('#modal');
    if (!m) return;
    lastFocus = document.activeElement;
    $('#modal-body').innerHTML = html;
    m.hidden = false;
    m.classList.toggle('wide', !!opts.wide);
    document.body.style.overflow = 'hidden';
    const panel = $('.modal-panel', m);
    if (panel) panel.scrollTop = 0;
    setTimeout(() => {
      const first = m.querySelector('input,button,a.btn,.btn');
      if (first) first.focus({ preventScroll: true });
    }, 60);
  }

  function closeModal() {
    const m = $('#modal');
    if (!m || m.hidden) return;
    m.hidden = true;
    $('#modal-body').innerHTML = '';
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  /* ---------------------------------------------------------------------
     App bar / tabs
     --------------------------------------------------------------------- */
  const NAV = [
    ['home', 'होम', '#/home'],
    ['test', 'टेस्ट', '#/test'],
    ['progress', 'प्रगति', '#/progress'],
    ['dict', 'शब्दकोश', '#/dict'],
    ['settings', 'सेटिंग', '#/settings'],
  ];

  function brandHTML() {
    return `<a class="brand" href="#/home">
      <span class="brand-logo">45</span>
      <span class="brand-text"><b>RRB 45-Day Study</b><small>लैब असिस्टेंट • अरुण कुमार</small></span>
    </a>`;
  }

  function topnavHTML(active) {
    return `<nav class="topnav" aria-label="मुख्य नेविगेशन">${
      NAV.map(([id, label, href]) =>
        `<a href="${href}" class="${id === active ? 'active' : ''}">${label}</a>`).join('')
    }</nav>`;
  }

  function setAppbar(mode, opts = {}) {
    const bar = $('#appbar');
    if (!bar) return;
    if (mode === 'focus') {
      bar.innerHTML = `<div class="appbar-inner">
        <button class="icon-btn" data-act="${opts.act || 'back'}" aria-label="वापस">
          <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>
        </button>
        <div class="bar-title"><b>${esc(opts.title || '')}</b><small>${esc(opts.sub || '')}</small></div>
        <div class="appbar-actions">${opts.actions || ''}</div>
      </div>`;
      return;
    }
    bar.innerHTML = `<div class="appbar-inner">
      ${brandHTML()}
      ${topnavHTML(opts.active || 'home')}
      <div class="appbar-actions">
        ${opts.actions || ''}
        <span id="installSlot"></span>
      </div>
    </div>`;
    refreshInstallButtons();
  }

  function setTabActive(id) {
    $$('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === id));
    $$('.topnav a').forEach((a) => {
      const target = a.getAttribute('href');
      const map = { home: '#/home', test: '#/test', progress: '#/progress', dict: '#/dict', settings: '#/settings' };
      a.classList.toggle('active', target === map[id]);
    });
  }

  function backIcon() {
    return '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
  }

  /* ---------------------------------------------------------------------
     Router
     --------------------------------------------------------------------- */
  async function route() {
    if (!INDEX) return;
    closeModal();
    const seq = ++routeSeq;
    const raw = location.hash.replace(/^#/, '') || '/home';
    const path = raw.split('?')[0];
    document.body.classList.remove('focus');
    window.scrollTo(0, 0);

    let m;
    if ((m = path.match(/^\/day\/(\d+)$/))) {
      const n = clamp(parseInt(m[1], 10), 1, 45);
      currentView = 'day';
      setTabActive('home');
      setAppbar('focus', {
        title: `Day ${n}`,
        sub: short((INDEX.days[n - 1] || {}).title || ''),
        act: 'go-home',
        actions: `<button class="icon-btn" data-act="toggle-done" data-n="${n}" aria-label="पूर्ण चिह्नित करें" title="पूर्ण चिह्नित करें">
          <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 6.5"/></svg></button>`,
      });
      await renderDay(n, seq);
      return;
    }
    if (path === '/test/run') {
      currentView = 'testrun';
      setTabActive('test');
      document.body.classList.add('focus');
      setAppbar('focus', { title: 'टेस्ट', sub: '1/3 नेगेटिव मार्किंग', act: 'test-exit' });
      await renderTestRun(seq);
      return;
    }
    if ((m = path.match(/^\/result\/(\d+)$/))) {
      currentView = 'result';
      setTabActive('test');
      setAppbar('focus', { title: 'परिणाम', sub: 'टेस्ट का विश्लेषण', act: 'go-test' });
      renderResult(parseInt(m[1], 10));
      return;
    }
    if ((m = path.match(/^\/review\/(\d+)$/))) {
      currentView = 'review';
      setTabActive('test');
      setAppbar('focus', { title: 'उत्तर समीक्षा', sub: 'सही उत्तर व व्याख्या', act: 'back' });
      await renderReview(parseInt(m[1], 10), seq);
      return;
    }
    if (path === '/test') {
      currentView = 'test';
      setTabActive('test');
      setAppbar('page', { active: 'test', actions: '' });
      renderTestSetup();
      return;
    }
    if (path === '/progress') {
      currentView = 'progress';
      setTabActive('progress');
      setAppbar('page', { active: 'progress' });
      renderProgress();
      return;
    }
    if (path === '/dict') {
      currentView = 'dict';
      setTabActive('dict');
      setAppbar('page', { active: 'dict' });
      renderDictionary();
      return;
    }
    if (path === '/settings') {
      currentView = 'settings';
      setTabActive('settings');
      setAppbar('page', { active: 'settings' });
      renderSettings();
      return;
    }
    // default
    currentView = 'home';
    setTabActive('home');
    setAppbar('page', { active: 'home' });
    renderHome();
  }

  function view(html) {
    $('#view').innerHTML = html;
  }

  /* ---------------------------------------------------------------------
     Home
     --------------------------------------------------------------------- */
  function ringSVG(done, total, size = 84) {
    const r = 34, c = 2 * Math.PI * r;
    const off = c * (1 - clamp(done / total, 0, 1));
    return `<svg width="${size}" height="${size}" viewBox="0 0 84 84" aria-hidden="true">
      <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#FBBF24"/><stop offset="1" stop-color="#5EEAD4"/>
      </linearGradient></defs>
      <circle class="ring-track" cx="42" cy="42" r="${r}" fill="none" stroke-width="7"/>
      <circle class="ring-fill" cx="42" cy="42" r="${r}" fill="none" stroke-width="7"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
    </svg>`;
  }

  function renderHome() {
    const done = daysDone();
    const nd = nextDay();
    const d = INDEX.days[nd - 1];
    const acc = accuracyInline();
    const best = bestScorePct();
    const ndState = S.days[String(nd)];
    const started = ndState && (ndState.done || Object.keys(ndState.answers || {}).length);

    const units = INDEX.units.map((u) => {
      const ds = INDEX.days.filter((x) => x.n >= u.fromDay && x.n <= u.toDay);
      const uDone = ds.filter((x) => S.days[String(x.n)] && S.days[String(x.n)].done).length;
      return `<div class="unit-block">
        <div class="unit-head"><b>${esc(u.label)}</b><span>${uDone}/${u.days} पूर्ण</span></div>
        <p class="unit-title">${esc(u.title)}</p>
        <div class="card day-list">${ds.map(dayRow).join('')}</div>
      </div>`;
    }).join('');

    view(`
      <section class="hero">
        <div class="hero-top">
          <span class="hero-badge">RRB CEN 09/2026</span>
          <span class="hero-target">लक्ष्य ${esc(INDEX.meta.target)}</span>
        </div>
        <h1>नमस्ते, अरुण जी 🙏</h1>
        <p class="hero-sub">लैब असिस्टेंट ग्रेड-III (C&amp;M) • ${esc(INDEX.meta.zone)}</p>
        <div class="hero-body">
          <div class="ring">${ringSVG(done, 45)}<div class="ring-label"><div><b>${done}</b><span>/ 45 दिन</span></div></div></div>
          <div class="hero-cta">
            <div class="next-label">${done >= 45 ? 'कोर्स पूरा — रिवीज़न' : (started ? 'अधूरा दिन' : 'आज शुरू करें')}</div>
            <div class="next-title">Day ${nd}: ${esc(short(d ? d.title : '', 74))}</div>
            <a class="btn btn-gold" href="#/day/${nd}">${started ? 'पढ़ना जारी रखें' : 'पढ़ना शुरू करें'} →</a>
          </div>
        </div>
      </section>

      <div class="stats">
        <div class="stat"><b>${done}<span class="muted" style="font-size:12px">/45</span></b><span>पूर्ण दिन</span><em>45-दिवसीय योजना</em></div>
        <div class="stat"><b>${S.stats.inlineTotal}</b><span>MCQ अभ्यास</span><em>पढ़ाई के दौरान</em></div>
        <div class="stat"><b>${acc}%</b><span>इनलाइन सटीकता</span><em>${S.stats.inlineCorrect} सही</em></div>
        <div class="stat"><b>${best == null ? '—' : best + '%'}</b><span>सर्वश्रेष्ठ टेस्ट</span><em>${S.attempts.length} प्रयास</em></div>
      </div>

      <div class="quick-grid">
        <button class="quick-card" data-act="go-test">
          <span class="quick-ico teal"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 2.8h6V6H9zM8 11h8M8 15h5"/></svg></span>
          <span class="grow"><b>टेस्ट मोड</b><small>टाइमर + 1/3 नेगेटिव मार्किंग</small></span>
          <span class="arrow">›</span>
        </button>
        <button class="quick-card" data-act="go-dict">
          <span class="quick-ico amber"><svg viewBox="0 0 24 24"><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5zM4 19.5A2.5 2.5 0 0 1 6.5 17H20"/></svg></span>
          <span class="grow"><b>तकनीकी शब्दकोश</b><small>${GLOSS.length} शब्द — ऑफ़लाइन</small></span>
          <span class="arrow">›</span>
        </button>
        <button class="quick-card" data-act="go-progress">
          <span class="quick-ico navy"><svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg></span>
          <span class="grow"><b>मेरी प्रगति</b><small>दिन, सटीकता व टेस्ट इतिहास</small></span>
          <span class="arrow">›</span>
        </button>
        <button class="quick-card" data-act="start-full">
          <span class="quick-ico green"><svg viewBox="0 0 24 24"><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="5"/></svg></span>
          <span class="grow"><b>पूर्ण मॉक टेस्ट</b><small>100 प्रश्न • 90 मिनट</small></span>
          <span class="arrow">›</span>
        </button>
      </div>

      <div id="installSlotHome"></div>

      <div class="sec-head"><h2>45-दिवसीय योजना</h2><span class="tiny muted">${INDEX.meta.mcqs} कुल प्रश्न</span></div>
      ${units}

      <div class="card pad" style="margin-top:20px;text-align:center">
        <p class="small muted" style="margin:0 0 8px">
          मूल प्रिंट PDF सुरक्षित है • यह ऐप उसी पुस्तक का ऑफ़लाइन संस्करण है।
        </p>
        <a class="btn btn-ghost btn-sm" href="#/settings">सेटिंग व ऐप इंस्टॉल करें</a>
        <p class="tiny muted" style="margin:10px 0 0">संस्करण ${esc(INDEX.meta.version)} • निर्मित ${esc(INDEX.meta.built)}</p>
      </div>
    `);

    const slot = $('#installSlotHome');
    if (slot) slot.innerHTML = installBannerHTML();
    prefetchDay(nd);
  }

  function dayRow(d) {
    const st = S.days[String(d.n)] || {};
    const isCurrent = d.n === nextDay();
    const ans = Object.keys(st.answers || {}).length;
    return `<a class="day-row ${st.done ? 'done' : ''} ${isCurrent ? 'current' : ''}" href="#/day/${d.n}">
      <span class="day-num"><small>DAY</small><b>${d.n}</b></span>
      <span class="day-info">
        <b>${esc(d.title)}</b>
        <small>${isCurrent ? '<b style="color:#0F766E">यहाँ से शुरू करें</b>' : esc(d.unitLabel)}
          <span class="dot">•</span>${d.mcqs} प्रश्न
          ${ans ? `<span class="dot">•</span>${ans} हल किए` : ''}
          ${st.done ? '<span class="dot">•</span>✓ पूर्ण' : ''}</small>
      </span>
      <span class="day-arrow">›</span>
    </a>`;
  }

  /* ---------------------------------------------------------------------
     Reader
     --------------------------------------------------------------------- */
  async function renderDay(n, seq) {
    currentDay = n;
    const st = dayState(n);
    st.lastOpened = Date.now();
    if (!st.done) S.lastDay = n;
    save();
    view(`<div class="boot"><div class="boot-logo">${n}</div><p>Day ${n} खुल रहा है…</p></div>`);

    let d;
    try {
      d = await loadDay(n);
    } catch (e) {
      if (seq === routeSeq) {
        view(`<div class="card pad center"><h2>डेटा नहीं मिला</h2>
          <p class="muted">${esc(e.message)}</p>
          <button class="btn btn-primary" data-act="retry-day" data-n="${n}">फिर कोशिश करें</button></div>`);
      }
      return;
    }
    if (seq !== routeSeq) return;

    document.title = `Day ${n} — ${d.title}`;
    const est = clamp(Math.round(d.chars / 900), 8, 95);
    const ansCount = Object.keys(st.answers || {}).length;

    view(`<div class="view-narrow">
      <div class="card reader-head">
        <div class="rh-top">
          <span class="rh-tag">${esc(d.tag)}</span>
          <span class="chip navy">${esc(d.unitLabel)}</span>
        </div>
        <h1>${esc(d.title)}</h1>
        ${d.subtitle ? `<p class="lead">${esc(d.subtitle)}</p>` : ''}
        <div class="reader-meta">
          <span class="chip">${d.mcqs.length} अभ्यास प्रश्न</span>
          ${d.figures ? `<span class="chip">${d.figures} चित्र</span>` : ''}
          <span class="chip">~${est} मिनट</span>
          ${ansCount ? `<span class="chip teal">${ansCount} हल किए</span>` : ''}
        </div>
        <div class="reader-tools">
          <span class="tiny muted" style="font-weight:700">पढ़ने का आकार</span>
          <span class="font-tools">
            <button data-act="font-step" data-dir="-1" aria-label="छोटा करें">अ−</button>
            <span class="level">${FONTS[S.settings.font].label}</span>
            <button data-act="font-step" data-dir="1" aria-label="बड़ा करें">अ+</button>
          </span>
          <span class="tiny muted">कठिन शब्द दबाकर रखें → अर्थ</span>
        </div>
      </div>

      ${d.topics.length ? `<nav class="toc" aria-label="इस दिन के विषय">${d.topics.map((t) =>
        `<button data-act="scroll-sec" data-sec="${esc(t.id)}">${esc(short(t.text, 42))}</button>`).join('')}</nav>` : ''}

      <article class="book" id="book">${d.html}</article>

      <div class="day-end" id="dayEnd">${dayEndHTML(n, d)}</div>
    </div>`);

    initReader(d, n);
    prefetchDay(n + 1);
  }

  function dayEndHTML(n, d) {
    const st = S.days[String(n)] || {};
    const prev = n > 1 ? INDEX.days[n - 2] : null;
    const next = n < 45 ? INDEX.days[n] : null;
    return `<div class="card done-card">
      ${st.done
        ? `<div class="done-check">✓</div><h3>यह दिन पूरा हुआ</h3><p>शाबाश! अगले दिन बढ़ें या यहीं से टेस्ट देकर पक्का करें।</p>`
        : `<h3>आज का पढ़ना पूरा हुआ?</h3><p>पढ़ाई पूरी होने पर दिन को चिह्नित करें — प्रगति में जुड़ जाएगा।</p>`}
      <button class="btn ${st.done ? 'btn-ghost' : 'btn-primary'} btn-block" data-act="toggle-done" data-n="${n}">
        ${st.done ? 'पूर्ण चिह्न हटाएँ' : 'यह दिन पूर्ण चिह्नित करें'}
      </button>
      <button class="btn btn-gold btn-block" style="margin-top:9px" data-act="start-test" data-kind="day" data-n="${n}">
        इस दिन का टेस्ट दें (${d.mcqs.length} प्रश्न)
      </button>
    </div>
    <div class="day-nav">
      ${prev ? `<a href="#/day/${prev.n}"><small>← पिछला दिन</small><b>Day ${prev.n}: ${esc(short(prev.title, 46))}</b></a>` : '<span class="empty"></span>'}
      ${next ? `<a class="next" href="#/day/${next.n}"><small>अगला दिन →</small><b>Day ${next.n}: ${esc(short(next.title, 46))}</b></a>` : '<span class="empty"></span>'}
    </div>`;
  }

  function initReader(d, n) {
    // responsive tables
    $$('#book table').forEach((t) => {
      if (t.parentElement && t.parentElement.classList.contains('table-scroll')) return;
      const wrap = document.createElement('div');
      wrap.className = 'table-scroll';
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    });

    // figure zoom affordance
    $$('#book .figure-card').forEach((fc) => {
      const svg = fc.querySelector('svg');
      if (!svg || fc.querySelector('.svg-zoom-ico')) return;
      const holder = document.createElement('div');
      holder.className = 'figure-wrap';
      svg.parentNode.insertBefore(holder, svg);
      holder.appendChild(svg);
      const ico = document.createElement('span');
      ico.className = 'svg-zoom-ico';
      ico.textContent = '⤢';
      holder.appendChild(ico);
    });

    // restore saved inline answers
    const st = dayState(n);
    $$('#book .mcq-card').forEach((card) => {
      const q = card.dataset.q;
      if (q && st.answers[q]) applyInlineAnswer(card, st.answers[q], false);
    });

    applyFontSetting();

    // restore scroll position
    requestAnimationFrame(() => {
      const y = Number(st.scroll) || 0;
      if (y > 40) window.scrollTo(0, y);
    });

    // save scroll position (debounced state write)
    if (window._rrbScrollHandler) window.removeEventListener('scroll', window._rrbScrollHandler);
    let lastSave = 0;
    window._rrbScrollHandler = () => {
      if (currentView !== 'day' || currentDay !== n) return;
      const ds = dayState(n);
      ds.scroll = window.scrollY;
      const now = Date.now();
      if (now - lastSave > 1200) { lastSave = now; save(); }
    };
    window.addEventListener('scroll', window._rrbScrollHandler, { passive: true });
  }

  function applyFontSetting() {
    const f = FONTS[S.settings.font] || FONTS[1];
    document.documentElement.style.setProperty('--reader-fs', f.px + 'px');
  }

  function applyInlineAnswer(card, chosen, record) {
    const correct = card.dataset.ans;
    card.dataset.done = '1';
    $$('.opt', card).forEach((o) => {
      const l = o.dataset.l;
      o.disabled = true;
      o.classList.toggle('correct', l === correct);
      o.classList.toggle('wrong', l === chosen && chosen !== correct);
      o.classList.toggle('dim', l !== correct && l !== chosen);
    });
    const sol = $('.mcq-sol', card);
    if (sol) {
      sol.hidden = false;
      const head = $('.sol-head', sol);
      if (head && !$('.verdict', head)) {
        const v = document.createElement('span');
        v.className = 'verdict ' + (chosen === correct ? 'ok' : 'no');
        v.textContent = chosen === correct ? 'सही!' : 'गलत — नीचे देखें';
        head.appendChild(v);
      }
    }
    if (record) recordInline(card, chosen);
  }

  function recordInline(card, chosen) {
    const day = currentDay;
    const q = card.dataset.q;
    const correct = card.dataset.ans;
    const ds = dayState(day);
    if (!(q in ds.results)) {
      S.stats.inlineTotal += 1;
      if (chosen === correct) S.stats.inlineCorrect += 1;
      ds.results[q] = chosen === correct;
    }
    ds.answers[q] = chosen;
    ds.updated = Date.now();
    save();
  }

  function handleInlineOpt(btn) {
    const card = btn.closest('.mcq-card');
    if (!card || card.dataset.done) return;
    const chosen = btn.dataset.l;
    applyInlineAnswer(card, chosen, true);
  }

  function resetMcq(card) {
    if (!card) return;
    const day = currentDay;
    const q = card.dataset.q;
    card.dataset.done = '';
    $$('.opt', card).forEach((o) => {
      o.disabled = false;
      o.classList.remove('correct', 'wrong', 'dim');
    });
    const sol = $('.mcq-sol', card);
    if (sol) {
      sol.hidden = true;
      const v = $('.verdict', sol);
      if (v) v.remove();
    }
    const ds = dayState(day);
    if (q in ds.answers) delete ds.answers[q];
    if (q in ds.results) {
      S.stats.inlineTotal = Math.max(0, S.stats.inlineTotal - 1);
      if (ds.results[q]) S.stats.inlineCorrect = Math.max(0, S.stats.inlineCorrect - 1);
      delete ds.results[q];
    }
    save();
    card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function toggleDone(n) {
    const st = dayState(n);
    st.done = !st.done;
    st.updated = Date.now();
    if (st.done) st.doneAt = Date.now();
    save(true);
    toast(st.done ? `Day ${n} पूर्ण चिह्नित ✓` : `Day ${n} का चिह्न हटाया`);
    if (currentView === 'day' && currentDay === n) {
      const end = $('#dayEnd');
      if (end) end.innerHTML = dayEndHTML(n, DAYS.get(n));
      const bar = $('#appbar .icon-btn[data-act="toggle-done"]');
      if (bar) bar.style.color = st.done ? '#0D9488' : '';
      if (st.done) {
        // scroll to the completion card so the state change is visible
        const c = $('#dayEnd');
        if (c) setTimeout(() => c.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      }
    }
  }

  /* ---------------------------------------------------------------------
     Dictionary / word lookup
     --------------------------------------------------------------------- */
  function normalizeWord(w) {
    return String(w || '')
      .toLowerCase()
      .replace(/^[\s.,;:!?()[\]"'“”‘’\-–—/\\|]+|[\s.,;:!?()[\]"'“”‘’\-–—/\\|]+$/g, '');
  }

  function findEntry(word) {
    const w = normalizeWord(word);
    if (!w) return null;
    if (GLOSS_MAP.has(w)) return GLOSS_MAP.get(w);
    const suffixes = ['ाओं', 'ियों', 'ाएँ', 'ों', 'ें', 'े', 'ी', 'ा', 'ो', 'ु', 'ू'];
    for (const suf of suffixes) {
      if (w.length > suf.length + 2 && w.endsWith(suf)) {
        const base = w.slice(0, -suf.length);
        if (GLOSS_MAP.has(base)) return GLOSS_MAP.get(base);
      }
    }
    let best = null;
    for (const [k, i] of GLOSS_MAP) {
      if (k.length >= 4 && w.startsWith(k) && (!best || k.length > best.k.length)) best = { k, i };
    }
    return best ? best.i : null;
  }

  function wordAtPoint(x, y) {
    let node = null, offset = 0;
    try {
      if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(x, y);
        if (r) { node = r.startContainer; offset = r.startOffset; }
      } else if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        if (p) { node = p.offsetNode; offset = p.offset; }
      }
    } catch (e) { return ''; }
    if (!node || node.nodeType !== 3) return '';
    const text = node.textContent || '';
    const isW = (ch) => /[\p{L}\p{M}\u0900-\u097F]/u.test(ch);
    let s = offset, e = offset;
    while (s > 0 && isW(text[s - 1])) s--;
    while (e < text.length && isW(text[e])) e++;
    return text.slice(s, e);
  }

  function onlineURL(term, en) {
    const q = `${term}${en ? ' ' + en : ''} meaning in Hindi`;
    return 'https://www.google.com/search?q=' + encodeURIComponent(q);
  }

  function openDictEntry(i) {
    const g = GLOSS[i];
    if (!g) return;
    openModal(`
      <h2 id="modal-title" class="dp-term">${esc(g.term)}<span class="dp-en">${esc(g.en)}</span></h2>
      <span class="dp-hi">${esc(g.hi)}</span>
      <p class="dp-def">${esc(g.definition)}</p>
      <p class="dp-note">यह अर्थ ऐप में सुरक्षित है — बिना इंटरनेट भी उपलब्ध।</p>
      <div class="dp-actions">
        <a class="btn btn-ghost" href="${onlineURL(g.term, g.en)}" target="_blank" rel="noopener">ऑनलाइन और उदाहरण खोजें</a>
        <button class="btn btn-primary" data-act="close-modal">बंद करें</button>
      </div>
    `);
  }

  function openWordLookup(word) {
    word = (word || '').trim();
    if (!word) return;
    const idx = findEntry(word);
    if (idx != null) { openDictEntry(idx); return; }
    openModal(`
      <h2 id="modal-title" class="dp-term">${esc(word)}</h2>
      <p class="dp-def">इस शब्द का सरल अर्थ ऐप के ऑफ़लाइन शब्दकोश में नहीं मिला।</p>
      <p class="dp-note">आप शब्दकोश में खोज सकते हैं या ऑनलाइन अर्थ देख सकते हैं।</p>
      <div class="dp-actions">
        <a class="btn btn-ghost" href="${onlineURL(word, '')}" target="_blank" rel="noopener">ऑनलाइन अर्थ खोजें</a>
        <button class="btn btn-primary" data-act="search-dict" data-w="${esc(word)}">शब्दकोश में खोजें</button>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" data-act="close-modal">बंद करें</button></div>
    `);
  }

  /* ---------------------------------------------------------------------
     Test mode
     --------------------------------------------------------------------- */
  let TEST = null;
  let QMAP = new Map();
  let timerInt = null;

  function serializeTest() {
    if (!TEST) return null;
    return {
      kind: TEST.kind, title: TEST.title, day: TEST.day || null,
      items: TEST.items, answers: TEST.answers, flags: TEST.flags,
      idx: TEST.idx, endAt: TEST.endAt, duration: TEST.duration,
      startedAt: TEST.startedAt,
    };
  }

  function restoreTest() {
    const a = S.activeTest;
    if (!a || !Array.isArray(a.items) || !a.items.length) return null;
    TEST = Object.assign({}, a);
    TEST.answers = a.answers || {};
    TEST.flags = a.flags || {};
    TEST.idx = clamp(Number(a.idx) || 0, 0, a.items.length - 1);
    return TEST;
  }

  async function ensureQMap() {
    if (!TEST) return;
    QMAP = new Map();
    if (QBANK) {
      for (const it of TEST.items) {
        const q = QBANK_MAP.get(`${it.d}:${it.n}`);
        if (q) QMAP.set(`${it.d}:${it.n}`, q);
      }
      return;
    }
    const days = [...new Set(TEST.items.map((it) => it.d))];
    await Promise.all(days.map(loadDay));
    for (const it of TEST.items) {
      const d = DAYS.get(it.d);
      const q = d && d.mcqs.find((m) => m.n === it.n);
      if (q) QMAP.set(`${it.d}:${it.n}`, q);
    }
  }

  async function startTest(kind, day) {
    let items = [], duration = 20, title = '';
    try {
      if (kind === 'day') {
        day = Number(day) || nextDay();
        const d = await loadDay(day);
        items = d.mcqs.map((m) => ({ d: day, n: m.n }));
        duration = Math.max(10, Math.round(items.length * 1.1));
        title = `Day ${day} टेस्ट`;
      } else if (kind === 'quick') {
        const bank = await loadQBank();
        const all = bank.slice();
        for (let i = all.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [all[i], all[j]] = [all[j], all[i]];
        }
        items = all.slice(0, 20).map((m) => ({ d: m.d, n: m.n }));
        duration = 20;
        title = 'क्विक 20-प्रश्न टेस्ट';
      } else {
        const d = await loadDay(45);
        items = d.mcqs.map((m) => ({ d: 45, n: m.n }));
        duration = 90;
        title = 'पूर्ण मॉक टेस्ट (100 प्रश्न)';
      }
    } catch (e) {
      toast('टेस्ट का डेटा नहीं मिला — इंटरनेट जाँचें');
      return;
    }
    const now = Date.now();
    TEST = {
      kind, title, day: kind === 'day' ? day : null, items,
      answers: {}, flags: {}, idx: 0,
      startedAt: now, endAt: now + duration * 60000, duration,
    };
    S.activeTest = serializeTest();
    save(true);
    go('/test/run');
  }

  function renderTestSetup() {
    const active = S.activeTest;
    const last = S.attempts.slice(0, 3);
    const nd = nextDay();
    const dayOpts = INDEX.days.map((d) =>
      `<option value="${d.n}" ${d.n === nd ? 'selected' : ''}>Day ${d.n} — ${esc(short(d.title, 58))}</option>`).join('');

    view(`<div class="view-narrow">
      <div class="card test-hero">
        <span class="hero-badge" style="display:inline-block">टेस्ट मोड</span>
        <h1>असली परीक्षा जैसा अभ्यास</h1>
        <p>हर गलत उत्तर पर 1/3 अंक कटेंगे — बिना पक्के, तुक्का न लगाएँ।</p>
      </div>

      ${active ? `<div class="card pad resume-banner" style="margin-top:12px">
        <b style="color:#78350F">अधूरा टेस्ट मिला</b>
        <p class="small" style="margin:4px 0 10px;color:#92400E">${esc(active.title)} • ${Object.keys(active.answers || {}).length}/${active.items.length} उत्तरित</p>
        <div class="row">
          <button class="btn btn-gold btn-sm" data-act="resume-test">जारी रखें</button>
          <button class="btn btn-ghost btn-sm" data-act="discard-test">छोड़ दें</button>
        </div>
      </div>` : ''}

      <div class="test-options">
        <div class="test-opt" style="cursor:default;display:block">
          <div class="row" style="align-items:flex-start">
            <span class="quick-ico amber"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM8 2v4M16 2v4M4 10h16"/></svg></span>
            <span class="grow"><b>दिन का टेस्ट</b><small>उस दिन के सभी अभ्यास प्रश्न • लगभग 1 मिनट/प्रश्न</small></span>
          </div>
          <select class="day-select" id="testDay">${dayOpts}</select>
          <button class="btn btn-primary btn-block" style="margin-top:10px" data-act="start-day">दिन का टेस्ट शुरू करें</button>
        </div>

        <button class="test-opt" data-act="start-quick">
          <span class="quick-ico teal"><svg viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg></span>
          <span class="grow"><b>क्विक 20-प्रश्न टेस्ट</b><small>पूरी पुस्तक से रैंडम • 20 मिनट</small></span>
          <span class="run">शुरू करें →</span>
        </button>

        <button class="test-opt" data-act="start-full">
          <span class="quick-ico green"><svg viewBox="0 0 24 24"><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="5"/></svg></span>
          <span class="grow"><b>पूर्ण मॉक टेस्ट</b><small>Day 45 • 100 प्रश्न • 90 मिनट</small></span>
          <span class="run">शुरू करें →</span>
        </button>
      </div>

      ${last.length ? `<div class="sec-head"><h2>हाल के परिणाम</h2><a href="#/progress">सभी देखें</a></div>
        <div class="card">${last.map(attemptRow).join('')}</div>` : ''}

      <div class="card pad" style="margin-top:16px">
        <b style="color:#0F2942">स्कोर नियम</b>
        <p class="small muted" style="margin:5px 0 0">
          सही उत्तर = +1 • गलत उत्तर = −1/3 • छोड़ा गया = 0<br>
          सुरक्षित रणनीति: केवल पक्के उत्तर दें, 50-50 में सोच-समझकर जोखिम लें।
        </p>
      </div>
    </div>`);
    prefetchQBank();
  }

  async function renderTestRun(seq) {
    if (!TEST) {
      if (!restoreTest()) { go('/test'); return; }
    }
    view(`<div class="boot"><div class="boot-logo">⏱</div><p>टेस्ट तैयार हो रहा है…</p></div>`);
    try { await ensureQMap(); }
    catch (e) { if (seq === routeSeq) { view(`<div class="card pad center"><h2>टेस्ट लोड नहीं हुआ</h2><p class="muted">${esc(e.message)}</p><button class="btn btn-primary" data-act="go-test">वापस</button></div>`); } return; }
    if (seq !== routeSeq) return;
    if (!TEST.items.length) { go('/test'); return; }
    if (Date.now() >= TEST.endAt) { await finishTest(true); return; }
    renderQuiz();
  }

  function renderQuiz() {
    if (!TEST) return;
    const total = TEST.items.length;
    const idx = TEST.idx;
    const it = TEST.items[idx];
    const q = QMAP.get(`${it.d}:${it.n}`);
    if (!q) { toast('प्रश्न नहीं मिला'); return; }
    const chosen = TEST.answers[idx];
    const flagged = !!TEST.flags[idx];
    const answered = Object.keys(TEST.answers).length;

    view(`<div class="quiz-wrap">
      <div class="quiz-status">
        <span class="timer" id="timer">⏱ ${fmtClock((TEST.endAt - Date.now()) / 1000)}</span>
        <span class="grow">प्रश्न ${idx + 1} / ${total} • उत्तरित ${answered}</span>
        <button class="btn btn-sm btn-ghost" data-act="test-submit">जमा करें</button>
      </div>

      <div class="card quiz-card">
        <div class="q-meta">
          <span class="qn">प्रश्न ${idx + 1}</span>
          <span class="chip teal">Day ${it.d}</span>
          ${q.tag ? `<span class="chip">${esc(q.tag)}</span>` : ''}
          ${flagged ? '<span class="chip amber">★ रिव्यू</span>' : ''}
        </div>
        <div class="q-text">${q.q}</div>
        <div class="q-opts">
          ${q.opts.map((o, i) => `<button class="q-opt ${chosen === LET[i] ? 'sel' : ''}" data-act="test-opt" data-l="${LET[i]}">
            <span class="ol">${LET[i]}</span><span>${o}</span></button>`).join('')}
        </div>
      </div>

      <div class="quiz-actions">
        <button class="btn btn-ghost" data-act="test-prev" ${idx === 0 ? 'disabled' : ''}>← पिछला</button>
        <button class="btn btn-gold" data-act="test-flag">${flagged ? '★ चिह्न हटाएँ' : '☆ रिव्यू के लिए'}</button>
        <button class="btn btn-primary" data-act="test-next">${idx === total - 1 ? 'जमा करें' : 'अगला →'}</button>
      </div>

      <div class="palette-head"><b>प्रश्न सूची</b><span>${answered}/${total} उत्तरित</span></div>
      <div class="palette" id="palette">${paletteHTML()}</div>
      <div class="legend"><span><i class="a"></i>उत्तरित</span><span><i class="r"></i>रिव्यू</span><span><i class="s"></i>बाकी</span></div>
    </div>`);
    startTimer();
  }

  function paletteHTML() {
    return TEST.items.map((_, i) => {
      const cls = [];
      if (TEST.answers[i] != null) cls.push('answered');
      if (TEST.flags[i]) cls.push('review');
      if (i === TEST.idx) cls.push('current');
      return `<button class="${cls.join(' ')}" data-act="test-goto" data-i="${i}" aria-label="प्रश्न ${i + 1}">${i + 1}</button>`;
    }).join('');
  }

  function updatePalette() {
    const p = $('#palette');
    if (p) p.innerHTML = paletteHTML();
    const st = $('.quiz-status .grow');
    if (st) st.textContent = `प्रश्न ${TEST.idx + 1} / ${TEST.items.length} • उत्तरित ${Object.keys(TEST.answers).length}`;
  }

  function startTimer() {
    clearInterval(timerInt);
    const tick = () => {
      const el = $('#timer');
      if (!el || !TEST) { clearInterval(timerInt); return; }
      const rem = (TEST.endAt - Date.now()) / 1000;
      el.textContent = '⏱ ' + fmtClock(rem);
      el.classList.toggle('warn', rem <= 300 && rem > 60);
      el.classList.toggle('danger', rem <= 60);
      if (rem <= 0) { clearInterval(timerInt); finishTest(true); }
    };
    tick();
    timerInt = setInterval(tick, 1000);
  }

  function testNext() {
    if (!TEST) return;
    if (TEST.idx >= TEST.items.length - 1) { confirmSubmit(); return; }
    TEST.idx++;
    S.activeTest = serializeTest(); save();
    renderQuiz();
    window.scrollTo(0, 0);
  }

  function testPrev() {
    if (!TEST || TEST.idx <= 0) return;
    TEST.idx--;
    S.activeTest = serializeTest(); save();
    renderQuiz();
    window.scrollTo(0, 0);
  }

  function testSelect(letter) {
    if (!TEST) return;
    TEST.answers[TEST.idx] = letter;
    S.activeTest = serializeTest(); save();
    $$('.q-opt').forEach((b) => b.classList.toggle('sel', b.dataset.l === letter));
    updatePalette();
  }

  function confirmSubmit() {
    if (!TEST) return;
    const ans = Object.keys(TEST.answers).length;
    const total = TEST.items.length;
    openModal(`<h2 id="modal-title">टेस्ट जमा करें?</h2>
      <p class="muted">उत्तरित: <b>${ans}</b> • छोड़े गए: <b>${total - ans}</b> • कुल: ${total}</p>
      <p class="small muted">जमा करने के बाद उत्तर बदले नहीं जा सकेंगे।</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-act="close-modal">वापस जाएँ</button>
        <button class="btn btn-primary" data-act="test-submit-confirm">हाँ, जमा करें</button>
      </div>`);
  }

  async function finishTest(auto = false) {
    if (!TEST) return;
    clearInterval(timerInt);
    timerInt = null;
    const items = TEST.items;
    let correct = 0, wrong = 0, skipped = 0;
    const detail = items.map((it, i) => {
      const q = QMAP.get(`${it.d}:${it.n}`);
      const chosen = TEST.answers[i] || null;
      const answer = q ? q.ans : null;
      let res = 'skip';
      if (chosen) {
        if (chosen === answer) { correct++; res = 'ok'; }
        else { wrong++; res = 'no'; }
      } else { skipped++; }
      return { d: it.d, n: it.n, c: chosen, a: answer, r: res };
    });
    const score = Math.round((correct - wrong / 3) * 100) / 100;
    const attempt = {
      id: Date.now(),
      kind: TEST.kind,
      title: TEST.title,
      day: TEST.day || null,
      total: items.length,
      max: items.length,
      correct, wrong, skipped, score,
      accuracy: pct(correct, correct + wrong),
      timeSec: Math.max(1, Math.round((Date.now() - TEST.startedAt) / 1000)),
      date: Date.now(),
      items: detail,
    };
    S.attempts.unshift(attempt);
    S.attempts = S.attempts.slice(0, 45);
    S.activeTest = null;
    TEST = null;
    QMAP = new Map();
    save(true);
    document.body.classList.remove('focus');
    if (auto) toast('समय समाप्त — टेस्ट स्वतः जमा हुआ');
    go('/result/' + attempt.id);
  }

  function attemptRow(a) {
    const pc = pct(Math.max(0, a.score), a.max);
    const cls = pc >= 75 ? 'good' : pc >= 50 ? 'mid' : 'bad';
    return `<button class="attempt" data-act="open-result" data-id="${a.id}">
      <span class="attempt-score ${cls}">${fmtScore(a.score)}</span>
      <span><b>${esc(a.title)}</b><small>${esc(fmtDate(a.date))} • ${a.correct} सही • ${a.wrong} गलत • ${a.skipped} छोड़े</small></span>
      <span class="go">›</span>
    </button>`;
  }

  function renderResult(id) {
    const a = S.attempts.find((x) => String(x.id) === String(id));
    if (!a) {
      view(`<div class="card pad center"><h2>परिणाम नहीं मिला</h2><p class="muted">यह टेस्ट इतिहास में नहीं है।</p>
        <a class="btn btn-primary" href="#/test">टेस्ट मोड खोलें</a></div>`);
      return;
    }
    const pc = clamp(pct(a.score, a.max), 0, 100);
    const r = 64, c = 2 * Math.PI * r;
    const off = c * (1 - pc / 100);
    const color = pc >= 85 ? '#34D399' : pc >= 70 ? '#FBBF24' : pc >= 50 ? '#FB923C' : '#F87171';
    const band = pc >= 85
      ? 'शानदार! RRB Kolkata की मेरिट के लिए मजबूत स्थिति।'
      : pc >= 70
        ? 'अच्छी तैयारी — गलत प्रश्नों की समीक्षा करके 85+ तक पहुँचें।'
        : pc >= 50
          ? 'ठीक आधार है। कमजोर इकाइयों का रिवीज़न करें।'
          : 'अभी और अभ्यास चाहिए — पहले दिनों की सामग्री दोहराएँ।';

    view(`<div class="view-narrow">
      <div class="card result-hero">
        <div class="score-ring">
          <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
            <circle class="track" cx="75" cy="75" r="${r}" fill="none" stroke-width="11"/>
            <circle class="fill" cx="75" cy="75" r="${r}" fill="none" stroke-width="11" stroke="${color}"
              stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
          </svg>
          <div class="val"><div><b>${fmtScore(a.score)}</b><span>/ ${a.max}</span></div></div>
        </div>
        <h1>${esc(a.title)}</h1>
        <p>${esc(fmtDate(a.date))} • ${fmtClock(a.timeSec)} में पूरा</p>
        <div class="result-grid">
          <div class="stat"><b>${a.correct}</b><span>सही</span></div>
          <div class="stat"><b>${a.wrong}</b><span>गलत</span></div>
          <div class="stat"><b>${a.skipped}</b><span>छोड़े</span></div>
          <div class="stat"><b>${a.accuracy}%</b><span>सटीकता</span></div>
        </div>
        <div class="result-note">
          <b>${pc}%</b> — ${band}<br>
          नेगेटिव मार्किंग से कटे: −${fmtScore(a.wrong / 3)} अंक (${a.wrong} × 1/3)
        </div>
        <div class="result-actions">
          <a class="btn btn-gold" href="#/review/${a.id}">सभी उत्तर व व्याख्या</a>
          <button class="btn btn-ghost" data-act="retest" data-id="${a.id}">इसी तरह फिर दें</button>
        </div>
      </div>
      <div class="card pad center" style="margin-top:12px">
        <a class="btn btn-ghost btn-sm" href="#/test">टेस्ट मोड</a>
        <a class="btn btn-ghost btn-sm" href="#/progress">प्रगति देखें</a>
        <a class="btn btn-ghost btn-sm" href="#/home">होम</a>
      </div>
    </div>`);
  }

  let reviewFilter = 'all';
  let reviewData = null;

  async function renderReview(id, seq) {
    const a = S.attempts.find((x) => String(x.id) === String(id));
    if (!a) { go('/test'); return; }
    view(`<div class="boot"><div class="boot-logo">✓</div><p>उत्तर तैयार हो रहे हैं…</p></div>`);
    const days = [...new Set(a.items.map((i) => i.d))];
    try {
      if (!QBANK) {
        if (days.length > 4) await loadQBank();
        else await Promise.all(days.map(loadDay));
      }
    }
    catch (e) { toast('डेटा लोड नहीं हुआ'); return; }
    if (seq !== routeSeq) return;
    reviewData = { attempt: a };
    reviewFilter = 'all';
    drawReview();
  }

  function drawReview() {
    if (!reviewData) return;
    const a = reviewData.attempt;
    const items = a.items;
    const counts = {
      all: items.length,
      no: items.filter((i) => i.r === 'no').length,
      skip: items.filter((i) => i.r === 'skip').length,
      ok: items.filter((i) => i.r === 'ok').length,
    };
    const list = items.filter((i) => reviewFilter === 'all' || i.r === (reviewFilter === 'ok' ? 'ok' : reviewFilter));
    const html = list.map((it) => {
      const q = (DAYS.get(it.d) || { mcqs: [] }).mcqs.find((m) => m.n === it.n)
        || QBANK_MAP.get(`${it.d}:${it.n}`);
      if (!q) return '';
      const badge = it.r === 'ok' ? '<span class="review-badge ok">सही</span>'
        : it.r === 'no' ? '<span class="review-badge no">गलत</span>'
          : '<span class="review-badge skip">छोड़ा</span>';
      const opts = q.opts.map((o, i) => {
        const l = LET[i];
        let cls = '';
        if (l === q.ans) cls = 'correct';
        else if (l === it.c) cls = 'wrong';
        return `<div class="q-opt ${cls}"><span class="ol">${l}</span><span>${o}</span></div>`;
      }).join('');
      return `<div class="card review-item">
        <div class="q-meta"><span class="qn">Day ${it.d} • Q${it.n}</span>${badge}
          ${it.c ? `<span class="chip">आपका उत्तर: ${it.c}</span>` : ''}
          ${q.tag ? `<span class="chip">${esc(q.tag)}</span>` : ''}</div>
        <div class="q-text">${q.q}</div>
        <div class="q-opts">${opts}</div>
        <div class="mcq-sol review-sol">
          <div class="sol-head"><span class="sol-badge">सही उत्तर</span><b class="sol-letter">(${q.ans})</b></div>
          <p class="sol-text">${q.sol}</p>
          ${q.trap ? `<p class="sol-trap"><b>1/3 ट्रैप:</b> ${q.trap}</p>` : ''}
        </div>
      </div>`;
    }).join('');

    view(`<div class="view-narrow">
      <div class="card pad">
        <div class="row" style="justify-content:space-between">
          <b style="color:#0F2942">${esc(a.title)}</b>
          <span class="chip teal">${fmtScore(a.score)} / ${a.max}</span>
        </div>
        <div class="review-filter">
          ${[['all', `सभी (${counts.all})`], ['no', `गलत (${counts.no})`], ['skip', `छोड़े (${counts.skip})`], ['ok', `सही (${counts.ok})`]]
            .map(([k, label]) => `<button class="${reviewFilter === k ? 'active' : ''}" data-act="review-filter" data-f="${k}">${label}</button>`).join('')}
        </div>
        ${list.length ? '' : '<p class="muted center" style="padding:14px">इस श्रेणी में कोई प्रश्न नहीं।</p>'}
      </div>
      ${html}
      <div class="card pad center" style="margin-top:8px">
        <a class="btn btn-ghost btn-sm" href="#/result/${a.id}">← परिणाम</a>
        <a class="btn btn-ghost btn-sm" href="#/test">टेस्ट मोड</a>
      </div>
    </div>`);
  }

  /* ---------------------------------------------------------------------
     Progress
     --------------------------------------------------------------------- */
  function renderProgress() {
    const done = daysDone();
    const acc = accuracyInline();
    const units = INDEX.units.map((u) => {
      const ds = INDEX.days.filter((d) => d.n >= u.fromDay && d.n <= u.toDay);
      const dn = ds.filter((d) => S.days[String(d.n)] && S.days[String(d.n)].done).length;
      const p = pct(dn, ds.length);
      return `<div class="card unit-progress">
        <div class="up-head"><b>${esc(u.label)}</b><span>${dn}/${u.days} दिन • ${p}%</span></div>
        <div class="bar ${p < 100 ? 'amber' : ''}"><i style="width:${p}%"></i></div>
      </div>`;
    }).join('');

    view(`<div class="view-narrow">
      <div class="card pad">
        <h1 style="margin:0 0 2px;font-size:21px;color:#0F2942">मेरी प्रगति</h1>
        <p class="muted small" style="margin:0 0 12px">सब कुछ इस डिवाइस में सुरक्षित है — बिना इंटरनेट भी।</p>
        <div class="stats" style="margin-top:0">
          <div class="stat"><b>${done}/45</b><span>पूर्ण दिन</span></div>
          <div class="stat"><b>${S.stats.inlineTotal}</b><span>MCQ अभ्यास</span></div>
          <div class="stat"><b>${acc}%</b><span>सटीकता</span></div>
          <div class="stat"><b>${S.attempts.length}</b><span>टेस्ट</span></div>
        </div>
      </div>

      <div class="sec-head"><h2>इकाई-वार प्रगति</h2><span class="tiny muted">${done}/45</span></div>
      ${units}

      <div class="sec-head"><h2>टेस्ट इतिहास</h2><span class="tiny muted">${S.attempts.length} प्रयास</span></div>
      ${S.attempts.length
        ? `<div class="card">${S.attempts.map(attemptRow).join('')}</div>`
        : `<div class="card empty-state"><b>अभी कोई टेस्ट नहीं</b>टेस्ट मोड से शुरुआत करें — नतीजे यहाँ दिखेंगे।</div>`}

      <div class="card pad center" style="margin-top:14px">
        <button class="btn btn-ghost btn-sm" data-act="go-test">नया टेस्ट दें</button>
        <button class="btn btn-ghost btn-sm" data-act="go-dict">शब्दकोश</button>
      </div>
    </div>`);
  }

  /* ---------------------------------------------------------------------
     Dictionary view
     --------------------------------------------------------------------- */
  function renderDictionary() {
    view(`<div class="view-narrow">
      <div class="card pad">
        <h1 style="margin:0 0 2px;font-size:21px;color:#0F2942">तकनीकी शब्दकोश</h1>
        <p class="muted small" style="margin:0">${GLOSS.length} कठिन शब्दों के सरल हिंदी अर्थ + English term</p>
      </div>
      <div class="search-wrap">
        <div class="search-box">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5 21 21"/></svg>
          <input id="dictSearch" type="search" placeholder="शब्द खोजें (हिंदी या English)…" autocomplete="off">
        </div>
      </div>
      <div class="dict-count" id="dictCount"></div>
      <div class="dict-list" id="dictList"></div>
    </div>`);
    const input = $('#dictSearch');
    if (input) {
      if (pendingDictQuery) { input.value = pendingDictQuery; pendingDictQuery = ''; }
      input.addEventListener('input', drawDictList);
      drawDictList();
    }
  }

  function drawDictList() {
    const input = $('#dictSearch');
    const q = (input ? input.value : '').trim().toLowerCase();
    const list = $('#dictList');
    if (!list) return;
    const matches = GLOSS_ORDER.filter((i) => {
      const g = GLOSS[i];
      if (!q) return true;
      return (g.term + ' ' + g.hi + ' ' + g.en + ' ' + g.definition).toLowerCase().includes(q);
    });
    const cnt = $('#dictCount');
    if (cnt) cnt.textContent = q ? `${matches.length} परिणाम` : `कुल ${GLOSS.length} शब्द — अक्षर क्रम में`;
    if (!matches.length) {
      list.innerHTML = `<div class="card dict-empty">
        <b style="display:block;color:#0F2942;margin-bottom:4px">कोई शब्द नहीं मिला</b>
        <p class="small">अंग्रेज़ी शब्द या छोटा हिस्सा आज़माएँ।</p>
        <a class="btn btn-ghost btn-sm" href="https://www.google.com/search?q=${encodeURIComponent(q + ' meaning in Hindi')}" target="_blank" rel="noopener">ऑनलाइन खोजें</a>
      </div>`;
      return;
    }
    list.innerHTML = matches.map((i) => {
      const g = GLOSS[i];
      return `<button class="dict-item" data-act="open-dict" data-i="${i}">
        <b>${esc(g.term)}</b>
        <span class="en">${esc(g.en)} • ${esc(g.hi)}</span>
        <p>${esc(g.definition)}</p>
      </button>`;
    }).join('');
  }

  /* ---------------------------------------------------------------------
     Settings / PIN
     --------------------------------------------------------------------- */
  async function hashPin(pin) {
    const data = 'rrb45:' + pin;
    if (window.crypto && window.crypto.subtle && window.isSecureContext) {
      try {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { /* fall through */ }
    }
    let h = 5381;
    for (const ch of data) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0;
    return 'f' + h.toString(16);
  }

  function pinModal(mode) {
    const change = mode === 'change';
    openModal(`<h2 id="modal-title">${change ? 'PIN बदलें' : 'PIN सेट करें'}</h2>
      <p class="muted small">4 अंकों का PIN चुनें। यह केवल इस डिवाइस पर लगेगा।</p>
      ${change ? '<label class="tiny muted" style="font-weight:700">वर्तमान PIN</label><input class="pin-input" id="pinOld" type="password" inputmode="numeric" maxlength="4" autocomplete="off" style="margin:6px 0 12px">' : ''}
      <label class="tiny muted" style="font-weight:700">नया PIN</label>
      <input class="pin-input" id="pin1" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" style="margin:6px 0 12px">
      <label class="tiny muted" style="font-weight:700">नया PIN दोबारा</label>
      <input class="pin-input" id="pin2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" style="margin:6px 0 4px">
      <div class="form-err" id="pinErr"></div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-act="close-modal">रद्द करें</button>
        <button class="btn btn-primary" data-act="pin-save">${change ? 'बदलें' : 'PIN चालू करें'}</button>
      </div>`);
  }

  async function savePin(mode) {
    const err = $('#pinErr');
    const p1 = ($('#pin1') || {}).value || '';
    const p2 = ($('#pin2') || {}).value || '';
    const oldEl = $('#pinOld');
    const fail = (msg) => { if (err) err.textContent = msg; };

    if (mode === 'change' && oldEl) {
      const ok = (await hashPin(oldEl.value)) === S.settings.pinHash;
      if (!ok) return fail('वर्तमान PIN गलत है।');
    }
    if (!/^\d{4}$/.test(p1)) return fail('PIN ठीक 4 अंकों का होना चाहिए।');
    if (p1 !== p2) return fail('दोनों PIN मेल नहीं खा रहे।');
    S.settings.pinHash = await hashPin(p1);
    S.settings.pinOn = true;
    save(true);
    closeModal();
    toast('PIN चालू हो गया 🔒');
    if (currentView === 'settings') renderSettings();
  }

  function renderSettings() {
    const f = FONTS[S.settings.font];
    const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    const online = navigator.onLine;
    const updateReady = !!window._rrbPendingWorker;

    view(`<div class="view-narrow">
      <div class="card pad">
        <div class="row">
          <span class="brand-logo" style="flex-basis:46px;width:46px;height:46px;font-size:21px;border-radius:13px">45</span>
          <div class="grow">
            <b style="color:#0F2942;font-size:15px">${esc(INDEX.meta.candidate)}</b>
            <div class="tiny muted">${esc(INDEX.meta.zone)} • लक्ष्य ${esc(INDEX.meta.target)}</div>
          </div>
        </div>
        <p class="small muted" style="margin:10px 0 0">RRB CEN 09/2026 — लैब असिस्टेंट ग्रेड-III (Chemist &amp; Metallurgist) • 45 दिवसीय संस्करण</p>
      </div>

      <div class="setting-group">
        <h2>पढ़ाई</h2>
        <div class="setting-row">
          <div class="grow"><b>पढ़ने का अक्षर आकार</b><small>सभी दिनों के पाठ पर लागू</small></div>
          <div class="seg" id="fontSeg">
            ${FONTS.map((x, i) => `<button data-act="set-font" data-level="${i}" class="${i === S.settings.font ? 'active' : ''}">${x.label}</button>`).join('')}
          </div>
        </div>
        <div class="setting-row">
          <div class="grow"><b>अक्षर पूर्वावलोकन</b><small>“${esc(f.label)}” — यह पंक्ति इसी आकार में दिखेगी।</small></div>
          <span style="font-size:${f.px}px;color:#0F2942;font-weight:700">अ</span>
        </div>
      </div>

      <div class="setting-group">
        <h2>सुरक्षा</h2>
        <div class="setting-row">
          <div class="grow"><b>PIN लॉक</b><small>${S.settings.pinOn ? 'चालू — ऐप खोलने पर PIN माँगा जाएगा' : 'बंद — कोई PIN नहीं माँगा जाएगा'}</small></div>
          <label class="switch">
            <input type="checkbox" id="pinToggle" ${S.settings.pinOn ? 'checked' : ''} aria-label="PIN लॉक">
            <i></i>
          </label>
        </div>
        ${S.settings.pinOn ? `<div class="setting-row">
          <div class="grow"><b>PIN बदलें</b><small>वर्तमान PIN डालकर नया PIN सेट करें</small></div>
          <button class="btn btn-ghost btn-sm" data-act="pin-change">बदलें</button>
        </div>` : ''}
      </div>

      <div class="setting-group">
        <h2>ऐप</h2>
        <div class="setting-row">
          <div class="grow"><b>होम स्क्रीन पर इंस्टॉल करें</b><small>${installed ? 'ऐप इंस्टॉल है — स्टैंडअलोन मोड' : 'फ़ोन/कंप्यूटर पर ऐप की तरह खोलें'}</small></div>
          ${installed ? '<span class="chip teal">इंस्टॉल ✓</span>' : `<button class="btn btn-primary btn-sm" data-act="install">इंस्टॉल</button>`}
        </div>
        <div class="setting-row">
          <div class="grow"><b>इंटरनेट स्थिति</b><small>${online ? 'ऑनलाइन — पूरा ऐप उपलब्ध' : 'ऑफ़लाइन — सहेजा हुआ ऐप चल रहा है'}</small></div>
          <span class="chip ${online ? 'teal' : 'amber'}">${online ? 'ऑनलाइन' : 'ऑफ़लाइन'}</span>
        </div>
        <div class="setting-row">
          <div class="grow"><b>ऐप अपडेट</b><small>${updateReady ? 'नया संस्करण तैयार है' : 'आप नवीनतम संस्करण पर हैं'}</small></div>
          ${updateReady ? '<button class="btn btn-gold btn-sm" data-act="apply-update">अपडेट करें</button>' : '<span class="value">v' + esc(INDEX.meta.version) + '</span>'}
        </div>
        <div class="setting-row">
          <div class="grow"><b>स्टोरेज</b><small id="storageVal">गणना हो रही है…</small></div>
          <span class="chip">${SINGLE ? 'एकल फ़ाइल' : 'ऐप + डेटा'}</span>
        </div>
      </div>

      <div class="setting-group">
        <h2>डेटा</h2>
        <div class="setting-row">
          <div class="grow"><b>प्रगति रीसेट करें</b><small>सभी उत्तर, दिन व टेस्ट इतिहास मिट जाएँगे</small></div>
          <button class="btn btn-danger btn-sm" data-act="reset-progress">रीसेट</button>
        </div>
      </div>

      <div class="card pad" style="margin-top:16px">
        <b style="color:#0F2942;font-size:13px">ऐप के बारे में</b>
        <p class="small muted" style="margin:6px 0 0;line-height:1.7">
          यह ऐप आपकी 45-दिवसीय RRB पुस्तक की सामग्री से बनाया गया है। सभी पाठ, 661 प्रश्न,
          चित्र व व्याख्या ऑफ़लाइन उपलब्ध हैं। मूल प्रिंट PDF अलग फ़ोल्डर में सुरक्षित है।
        </p>
        <p class="tiny muted" style="margin:8px 0 0">संस्करण ${esc(INDEX.meta.version)} • ${esc(INDEX.meta.built)} • ${INDEX.meta.mcqs} प्रश्न</p>
      </div>
    </div>`);

    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then((est) => {
        const el = $('#storageVal');
        if (el && est.usage) el.textContent = `लगभग ${(est.usage / 1024 / 1024).toFixed(1)} MB सहेजा गया (इस डिवाइस में)`;
      }).catch(() => {});
    }
    const pt = $('#pinToggle');
    if (pt) pt.addEventListener('change', onPinToggle);
  }

  async function onPinToggle(e) {
    const on = e.target.checked;
    if (on) { pinModal('set'); return; }
    // turning off
    openModal(`<h2 id="modal-title">PIN लॉक बंद करें?</h2>
      <p class="muted small">PIN हटाने के बाद ऐप बिना PIN खुलेगा।</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-act="cancel-pin-off">रद्द करें</button>
        <button class="btn btn-danger" data-act="pin-off">PIN बंद करें</button>
      </div>`);
  }

  function setPinEnabledOff() {
    S.settings.pinOn = false;
    S.settings.pinHash = null;
    save(true);
    closeModal();
    toast('PIN लॉक बंद');
    renderSettings();
  }

  function resetProgressModal() {
    openModal(`<h2 id="modal-title">सारी प्रगति मिटाएँ?</h2>
      <p class="muted small">सभी पूर्ण दिन, इनलाइन उत्तर, टेस्ट परिणाम व स्क्रॉल स्थिति हमेशा के लिए मिट जाएँगे। पाठ सामग्री सुरक्षित रहेगी।</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-act="close-modal">रद्द करें</button>
        <button class="btn btn-danger" data-act="reset-confirm">हाँ, सब मिटाएँ</button>
      </div>`);
  }

  function togglePinWrapper() { pinModal('set'); }

  /* ---------------------------------------------------------------------
     Lock screen
     --------------------------------------------------------------------- */
  function showLock() {
    const lock = $('#lockscreen');
    if (!lock) return;
    lock.hidden = false;
    lock.innerHTML = `<div class="lock-card">
      <div class="lock-logo">45</div>
      <h1>RRB 45-Day Study</h1>
      <p>जारी रखने के लिए 4 अंकों का PIN दर्ज करें</p>
      <input class="lock-input" id="lockPin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="PIN">
      <div class="lock-err" id="lockErr"></div>
      <button class="btn btn-gold" id="lockBtn">खोलें</button>
      <button class="lock-forgot" id="lockForgot">PIN भूल गए?</button>
    </div>`;
    const input = $('#lockPin');
    const err = $('#lockErr');
    const card = $('.lock-card');
    let busy = false;

    const attempt = async () => {
      if (busy) return;
      const val = input.value;
      if (!/^\d{4}$/.test(val)) { err.textContent = '4 अंकों का PIN डालें'; input.focus(); return; }
      busy = true;
      const ok = (await hashPin(val)) === S.settings.pinHash;
      busy = false;
      if (ok) {
        lock.hidden = true;
        lock.innerHTML = '';
        document.body.style.overflow = '';
        initApp();
      } else {
        err.textContent = 'गलत PIN — फिर कोशिश करें';
        input.value = '';
        card.classList.add('shake');
        setTimeout(() => card.classList.remove('shake'), 400);
        input.focus();
      }
    };
    $('#lockBtn').addEventListener('click', attempt);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') attempt(); });
    input.addEventListener('input', () => { if (input.value.length === 4) setTimeout(attempt, 120); });
    $('#lockForgot').addEventListener('click', () => {
      openModal(`<h2 id="modal-title">PIN भूल गए?</h2>
        <p class="muted small">सुरक्षा के लिए PIN रीसेट करने पर इस डिवाइस का सारा ऐप डेटा (प्रगति) मिट जाएगा।</p>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-act="close-modal">रद्द करें</button>
          <button class="btn btn-danger" data-act="wipe-all">डेटा मिटाकर खोलें</button>
        </div>`);
    });
    setTimeout(() => input.focus(), 150);
    document.body.style.overflow = 'hidden';
  }

  /* ---------------------------------------------------------------------
     Install / SW / online
     --------------------------------------------------------------------- */
  let deferredPrompt = null;
  let installAsked = false;

  function installBannerHTML() {
    if (installed() || !deferredPrompt || installAsked) return '';
    return `<div class="install-banner">
      <span class="quick-ico amber"><svg viewBox="0 0 24 24"><path d="M12 3v11M8 10l4 4 4-4M4 17v3h16v-3"/></svg></span>
      <span class="grow"><b>ऐप की तरह इंस्टॉल करें</b><small>होम स्क्रीन पर जोड़ें — ऑफ़लाइन भी चलेगा</small></span>
      <button class="btn btn-gold btn-sm" data-act="install">जोड़ें</button>
    </div>`;
  }

  function installed() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function refreshInstallButtons() {
    const slot = $('#installSlot');
    if (slot) slot.innerHTML = (!installed() && deferredPrompt && !SINGLE)
      ? `<button class="icon-btn text" data-act="install" title="ऐप इंस्टॉल करें">इंस्टॉल</button>` : '';
  }

  async function doInstall() {
    if (SINGLE) { toast('इंस्टॉल के लिए फ़ोल्डर वाला संस्करण (index.html) खोलें'); return; }
    if (!deferredPrompt) {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      openModal(`<h2 id="modal-title">ऐप इंस्टॉल कैसे करें?</h2>
        ${ios
          ? `<p class="small muted">Safari में नीचे <b>Share</b> बटन दबाएँ → <b>Add to Home Screen</b> चुनें।</p>`
          : `<p class="small muted">ब्राउज़र के मेन्यू (⋮) में <b>Install app</b> / <b>Add to Home screen</b> चुनें।</p>
             <p class="tiny muted">यह विकल्प तभी दिखता है जब ऐप HTTPS या localhost से खुला हो।</p>`}
        <div class="modal-actions"><button class="btn btn-primary" data-act="close-modal">समझ गया</button></div>`);
      return;
    }
    installAsked = true;
    try {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
    } catch (e) { /* ignore */ }
    deferredPrompt = null;
    refreshInstallButtons();
  }

  function registerSW() {
    if (SINGLE || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    // Only reload on controllerchange when replacing an existing SW (update).
    // On the very first install the page is already up to date — no reload.
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      const track = (worker) => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            window._rrbPendingWorker = worker;
            toast('नया संस्करण तैयार — सेटिंग में अपडेट करें', 4000);
            if (currentView === 'settings') renderSettings();
          }
        });
      };
      if (reg.installing) track(reg.installing);
      reg.addEventListener('updatefound', () => { if (reg.installing) track(reg.installing); });
      reg.update().catch(() => {});
    }).catch(() => { /* file:// or unsupported */ });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      if (!window._rrbReloading) { window._rrbReloading = true; location.reload(); }
    });
  }

  function scheduleWarm() {
    // Ask the SW to cache the remaining days/questions/images for offline use
    // only after the app has been idle for a few seconds, so the foreground
    // stays snappy on slow connections.
    if (SINGLE || !('serviceWorker' in navigator)) return;
    const conn = navigator.connection;
    if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
    setTimeout(() => {
      if (!navigator.onLine) return;
      navigator.serviceWorker.ready.then((reg) => {
        const w = reg.active || reg.waiting || reg.installing;
        if (w) w.postMessage({ type: 'WARM' });
      }).catch(() => {});
    }, 6000);
  }

  function prefetchQBank() {
    if (QBANK || SINGLE) return;
    const run = () => { if (navigator.onLine) loadQBank().catch(() => {}); };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2000 });
    else setTimeout(run, 400);
  }

  function applyUpdate() {
    const w = window._rrbPendingWorker;
    if (!w) { location.reload(); return; }
    w.postMessage({ type: 'SKIP_WAITING' });
  }

  /* ---------------------------------------------------------------------
     Global actions
     --------------------------------------------------------------------- */
  document.addEventListener('click', async (e) => {
    // inline MCQ option
    const opt = e.target.closest('#book .opt');
    if (opt) { handleInlineOpt(opt); return; }

    // glossary word
    const dw = e.target.closest('.dw');
    if (dw) {
      e.preventDefault();
      const i = Number(dw.dataset.k);
      if (!Number.isNaN(i)) openDictEntry(i);
      return;
    }

    // figure zoom
    const svg = e.target.closest('#book .figure-card svg');
    if (svg && !e.target.closest('[data-act]')) {
      const clone = svg.cloneNode(true);
      clone.removeAttribute('style');
      clone.style.width = '1000px';
      openModal(`<div class="zoom-wrap">
        <div class="zoom-bar"><b>चित्र — ज़ूम</b>
          <button data-act="zoom-out" aria-label="छोटा">−</button>
          <button data-act="zoom-in" aria-label="बड़ा">+</button>
          <button data-act="close-modal" aria-label="बंद करें">✕</button>
        </div>
        <div class="zoom-canvas" id="zoomCanvas">${clone.outerHTML}</div>
      </div>`, { wide: true });
      return;
    }

    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;

    switch (a) {
      case 'close-modal': closeModal(); break;
      case 'back': history.length > 1 ? history.back() : go('/home'); break;
      case 'go-home': go('/home'); break;
      case 'go-test': go('/test'); break;
      case 'go-dict': go('/dict'); break;
      case 'go-progress': go('/progress'); break;
      case 'retry-day': renderDay(Number(act.dataset.n), ++routeSeq); break;
      case 'reload': location.reload(); break;

      case 'toggle-done': toggleDone(Number(act.dataset.n)); break;

      case 'font-step': {
        S.settings.font = clamp(S.settings.font + Number(act.dataset.dir), 0, 3);
        save(true);
        applyFontSetting();
        const lvl = $('.font-tools .level');
        if (lvl) lvl.textContent = FONTS[S.settings.font].label;
        break;
      }
      case 'set-font':
        S.settings.font = clamp(Number(act.dataset.level), 0, 3);
        save(true);
        applyFontSetting();
        $$('#fontSeg button').forEach((b) => b.classList.toggle('active', Number(b.dataset.level) === S.settings.font));
        if (currentView === 'settings') renderSettings();
        break;

      case 'scroll-sec': {
        const el = document.getElementById(act.dataset.sec);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      }

      case 'reset-mcq': resetMcq(act.closest('.mcq-card')); break;

      case 'open-dict': openDictEntry(Number(act.dataset.i)); break;
      case 'search-dict': {
        pendingDictQuery = act.dataset.w || '';
        closeModal();
        if (currentView === 'dict') renderDictionary(); else go('/dict');
        break;
      }

      case 'start-test': {
        const kind = act.dataset.kind || 'day';
        if (kind === 'day') await startTest('day', Number(act.dataset.n) || nextDay());
        else if (kind === 'quick') await startTest('quick');
        else await startTest('full');
        break;
      }
      case 'start-full': await startTest('full'); break;
      case 'start-quick': await startTest('quick'); break;
      case 'start-day': {
        const sel = $('#testDay');
        await startTest('day', sel ? Number(sel.value) : nextDay());
        break;
      }
      case 'resume-test': go('/test/run'); break;
      case 'discard-test':
        openModal(`<h2 id="modal-title">अधूरा टेस्ट छोड़ें?</h2>
          <p class="muted small">इस टेस्ट के दिए गए उत्तर मिट जाएँगे।</p>
          <div class="modal-actions"><button class="btn btn-ghost" data-act="close-modal">रद्द करें</button>
          <button class="btn btn-danger" data-act="discard-confirm">छोड़ दें</button></div>`);
        break;
      case 'discard-confirm': S.activeTest = null; TEST = null; save(true); closeModal(); renderTestSetup(); break;

      case 'test-opt': testSelect(act.dataset.l); break;
      case 'test-next': testNext(); break;
      case 'test-prev': testPrev(); break;
      case 'test-flag':
        if (TEST) { TEST.flags[TEST.idx] = !TEST.flags[TEST.idx]; save(); renderQuiz(); }
        break;
      case 'test-goto':
        if (TEST) { TEST.idx = clamp(Number(act.dataset.i), 0, TEST.items.length - 1); save(); renderQuiz(); window.scrollTo(0, 0); }
        break;
      case 'test-submit': confirmSubmit(); break;
      case 'test-submit-confirm': closeModal(); await finishTest(false); break;
      case 'test-exit':
        if (TEST) S.activeTest = serializeTest();
        save(true);
        go('/test');
        break;

      case 'open-result': go('/result/' + act.dataset.id); break;
      case 'review-filter':
        reviewFilter = act.dataset.f;
        drawReview();
        break;

      case 'retest': {
        const at = S.attempts.find((x) => String(x.id) === String(act.dataset.id));
        if (!at) { go('/test'); break; }
        if (at.kind === 'day' && at.day) await startTest('day', at.day);
        else if (at.kind === 'quick') await startTest('quick');
        else await startTest('full');
        break;
      }

      case 'install': doInstall(); break;
      case 'apply-update': applyUpdate(); break;

      case 'pin-save': await savePin(S.settings.pinOn ? 'change' : 'set'); break;
      case 'pin-change': pinModal('change'); break;
      case 'pin-off': setPinEnabledOff(); break;
      case 'cancel-pin-off':
        closeModal();
        renderSettings();
        break;
      case 'reset-progress': resetProgressModal(); break;
      case 'reset-confirm':
        S.days = {}; S.stats = { inlineTotal: 0, inlineCorrect: 0 }; S.attempts = [];
        S.activeTest = null; S.lastDay = 1;
        save(true); closeModal(); toast('प्रगति रीसेट हो गई');
        renderSettings();
        break;
      case 'wipe-all':
        try { localStorage.removeItem(KEY); } catch (err) { /* ignore */ }
        location.reload();
        break;

      case 'zoom-in':
      case 'zoom-out': {
        const c = $('#zoomCanvas svg');
        if (c) {
          const cur = parseInt(c.style.width, 10) || 1000;
          c.style.width = clamp(cur + (a === 'zoom-in' ? 300 : -300), 700, 2400) + 'px';
        }
        break;
      }
      default: break;
    }
  });

  // keyboard activation for glossary words
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('dw')) {
      e.preventDefault();
      const i = Number(e.target.dataset.k);
      if (!Number.isNaN(i)) openDictEntry(i);
    }
    if (e.key === 'Escape') closeModal();
  });

  // long-press (mobile) + double-click (desktop) word lookup
  let pressTimer = null;
  let pressStart = null;
  let pressFired = false;

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const book = $('#book');
    if (!book || !book.contains(e.target)) return;
    if (e.target.closest('button,a,.dw')) return;
    pressStart = { x: e.clientX, y: e.clientY };
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      const w = wordAtPoint(pressStart.x, pressStart.y);
      if (w) { pressFired = true; openWordLookup(w); }
    }, 550);
  }, { passive: true });

  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; pressStart = null; };
  document.addEventListener('pointerup', cancelPress, { passive: true });
  document.addEventListener('pointercancel', cancelPress, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!pressStart) return;
    if (Math.abs(e.clientX - pressStart.x) > 10 || Math.abs(e.clientY - pressStart.y) > 10) cancelPress();
  }, { passive: true });
  document.addEventListener('click', (e) => {
    if (pressFired) { e.preventDefault(); e.stopPropagation(); pressFired = false; }
  }, true);

  document.addEventListener('dblclick', (e) => {
    const book = $('#book');
    if (!book || !book.contains(e.target) || e.target.closest('button,a')) return;
    const w = wordAtPoint(e.clientX, e.clientY);
    if (w) openWordLookup(w);
  });

  // modal backdrop
  document.addEventListener('click', (e) => {
    if (e.target.matches('[data-close]') || e.target.closest('[data-close]')) closeModal();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    refreshInstallButtons();
    const slot = $('#installSlotHome');
    if (slot) slot.innerHTML = installBannerHTML();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installAsked = true;
    toast('ऐप इंस्टॉल हो गया 🎉');
    refreshInstallButtons();
    const slot = $('#installSlotHome');
    if (slot) slot.innerHTML = '';
  });

  window.addEventListener('online', () => {
    toast('इंटरनेट वापस — ऑनलाइन');
    if (currentView === 'settings') renderSettings();
  });
  window.addEventListener('offline', () => {
    toast('इंटरनेट बंद — ऐप ऑफ़लाइन चलेगा');
    if (currentView === 'settings') renderSettings();
  });

  window.addEventListener('hashchange', route);

  /* ---------------------------------------------------------------------
     Boot
     --------------------------------------------------------------------- */
  async function boot() {
    try {
      if (SINGLE) {
        INDEX = window.__BOOK__.index;
        GLOSS = window.__BOOK__.glossary;
      } else {
        const [idx, gl] = await Promise.all([
          fetchJSON('./data/index.json'),
          fetchJSON('./data/glossary.json'),
        ]);
        INDEX = idx;
        GLOSS = gl;
      }
    } catch (e) {
      view(`<div class="card pad center" style="margin-top:30px">
        <h2>ऐप का डेटा नहीं मिला</h2>
        <p class="muted small">फ़ाइलें ठीक जगह पर होनी चाहिए। अगर आपने index.html सीधे फ़ाइल से खोला है,
        तो <b>START_APP.bat</b> चलाएँ या <b>RRB_Study_App_Offline.html</b> खोलें।</p>
        <button class="btn btn-primary" data-act="reload">फिर कोशिश करें</button>
      </div>`);
      return;
    }
    buildGlossaryMap();
    applyFontSetting();

    if (S.settings.pinOn && S.settings.pinHash) { showLock(); return; }
    initApp();
  }

  function initApp() {
    document.title = 'RRB 45-Day Study — अरुण कुमार';
    registerSW();
    applyFontSetting();
    route();
    scheduleWarm();
  }

  boot();
})();
