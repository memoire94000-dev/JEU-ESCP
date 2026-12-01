/* La Toile IMRT : accueil, salle de l'animateur, écrans des joueurs et entraînement seul. */
(function () {
  "use strict";
  const D = window.TOILE_DATA;
  const app = document.getElementById("app");
  const qs = new URLSearchParams(location.search);
  const LETTERS = "ABCDE";
  const MAX_LINKS = 8;
  const LEVELS = ["Facile", "Moyen", "Difficile", "Pro"];
  const LEVEL_NOTE = ["Pour commencer", "Pour les habitués", "Pour les costauds", "Pour les experts"];
  /* Facile : notions de base ; Moyen : base et intermédiaires ; Difficile : intermédiaires et avancées ; Pro : avancées et expertes */
  const LV_RANGE = [[0, 0], [0, 1], [1, 2], [2, 3]];
  const gap = (l, lv) => { const [lo, hi] = LV_RANGE[lv]; return l < lo ? lo - l : l > hi ? l - hi : 0; };
  /* Mélange, en plaçant d'abord ce qui appartient au niveau, puis ce qui en est le plus proche */
  const byLevel = (items, lv, getL) => shuffle(items, Math.random).sort((a, b) => gap(getL(a), lv) - gap(getL(b), lv));
  const RELOU_LV = [
    { links: 8, dur: 180, hide: false, rule: "Mots de base, jusqu'à 8 liens, 3 minutes pour écrire." },
    { links: 6, dur: 120, hide: false, rule: "Mots de base et intermédiaires, jusqu'à 6 liens, 2 minutes." },
    { links: 4, dur: 120, hide: false, rule: "Mots intermédiaires et avancés, 4 liens au maximum, 2 minutes." },
    { links: 3, dur: 90, hide: true, rule: "Mots experts, 3 liens au maximum, 1 min 30, définition cachée pendant l'écriture." },
  ];
  const FIL_LV = [
    { n: 6, learn: 180, quiz: 150, nopt: 3, qsec: 0, rule: "Fiches de base, 3 propositions par question, pas de chrono par question." },
    { n: 10, learn: 180, quiz: 150, nopt: 4, qsec: 0, rule: "Fiches de base et intermédiaires, 4 propositions, pas de chrono par question." },
    { n: 10, learn: 120, quiz: 150, nopt: 4, qsec: 15, rule: "Fiches intermédiaires et avancées, 4 propositions, 15 secondes par question." },
    { n: 15, learn: 180, quiz: 150, nopt: 4, qsec: 8, rule: "Fiches avancées et expertes, 4 propositions, 8 secondes par question." },
  ];

  /* Typographie française sur tout le texte affiché */
  const APOS = String.fromCharCode(0x2019), NBSP = String.fromCharCode(0xa0);
  const fixTypo = (t) => t.replace(/'/g, APOS).replace(/ ([:;!?»])/g, NBSP + "$1").replace(/« /g, "«" + NBSP);
  function typoNode(node) {
    if (node.nodeType === 3) { const n = fixTypo(node.nodeValue); if (n !== node.nodeValue) node.nodeValue = n; return; }
    if (node.nodeType !== 1 || node.tagName === "SCRIPT" || node.tagName === "STYLE") return;
    node.childNodes.forEach(typoNode);
  }
  new MutationObserver((list) => list.forEach((m) => { if (m.type === "characterData") typoNode(m.target); else m.addedNodes.forEach(typoNode); }))
    .observe(app, { childList: true, subtree: true, characterData: true });

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } },
  };
  function playerId() {
    let v = store.get("arena:id", "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(v)) { v = "p" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); store.set("arena:id", v); }
    return v;
  }
  let lock = null;
  async function keepAwake() { try { lock = await navigator.wakeLock?.request("screen"); } catch (e) { /* non pris en charge */ } }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && lock) keepAwake(); });

  const Sfx = (function () {
    let ctx = null, muted = store.get("arena:mute", "0") === "1";
    function beep(f, d, type) {
      if (muted) return;
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type || "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.14, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + d);
        o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + d);
      } catch (e) { /* audio indisponible */ }
    }
    return {
      ok() { beep(740, 0.1); },
      ko() { beep(160, 0.25, "square"); },
      win() { [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.18), i * 110)); },
      get muted() { return muted; },
      toggle() { muted = !muted; store.set("arena:mute", muted ? "1" : "0"); return muted; },
    };
  })();

  /* Hasard reproductible : tous les joueurs d'une manche reçoivent les mêmes questions dans le même ordre */
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const anyOf = (arr) => arr[Math.floor(Math.random() * arr.length)];

  /* ---------- Éléments communs ---------- */
  const KNOT = `<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M13 1v7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="13" cy="15" r="6" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="13" cy="15" r="2.2" fill="currentColor"/></svg>`;
  function webSvg() {
    const c = 50, R = [14, 28, 44], k = 8;
    const pt = (r, i) => `${(c + r * Math.cos((i / k) * 2 * Math.PI - Math.PI / 2)).toFixed(1)},${(c + r * Math.sin((i / k) * 2 * Math.PI - Math.PI / 2)).toFixed(1)}`;
    let d = "";
    for (let i = 0; i < k; i++) d += `M${c},${c}L${pt(46, i)}`;
    R.forEach((r) => { d += "M" + Array.from({ length: k + 1 }, (_, i) => pt(r, i % k)).join("L"); });
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${d}" fill="none" stroke="#a585ff" stroke-width="2.4" stroke-linejoin="round"/><circle cx="${c}" cy="${c - 28}" r="5" fill="#46e3a8"/></svg>`;
  }
  const logo = `<span class="logo">memor<b>all</b></span>`;
  const homeBtn = `<button class="link" id="home">Accueil</button>`;
  const footer = `<div class="foot">Memorall · <button id="legal">Mentions légales</button></div>`;
  function header(right) {
    return `<div class="top">${logo}<div style="display:flex;gap:6px;align-items:center">${right || ""}<button class="link" id="snd">${Sfx.muted ? "Son coupé" : "Son actif"}</button></div></div>`;
  }
  function view(html) {
    app.innerHTML = html;
    window.scrollTo(0, 0);
    const s = document.getElementById("snd");
    if (s) s.onclick = () => { Sfx.toggle(); s.textContent = Sfx.muted ? "Son coupé" : "Son actif"; };
    const h = document.getElementById("home");
    if (h) h.onclick = () => {
      if (conn && !h.dataset.sure) {
        h.dataset.sure = "1"; h.textContent = "Quitter la salle ?";
        setTimeout(() => { if (h.isConnected) { delete h.dataset.sure; h.textContent = "Accueil"; } }, 3500);
        return;
      }
      leave(); home();
    };
    const l = document.getElementById("legal");
    if (l) l.onclick = legal;
  }
  function setUrl(q) { history.replaceState(null, "", q ? "?" + q : location.pathname); }
  function flash(text, bad) {
    const f = document.createElement("div");
    f.className = "flash" + (bad ? " bad" : "");
    f.textContent = text;
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 2600);
  }
  function drawQR(text) {
    const q = qrcode(0, "M");
    q.addData(text); q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="QR code pour rejoindre la salle" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#0a1236"/></svg>`;
  }
  function chainHtml(start, steps, end, cls) {
    const nodes = [`<span class="node start">${esc(start)}</span>`, ...steps.map((s) => `<span class="node">${esc(s)}</span>`), `<span class="node end">${esc(end)}</span>`];
    return `<div class="chain ${cls || ""}">${nodes.join(`<span class="arw" aria-hidden="true">→</span>`)}</div>`;
  }
  function ficheHtml(c, cls) {
    const th = D.themes[c.th];
    return `<div class="fiche ${cls || ""}" style="--accent:${th.c}"><div class="th">${esc(th.n)}</div><h3>${esc(c.t)}</h3><div class="d">${esc(c.d)}</div>
      <ul>${c.f.map((f) => `<li><span style="color:${th.c}">${KNOT}</span><span>${esc(f)}</span></li>`).join("")}</ul></div>`;
  }
  const ordinal = (r) => `${r}${r === 1 ? "er" : "e"}`;

  /* ---------- Connexion à une salle ---------- */
  function Connection(code, onState, onError) {
    let ws = null, retry = 0, dead = false;
    const self = {
      clock: 0,
      send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); },
      close() { dead = true; clearInterval(ping); if (ws) ws.close(); },
    };
    function connect() {
      if (dead) return;
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${location.host}/toile/ws/${code}?id=${encodeURIComponent(playerId())}`);
      ws.onopen = () => { retry = 0; };
      ws.onmessage = (e) => {
        if (e.data === "__pong") return;
        let m;
        try { m = JSON.parse(e.data); } catch (err) { return; }
        if (m.type === "state") { if (m.now) self.clock = m.now - Date.now(); onState(m.view, self); }
        else if (m.type === "error") onError(m.error);
      };
      ws.onclose = (e) => {
        if (dead) return;
        if (e.code === 4000) { dead = true; onError("retiré par l'animateur"); return; }
        retry = Math.min(retry + 1, 5);
        setTimeout(connect, 400 * 2 ** (retry - 1));
      };
    }
    const ping = setInterval(() => { if (ws && ws.readyState === 1) ws.send("__ping"); }, 25000);
    connect();
    return self;
  }
  let conn = null, quiz = null, hostAuto = null;
  function stopQuiz() { if (quiz) { quiz.stop(); quiz = null; } }
  function leave() { stopQuiz(); clearInterval(hostAuto); hostAuto = null; if (conn) { conn.close(); conn = null; } setUrl(""); }
  const serverNow = () => Date.now() + (conn ? conn.clock : 0);
  const secsLeft = (t) => Math.max(0, (t - serverNow()) / 1000);

  /* Une seule horloge pour tous les comptes à rebours affichés */
  setInterval(() => {
    app.querySelectorAll("[data-until]").forEach((el) => { el.textContent = fmt(secsLeft(+el.dataset.until)); });
    app.querySelectorAll("[data-count]").forEach((el) => { el.textContent = Math.max(1, Math.ceil(secsLeft(+el.dataset.count))); });
  }, 250);

  /* ---------- Fiches à parcourir ---------- */
  function browser(el, cards, opts) {
    let i = 0;
    function draw() {
      el.innerHTML = `${ficheHtml(D.fil[cards[i]], opts.big ? "big" : "")}
        <div class="nav"><button class="btn" id="pv" ${i === 0 ? "disabled" : ""}>Précédente</button><span class="pos">Fiche ${i + 1}/${cards.length}</span><button class="btn" id="nx" ${i === cards.length - 1 ? "disabled" : ""}>Suivante</button></div>`;
      el.querySelector("#pv").onclick = () => go(-1);
      el.querySelector("#nx").onclick = () => go(1);
    }
    function go(d) { const n = Math.min(cards.length - 1, Math.max(0, i + d)); if (n !== i) { i = n; draw(); } }
    let x0 = null;
    el.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener("touchend", (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
    draw();
    return { next() { if (i === cards.length - 1) { i = 0; draw(); } else go(1); } };
  }

  /* ---------- QCM du Fil de l'araignée ---------- */
  function buildQuestions(cards, seed, nopt) {
    const r = rng(seed), list = [], k = Math.max(1, (nopt || 4) - 1);
    cards.forEach((ci) => { const c = D.fil[ci]; if (c) c.q.forEach((q) => list.push({ q: q.q, a: q.a, opts: [q.a, ...q.o.slice(q.o.length - k)] })); });
    return shuffle(list, r).map((q) => ({ ...q, opts: shuffle(q.opts, r) }));
  }
  /* opts : endsAt (heure serveur, facultatif), qsec (secondes par question, 0 = libre), onReport(state), onEnd(state) */
  function runQuiz(el, questions, opts) {
    const st = { i: 0, cur: 0, best: 0, good: 0, n: 0, done: false };
    let stopped = false, timer = 0, clock = 0, qTimer = 0;
    function end() {
      if (st.done) return;
      st.done = true;
      clearTimeout(timer); clearTimeout(qTimer); clearInterval(clock);
      opts.onEnd(st);
    }
    function draw() {
      if (stopped) return;
      if (st.i >= questions.length) { end(); return; }
      const q = questions[st.i];
      const one = q.opts.some((o) => o.length > 30);
      el.innerHTML = `<div class="hud"><span class="st">Série <b>${st.cur}</b></span><span>Record <b>${st.best}</b></span><span><b>${st.good}</b>/${st.n}</span>${opts.endsAt ? `<span><b data-until="${opts.endsAt}">${fmt(secsLeft(opts.endsAt))}</b></span>` : `<span>${st.i + 1}/${questions.length}</span>`}</div>
        ${opts.qsec ? `<div class="tbar" style="--accent:var(--amber)"><i id="qt"></i></div>` : ""}
        <div class="q" style="--accent:var(--green)">${esc(q.q)}</div>
        <div class="opts ${one ? "one" : ""}">${q.opts.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join("")}</div>
        <div class="fb" id="fb"></div>`;
      el.querySelectorAll(".opt").forEach((b) => { b.onclick = () => answer(b, q); });
      if (opts.qsec) {
        const bar = el.querySelector("#qt");
        requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = `width ${opts.qsec}s linear`; bar.style.width = "0%"; }));
        qTimer = setTimeout(() => answer(null, q), opts.qsec * 1000);
      }
    }
    function answer(b, q) {
      if (st.done || el.querySelector(".opt[disabled]")) return;
      clearTimeout(qTimer);
      const bar = el.querySelector("#qt");
      if (bar) { bar.style.width = getComputedStyle(bar).width; bar.style.transition = "none"; }
      el.querySelectorAll(".opt").forEach((x) => { x.disabled = true; });
      const ok = !!b && q.opts[+b.dataset.k] === q.a;
      st.n++;
      const fb = el.querySelector("#fb");
      if (ok) {
        st.cur++; st.good++; st.best = Math.max(st.best, st.cur);
        b.classList.add("ok"); Sfx.ok();
        fb.className = "fb ok"; fb.textContent = st.cur > 1 ? `Bonne réponse ! Série de ${st.cur}` : "Bonne réponse !";
      } else {
        const lost = st.cur;
        st.cur = 0;
        if (b) b.classList.add("bad");
        Sfx.ko();
        el.querySelectorAll(".opt").forEach((x) => { if (q.opts[+x.dataset.k] === q.a) x.classList.add("ok"); });
        const why = b ? "Raté" : "Temps écoulé";
        fb.className = "fb ko"; fb.textContent = lost > 1 ? `${why} : ta série de ${lost} repart à zéro.` : `${why} : la bonne réponse est en vert.`;
      }
      st.i++;
      opts.onReport(st);
      timer = setTimeout(draw, ok ? 750 : 1900);
    }
    if (opts.endsAt) clock = setInterval(() => { if (serverNow() >= opts.endsAt) end(); }, 250);
    draw();
    return { stop() { stopped = true; clearTimeout(timer); clearTimeout(qTimer); clearInterval(clock); }, state: st };
  }

  /* ---------- Accueil ---------- */
  const cleanCode = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
  function home() {
    leave();
    view(`<div class="wrap">${header("")}
      <section class="hero">
        <div>
          <div class="web-h">${webSvg()}<h1>La Toile <em>IMRT</em></h1></div>
          <p>Deux jeux pour retenir par les liens, en anatomie, biologie cellulaire, imagerie et vocabulaire médical. En classe avec un QR code, ou seul pour s'entraîner.</p>
        </div>
        <form class="join" id="jf">
          <h2>Rejoindre une salle</h2>
          <input class="field" id="code" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="Code de la salle" aria-label="Code de la salle">
          <button class="btn primary big" type="submit">Entrer</button>
          <div class="err small" id="msg"></div>
        </form>
      </section>
      <div class="games">
        <div class="game" style="--c:var(--violet)"><h3>Le Relou</h3><p>Un mot de départ tiré au hasard, un mot d'IMRT à retenir : relie-les par une chaîne de liens. Les cinq premières chaînes envoyées passent au vote de la classe.</p></div>
        <div class="game" style="--c:var(--green)"><h3>Le Fil de l'araignée</h3><p>Apprends des notions d'anatomie et de biologie cellulaire, chacune avec un lien qui accroche la mémoire. Puis QCM à pièges : la plus longue série de bonnes réponses gagne.</p></div>
      </div>
      <div class="row"><button class="btn primary big" id="host">Animer une compétition</button><button class="btn big" id="solo">S'entraîner seul au Fil de l'araignée</button></div>
      ${footer}</div>`);
    document.getElementById("jf").onsubmit = (e) => {
      e.preventDefault();
      const c = cleanCode(document.getElementById("code").value);
      if (c.length !== 5) { document.getElementById("msg").textContent = "Le code compte 5 caractères."; return; }
      joinForm(c);
    };
    document.getElementById("host").onclick = () => openHost(newCode());
    document.getElementById("solo").onclick = soloSetup;
  }

  /* ---------- Joueur ---------- */
  function joinForm(code) {
    leave();
    setUrl(`salle=${code}`);
    view(`<div class="wrap narrow">${header(homeBtn)}
      <div class="center">
        <div class="badge">Salle ${esc(code)}</div>
        <h2 class="hello">Choisis ton pseudo</h2>
        <form id="pf" style="display:flex;flex-direction:column;gap:12px;width:100%">
          <input class="field" id="ps" maxlength="16" autocomplete="off" placeholder="Ton pseudo" value="${esc(store.get("arena:pseudo", ""))}" aria-label="Ton pseudo">
          <button class="btn primary big" type="submit">Je joue</button>
          <div id="msg" class="err small"></div>
        </form>
      </div>${footer}</div>`);
    const input = document.getElementById("ps");
    input.focus();
    document.getElementById("pf").onsubmit = (e) => {
      e.preventDefault();
      const pseudo = input.value.trim();
      if (!pseudo) { document.getElementById("msg").textContent = "Écris ton pseudo pour entrer."; return; }
      store.set("arena:pseudo", pseudo);
      joinRoom(code, pseudo);
    };
  }

  function joinRoom(code, pseudo) {
    keepAwake();
    const me = playerId();
    let helloed = false, shown = "", draft = [""], quizRound = 0, sending = false;
    let reportAt = 0, reportTimer = 0, pending = null, cur = null;

    const say = (html) => { stopQuiz(); view(`<div class="wrap narrow">${header(homeBtn)}<div class="center">${html}</div>${footer}</div>`); };
    const once = (key, fn) => { if (shown !== key) { shown = key; fn(); } };

    function flush() {
      if (!pending || !conn) return;
      conn.send(pending); pending = null; reportAt = performance.now();
    }
    function report(st, v) {
      pending = { t: "report", round: v.round, best: st.best, good: st.good, n: st.n, done: st.done, ms: Math.max(0, serverNow() - v.startAt) };
      if (st.done) { clearTimeout(reportTimer); reportTimer = 0; flush(); return; }
      const wait = 700 - (performance.now() - reportAt);
      if (wait <= 0) flush();
      else if (!reportTimer) reportTimer = setTimeout(() => { reportTimer = 0; flush(); }, wait);
    }

    function writer(v, c) {
      const max = v.maxLinks || MAX_LINKS;
      view(`<div class="wrap narrow">${header(homeBtn)}
        <div class="badge" style="align-self:flex-start">Le Relou · ${LEVELS[v.level]} · manche ${v.round}</div>
        <div class="startw"><div class="lbl">Mot de départ</div><div class="m">${esc(v.start)}</div></div>
        <div class="down" aria-hidden="true">↓</div>
        <div class="links" id="links"></div>
        <button class="link" id="add" style="align-self:flex-start">+ Ajouter un lien</button>
        <div class="down" aria-hidden="true">↓</div>
        ${targetHtml(v.target, v.hideDef)}
        <button class="btn primary big" id="send">Envoyer ma chaîne</button>
        <div class="err small" id="msg" role="alert"></div>
        <p class="muted small">Chaque lien doit faire penser au suivant, jusqu'au mot à retenir : ${max} lien${max > 1 ? "s" : ""} au maximum. Les cinq premières chaînes envoyées passent au vote.</p>
        <div class="hud"><span>Chaînes reçues <b id="nf">${v.nFinal}</b>/5</span><span><b data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</b></span></div>
        ${footer}</div>`);
      const box = document.getElementById("links");
      function drawLinks() {
        box.innerHTML = draft.map((d, i) => `<div class="lk"><span class="n">${i + 1}</span><input class="field" data-i="${i}" maxlength="40" autocomplete="off" placeholder="Lien ${i + 1}" aria-label="Lien ${i + 1}" value="${esc(d)}"><button data-x="${i}" aria-label="Retirer le lien ${i + 1}" ${draft.length === 1 ? "disabled" : ""}>×</button></div>`).join("");
        box.querySelectorAll("input").forEach((inp) => {
          inp.oninput = () => { draft[+inp.dataset.i] = inp.value; };
          inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); if (draft.length < max && +inp.dataset.i === draft.length - 1 && inp.value.trim()) add(); } };
        });
        box.querySelectorAll("button").forEach((b) => { b.onclick = () => { draft.splice(+b.dataset.x, 1); if (!draft.length) draft = [""]; drawLinks(); }; });
        document.getElementById("add").style.display = draft.length >= max ? "none" : "";
      }
      function add() { draft.push(""); drawLinks(); const all = box.querySelectorAll("input"); all[all.length - 1].focus(); }
      document.getElementById("add").onclick = add;
      drawLinks();
      document.getElementById("send").onclick = () => {
        const steps = draft.map((d) => d.trim()).filter(Boolean);
        const msg = document.getElementById("msg");
        if (!steps.length) { msg.textContent = "Ajoute au moins un lien entre les deux mots."; return; }
        msg.textContent = "";
        sending = true;
        document.getElementById("send").disabled = true;
        c.send({ t: "chain", steps });
      };
    }

    function voter(v, c) {
      view(`<div class="wrap narrow">${header(homeBtn)}
        <div class="badge" style="align-self:flex-start">Le Relou · vote</div>
        <h2 class="hello" style="font-size:26px">Quelle est la meilleure chaîne ?</h2>
        <p class="muted small">Touche la chaîne que tu préfères. Tu peux changer d'avis jusqu'à la fin du vote.</p>
        <div class="votes">${v.finals.map((f, i) => {
          const mine = f.fid === me;
          return `<button class="vc ${mine ? "mine" : ""}" data-fid="${esc(f.fid)}" ${mine ? "disabled" : ""}><span class="let">${LETTERS[i]}</span><span style="display:flex;flex-direction:column;gap:6px;min-width:0">${mine ? `<span class="who">Ta chaîne</span>` : ""}${chainHtml(v.start, f.steps, v.target.m)}</span></button>`;
        }).join("")}</div>
        <div class="hud"><span id="myv">${v.me.vote ? "Vote enregistré" : "Pas encore voté"}</span><span><b data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</b></span></div>
        ${footer}</div>`);
      app.querySelectorAll(".vc").forEach((b) => {
        b.onclick = () => {
          app.querySelectorAll(".vc").forEach((x) => x.classList.toggle("on", x === b));
          c.send({ t: "vote", fid: b.dataset.fid });
        };
      });
    }
    function markVote(v) {
      app.querySelectorAll(".vc").forEach((x) => x.classList.toggle("on", x.dataset.fid === v.me.vote));
      const e = document.getElementById("myv");
      if (e) e.textContent = v.me.vote ? `Ton vote : chaîne ${LETTERS[v.finals.findIndex((f) => f.fid === v.me.vote)] || ""}` : "Pas encore voté";
    }

    function learner(v) {
      view(`<div class="wrap narrow">${header(homeBtn)}
        <div class="badge" style="align-self:flex-start">Le Fil de l'araignée · ${LEVELS[v.level]} · à retenir</div>
        <div id="br" style="display:flex;flex-direction:column;gap:12px"></div>
        <div class="hud"><span>Le QCM commence dans</span><span><b data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</b></span></div>
        <p class="muted small">Fais défiler les fiches et retiens surtout les liens : ce sont eux qui tomberont au QCM, avec des pièges.</p>
        ${footer}</div>`);
      browser(document.getElementById("br"), v.cards, {});
    }

    function startQuiz(v) {
      quizRound = v.round;
      view(`<div class="wrap narrow" style="flex:1">${header("")}<div id="stage" style="display:flex;flex-direction:column;gap:14px;flex:1"></div></div>`);
      quiz = runQuiz(document.getElementById("stage"), buildQuestions(v.cards, v.seed, v.nopt), {
        endsAt: v.endsAt,
        qsec: v.qsec,
        onReport: (st) => report(st, v),
        onEnd: (st) => {
          report(st, v);
          shown = "qdone" + v.round;
          say(`<div class="badge">Le Fil de l'araignée</div><div class="resultN">${st.best}</div><div style="font-weight:700">bonne${st.best > 1 ? "s" : ""} réponse${st.best > 1 ? "s" : ""} à la suite</div><div class="muted">${st.good} sur ${st.n}</div><div class="muted">Regarde le grand écran : le classement arrive.</div>`);
        },
      });
    }

    function results(v) {
      const mine = v.mine;
      if (v.lastGame === "relou") {
        const win = (v.last || []).filter((r) => r.rank === 1 && r.votes > 0);
        say(`<div class="badge">Le Relou · ${LEVELS[v.level]} · résultats</div>
          ${mine ? `<div class="resultN">${ordinal(mine.rank)}</div><div style="font-weight:700">${esc(mine.label)}</div><div class="muted">+${mine.points} points au classement général</div>` : `<h2 class="hello">Vote terminé</h2>`}
          ${win.length ? `<div class="panel" style="width:100%;text-align:left"><h2>Chaîne gagnante${win.length > 1 ? "s" : ""}</h2>${win.map((r) => `<div class="who muted small">${esc(r.pseudo)} · ${esc(r.label)}</div>${chainHtml(v.start, r.steps, v.target.m)}`).join("")}</div>` : ""}
          <div class="target" style="width:100%;text-align:left"><div class="lbl">Mot à retenir</div><div class="m">${esc(v.target.m)}</div><div class="d">${esc(v.target.d)}</div></div>
          <div class="muted">Prochaine manche bientôt.</div>`);
      } else {
        say(`<div class="badge">Le Fil de l'araignée · ${LEVELS[v.level]} · résultats</div>
          ${mine ? `<div class="resultN">${ordinal(mine.rank)}</div><div style="font-weight:700">sur ${v.last.length}</div><div class="muted">${esc(mine.label)}</div><div class="muted">+${mine.points} points au classement général</div>` : `<h2 class="hello">Manche terminée</h2>`}
          <div class="muted">Prochaine manche bientôt.</div>`);
      }
    }

    function onState(v, c) {
      cur = v;
      if (!v) return;
      if (!v.exists) {
        once("gone", () => { say(`<h2 class="hello">Salle introuvable</h2><p class="muted">Vérifie le code affiché par l'animateur.</p><button class="btn" id="bk">Revenir</button>`); document.getElementById("bk").onclick = () => joinForm(code); });
        return;
      }
      if (v.role === "banned") { once("ban", () => say(`<h2 class="hello">Tu as été retiré de la salle</h2>`)); return; }
      if (v.role === "host") { conn = c; hostRender(code, v, c); return; }
      if (!helloed) { helloed = true; c.send({ t: "hello", pseudo }); }
      if (v.role === "new") return;

      const ph = v.phase;
      if (ph === "lobby") {
        once("lobby", () => say(`<div class="badge">Salle ${esc(code)}</div><h2 class="hello">Bienvenue ${esc(v.me.pseudo)} !</h2><p class="muted">L'animateur va lancer la partie. Garde cette page ouverte.</p><p class="muted" id="n"></p>`));
        const n = document.getElementById("n");
        if (n) n.textContent = `${v.count} joueur${v.count > 1 ? "s" : ""} dans la salle`;
      } else if (ph === "write") {
        if (v.me.chain === "none") {
          once("write" + v.round, () => { draft = [""]; sending = false; writer(v, c); });
          const nf = document.getElementById("nf");
          if (nf) nf.textContent = v.nFinal;
        } else {
          once("sent" + v.round, () => say(`<div class="badge">Le Relou · ${LEVELS[v.level]} · manche ${v.round}</div><h2 class="hello">Chaîne envoyée !</h2>${chainHtml(v.start, v.me.steps || [], v.target.m)}<p class="muted">${v.me.chain === "final" ? "Elle fait partie des chaînes qui passeront au vote." : "Les cinq places étaient déjà prises, mais tu pourras voter."}</p><div class="dots" id="dots"></div>`));
          const dots = document.getElementById("dots");
          if (dots) dots.innerHTML = Array.from({ length: 5 }, (_, i) => `<i class="${i < v.nFinal ? "on" : ""}"></i>`).join("");
        }
      } else if (ph === "vote") {
        once(`vote${v.round}:${v.finals.map((f) => f.fid).join(",")}`, () => voter(v, c));
        markVote(v);
      } else if (ph === "learn") {
        once("learn" + v.round, () => learner(v));
      } else if (ph === "countdown") {
        once("cd" + v.round, () => say(`<div class="badge" style="color:var(--green)">Le Fil de l'araignée · ${LEVELS[v.level]}</div><div class="count" data-count="${v.startAt}">${Math.max(1, Math.ceil(secsLeft(v.startAt)))}</div><div class="muted">${v.qsec ? `${v.qsec} secondes par question. ` : ""}Une erreur, et ta série repart à zéro.</div>`));
      } else if (ph === "quiz") {
        if (v.me.score && v.me.score.done) once("qdone" + v.round, () => say(`<h2 class="hello">Terminé</h2><p class="muted">Regarde le grand écran : le classement arrive.</p>`));
        else if (quizRound !== v.round && shown !== "qdone" + v.round) { shown = "quiz" + v.round; startQuiz(v); }
      } else if (ph === "results") {
        quizRound = 0;
        once("res" + v.round, () => results(v));
      }
    }
    function onError(err) {
      if (err === "retiré par l'animateur") { once("ban", () => say(`<h2 class="hello">Tu as été retiré de la salle</h2>`)); return; }
      if (err === "salle introuvable") { once("gone", () => say(`<h2 class="hello">Salle introuvable</h2><p class="muted">Vérifie le code affiché par l'animateur.</p>`)); return; }
      if (err === "pseudo refusé") { leave(); joinForm(code); setTimeout(() => { const m = document.getElementById("msg"); if (m) m.textContent = "Ce pseudo n'est pas accepté : choisis-en un autre."; }, 0); return; }
      const msg = document.getElementById("msg");
      if (sending && msg) { msg.textContent = err.charAt(0).toUpperCase() + err.slice(1) + "."; const b = document.getElementById("send"); if (b) b.disabled = false; sending = false; }
      else flash(err.charAt(0).toUpperCase() + err.slice(1), true);
    }
    conn = Connection(code, onState, onError);
    view(`<div class="wrap narrow">${header(homeBtn)}<div class="center"><div class="badge">Connexion à la salle ${esc(code)}…</div></div></div>`);
  }

  /* ---------- Animateur ---------- */
  const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  function newCode() { let c = ""; for (let i = 0; i < 5; i++) c += CHARS[Math.floor(Math.random() * CHARS.length)]; return c; }
  const THEMES_RELOU = [["all", "Tous les thèmes"], ["ana", "Anatomie"], ["bio", "Biologie cellulaire"], ["img", "Imagerie"], ["voc", "Vocabulaire médical"]];
  const THEMES_FIL = [["mix", "Les deux"], ["ana", "Anatomie"], ["bio", "Biologie cellulaire"]];
  const H = { key: "", game: "relou", rlv: 1, th: "all", target: null, start: "", dur: 120, links: 6, hide: false, flv: 1, fth: "mix", n: 10, learn: 180, quiz: 150, nopt: 4, qsec: 0, used: new Set(), usedCards: new Set() };

  function drawTarget() {
    const pool = D.cibles.filter((c) => (H.th === "all" || c.th === H.th) && (!H.target || c.m !== H.target.m));
    const order = byLevel(pool, H.rlv, (c) => c.l);
    const fresh = order.filter((c) => !H.used.has(c.m));
    const list = fresh.length ? fresh : order;
    const best = gap(list[0].l, H.rlv);
    H.target = anyOf(list.filter((c) => gap(c.l, H.rlv) === best));
  }
  function drawStart() { const pool = D.departs.filter((d) => d !== H.start); H.start = anyOf(pool); }
  function drawCards() {
    const idx = D.fil.map((c, i) => i).filter((i) => H.fth === "mix" || D.fil[i].th === H.fth);
    const fresh = idx.filter((i) => !H.usedCards.has(i) && gap(D.fil[i].l, H.flv) === 0);
    const pick = shuffle(fresh, Math.random).slice(0, H.n);
    if (pick.length < H.n) pick.push(...byLevel(idx.filter((i) => !pick.includes(i)), H.flv, (i) => D.fil[i].l).slice(0, H.n - pick.length));
    return pick;
  }

  function openHost(code) {
    leave();
    keepAwake();
    setUrl(`animer=${code}`);
    H.key = "";
    let asked = false;
    view(`<div class="wrap wide">${header(homeBtn)}<div class="center"><div class="badge">Ouverture de la salle…</div></div></div>`);
    conn = Connection(code, (v, c) => {
      if (!v) return;
      if (!v.exists && !asked) { asked = true; c.send({ t: "create" }); return; }
      if (v.role === "host") hostRender(code, v, c);
      else if (v.exists) { leave(); joinForm(code); }
    }, (err) => flash(err.charAt(0).toUpperCase() + err.slice(1), true));
  }

  function hostRender(code, v, c) {
    let key = v.phase === "lobby" ? "lobby" : `${v.phase}${v.round}`;
    if (v.phase === "vote") key += ":" + v.finals.map((f) => f.fid).join(",");
    if (H.key !== key) { H.key = key; clearInterval(hostAuto); hostAuto = null; paintHost(code, v, c); }
    updateHost(v, c);
  }

  function segHtml(id, list, on) {
    return `<div class="seg" id="${id}">${list.map(([k, l]) => `<button data-k="${k}" class="${String(k) === String(on) ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`;
  }
  function levelHtml(id, on, accent) {
    return `<div class="levels" id="${id}" style="grid-template-columns:repeat(4,minmax(0,1fr));--accent:${accent}">${LEVELS.map((l, i) => `<button class="level ${i === on ? "on" : ""}" data-l="${i}" style="min-height:64px">${l}<small>${LEVEL_NOTE[i]}</small></button>`).join("")}</div>`;
  }
  function bindLevels(id, fn) {
    app.querySelectorAll(`#${id} button`).forEach((b) => {
      b.onclick = () => { app.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle("on", x === b)); fn(+b.dataset.l); };
    });
  }
  const targetHtml = (t, hidden) => `<div class="target"><div class="lbl">Mot à retenir</div><div class="m">${esc(t.m)}</div><div class="d">${hidden ? "Mode Pro : la définition reste cachée jusqu'au vote." : esc(t.d)}</div></div>`;
  function bindSeg(id, fn) {
    app.querySelectorAll(`#${id} button`).forEach((b) => {
      b.onclick = () => { app.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle("on", x === b)); fn(b.dataset.k); };
    });
  }
  const liveHead = (v, code, title, color, timer) => `<div class="live-head"><div><div class="muted" style="font-weight:700">Manche ${v.round} · ${LEVELS[v.level]} · code ${esc(code)} · <span id="cnt">${v.count}</span> joueurs</div><h2 style="font-size:clamp(30px,4vw,48px);color:${color}">${title}</h2></div><div class="big-time">${timer}</div></div>`;
  function generalTable(v) {
    const g = v.general || [];
    return `<div class="panel"><h2>Classement général</h2>${g.length ? `<table class="rank"><tr><th>#</th><th>Pseudo</th><th class="r">Points</th></tr>${g.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.pseudo)}</td><td class="r">${r.total}</td></tr>`).join("")}</table>` : `<span class="empty">Aucun point pour l'instant.</span>`}</div>`;
  }

  function paintHost(code, v, c) {
    const url = `${location.origin}/toile/?salle=${code}`;
    const ph = v.phase;
    if (ph === "lobby") {
      if (!H.target) drawTarget();
      if (!H.start) drawStart();
      view(`<div class="wrap wide">${header(homeBtn)}
        <div class="host">
          <div class="qr-card">
            <div class="lbl">Scanne pour jouer</div>${drawQR(url)}
            <div class="lbl">ou entre le code</div><div class="code">${esc(code)}</div>
            <div class="url">${esc(url.replace(/^https?:\/\//, ""))}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
            <div class="panel"><h2>Joueurs dans la salle : <span id="cnt">0</span></h2><div class="chips" id="chips"></div></div>
            <div class="panel">
              <div class="tabs" id="tg"><button data-g="relou">Le Relou</button><button data-g="fil">Le Fil de l'araignée</button></div>
              <div id="cfg" style="display:flex;flex-direction:column;gap:16px"></div>
            </div>
            ${generalTable(v)}
            <button class="link" id="clr" style="align-self:flex-start">Remettre le classement général à zéro</button>
          </div>
        </div>${footer}</div>`);
      const cfg = document.getElementById("cfg");
      function drawCfg() {
        app.querySelectorAll("#tg button").forEach((b) => b.classList.toggle("on", b.dataset.g === H.game));
        if (H.game === "relou") {
          cfg.innerHTML = `<div class="setrow"><h3>Niveau</h3>${levelHtml("rlv", H.rlv, "var(--violet)")}<p class="muted small">${esc(RELOU_LV[H.rlv].rule)}</p></div>
            <div class="setrow"><h3>Thème du mot à retenir</h3>${segHtml("sth", THEMES_RELOU, H.th)}</div>
            <div class="pair">
              <div class="startw"><div class="lbl">Mot de départ</div><div class="m">${esc(H.start)}</div><div class="rr"><button class="link" id="rs">Autre mot de départ</button></div></div>
              <div class="target"><div class="lbl">Mot à retenir</div><div class="m">${esc(H.target.m)}</div><div class="d">${esc(H.target.d)}</div><div class="rr"><button class="link" id="rt">Autre mot à retenir</button></div></div>
            </div>
            <div class="setrow"><h3>Temps pour écrire les chaînes</h3>${segHtml("sdur", [[60, "1 min"], [90, "1 min 30"], [120, "2 min"], [180, "3 min"], [300, "5 min"]], H.dur)}</div>
            <button class="btn primary big" id="go" style="--accent:var(--violet)">Lancer le Relou</button>`;
          bindLevels("rlv", (l) => { H.rlv = l; Object.assign(H, { dur: RELOU_LV[l].dur, links: RELOU_LV[l].links, hide: RELOU_LV[l].hide }); drawTarget(); drawCfg(); });
          bindSeg("sth", (k) => { H.th = k; drawTarget(); drawCfg(); });
          bindSeg("sdur", (k) => { H.dur = +k; });
          document.getElementById("rs").onclick = () => { drawStart(); drawCfg(); };
          document.getElementById("rt").onclick = () => { drawTarget(); drawCfg(); };
          document.getElementById("go").onclick = () => {
            H.used.add(H.target.m);
            c.send({ t: "start", game: "relou", target: H.target, start: H.start, dur: H.dur, level: H.rlv, maxLinks: H.links, hideDef: H.hide });
          };
        } else {
          cfg.innerHTML = `<div class="setrow"><h3>Niveau</h3>${levelHtml("flv", H.flv, "var(--green)")}<p class="muted small">${esc(FIL_LV[H.flv].rule)}</p></div>
            <div class="setrow"><h3>Thème des fiches</h3>${segHtml("fth", THEMES_FIL, H.fth)}</div>
            <div class="setrow"><h3>Nombre de fiches à apprendre</h3>${segHtml("fn", [[6, "6 fiches"], [10, "10 fiches"], [15, "15 fiches"]], H.n)}</div>
            <div class="setrow"><h3>Temps pour apprendre</h3>${segHtml("fl", [[120, "2 min"], [180, "3 min"], [300, "5 min"], [480, "8 min"]], H.learn)}</div>
            <div class="setrow"><h3>Durée du QCM</h3>${segHtml("fq", [[90, "1 min 30"], [150, "2 min 30"], [240, "4 min"]], H.quiz)}</div>
            <button class="btn primary big" id="go" style="--accent:var(--green)">Lancer le Fil de l'araignée</button>`;
          bindLevels("flv", (l) => { H.flv = l; const L = FIL_LV[l]; Object.assign(H, { n: L.n, learn: L.learn, quiz: L.quiz, nopt: L.nopt, qsec: L.qsec }); drawCfg(); });
          bindSeg("fth", (k) => { H.fth = k; });
          bindSeg("fn", (k) => { H.n = +k; });
          bindSeg("fl", (k) => { H.learn = +k; });
          bindSeg("fq", (k) => { H.quiz = +k; });
          document.getElementById("go").onclick = () => {
            const cards = drawCards();
            cards.forEach((i) => H.usedCards.add(i));
            c.send({ t: "start", game: "fil", cards, th: H.fth, learn: H.learn, quiz: H.quiz, level: H.flv, nopt: H.nopt, qsec: H.qsec });
          };
        }
      }
      app.querySelectorAll("#tg button").forEach((b) => { b.onclick = () => { H.game = b.dataset.g; drawCfg(); }; });
      drawCfg();
      document.getElementById("clr").onclick = (e) => {
        const b = e.currentTarget;
        if (b.dataset.sure) { c.send({ t: "clear" }); b.textContent = "Classement général remis à zéro"; delete b.dataset.sure; }
        else { b.dataset.sure = "1"; b.textContent = "Clique à nouveau pour confirmer"; }
      };
    } else if (ph === "write") {
      view(`<div class="wrap wide" style="--accent:var(--violet)">${header(homeBtn)}
        ${liveHead(v, code, "Le Relou", "var(--violet)", `<span data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</span>`)}
        <div class="pair">
          <div class="startw"><div class="lbl">Mot de départ</div><div class="m">${esc(v.start)}</div></div>
          ${targetHtml(v.target, v.hideDef)}
        </div>
        <div class="panel" style="align-items:center;text-align:center">
          <h2>Reliez les deux mots par une chaîne de liens, sur votre téléphone</h2>
          <div class="dots" id="dots"></div>
          <div class="muted" id="nc"></div>
        </div>
        <div class="row" style="max-width:820px"><button class="btn primary big" id="nx">Passer au vote</button><button class="btn big" id="stop">Terminer la manche</button></div>
        ${footer}</div>`);
      document.getElementById("nx").onclick = () => c.send({ t: "next" });
      document.getElementById("stop").onclick = () => c.send({ t: "stop" });
    } else if (ph === "vote") {
      view(`<div class="wrap wide" style="--accent:var(--cyan)">${header(homeBtn)}
        ${liveHead(v, code, "Votez pour la meilleure chaîne", "var(--cyan)", `<span data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</span>`)}
        <div class="live-head"><h2 id="vc" style="font-size:24px">Votes</h2><button class="btn primary big" id="nx">Voir les résultats</button></div>
        <div class="vgrid">${v.finals.map((f, i) => `<div class="vhost"><span class="let">${LETTERS[i]}</span>${chainHtml(v.start, f.steps, v.target.m, "big")}<button class="x" data-fid="${esc(f.fid)}">Masquer</button></div>`).join("")}</div>
        ${footer}</div>`);
      app.querySelectorAll(".vhost .x").forEach((b) => {
        b.onclick = () => {
          if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Confirmer ?"; return; }
          c.send({ t: "hide", fid: b.dataset.fid });
        };
      });
      document.getElementById("nx").onclick = () => c.send({ t: "next" });
    } else if (ph === "learn") {
      const step = Math.max(10, Math.floor((v.learnMs / 1000) / v.cards.length));
      view(`<div class="wrap wide" style="--accent:var(--green)">${header(homeBtn)}
        ${liveHead(v, code, "Le Fil de l'araignée : à retenir", "var(--green)", `<span data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</span>`)}
        <div id="br" style="display:flex;flex-direction:column;gap:14px;max-width:1000px;width:100%;margin:0 auto"></div>
        <p class="muted" style="text-align:center">Les fiches défilent toutes les ${step} secondes. Chacun peut aussi les parcourir sur son téléphone.</p>
        <div class="row" style="max-width:820px"><button class="btn primary big" id="nx">Lancer le QCM maintenant</button><button class="btn big" id="stop">Terminer la manche</button></div>
        ${footer}</div>`);
      const br = browser(document.getElementById("br"), v.cards, { big: true });
      hostAuto = setInterval(() => br.next(), step * 1000);
      document.getElementById("nx").onclick = () => c.send({ t: "next" });
      document.getElementById("stop").onclick = () => c.send({ t: "stop" });
    } else if (ph === "countdown" || ph === "quiz") {
      const timer = ph === "countdown" ? `Départ <span data-count="${v.startAt}">${Math.max(1, Math.ceil(secsLeft(v.startAt)))}</span>` : `<span data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</span>`;
      view(`<div class="wrap wide" style="--accent:var(--green)">${header(homeBtn)}
        ${liveHead(v, code, "Le Fil de l'araignée : QCM", "var(--green)", timer)}
        <p class="muted">Classement à la plus longue série de bonnes réponses d'affilée.</p>
        <div class="board" id="board"></div>
        <button class="btn" id="stop" style="align-self:flex-start">Terminer la manche</button>
        ${footer}</div>`);
      document.getElementById("stop").onclick = () => c.send({ t: "stop" });
    } else if (ph === "results") {
      const last = v.last || [];
      if (v.lastGame === "relou") {
        view(`<div class="wrap wide" style="--accent:var(--violet)">${header(homeBtn)}
          <div class="live-head"><h2 style="font-size:clamp(30px,4vw,48px)">Le Relou · ${LEVELS[v.level]} : résultats</h2><button class="btn primary big" id="nxt">Manche suivante</button></div>
          <div class="vgrid">${last.length ? last.map((r) => `<div class="vhost ${r.rank === 1 && r.votes > 0 ? "win" : ""}"><span class="let">${r.rank}</span><div style="display:flex;flex-direction:column;gap:6px;min-width:0"><div style="font-weight:800">${esc(r.pseudo)}</div>${chainHtml(v.start, r.steps, v.target.m)}</div><span class="vn">${esc(r.label)}</span></div>`).join("") : `<div class="panel"><span class="empty">Aucune chaîne n'a été envoyée.</span></div>`}</div>
          <div class="host" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))">
            <div class="target"><div class="lbl">Mot à retenir</div><div class="m">${esc(v.target.m)}</div><div class="d">${esc(v.target.d)}</div></div>
            ${generalTable(v)}
          </div>
${footer}</div>`);
      } else {
        const pod = [last[1], last[0], last[2]], cls = ["p2", "p1", "p3"], numb = [2, 1, 3];
        view(`<div class="wrap wide" style="--accent:var(--green)">${header(homeBtn)}
          <div class="live-head"><h2 style="font-size:clamp(30px,4vw,48px)">Le Fil de l'araignée · ${LEVELS[v.level]} : résultats</h2><button class="btn primary big" id="nxt">Manche suivante</button></div>
          <div class="podium" style="max-width:760px;width:100%;margin:0 auto">${pod.map((p, i) => p ? `<div class="pod ${cls[i]}"><div class="n">${numb[i]}</div><div class="p">${esc(p.pseudo)}</div><div class="small">${esc(p.label)}</div></div>` : `<div class="pod" style="background:transparent"></div>`).join("")}</div>
          <div class="host" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))">
            <div class="panel"><h2>Cette manche</h2>${last.length ? `<table class="rank"><tr><th>#</th><th>Pseudo</th><th>Résultat</th><th class="r">Pts</th></tr>${last.map((r) => `<tr><td>${r.rank}</td><td>${esc(r.pseudo)}</td><td>${esc(r.label)}</td><td class="r">+${r.points}</td></tr>`).join("")}</table>` : `<span class="empty">Personne n'a répondu.</span>`}</div>
            ${generalTable(v)}
          </div>
