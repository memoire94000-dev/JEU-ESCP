/**
 * La Toile IMRT, servie sous /toile.
 * Un salon (Durable Object) par code de 5 caractères. Deux jeux :
 * - le Relou : chacun relie un mot de départ au mot à retenir par une chaîne de liens,
 *   les cinq premières chaînes reçues passent au vote de la salle ;
 * - le Fil de l'araignée : on apprend des fiches, puis QCM où compte la plus longue série de bonnes réponses.
 */

import type { Env } from "./env";
import { cleanPseudo, cleanText } from "./names";

const DAY = 24 * 3600 * 1000;
const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const FINALISTS = 5;
const VOTE_MS = 75000;
const COUNTDOWN_MS = 4000;
const MAX_STEPS = 8;
const STEP_LEN = 40;
const MAX_PLAYERS = 300;
const TIMED = ["write", "vote", "learn", "quiz"];

type Phase = "lobby" | "write" | "vote" | "learn" | "countdown" | "quiz" | "results";
interface Player { pseudo: string; total: number; banned?: boolean }
interface Chain { steps: string[]; at: number; final: boolean; hidden?: boolean }
interface Score { best: number; good: number; n: number; done: boolean; t: number }
interface Row { id: string; pseudo: string; rank: number; points: number; label: string; steps?: string[]; votes?: number }
interface S {
  exists: boolean; host: string; touched: number;
  phase: Phase; round: number; game: "relou" | "fil" | ""; level: number;
  endsAt: number; startAt: number;
  players: Record<string, Player>;
  target: { m: string; d: string; i: string; th: string } | null; start: string; maxLinks: number; hideDef: boolean;
  chains: Record<string, Chain>; finals: string[]; votes: Record<string, string>;
  th: string; cards: number[]; seed: number; learnMs: number; quizMs: number; nopt: number; qsec: number;
  scores: Record<string, Score>;
  last: Row[]; lastGame: string;
}

const fresh = (): S => ({
  exists: false, host: "", touched: Date.now(), phase: "lobby", round: 0, game: "", level: 1, endsAt: 0, startAt: 0,
  players: {}, target: null, start: "", maxLinks: MAX_STEPS, hideDef: false, chains: {}, finals: [], votes: {},
  th: "", cards: [], seed: 0, learnMs: 0, quizMs: 0, nopt: 4, qsec: 0, scores: {}, last: [], lastGame: "",
});
const num = (v: unknown, lo: number, hi: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
};

export class ToileSalon {
  state: DurableObjectState;
  s: S = fresh();
  conns = new Map<WebSocket, string>();
  saveT: ReturnType<typeof setTimeout> | 0 = 0;
  hostT: ReturnType<typeof setTimeout> | 0 = 0;

  constructor(state: DurableObjectState, _env: Env) {
    this.state = state;
    state.blockConcurrencyWhile(async () => {
      const v = await state.storage.get<S>("s");
      if (v) this.s = { ...fresh(), ...v };
    });
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected a websocket upgrade", { status: 426 });
    const id = new URL(req.url).searchParams.get("id") || "";
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) return new Response("identifiant invalide", { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.conns.set(server, id);
    server.addEventListener("message", (e) => this.onMessage(server, id, e.data));
    const bye = () => { if (this.conns.delete(server)) this.changed(false); };
    server.addEventListener("close", bye);
    server.addEventListener("error", bye);
    if (this.s.exists && this.s.players[id]) this.changed(false);
    else this.sendView(server, id);
    return new Response(null, { status: 101, webSocket: client });
  }

  onMessage(ws: WebSocket, id: string, raw: unknown) {
    if (typeof raw !== "string" || raw.length > 4000) return;
    if (raw === "__ping") { this.send(ws, "__pong"); return; }
    let m: any;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== "string") return;
    const err = this.act(id, m);
    if (err) this.send(ws, JSON.stringify({ type: "error", error: err }));
  }

