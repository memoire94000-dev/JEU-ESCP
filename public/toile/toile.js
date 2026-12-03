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
    { quiz: 150, nopt: 3, qsec: 0, rule: "Énigmes faciles, 3 propositions, pas de chrono par énigme." },
    { quiz: 150, nopt: 4, qsec: 0, rule: "Énigmes faciles et moyennes, 4 propositions, pas de chrono par énigme." },
    { quiz: 150, nopt: 4, qsec: 20, rule: "Énigmes moyennes et difficiles, 4 propositions, 20 secondes par énigme." },
    { quiz: 150, nopt: 4, qsec: 12, rule: "Énigmes difficiles et expertes, 4 propositions, 12 secondes par énigme." },
  ];
  const SOLO_FIL_COUNT = 15;
  const OK_WORDS = ["Bien vu !", "Exact !", "Bravo !", "Dans le mille !", "Trouvé !"];
  const KO_WORDS = ["Raté !", "Pas cette fois !", "Presque…", "Eh non !"];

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
  let conn = null, quiz = null, builder = null;
  function stopQuiz() { if (quiz) { quiz.stop(); quiz = null; } }
  function leave() { stopQuiz(); builder = null; if (conn) { conn.close(); conn = null; } setUrl(""); }
  const serverNow = () => Date.now() + (conn ? conn.clock : 0);
  const secsLeft = (t) => Math.max(0, (t - serverNow()) / 1000);

  /* Une seule horloge pour tous les comptes à rebours affichés */
  setInterval(() => {
    app.querySelectorAll("[data-until]").forEach((el) => { el.textContent = fmt(secsLeft(+el.dataset.until)); });
    app.querySelectorAll("[data-count]").forEach((el) => { el.textContent = Math.max(1, Math.ceil(secsLeft(+el.dataset.count))); });
    app.querySelectorAll("[data-since]").forEach((el) => { el.textContent = fmt(Math.max(0, (Date.now() - +el.dataset.since) / 1000)); });
  }, 250);

  /* ---------- Le Fil de l'araignée : énigmes ---------- */
  /* L'ordre des énigmes est celui choisi par l'animateur ; seules les propositions sont mélangées, de la même façon pour tous */
  function buildQuestions(cards, seed, nopt) {
    const r = rng(seed), k = Math.max(1, (nopt || 4) - 1);
    return cards.map((ci) => D.fil[ci]).filter(Boolean)
      .map((e) => ({ c: e.c, a: e.a, x: e.x, th: e.th, opts: shuffle([e.a, ...e.o.slice(e.o.length - k)], r) }));
  }
  /* Énigmes du niveau d'abord (pas encore vues), puis les plus proches du niveau */
  function pickEnigmes(th, lv, used, max) {
    const idx = D.fil.map((c, i) => i).filter((i) => th === "mix" || D.fil[i].th === th);
    const inLv = shuffle(idx.filter((i) => gap(D.fil[i].l, lv) === 0 && !used.has(i)), Math.random);
    const rest = byLevel(idx.filter((i) => !inLv.includes(i)), lv, (i) => D.fil[i].l);
    return [...inLv, ...rest].slice(0, max);
  }
  function threadHtml(n) {
    const shown = Math.min(n, 12);
    return `<div class="thread" aria-hidden="true"><span class="line"></span>${Array.from({ length: shown }, () => `<span class="kn">${KNOT}</span>`).join("")}${n > 12 ? `<span class="more">+${n - 12}</span>` : ""}</div>`;
  }
  /* opts : endsAt (heure serveur, facultatif), qsec (secondes par énigme, 0 = libre), onReport(state), onEnd(state) */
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
      clearTimeout(timer);
      if (st.i >= questions.length) { end(); return; }
      const q = questions[st.i], th = D.themes[q.th];
      const one = q.opts.some((o) => o.length > 28);
      el.innerHTML = `<div class="hud"><span class="st">Fil <b>${st.cur}</b></span><span>Record <b>${st.best}</b></span><span><b>${st.good}</b>/${st.n}</span>${opts.endsAt ? `<span><b data-until="${opts.endsAt}">${fmt(secsLeft(opts.endsAt))}</b></span>` : `<span>${st.i + 1}/${questions.length}</span>`}</div>
        ${threadHtml(st.cur)}
        ${opts.qsec ? `<div class="tbar" style="--accent:var(--amber)"><i id="qt"></i></div>` : ""}
        <div class="enigme" style="--accent:${th.c}"><div class="who"><span>Qui suis-je ?</span><span class="th">${esc(th.n)}</span></div><div class="clue">${esc(q.c)}</div></div>
        <div class="opts ${one ? "one" : ""}">${q.opts.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join("")}</div>
        <div id="rev"></div>`;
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
      el.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (q.opts[+x.dataset.k] === q.a) x.classList.add("ok"); });
      const ok = !!b && q.opts[+b.dataset.k] === q.a;
      const lost = st.cur;
      st.n++;
      if (ok) { st.cur++; st.good++; st.best = Math.max(st.best, st.cur); Sfx.ok(); }
      else { st.cur = 0; if (b) b.classList.add("bad"); Sfx.ko(); }
      st.i++;
      opts.onReport(st);
      const verdict = ok ? anyOf(OK_WORDS) : b ? anyOf(KO_WORDS) : "Temps écoulé !";
      const fil = ok ? (st.cur > 1 ? `Ton fil compte ${st.cur} nœuds.` : "Premier nœud de ton fil.") : (lost > 1 ? `Ton fil de ${lost} nœuds casse.` : "");
      const th = el.querySelector(".thread");
      if (th) th.outerHTML = threadHtml(st.cur).replace('class="thread"', `class="thread ${ok ? "grow" : "snap"}"`);
      el.querySelector("#rev").innerHTML = `<div class="reveal ${ok ? "ok" : "ko"}">
          <div class="verdict">${verdict}${fil ? ` <span>${fil}</span>` : ""}</div>
          <div class="ans">C'était <b>${esc(q.a)}</b>.</div>
          <p>${esc(q.x)}</p>
          <button class="btn primary" id="nxq">${st.i >= questions.length ? "Voir mon résultat" : "Énigme suivante"}</button>
        </div>`;
      el.querySelector("#nxq").onclick = draw;
      el.querySelector("#rev").scrollIntoView({ block: "nearest", behavior: "smooth" });
      timer = setTimeout(draw, ok ? 7000 : 9000);
    }
    if (opts.endsAt) clock = setInterval(() => { if (serverNow() >= opts.endsAt) end(); }, 250);
    draw();
    return { stop() { stopped = true; clearTimeout(timer); clearTimeout(qTimer); clearInterval(clock); }, state: st };
  }

  /* ---------- Le Relou : saisie d'une chaîne ---------- */
  /* Un champ, « Ajouter ce lien » pour empiler les liens un par un, « Valider ma chaîne » pour l'envoyer */
  function chainBuilder(el, o) {
    const links = [];
    el.innerHTML = `<div class="builder">
        <div class="startw"><div class="lbl">Mot de départ</div><div class="m">${esc(o.start)}</div></div>
        <div id="bl" class="blinks"></div>
        <div class="badd" id="ba">
          <label class="bq" for="bi" id="bq"></label>
          <div class="brow"><input class="field" id="bi" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="Écris un lien"><button class="btn add" id="bb" type="button">Ajouter ce lien</button></div>
        </div>
        <div class="down" aria-hidden="true">↓</div>
        ${targetHtml(o.target, o.hideDef)}
        <button class="btn primary big" id="bv" type="button">Valider ma chaîne</button>
        <div class="err small" id="msg" role="alert"></div>
        <p class="muted small" id="bh"></p>
      </div>`;
    const bl = el.querySelector("#bl"), bi = el.querySelector("#bi"), ba = el.querySelector("#ba"), msg = el.querySelector("#msg");
    function draw(fresh) {
      bl.innerHTML = links.map((l, i) => `<div class="down" aria-hidden="true">↓</div><div class="blink${fresh && i === links.length - 1 ? " new" : ""}"><span class="n">${i + 1}</span><span class="t">${esc(l)}</span><button type="button" data-x="${i}" aria-label="Retirer le lien ${i + 1}">×</button></div>`).join("") + `<div class="down" aria-hidden="true">↓</div>`;
      bl.querySelectorAll("button").forEach((b) => { b.onclick = () => { links.splice(+b.dataset.x, 1); draw(); }; });
      const full = links.length >= o.max;
      ba.hidden = full;
      el.querySelector("#bq").textContent = `À quoi te fait penser « ${links.length ? links[links.length - 1] : o.start} » ?`;
      el.querySelector("#bh").textContent = full
        ? `Maximum atteint : ${o.max} lien${o.max > 1 ? "s" : ""}. Valide ta chaîne, ou retire un lien avec ×.`
        : `${links.length} lien${links.length > 1 ? "s" : ""} sur ${o.max} au maximum. Ajoute tes liens un par un, puis valide ta chaîne.`;
    }
    function add() {
      const t = bi.value.replace(/\s+/g, " ").trim();
      if (!t) { msg.textContent = "Écris un mot avant de l'ajouter."; bi.focus(); return; }
      if (links.length >= o.max) return;
      links.push(t);
      bi.value = ""; msg.textContent = "";
      draw(true);
      if (links.length < o.max) bi.focus();
    }
    el.querySelector("#bb").onclick = add;
    bi.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } };
    el.querySelector("#bv").onclick = () => {
      if (bi.value.trim() && links.length < o.max) add();
      if (!links.length) { msg.textContent = "Ajoute au moins un lien entre les deux mots."; bi.focus(); return; }
      msg.textContent = "";
      o.onSubmit(links.slice());
    };
    draw();
    return {
      busy(b) { el.querySelector("#bv").disabled = b; },
      error(t) { msg.textContent = t; el.querySelector("#bv").disabled = false; },
    };
  }

  /* ---------- Accueil ---------- */
  const cleanCode = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
  function home() {
    leave();
    view(`<div class="wrap">${header("")}
      <section class="hero">
        <div>
          <div class="web-h">${webSvg()}<h1>La Toile <em>IMRT</em></h1></div>
          <p>Deux jeux pour retenir par les liens, en anatomie, biologie, imagerie et vocabulaire médical. En classe avec un QR code, ou seul pour s'entraîner.</p>
        </div>
        <form class="join" id="jf">
          <h2>Rejoindre une salle</h2>
          <input class="field" id="code" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="Code de la salle" aria-label="Code de la salle">
          <button class="btn primary big" type="submit">Entrer</button>
          <div class="err small" id="msg"></div>
        </form>
      </section>
      <div class="games">
        <button class="game" style="--c:var(--violet)" id="sr"><h3>Le Relou</h3><p>Un mot de départ tiré au hasard, un mot d'IMRT à retenir : relie-les lien par lien. En classe, les cinq premières chaînes validées passent au vote.</p><span class="go">Jouer seul</span></button>
        <button class="game" style="--c:var(--green)" id="sf"><h3>Le Fil de l'araignée</h3><p>Un lien insolite, une notion cachée : devine qui se cache derrière. Attention aux pièges : la plus longue série de bonnes réponses gagne.</p><span class="go">Jouer seul</span></button>
      </div>
      <div class="row" style="max-width:520px"><button class="btn primary big" id="host">Animer une compétition</button></div>
      ${footer}</div>`);
    document.getElementById("jf").onsubmit = (e) => {
      e.preventDefault();
      const c = cleanCode(document.getElementById("code").value);
      if (c.length !== 5) { document.getElementById("msg").textContent = "Le code compte 5 caractères."; return; }
      joinForm(c);
    };
    document.getElementById("host").onclick = () => openHost(newCode());
    document.getElementById("sr").onclick = soloRelouSetup;
    document.getElementById("sf").onclick = soloFilSetup;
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
    let helloed = false, shown = "", quizRound = 0, sending = false;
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
      view(`<div class="wrap narrow">${header(homeBtn)}
        <div class="badge" style="align-self:flex-start">Le Relou · ${LEVELS[v.level]} · manche ${v.round}</div>
        <div id="cb"></div>
        <div class="hud"><span>Chaînes reçues <b id="nf">${v.nFinal}</b>/5</span><span><b data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</b></span></div>
        <p class="muted small">Les cinq premières chaînes validées passent au vote de la classe.</p>
        ${footer}</div>`);
      builder = chainBuilder(document.getElementById("cb"), {
        start: v.start, target: v.target, hideDef: v.hideDef, max: v.maxLinks || MAX_LINKS,
        onSubmit(steps) { sending = true; builder.busy(true); c.send({ t: "chain", steps }); },
      });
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
          say(`<div class="badge">Le Fil de l'araignée</div><div class="resultN">${st.best}</div><div style="font-weight:700">bonne${st.best > 1 ? "s" : ""} réponse${st.best > 1 ? "s" : ""} d'affilée</div><div class="muted">${st.good} énigme${st.good > 1 ? "s" : ""} trouvée${st.good > 1 ? "s" : ""} sur ${st.n}</div><div class="muted">Regarde le grand écran : le classement arrive.</div>`);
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
          once("write" + v.round, () => { sending = false; writer(v, c); });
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
      } else if (ph === "countdown") {
        once("cd" + v.round, () => say(`<div class="badge" style="color:var(--green)">Le Fil de l'araignée · ${LEVELS[v.level]}</div><div class="count" data-count="${v.startAt}">${Math.max(1, Math.ceil(secsLeft(v.startAt)))}</div><div class="muted">Devine qui se cache derrière chaque lien insolite. ${v.qsec ? `${v.qsec} secondes par énigme. ` : ""}Une erreur, et ton fil casse.</div>`));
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
      const text = err.charAt(0).toUpperCase() + err.slice(1);
      if (sending && builder) { builder.error(text + "."); sending = false; }
      else flash(text, true);
    }
    conn = Connection(code, onState, onError);
    view(`<div class="wrap narrow">${header(homeBtn)}<div class="center"><div class="badge">Connexion à la salle ${esc(code)}…</div></div></div>`);
  }

  /* ---------- Animateur ---------- */
  const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  function newCode() { let c = ""; for (let i = 0; i < 5; i++) c += CHARS[Math.floor(Math.random() * CHARS.length)]; return c; }
  const THEMES_RELOU = [["all", "Tous les thèmes"], ["ana", "Anatomie"], ["bio", "Biologie cellulaire"], ["img", "Imagerie"], ["voc", "Vocabulaire médical"]];
  const THEMES_FIL = [["mix", "Tout"], ["ana", "Anatomie"], ["bio", "Biologie"], ["img", "Imagerie"]];
  const H = { key: "", game: "relou", rlv: 1, th: "all", target: null, start: "", dur: 120, links: 6, hide: false, flv: 1, fth: "mix", quiz: 150, nopt: 4, qsec: 0, used: new Set(), usedCards: new Set() };

  function pickTarget(th, lv, used, current) {
    const pool = D.cibles.filter((c) => (th === "all" || c.th === th) && (!current || c.m !== current.m));
    const order = byLevel(pool, lv, (c) => c.l);
    const fresh = order.filter((c) => !used.has(c.m));
    const list = fresh.length ? fresh : order;
    const best = gap(list[0].l, lv);
    return anyOf(list.filter((c) => gap(c.l, lv) === best));
  }
  function drawTarget() { H.target = pickTarget(H.th, H.rlv, H.used, H.target); }
  function drawStart() { const pool = D.departs.filter((d) => d !== H.start); H.start = anyOf(pool); }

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
    if (H.key !== key) { H.key = key; paintHost(code, v, c); }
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
            <div class="setrow"><h3>Thème des énigmes</h3>${segHtml("fth", THEMES_FIL, H.fth)}</div>
            <div class="setrow"><h3>Durée de la manche</h3>${segHtml("fq", [[90, "1 min 30"], [150, "2 min 30"], [240, "4 min"], [360, "6 min"]], H.quiz)}</div>
            <p class="muted small">Pas de fiches à apprendre : chaque joueur reçoit les mêmes énigmes, dans le même ordre, et devine la notion cachée derrière chaque lien insolite.</p>
            <button class="btn primary big" id="go" style="--accent:var(--green)">Lancer le Fil de l'araignée</button>`;
          bindLevels("flv", (l) => { H.flv = l; const L = FIL_LV[l]; Object.assign(H, { quiz: L.quiz, nopt: L.nopt, qsec: L.qsec }); drawCfg(); });
          bindSeg("fth", (k) => { H.fth = k; });
          bindSeg("fq", (k) => { H.quiz = +k; });
          document.getElementById("go").onclick = () => {
            const cards = pickEnigmes(H.fth, H.flv, H.usedCards, 60);
            cards.slice(0, 20).forEach((i) => H.usedCards.add(i));
            c.send({ t: "start", game: "fil", cards, th: H.fth, quiz: H.quiz, level: H.flv, nopt: H.nopt, qsec: H.qsec });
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
    } else if (ph === "countdown" || ph === "quiz") {
      const timer = ph === "countdown" ? `Départ <span data-count="${v.startAt}">${Math.max(1, Math.ceil(secsLeft(v.startAt)))}</span>` : `<span data-until="${v.endsAt}">${fmt(secsLeft(v.endsAt))}</span>`;
      view(`<div class="wrap wide" style="--accent:var(--green)">${header(homeBtn)}
        ${liveHead(v, code, "Le Fil de l'araignée", "var(--green)", timer)}
        <p class="muted">Sur vos téléphones : devinez qui se cache derrière chaque lien insolite. Classement à la plus longue série de bonnes réponses d'affilée.</p>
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

  /* ---------- Jeu en solo ---------- */
  const lvGet = (k) => Math.min(3, Math.max(0, +store.get(k, "1") || 0));
  function soloHome() {
    leave();
    setUrl("solo");
    view(`<div class="wrap narrow">${header(homeBtn)}
      <h2 class="hello">Jouer seul</h2>
      <div class="games" style="grid-template-columns:minmax(0,1fr)">
        <button class="game" style="--c:var(--violet)" id="sr"><h3>Le Relou</h3><p>Relie un mot de départ à un mot d'IMRT à retenir, lien par lien.</p><span class="go">Jouer</span></button>
        <button class="game" style="--c:var(--green)" id="sf"><h3>Le Fil de l'araignée</h3><p>Devine la notion cachée derrière chaque lien insolite.</p><span class="go">Jouer</span></button>
      </div>${footer}</div>`);
    document.getElementById("sr").onclick = soloRelouSetup;
    document.getElementById("sf").onclick = soloFilSetup;
  }

  /* Le Relou en solo */
  const relouHist = [];
  function soloRelouSetup() {
    leave();
    setUrl("solo=relou");
    const S = { lv: lvGet("toile:rlv"), th: store.get("toile:rth", "all") };
    view(`<div class="wrap narrow">${header(homeBtn)}
      <h2 class="hello">Le Relou en solo</h2>
      <p class="muted">Un mot de départ tiré au hasard, un mot d'IMRT à retenir : relie-les lien par lien, chaque lien devant faire penser au suivant.</p>
      <div class="setrow"><h3>Niveau</h3>${levelHtml("slv", S.lv, "var(--violet)")}<p class="muted small" id="slr">${esc(RELOU_LV[S.lv].rule)}</p></div>
      <div class="setrow"><h3>Thème du mot à retenir</h3>${segHtml("sth", THEMES_RELOU, S.th)}</div>
      <button class="btn primary big" id="go" style="--accent:var(--violet)">Commencer</button>
      ${footer}</div>`);
    bindLevels("slv", (l) => { S.lv = l; store.set("toile:rlv", String(l)); document.getElementById("slr").textContent = RELOU_LV[l].rule; });
    bindSeg("sth", (k) => { S.th = k; store.set("toile:rth", k); });
    document.getElementById("go").onclick = () => soloRelouPlay(S);
  }
  function soloRelouPlay(S, keep) {
    const L = RELOU_LV[S.lv];
    const used = new Set(relouHist.map((r) => r.target.m));
    const target = keep && keep.target ? keep.target : pickTarget(S.th, S.lv, used, null);
    const start = keep && keep.start ? keep.start : anyOf(D.departs);
    const t0 = Date.now();
    view(`<div class="wrap narrow">${header(homeBtn)}
      <div class="badge" style="align-self:flex-start">Le Relou · ${LEVELS[S.lv]} · en solo</div>
      <div id="cb"></div>
      <div class="hud"><span>Chrono <b data-since="${t0}">0:00</b></span><span>Défi : moins de ${fmt(L.dur)}</span></div>
      <div class="row"><button class="btn" id="ns">Autre mot de départ</button><button class="btn" id="nt">Autre mot à retenir</button></div>
      ${footer}</div>`);
    builder = chainBuilder(document.getElementById("cb"), {
      start, target, hideDef: L.hide, max: L.links,
      onSubmit(steps) { soloRelouDone(S, { start, target, steps, ms: Date.now() - t0 }); },
    });
    document.getElementById("ns").onclick = () => soloRelouPlay(S, { target });
    document.getElementById("nt").onclick = () => soloRelouPlay(S, { start });
  }
  function soloRelouDone(S, r) {
    builder = null;
    const L = RELOU_LV[S.lv], inTime = r.ms <= L.dur * 1000;
    relouHist.unshift(r);
    store.set("toile:relou:n", String(+store.get("toile:relou:n", "0") + 1));
    if (inTime) Sfx.win(); else Sfx.ok();
    view(`<div class="wrap narrow">${header(homeBtn)}
      <div class="badge" style="align-self:flex-start">Le Relou · ${LEVELS[S.lv]} · en solo</div>
      <h2 class="hello">Chaîne validée !</h2>
      ${chainHtml(r.start, r.steps, r.target.m)}
      <div class="note">${r.steps.length} lien${r.steps.length > 1 ? "s" : ""} en ${fmt(r.ms / 1000)} · ${inTime ? `défi réussi, moins de ${fmt(L.dur)}` : `au-delà du temps du niveau (${fmt(L.dur)})`}</div>
      ${targetHtml(r.target, false)}
      <div class="row"><button class="btn primary big" id="again" style="--accent:var(--violet)">Nouvelle chaîne</button><button class="btn big" id="lvl">Changer de niveau</button></div>
      ${relouHist.length > 1 ? `<div class="panel"><h2>Tes chaînes de la séance</h2><div class="hist">${relouHist.slice(1, 11).map((h) => chainHtml(h.start, h.steps, h.target.m)).join("")}</div></div>` : ""}
      <p class="muted small">Chaînes validées sur cet appareil : ${store.get("toile:relou:n", "1")}</p>
      ${footer}</div>`);
    document.getElementById("again").onclick = () => soloRelouPlay(S);
    document.getElementById("lvl").onclick = soloRelouSetup;
  }

  /* Le Fil de l'araignée en solo */
  const filKey = (S) => `toile:fil:best:${S.lv}:${S.th}`;
  const soloSeen = new Set();
  function soloFilSetup() {
    leave();
    setUrl("solo=fil");
    const S = { lv: lvGet("toile:flv"), th: store.get("toile:fth", "mix") };
    if (!THEMES_FIL.some(([k]) => k === S.th)) S.th = "mix";
    view(`<div class="wrap narrow">${header(homeBtn)}
      <h2 class="hello">Le Fil de l'araignée en solo</h2>
      <p class="muted">${SOLO_FIL_COUNT} énigmes : à chaque fois, un lien insolite, et tu devines qui se cache derrière. Ton but : la plus longue série de bonnes réponses d'affilée.</p>
      <div class="setrow"><h3>Niveau</h3>${levelHtml("slv", S.lv, "var(--green)")}<p class="muted small" id="slr">${esc(FIL_LV[S.lv].rule)}</p></div>
      <div class="setrow"><h3>Thème</h3>${segHtml("sth", THEMES_FIL, S.th)}</div>
      <div class="note" id="rec"></div>
      <button class="btn primary big" id="go" style="--accent:var(--green)">Commencer</button>
      ${footer}</div>`);
    const rec = () => { const b = +store.get(filKey(S), "0"); document.getElementById("rec").textContent = b ? `Ton record ici : fil de ${b}` : "Pas encore de record ici."; };
    bindLevels("slv", (l) => { S.lv = l; store.set("toile:flv", String(l)); document.getElementById("slr").textContent = FIL_LV[l].rule; rec(); });
    bindSeg("sth", (k) => { S.th = k; store.set("toile:fth", k); rec(); });
    rec();
    document.getElementById("go").onclick = () => soloFilPlay(S);
  }
  function soloFilPlay(S) {
    const cards = pickEnigmes(S.th, S.lv, soloSeen, SOLO_FIL_COUNT);
    cards.forEach((i) => soloSeen.add(i));
    view(`<div class="wrap narrow" style="flex:1">${header(homeBtn)}<div id="stage" style="display:flex;flex-direction:column;gap:14px;flex:1"></div></div>`);
    quiz = runQuiz(document.getElementById("stage"), buildQuestions(cards, Math.floor(Math.random() * 2147483647), FIL_LV[S.lv].nopt), {
      qsec: FIL_LV[S.lv].qsec,
      onReport() {},
      onEnd(st) {
        quiz = null;
        const k = filKey(S), old = +store.get(k, "0"), rec = st.best > old;
        if (rec) { store.set(k, String(st.best)); Sfx.win(); }
        view(`<div class="wrap narrow">${header(homeBtn)}<div class="center">
          <div class="badge">Le Fil de l'araignée · ${LEVELS[S.lv]}</div>
          <div class="resultN">${st.best}</div><div style="font-weight:700">bonne${st.best > 1 ? "s" : ""} réponse${st.best > 1 ? "s" : ""} d'affilée</div>
          ${threadHtml(st.best)}
          <div class="muted">${st.good} énigme${st.good > 1 ? "s" : ""} trouvée${st.good > 1 ? "s" : ""} sur ${st.n}</div>
          <div class="note">${rec ? "Nouveau record !" : old ? `Ton record : fil de ${old}` : ""}</div>
          <div class="row" style="width:100%"><button class="btn primary big" id="again" style="--accent:var(--green)">Nouvelles énigmes</button><button class="btn big" id="lvl">Changer de niveau</button></div>
        </div>${footer}</div>`);
        document.getElementById("again").onclick = () => soloFilPlay(S);
        document.getElementById("lvl").onclick = soloFilSetup;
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
  else if (qs.get("solo") === "relou") soloRelouSetup();
  else if (qs.get("solo") === "fil") soloFilSetup();
  else if (qs.has("solo")) soloHome();
  else home();
})();