${footer}</div>`);
      }
      Sfx.win();
      document.getElementById("nxt").onclick = () => c.send({ t: "lobby" });
    }
  }

  const ROW_H = 58;
  function updateHost(v, c) {
    const cnt = document.getElementById("cnt");
    if (cnt) cnt.textContent = v.count;
    if (v.phase === "lobby") {
      const chips = document.getElementById("chips");
      if (!chips) return;
      const list = v.all || [];
      chips.innerHTML = list.length ? list.map((p) => `<span class="chip">${esc(p.pseudo)}<button data-id="${esc(p.id)}" aria-label="Retirer ${esc(p.pseudo)}">×</button></span>`).join("") : `<span class="empty">En attente des premiers joueurs…</span>`;
      chips.querySelectorAll("button").forEach((b) => { b.onclick = () => c.send({ t: "kick", id: b.dataset.id }); });
    } else if (v.phase === "write") {
      const dots = document.getElementById("dots");
      if (dots) dots.innerHTML = Array.from({ length: 5 }, (_, i) => `<i class="${i < v.nFinal ? "on" : ""}"></i>`).join("");
      const nc = document.getElementById("nc");
      if (nc) nc.textContent = `${v.nFinal} chaîne${v.nFinal > 1 ? "s" : ""} sur 5 : le vote commence dès la cinquième.`;
      const nx = document.getElementById("nx");
      if (nx) nx.disabled = !v.nFinal;
    } else if (v.phase === "vote") {
      const vc = document.getElementById("vc");
      if (vc) vc.textContent = `${v.votesCast} vote${v.votesCast > 1 ? "s" : ""} sur ${v.voters}`;
    } else if (v.phase === "countdown" || v.phase === "quiz") {
      const board = document.getElementById("board");
      if (!board) return;
      const list = v.board || [];
      const max = Math.max(1, ...list.map((p) => p.best));
      board.style.height = list.length * ROW_H + "px";
      const seen = new Set();
      list.forEach((p, i) => {
        seen.add(p.id);
        let row = board.querySelector(`[data-id="${CSS.escape(p.id)}"]`);
        if (!row) {
          row = document.createElement("div");
          row.className = "lrow"; row.dataset.id = p.id;
          row.innerHTML = `<div class="bar"></div><span class="rk"></span><span class="nm"></span><span class="val"></span>`;
          board.appendChild(row);
        }
        row.style.transform = `translateY(${i * ROW_H}px)`;
        row.querySelector(".rk").textContent = i + 1;
        row.querySelector(".nm").textContent = p.pseudo;
        row.querySelector(".val").textContent = p.n ? `Série ${p.best} · ${p.good}/${p.n}` : "…";
        row.querySelector(".bar").style.width = (p.best / max) * 100 + "%";
        row.classList.toggle("done", !!p.done);
      });
      board.querySelectorAll(".lrow").forEach((r) => { if (!seen.has(r.dataset.id)) r.remove(); });
    }
  }

  /* ---------- Entraînement seul ---------- */
  const soloKey = (S) => `toile:best:${S.lv}:${S.th}:${S.n}`;
  function soloSetup() {
    leave();
    setUrl("solo");
    const S = { th: store.get("toile:th", "mix"), n: +store.get("toile:n", "10") || 10, lv: Math.min(3, Math.max(0, +store.get("toile:lv", "1") || 0)) };
    view(`<div class="wrap narrow">${header(homeBtn)}
      <h2 class="hello">Le Fil de l'araignée en solo</h2>
      <p class="muted">Apprends les fiches à ton rythme, puis réponds au QCM. Ton but : la plus longue série de bonnes réponses d'affilée.</p>
      <div class="setrow"><h3>Niveau</h3>${levelHtml("slv", S.lv, "var(--green)")}<p class="muted small" id="slr">${esc(FIL_LV[S.lv].rule)}</p></div>
      <div class="setrow"><h3>Thème</h3>${segHtml("sth", THEMES_FIL, S.th)}</div>
      <div class="setrow"><h3>Nombre de fiches</h3>${segHtml("sn", [[6, "6 fiches"], [10, "10 fiches"], [15, "15 fiches"]], S.n)}</div>
      <div class="note" id="rec"></div>
      <button class="btn primary big" id="go" style="--accent:var(--green)">Commencer</button>
      ${footer}</div>`);
    const rec = () => { const b = +store.get(soloKey(S), "0"); document.getElementById("rec").textContent = b ? `Ton record ici : série de ${b}` : "Pas encore de record ici."; };
    bindLevels("slv", (l) => {
      S.lv = l; S.n = FIL_LV[l].n;
      store.set("toile:lv", String(l)); store.set("toile:n", String(S.n));
      app.querySelectorAll("#sn button").forEach((x) => x.classList.toggle("on", +x.dataset.k === S.n));
      document.getElementById("slr").textContent = FIL_LV[l].rule;
      rec();
    });
    bindSeg("sth", (k) => { S.th = k; store.set("toile:th", k); rec(); });
    bindSeg("sn", (k) => { S.n = +k; store.set("toile:n", k); rec(); });
    rec();
    document.getElementById("go").onclick = () => {
      const idx = D.fil.map((c, i) => i).filter((i) => S.th === "mix" || D.fil[i].th === S.th);
      soloLearn(S, byLevel(idx, S.lv, (i) => D.fil[i].l).slice(0, S.n));
    };
  }
  function soloLearn(S, cards) {
    view(`<div class="wrap narrow">${header(homeBtn)}
      <div class="badge" style="align-self:flex-start">${LEVELS[S.lv]} · ${cards.length} fiches à retenir</div>
      <div id="br" style="display:flex;flex-direction:column;gap:12px"></div>
      <button class="btn primary big" id="go" style="--accent:var(--green)">Je suis prêt : place au QCM</button>
      ${footer}</div>`);
    browser(document.getElementById("br"), cards, {});
    document.getElementById("go").onclick = () => soloQuiz(S, cards);
  }
  function soloQuiz(S, cards) {
    view(`<div class="wrap narrow" style="flex:1">${header(homeBtn)}<div id="stage" style="display:flex;flex-direction:column;gap:14px;flex:1"></div></div>`);
    quiz = runQuiz(document.getElementById("stage"), buildQuestions(cards, Math.floor(Math.random() * 2147483647), FIL_LV[S.lv].nopt), {
      qsec: FIL_LV[S.lv].qsec,
      onReport() {},
      onEnd(st) {
        quiz = null;
        const k = soloKey(S), old = +store.get(k, "0"), rec = st.best > old;
        if (rec) { store.set(k, String(st.best)); Sfx.win(); }
        view(`<div class="wrap narrow">${header(homeBtn)}<div class="center">
          <div class="badge">Le Fil de l'araignée · ${LEVELS[S.lv]}</div>
          <div class="resultN">${st.best}</div><div style="font-weight:700">bonne${st.best > 1 ? "s" : ""} réponse${st.best > 1 ? "s" : ""} d'affilée</div>
          <div class="muted">${st.good} bonnes réponses sur ${st.n}</div>
          <div class="note">${rec ? "Nouveau record !" : old ? `Ton record : série de ${old}` : ""}</div>
          <div class="row" style="width:100%"><button class="btn primary big" id="again" style="--accent:var(--green)">Revoir les fiches et rejouer</button><button class="btn big" id="new">Nouvelles fiches</button></div>
        </div>${footer}</div>`);
        document.getElementById("again").onclick = () => soloLearn(S, cards);
        document.getElementById("new").onclick = soloSetup;
      },
    });
  }

  /* ---------- Mentions légales ---------- */
  function legal() {
    leave();
    view(`<div class="wrap narrow">${header(homeBtn)}<h2 style="font-size:30px">Mentions légales</h2>
      <div class="prose">
      <p><b>Éditeur.</b> MEMORALL SAS, SIREN 943 720 250, 3 rue Cassette, 75006 Paris. Directeur de la publication : Florian Manicardi. Contact : contact@memorall.fr</p>
      <p><b>Hébergement.</b> Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis.</p>
      <p><b>Données.</b> Aucun compte n'est demandé. Seuls le pseudo que vous choisissez et les chaînes de mots que vous envoyez sont utilisés, pour le jeu et le classement de la salle. Une salle, ses pseudos et ses chaînes sont effacés au bout de 24 heures d'inactivité. Votre navigateur conserve votre dernier pseudo, vos records personnels et votre réglage du son.</p>
      <p>N'utilisez pas votre nom complet comme pseudo.</p>
      </div>${footer}</div>`);
  }

  /* ---------- Fond étoilé ---------- */
  (function stars() {
    const cv = document.getElementById("stars");
    const ctx = cv.getContext("2d");
    let W, H2, pts;
    function size() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      W = innerWidth; H2 = innerHeight;
      cv.width = W * dpr; cv.height = H2 * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round((W * H2) / 16000);
      pts = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H2, r: Math.random() * 1.4 + 0.3, a: Math.random() * 0.6 + 0.2 }));
      ctx.clearRect(0, 0, W, H2);
      pts.forEach((p) => { ctx.fillStyle = `rgba(210,225,255,${p.a})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); });
    }
    addEventListener("resize", size);
    size();
  })();

  /* ---------- Démarrage ---------- */
  const salle = cleanCode(qs.get("salle") || ""), animer = cleanCode(qs.get("animer") || "");
  if (animer.length === 5) openHost(animer);
  else if (salle.length === 5) joinForm(salle);
  else if (qs.has("solo")) soloSetup();
  else home();
})();