  /* ---------- Actions ---------- */
  act(id: string, m: any): string | null {
    const s = this.s, now = Date.now();
    if (m.t === "create") {
      if (s.exists) return null;
      this.s = { ...fresh(), exists: true, host: id, touched: now };
      return this.changed(true);
    }
    if (!s.exists) return "salle introuvable";
    s.touched = now;
    const isHost = id === s.host;
    if (m.t === "hello") {
      if (isHost) return null;
      const p = s.players[id];
      if (p && p.banned) return "retiré par l'animateur";
      if (!p && Object.keys(s.players).length >= MAX_PLAYERS) return "la salle est complète";
      const pseudo = cleanPseudo(m.pseudo);
      if (!pseudo) return "pseudo refusé";
      s.players[id] = { pseudo: this.uniq(pseudo, id), total: p ? p.total : 0 };
      return this.changed(false);
    }
    if (isHost) return this.hostAct(m, now);
    const me = s.players[id];
    if (!me) return null;
    if (me.banned) return "retiré par l'animateur";
    if (m.t === "chain") return this.chain(id, m.steps, now);
    if (m.t === "vote") return this.vote(id, String(m.fid || ""));
    if (m.t === "report") return this.report(id, m);
    return null;
  }

  hostAct(m: any, now: number): string | null {
    const s = this.s;
    switch (m.t) {
      case "start": {
        if (s.phase !== "lobby" && s.phase !== "results") return "une manche est déjà en cours";
        if (m.game === "relou") {
          const target = m.target || {};
          const tm = cleanText(target.m, 40), td = cleanText(target.d, 220), st = cleanText(m.start, 40);
          if (!tm || !st) return "mot invalide";
          Object.assign(s, {
            game: "relou", phase: "write", round: s.round + 1, startAt: now, endsAt: now + num(m.dur, 30, 600) * 1000,
            level: num(m.level, 0, 3), maxLinks: num(m.maxLinks, 1, MAX_STEPS), hideDef: !!m.hideDef,
            target: { m: tm, d: td, i: cleanText(target.i, 360), th: cleanText(target.th, 8) }, start: st, chains: {}, finals: [], votes: {},
          });
        } else if (m.game === "fil") {
          /* Pas de phase d'apprentissage : compte à rebours, puis les énigmes dans l'ordre choisi par l'animateur */
          const cards = Array.isArray(m.cards) ? [...new Set(m.cards.map((c: unknown) => num(c, 0, 999)))].slice(0, 80) : [];
          if (cards.length < 2) return "il faut au moins deux énigmes";
          const quizMs = num(m.quiz, 30, 900) * 1000, startAt = now + COUNTDOWN_MS;
          Object.assign(s, {
            game: "fil", phase: "countdown", round: s.round + 1, startAt, endsAt: startAt + quizMs,
            level: num(m.level, 0, 3), nopt: num(m.nopt, 3, 4), qsec: num(m.qsec, 0, 60),
            th: cleanText(m.th, 8), cards, seed: Math.floor(Math.random() * 2147483647), learnMs: 0,
            quizMs, scores: {},
          });
        } else return "jeu inconnu";
        return this.changed(true);
      }
      case "next": return this.advance(now, true);
      case "stop":
        if (TIMED.includes(s.phase) || s.phase === "countdown") { this.finish(); return this.changed(true); }
        return null;
      case "lobby":
        if (s.phase === "results") { s.phase = "lobby"; return this.changed(true); }
        return null;
      case "hide": {
        const fid = String(m.fid || "");
        if ((s.phase !== "write" && s.phase !== "vote") || !s.finals.includes(fid)) return null;
        this.unfinal(fid);
        if (s.phase === "vote" && !s.finals.length) { this.finish(); return this.changed(true); }
        return this.changed(false);
      }
      case "kick": {
        const pid = String(m.id || ""), p = s.players[pid];
        if (!p) return null;
        p.banned = true;
        if (s.finals.includes(pid)) this.unfinal(pid);
        delete s.votes[pid];
        delete s.scores[pid];
        for (const [ws, cid] of this.conns) {
          if (cid !== pid) continue;
          this.send(ws, JSON.stringify({ type: "error", error: "retiré par l'animateur" }));
          try { ws.close(4000, "retiré"); } catch (e) { /* déjà fermé */ }
          this.conns.delete(ws);
        }
        return this.changed(false);
      }
      case "clear":
        if (s.phase !== "lobby") return null;
        for (const p of Object.values(s.players)) p.total = 0;
        s.last = [];
        return this.changed(false);
    }
    return null;
  }

  /* Retire une chaîne de la sélection et la remplace par la plus ancienne chaîne en attente. */
  unfinal(fid: string) {
    const s = this.s;
    s.finals = s.finals.filter((f) => f !== fid);
    if (s.chains[fid]) { s.chains[fid].final = false; s.chains[fid].hidden = true; }
    for (const [v, f] of Object.entries(s.votes)) if (f === fid) delete s.votes[v];
    const next = Object.entries(s.chains)
      .filter(([cid, c]) => !c.final && !c.hidden && s.players[cid] && !s.players[cid].banned)
      .sort((a, b) => a[1].at - b[1].at)[0];
    if (next) { next[1].final = true; s.finals.push(next[0]); }
  }

  chain(id: string, steps: unknown, now: number): string | null {
    const s = this.s;
    if (s.phase !== "write") return "l'envoi des chaînes est terminé";
    if (s.chains[id]) return "tu as déjà envoyé ta chaîne";
    if (!Array.isArray(steps) || !steps.length || steps.length > s.maxLinks) return s.maxLinks > 1 ? `ta chaîne doit compter entre 1 et ${s.maxLinks} liens` : "ta chaîne ne doit compter qu'un seul lien";
    const clean = steps.map((x) => cleanText(x, STEP_LEN));
    if (clean.some((x) => !x)) return "un des liens n'est pas accepté : modifie-le";
    const final = s.finals.length < FINALISTS;
    s.chains[id] = { steps: clean, at: now, final };
    if (final) s.finals.push(id);
    if (s.finals.length >= FINALISTS) {
      s.phase = "vote";
      s.endsAt = now + VOTE_MS;
      return this.changed(true);
    }
    return this.changed(false);
  }

  vote(id: string, fid: string): string | null {
    const s = this.s;
    if (s.phase !== "vote") return null;
    if (!s.finals.includes(fid)) return "cette chaîne n'est plus proposée";
    if (fid === id) return "tu ne peux pas voter pour ta propre chaîne";
    s.votes[id] = fid;
    const voters = this.voters();
    if (voters.length && voters.every((v) => s.votes[v])) { this.finish(); return this.changed(true); }
    return this.changed(false);
  }

  report(id: string, m: any): string | null {
    const s = this.s;
    if (s.phase !== "quiz" || Number(m.round) !== s.round) return null;
    const prev = s.scores[id] || { best: 0, good: 0, n: 0, done: false, t: 0 };
    if (prev.done) return null;
    const n = num(m.n, 0, 400), good = num(m.good, 0, n), best = num(m.best, 0, good);
    if (n < prev.n) return null;
    s.scores[id] = { best: Math.max(prev.best, best), good, n, done: !!m.done, t: num(m.ms, 0, s.quizMs + 5000) };
    if (m.done) {
      const present = this.present();
      if ([...present].every((p) => s.scores[p] && s.scores[p].done)) { this.finish(); return this.changed(true); }
    }
    this.pushHost();
    this.save(false);
    return null;
  }

  advance(now: number, forced: boolean): string | null {
    const s = this.s;
    if (s.phase === "write") {
      if (s.finals.length) { s.phase = "vote"; s.endsAt = now + VOTE_MS; } else this.finish();
    } else if (s.phase === "vote") this.finish();
    else if (s.phase === "learn") { s.phase = "countdown"; s.startAt = now + COUNTDOWN_MS; s.endsAt = s.startAt + s.quizMs; }
    else if (s.phase === "countdown") {
      s.phase = "quiz";
      if (forced) { s.startAt = now; s.endsAt = now + s.quizMs; }
    } else if (s.phase === "quiz") this.finish();
    else return null;
    return this.changed(true);
  }

  finish() {
    const s = this.s;
    let rows: Row[] = [];
    if (s.game === "relou") {
      const tally: Record<string, number> = {};
      for (const f of Object.values(s.votes)) tally[f] = (tally[f] || 0) + 1;
      const list = s.finals.map((id) => ({ id, votes: tally[id] || 0, at: s.chains[id].at }))
        .sort((a, b) => b.votes - a.votes || a.at - b.at);
      rows = list.map((r, i) => {
        const rank = list.findIndex((x) => x.votes === r.votes) + 1;
        return {
          id: r.id, pseudo: s.players[r.id] ? s.players[r.id].pseudo : "?", rank, votes: r.votes,
          points: r.votes > 0 ? POINTS[rank - 1] || 0 : 0, steps: s.chains[r.id].steps,
          label: `${r.votes} vote${r.votes > 1 ? "s" : ""}`,
        };
      });
    } else if (s.game === "fil") {
      const list = Object.entries(s.scores)
        .filter(([id, sc]) => s.players[id] && !s.players[id].banned && sc.n > 0)
        .map(([id, sc]) => ({ id, ...sc }))
        .sort((a, b) => b.best - a.best || b.good - a.good || a.t - b.t);
      rows = list.map((r, i) => {
        const rank = list.findIndex((x) => x.best === r.best && x.good === r.good && x.t === r.t) + 1;
        return {
          id: r.id, pseudo: s.players[r.id].pseudo, rank, points: r.best > 0 ? POINTS[rank - 1] || 0 : 0,
          label: `Série de ${r.best} · ${r.good}/${r.n}`,
        };
      });
    }
    for (const r of rows) if (s.players[r.id]) s.players[r.id].total += r.points;
    s.last = rows;
    s.lastGame = s.game;
    s.phase = "results";
    s.endsAt = 0;
  }

  /* ---------- Présence ---------- */
  present(): Set<string> {
    const s = this.s, out = new Set<string>();
    for (const id of this.conns.values()) {
      const p = s.players[id];
      if (id !== s.host && p && !p.banned) out.add(id);
    }
    return out;
  }
  /* Joueurs présents qui peuvent voter : il faut au moins une chaîne qui n'est pas la leur. */
  voters(): string[] {
    const s = this.s;
    return [...this.present()].filter((id) => s.finals.some((f) => f !== id));
  }
  uniq(pseudo: string, id: string): string {
    const taken = new Set(Object.entries(this.s.players)
      .filter(([pid, p]) => pid !== id && !p.banned)
      .map(([, p]) => p.pseudo.toLowerCase()));
    if (!taken.has(pseudo.toLowerCase())) return pseudo;
    for (let k = 2; k < 1000; k++) {
      const c = `${pseudo.slice(0, 13)} ${k}`;
      if (!taken.has(c.toLowerCase())) return c;
    }
    return pseudo;
  }

  /* ---------- Vues ---------- */
  view(id: string) {
    const s = this.s;
    if (!s.exists) return { exists: false };
    const isHost = id === s.host, p = s.players[id];
    const role = isHost ? "host" : p && p.banned ? "banned" : p ? "player" : "new";
    const present = this.present();
    const v: any = { exists: true, role, phase: s.phase, round: s.round, game: s.game, endsAt: s.endsAt, startAt: s.startAt, count: present.size };
    if (role === "banned") return v;
    const live = s.phase !== "lobby";
    if (live) v.level = s.level;
    if (s.game === "relou" && live && s.target) {
      const hide = s.hideDef && s.phase === "write";
      v.target = hide ? { m: s.target.m, d: "", i: "", th: s.target.th } : s.target;
      v.start = s.start; v.nFinal = s.finals.length; v.maxLinks = s.maxLinks; v.hideDef = hide;
    }
    if (s.game === "fil" && live) { v.th = s.th; v.cards = s.cards; v.seed = s.seed; v.quizMs = s.quizMs; v.learnMs = s.learnMs; v.nopt = s.nopt; v.qsec = s.qsec; }
    if (s.phase === "vote") v.finals = s.finals.map((f) => ({ fid: f, steps: s.chains[f].steps }));
    if (p) {
      const c = s.chains[id];
      v.me = { pseudo: p.pseudo, total: p.total, chain: c ? (c.final ? "final" : c.hidden ? "hidden" : "late") : "none", steps: c ? c.steps : null, vote: s.votes[id] || "", score: s.scores[id] || null };
    }
    if (s.phase === "results") {
      v.lastGame = s.lastGame;
      v.last = isHost ? s.last : s.last.slice(0, 10);
      if (p) {
        const r = s.last.find((x) => x.id === id);
        v.mine = r ? { rank: r.rank, points: r.points, label: r.label } : null;
      }
    }
    if (isHost) {
      v.all = [...present].map((i) => ({ id: i, pseudo: s.players[i].pseudo, total: s.players[i].total }));
      v.general = Object.values(s.players).filter((q) => !q.banned && q.total > 0)
        .map((q) => ({ pseudo: q.pseudo, total: q.total })).sort((a, b) => b.total - a.total).slice(0, 15);
      if (s.phase === "write") v.nChains = Object.keys(s.chains).length;
      if (s.phase === "vote") { v.votesCast = Object.keys(s.votes).length; v.voters = this.voters().length; }
      if (s.game === "fil" && (s.phase === "countdown" || s.phase === "quiz" || s.phase === "learn")) {
        v.board = [...present].map((i) => {
          const sc = s.scores[i] || { best: 0, good: 0, n: 0, done: false, t: 0 };
          return { id: i, pseudo: s.players[i].pseudo, best: sc.best, good: sc.good, n: sc.n, done: sc.done };
        }).sort((a, b) => b.best - a.best || b.good - a.good);
      }
    }
    return v;
  }

  send(ws: WebSocket, text: string) { try { ws.send(text); } catch (e) { /* connexion fermée */ } }
  sendView(ws: WebSocket, id: string) { this.send(ws, JSON.stringify({ type: "state", now: Date.now(), view: this.view(id) })); }
  broadcast() { for (const [ws, id] of this.conns) this.sendView(ws, id); }
  pushHost() {
    if (this.hostT) return;
    this.hostT = setTimeout(() => {
      this.hostT = 0;
      for (const [ws, id] of this.conns) if (id === this.s.host) this.sendView(ws, id);
    }, 300);
  }

  changed(phase: boolean): null {
    this.save(phase);
    if (phase) this.schedule();
    this.broadcast();
    return null;
  }

  save(now: boolean) {
    if (now) {
      if (this.saveT) clearTimeout(this.saveT);
      this.saveT = 0;
      this.state.storage.put("s", this.s);
      return;
    }
    if (this.saveT) return;
    this.saveT = setTimeout(() => { this.saveT = 0; this.state.storage.put("s", this.s); }, 1500);
  }

  due(): number {
    const s = this.s;
    if (s.phase === "countdown") return s.startAt;
    return TIMED.includes(s.phase) ? s.endsAt : 0;
  }

  schedule() {
    const s = this.s;
    if (!s.exists) return;
    const d = this.due(), expiry = s.touched + DAY;
    this.state.storage.setAlarm(d ? Math.min(d, expiry) : expiry);
  }

  async alarm() {
    const s = this.s, now = Date.now();
    if (!s.exists) return;
    if (now >= s.touched + DAY) {
      if (!this.conns.size) { await this.state.storage.deleteAll(); this.s = fresh(); return; }
      s.touched = now;
    }
    const d = this.due();
    if (d && now >= d - 50) this.advance(now, false);
    else this.schedule();
  }
}

/* Rend une réponse pour /toile/ws/<CODE>, sinon null. */
export function toileFetch(request: Request, env: Env): Promise<Response> | Response | null {
  const m = new URL(request.url).pathname.match(/^\/toile\/ws\/([A-Z0-9]{5})$/);
  if (!m) return null;
  if (request.headers.get("Upgrade") !== "websocket") return new Response("expected a websocket upgrade", { status: 426 });
  return env.TOILE_SALONS.get(env.TOILE_SALONS.idFromName(m[1])).fetch(request);
}
