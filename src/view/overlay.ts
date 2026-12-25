// the words and signs over the 3d jail, as plain html laid over the canvas:
// need bubbles, price tags, "full!", "no beds!", the squabble burst, the arrow
// to trouble at the screen's edge, the arrow to the desk, the "+3" that floats up when coins or a star
// come in, the ring where a pad was bought, the ring that fills over someone the
// warden or a guard stands still by, what a patient says as the nurse treats them,
// and the thumb stick. every element is made
// once and reused; a frame only moves them and changes text that changed.
import { cureOf, followers, hint, HOLD, inCare, isDone, noBed, padVisible, route, SETTLE, wants } from "../engine/sim.ts";
import type { Agent, AnyStation, LevelDef, World } from "../engine/types.ts";
import type { Skin } from "../skins/types.ts";
import type { ScreenPoint } from "./view.ts";

export type Thumb = { ox: number; oy: number; x: number; y: number; r: number } | null;
/** `lift` is how far the warden rides up off the floor (on a unicorn); only his own signs follow it. `sees` is
 * whether no wall hides a spot on the floor */
type View = {
  screen(x: number, h: number, y: number, out: ScreenPoint): ScreenPoint; height: number; lift?(w: World): number; sees?(x: number, y: number): boolean;
};
type S<K extends AnyStation["kind"]> = Extract<AnyStation, { kind: K }>;

/** where a tag may go: above its pad, slid right or left past the warden, below, beside */
const SPOTS = 6;
/** how long each comic shout over a squabble stays up, in ms */
export const SHOUT_MS = 900;
/** how far down a bubble's anchor must be so the whole bubble shows */
const TOP = 40;
/** a ring stacked over a need bubble reaches 70px up (.hold.up), plus a little room to spare */
export const HOLD_UP_MIN = 76;
/** how far right of its anchor a ring beside the bubble reaches (.hold.side: 22px over, 30px wide) */
export const HOLD_SIDE_REACH = 52;
/** a pad's half depth in world units, a tag's gap off it and its clearance round the warden, in pixels */
const PAD_HALF = 20;
/** the middle of a pad and its corners, a little in from the dashes */
const PAD_SPOTS = [[0, 0], [-20, -15], [20, -15], [-20, 15], [20, 15]] as const;
const GAP = 3;
const CLEAR = 4;
/** how long a "+3" floats, how long it keeps counting up before the next one starts, and how long a ring lasts, in milliseconds */
const POP_MS = 900;
const MERGE_MS = 300;
const RING_MS = 600;

interface Slot { el: HTMLElement; x: number; y: number; shown: boolean; key: string; w: number; h: number }
/** `born` is the frame time it was first drawn, or -1 while it waits for that frame */
interface Pop { slot: Slot; kind: "coin" | "star"; n: number; born: number; live: boolean }
interface Ring { slot: Slot; x: number; y: number; born: number; live: boolean }

/** a need they see to themselves that still shows its bubble (a workout): the one they are on their way
 * to have met, or at home one that is low. null for anything else */
export function shownWant(l: LevelDef, a: Agent): string | null {
  if (a.state === "go") {
    const st = l.stations.find((s) => s.id === a.station);
    const n = st?.kind === "facility" ? l.needs.find((x) => x.id === st.need) : undefined;
    return n?.shown ? n.id : null;
  }
  if (a.state !== "home") return null;
  for (const n of l.needs) if (n.shown && a.needs[n.id] < l.threshold) return n.id;
  return null;
}

/** how long a bill a collector banks takes to fly up to the money count, in milliseconds */
export const BANK_MS = 700;
/** one bill on its way from a collector to the money count, with what it carries. `born` -1 waits for its frame */
interface Flight { el: HTMLElement; n: number; x: number; y: number; born: number; live: boolean }

/** `counter` is the money count up top, where a collector's banked bills fly to */
export function createOverlay(root: HTMLElement, counter?: HTMLElement | null) {
  const make = (cls: string, html = ""): Slot => {
    const el = document.createElement("div");
    el.className = cls;
    el.innerHTML = html;
    el.hidden = true;
    root.append(el);
    return { el, x: NaN, y: NaN, shown: false, key: "", w: 0, h: 0 };
  };
  const bubbles = Array.from({ length: 64 }, () => make("bubble"));
  const tags = Array.from({ length: 40 }, () => make("tag", "<b></b><span></span>"));
  const full = make("shout");
  const nobed = make("shout warn");
  // the burst and the "+3" grow and shrink, and that is done to a label inside the slot:
  // a slot is put in its place by a transform, and a scale on it would scale the place too
  const burst = make("burst", "<b></b>");
  const arrow = make("alert-arrow", "<i></i><b>!</b>");
  // the way to the desk while the hint line says to stand behind it, which says it in words
  const toDesk = make("go-arrow", "<i></i><b></b>");
  toDesk.el.setAttribute("aria-hidden", "true");
  const stick = make("stick", "<i></i>");
  // the holds, the player's and each guard's: the sim says who and how far along, this only draws them
  const holds = Array.from({ length: 8 }, () => {
    const s = make("hold");
    s.el.setAttribute("aria-hidden", "true");
    return s;
  });
  // a "+3" is for the eyes: the coin count up top is what gets read out
  const decor = (s: Slot) => {
    s.el.setAttribute("aria-hidden", "true");
    return s;
  };
  const pops = Array.from({ length: 8 }, (): Pop => ({ slot: decor(make("pop", "<b></b>")), kind: "coin", n: 0, born: 0, live: false }));
  // at the nurse's: what the patient says as she treats them, and a twinkle over each one sat up better
  const cure = decor(make("cure", "<b></b>"));
  const sparkles = Array.from({ length: 4 }, () => decor(make("sparkle", "<i></i><i></i><i></i>")));
  /** frames the patient's word was up and the last word said, frames a sparkle was up: for tests */
  const care = { said: 0, word: "", sparkles: 0 };
  const rings = Array.from({ length: 4 }, (): Ring => ({ slot: decor(make("ring")), x: 0, y: 0, born: 0, live: false }));
  const tally = { coins: 0, stars: 0, rings: 0 };
  // a collector banking money: a bill flies from it to the money count, which counts it in when it lands.
  // they fly over the whole page, so they live in its body, out of the jail's clip
  const flights = Array.from({ length: 8 }, (): Flight => {
    const el = document.createElement("div");
    el.className = "bank-fly";
    el.innerHTML = "<b></b>";
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
    (root.ownerDocument?.body ?? root).append(el);
    return { el, n: 0, x: 0, y: 0, born: 0, live: false };
  });
  /** each collector's banked count as last looked at, by id */
  const seenBank = new Map<number, number>();
  /** bills flown and landed, and the coins they brought: for the counter and tests */
  const bank = { flights: 0, landed: 0, coins: 0 };
  const still = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const land = (f: Flight) => {
    f.live = false;
    f.el.hidden = true;
    bank.landed++;
    bank.coins += f.n;
  };
  /** the frames a guard's ring was drawn, and the fullest one seen: for tests */
  const staff = { holds: 0, fill: 0 };
  /** whose heads have a ring this frame */
  const ringed: number[] = [];
  let clock = 0;
  const pt: ScreenPoint = { x: 0, y: 0, on: false };
  const edge: ScreenPoint = { x: 0, y: 0, on: false };
  // per tag: candidate spots (x, y each), placed boxes, and who still needs a spot
  const spots = new Float32Array(tags.length * SPOTS * 2);
  const boxes = new Float32Array(tags.length * 4);
  const order = new Int16Array(tags.length);
  let sizedFor = "";

  const show = (s: Slot, on: boolean) => {
    if (s.shown !== on) {
      s.el.hidden = !on;
      s.shown = on;
    }
  };
  const move = (s: Slot, x: number, y: number) => {
    const rx = Math.round(x), ry = Math.round(y);
    if (rx === s.x && ry === s.y) return;
    s.x = rx;
    s.y = ry;
    s.el.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
  };
  const label = (s: Slot, key: string, write: () => void) => {
    if (s.key === key) return;
    s.key = key;
    write();
  };

  /** a slot to use: one that is free, or else the one that has been up the longest */
  const take = <T extends { born: number; live: boolean }>(pool: T[]) => pool.find((p) => !p.live) ?? pool.reduce((a, b) => (a.born <= b.born ? a : b));

  /** coins or stars came in: a "+n" floats up off the warden. more of the same
   * a moment later counts up on the one already floating */
  function gain(kind: "coin" | "star", n: number) {
    tally[kind === "coin" ? "coins" : "stars"] += n;
    const fresh = pops.find((p) => p.live && p.kind === kind && (p.born < 0 || clock - p.born < MERGE_MS));
    if (fresh) {
      fresh.n += n;
      return;
    }
    const p = take(pops);
    p.kind = kind;
    p.n = n;
    p.born = -1;
    p.live = true;
  }

  /** a pad was bought: a ring pops where it stood, at a spot in the world */
  function ring(x: number, y: number) {
    tally.rings++;
    const r = take(rings);
    r.x = x;
    r.y = y;
    r.born = -1;
    r.live = true;
  }

  function update(
    w: World, l: LevelDef, view: View, skin: Skin, words: { full: string; noBed: string; cure?: Record<string, string> }, thumb: Thumb, cssW: number,
    cssH: number, now: number,
  ) {
    // need bubbles over heads: waiting at home, in the warden's line, and on the way
    // to the seat, so it always shows where someone wants to go until they get there
    let b = 0;
    for (const a of w.agents) {
      if (b >= bubbles.length) break;
      const asking = (a.state === "home" && a.rest >= SETTLE) || a.state === "follow" || a.state === "go";
      if (a.kind !== "agent" || !asking) continue;
      // sick comes first: they cannot go anywhere else until the nurse has seen them
      const need = a.sick ? "sick" : isDone(l, a) ? "done" : wants(l, a, true) ?? shownWant(l, a);
      if (!need) continue;
      view.screen(a.x, view.height + 6, a.y, pt);
      if (!pt.on) continue;
      const s = bubbles[b++];
      label(s, need, () => (s.el.dataset.need = need));
      // a bubble sits above its head; near the top edge it stays on screen
      move(s, pt.x, Math.max(pt.y, TOP));
      show(s, true);
    }
    for (; b < bubbles.length; b++) show(bubbles[b], false);

    // price tags: up off the pad's far edge. a tag that would cover the warden
    // slides sideways past him, or goes below or beside the pad, taking the first spot that covers
    // neither the warden nor a tag already placed.
    const me = w.agents[0], up = view.lift?.(w) ?? 0;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    // A torso point is not enough at a low angle or close zoom: protect the
    // standing model envelope, including the head and cap, from every direction.
    for (let x = -1; x <= 1; x += 2)
      for (let z = -1; z <= 1; z += 2)
        for (let h = 0; h <= 1; h++) {
          view.screen(me.x + x * view.height / 3, up + h * (view.height + 2), me.y + z * view.height / 3, pt);
          left = Math.min(left, pt.x); right = Math.max(right, pt.x);
          top = Math.min(top, pt.y); bottom = Math.max(bottom, pt.y);
        }
    const screenKey = `${cssW}x${cssH}`;
    let n = 0, placed = 0, waiting = 0;
    for (const p of l.pads) {
      if (n >= tags.length || !padVisible(w, p)) continue;
      view.screen(p.at.x, 2, p.at.y, pt);
      // `on` runs 40px past the edge, for bubbles. a tag kept in from out there would stand where there is no
      // pad to walk to, so a pad is in view only when its middle is, and some of it shows past the walls
      if (!pt.on || !within(pt) || !shows(p.at.x, p.at.y)) continue;
      const k = n, s = tags[n++];
      const ready = w.rank >= (p.rank ?? 0);
      const price = ready ? String(p.cost - (w.paid[p.id] ?? 0)) : `lv ${p.rank}`;
      label(s, `${ready}:${price}:${p.label}`, () => {
        s.el.classList.toggle("locked", !ready);
        s.el.firstElementChild!.textContent = price;
        s.el.lastElementChild!.textContent = p.label ?? "";
        s.w = 0;
      });
      show(s, true);
      // measure once per text and per screen size (the css shrinks tags on small screens)
      if (!s.w || sizedFor !== screenKey) {
        s.w = s.el.offsetWidth;
        s.h = s.el.offsetHeight;
      }
      // the candidate spots: above, above slid right or left of the warden, below, left, right
      view.screen(p.at.x, 2, p.at.y - PAD_HALF, edge);
      const c = k * SPOTS * 2, top = edge.y - s.h - GAP;
      spots[c] = pt.x - s.w / 2;
      spots[c + 1] = top;
      spots[c + 2] = right + CLEAR * 2;
      spots[c + 3] = top;
      spots[c + 4] = left - CLEAR * 2 - s.w;
      spots[c + 5] = top;
      view.screen(p.at.x, 2, p.at.y + PAD_HALF, edge);
      spots[c + 6] = pt.x - s.w / 2;
      spots[c + 7] = edge.y + GAP;
      view.screen(p.at.x - PAD_HALF * 1.3, 2, p.at.y, edge);
      spots[c + 8] = edge.x - s.w - GAP;
      spots[c + 9] = pt.y - s.h / 2;
      view.screen(p.at.x + PAD_HALF * 1.3, 2, p.at.y, edge);
      spots[c + 10] = edge.x + GAP;
      spots[c + 11] = pt.y - s.h / 2;
      // Judge the actual clamped, rounded position. Moving it inside the screen
      // after testing could put it back over the character or another label.
      for (let j = 0; j < SPOTS; j++) {
        const i = c + j * 2;
        spots[i] = Math.round(Math.max(0, Math.min(cssW - s.w, spots[i])));
        spots[i + 1] = Math.round(Math.max(0, Math.min(cssH - s.h, spots[i + 1])));
      }
      if (coversWarden(spots[c], spots[c + 1], s) || hitsPlaced(spots[c], spots[c + 1], s)) order[waiting++] = k;
      else keep(k, 0);
    }
    // the ones in the warden's way pick from what is left
    for (let i = 0; i < waiting; i++) {
      const k = order[i], s = tags[k];
      let pick = -1;
      for (let j = 0; j < SPOTS && pick < 0; j++) {
        const x = spots[k * SPOTS * 2 + j * 2], y = spots[k * SPOTS * 2 + j * 2 + 1];
        if (!coversWarden(x, y, s) && !hitsPlaced(x, y, s)) pick = j;
      }
      // At an extreme angle there may be no legible slot. The pad remains;
      // its label returns when the camera moves and there is room for it.
      if (pick < 0) show(s, false);
      else keep(k, pick);
    }
    sizedFor = screenKey;
    for (; n < tags.length; n++) show(tags[n], false);

    function within(q: ScreenPoint) {
      return q.x >= 0 && q.y >= 0 && q.x <= cssW && q.y <= cssH;
    }
    /** the middle of a pad, or a corner of it, on the screen with no wall in front */
    function shows(x: number, y: number) {
      return !view.sees || PAD_SPOTS.some(([dx, dy]) => within(view.screen(x + dx, 2, y + dy, edge)) && view.sees!(x + dx, y + dy));
    }
    function coversWarden(x: number, y: number, s: Slot) {
      return left < x + s.w + CLEAR && right > x - CLEAR && top < y + s.h + CLEAR && bottom > y - CLEAR;
    }
    function hitsPlaced(x: number, y: number, s: Slot) {
      for (let i = 0; i < placed; i++) {
        const b = i * 4;
        if (x < boxes[b] + boxes[b + 2] && x + s.w > boxes[b] && y < boxes[b + 1] + boxes[b + 3] && y + s.h > boxes[b + 1]) return true;
      }
      return false;
    }
    function keep(k: number, j: number) {
      const s = tags[k];
      const x = spots[k * SPOTS * 2 + j * 2];
      const y = spots[k * SPOTS * 2 + j * 2 + 1];
      move(s, x, y);
      const b = placed++ * 4;
      boxes[b] = x;
      boxes[b + 1] = y;
      boxes[b + 2] = s.w;
      boxes[b + 3] = s.h;
    }

    // a full line over the warden; no beds over the desk
    const isFull = followers(w, me).length >= w.lineMax;
    if (isFull) {
      view.screen(me.x, up + view.height + 16, me.y, pt);
      label(full, words.full, () => (full.el.textContent = words.full));
      move(full, pt.x, pt.y);
    }
    show(full, isFull);
    const stalled = noBed(w, l);
    const desk = l.stations.find((s) => s.kind === "checkin") as S<"checkin"> | undefined;
    if (stalled && desk) {
      view.screen(desk.prop.x + desk.prop.w / 2, 30, desk.prop.y + desk.prop.h / 2, pt);
      label(nobed, words.noBed, () => (nobed.el.textContent = words.noBed));
      move(nobed, pt.x, pt.y);
    }
    show(nobed, stalled && !!desk);
    // a brand new warden starts out of sight of the desk the first hint names: an arrow shows the way
    // until he stands there. over the spot when it is in view and nothing is in the way; until then at the
    // edge of the screen, pointing to the next corner of the way he can walk there, so never into a wall
    const lost = !!desk && hint(w, l).key === "checkin" && Math.hypot(me.x - desk.at.x, me.y - desk.at.y) > desk.r;
    if (lost && desk) {
      const next = route(w, l, me, desk.at)[0] ?? desk.at;
      const straight = Math.hypot(next.x - desk.at.x, next.y - desk.at.y) < 1;
      if (!straight || !pointTo(toDesk, desk.at.x, desk.at.y)) pointTo(toDesk, next.x, next.y, false);
    }
    show(toDesk, lost);

    // what just came in, over the warden's head, and a ring where a pad was bought.
    // the css floats and fades them; here they are placed, counted up and put away
    clock = now;
    view.screen(me.x, up + view.height + 8, me.y, pt);
    for (const p of pops) {
      if (p.live && p.born < 0) p.born = now;
      if (p.live && now - p.born >= POP_MS) p.live = false;
      if (p.live) {
        const s = p.slot;
        label(s, `${p.kind}:${p.n}`, () => {
          s.el.classList.toggle("star", p.kind === "star");
          s.el.firstElementChild!.textContent = `+${p.n}`;
        });
        move(s, pt.x, pt.y);
      }
      show(p.slot, p.live);
    }
    for (const r of rings) {
      if (r.live && r.born < 0) r.born = now;
      if (r.live && now - r.born >= RING_MS) r.live = false;
      if (r.live) {
        view.screen(r.x, 2, r.y, pt);
        move(r.slot, pt.x, pt.y);
      }
      show(r.slot, r.live && pt.on);
    }

    // a collector just banked money: a bill leaves it for the money count up top. one seen for the first
    // time (a reload, another jail) has banked nothing new yet. with less motion it goes straight in
    const from = root.getBoundingClientRect?.() ?? { left: 0, top: 0 }, to = counter?.getBoundingClientRect();
    for (const a of w.agents) {
      if (a.kind !== "collector") continue;
      const n = a.banked ?? 0, was = seenBank.get(a.id);
      seenBank.set(a.id, n);
      if (was === undefined || n <= was) continue;
      if (still?.matches || !to) {
        bank.landed++;
        bank.coins += n - was;
        continue;
      }
      view.screen(a.x, view.height * 0.6, a.y, pt);
      const f = flights.find((x) => !x.live) ?? flights.reduce((p, q) => (p.born <= q.born ? p : q));
      if (f.live) land(f);
      f.n = n - was;
      f.x = from.left + Math.max(0, Math.min(cssW, pt.x));
      f.y = from.top + Math.max(0, Math.min(cssH, pt.y));
      f.born = now;
      f.live = true;
      f.el.firstElementChild!.textContent = `+${f.n}`;
      bank.flights++;
    }
    for (const f of flights) {
      if (!f.live) continue;
      const k = Math.min(1, (now - f.born) / BANK_MS);
      if (k >= 1 || !to) {
        land(f);
        continue;
      }
      // up and over to the count, quick at the end, as if it were dropped in
      const ease = k * k, tx = to.left + 14, ty = to.top + to.height / 2;
      const x = f.x + (tx - f.x) * ease, y = f.y + (ty - f.y) * ease - Math.sin(k * Math.PI) * 50;
      f.el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) scale(${1 - 0.35 * k})`;
      f.el.hidden = false;
    }

    // standing still by someone, the player or a guard: a ring over their head fills as the sim's hold
    // does, and is gone the moment it ends. it reads the sim and never times anything, so a pause holds
    // it still. the player's first, then each guard's with its own
    let h = 0;
    // one ring over a head: when the player and a guard hold the same one, the player's is the one drawn
    ringed.length = 0;
    const holdRing = (g: { id: number; t: number } | null | undefined, by: string) => {
      const held = g ? w.agents.find((a) => a.id === g.id) : undefined;
      if (!g || !held || h >= holds.length || ringed.includes(g.id)) return;
      ringed.push(g.id);
      view.screen(held.x, view.height + 6, held.y, pt);
      if (!pt.on) return;
      const s = holds[h++];
      const fill = String(Math.round(Math.min(1, g.t / HOLD) * 100));
      // a resident at home has a need bubble there already: the ring sits above it, or
      // beside it when above would run off the top of the screen
      const home = held.state === "home";
      const up = home && pt.y >= HOLD_UP_MIN, side = home && !up;
      // beside goes to the right of the bubble, or to its left near the right edge
      const left = side && pt.x + HOLD_SIDE_REACH > cssW;
      move(s, pt.x, Math.max(pt.y, TOP));
      label(s, `${by}:${fill}:${up}:${side}:${left}`, () => {
        s.el.style.setProperty("--fill", `${fill}%`);
        s.el.dataset.fill = fill;
        s.el.dataset.by = by;
        s.el.classList.toggle("up", up);
        s.el.classList.toggle("side", side);
        s.el.classList.toggle("left", left);
      });
      show(s, true);
      if (by !== "player") {
        staff.holds++;
        staff.fill = Math.max(staff.fill, Number(fill));
      }
    };
    holdRing(w.grab, "player");
    for (const a of w.agents) if (a.kind !== "player" && a.grab) holdRing(a.grab, a.kind);
    for (; h < holds.length; h++) show(holds[h], false);

    // the nurse treating someone: what they say, over their bed, for as long as she is at it
    const nu = w.nurse, patient = nu && nu.patient >= 0 && nu.t > 0 ? w.agents.find((a) => a.id === nu.patient) : undefined;
    const said = patient ? words.cure?.[cureOf(l, patient)] : undefined;
    let saying = false;
    if (patient && said) {
      view.screen(patient.x, view.height, patient.y, pt);
      if (pt.on) {
        label(cure, said, () => (cure.el.firstElementChild!.textContent = said));
        move(cure, pt.x, Math.max(pt.y, TOP));
        saying = true;
        care.said++;
        care.word = said;
      }
    }
    show(cure, saying);
    // and a twinkle over each one she has seen, sat up in bed until they are well
    let k = 0;
    for (const a of w.agents) {
      if (k >= sparkles.length || a.treat === undefined || !inCare(l, a)) continue;
      view.screen(a.x, view.height, a.y, pt);
      if (!pt.on) continue;
      move(sparkles[k], pt.x, Math.max(pt.y, TOP));
      show(sparkles[k++], true);
      care.sparkles++;
    }
    for (; k < sparkles.length; k++) show(sparkles[k], false);

    // trouble: a burst over the squabble, an arrow pointing to it from the edge
    const al = w.alert;
    // the arrow only points the way to a squabble off the screen; one in view has its shout
    let pointing = false;
    if (al) {
      // over the doorway, where the view draws the two squaring up, not over their bunks
      view.screen(al.x, view.height + 10, al.y, pt);
      // comic shouts, a new one every so often, like a cartoon fight
      const shouts = skin.shouts?.length ? skin.shouts : [skin.squabble];
      const said = shouts[Math.floor(now / SHOUT_MS) % shouts.length];
      label(burst, said, () => (burst.el.firstElementChild!.textContent = said));
      move(burst, pt.x, pt.y);
      show(burst, pt.on);
      pointing = !pointTo(arrow, al.x, al.y);
    } else show(burst, false);
    show(arrow, pointing);

    /** an arrow to a spot on the floor: when it is in view and `over`, over it pointing down (or under it
     * pointing up, with no room above), or else at the edge of the screen pointing the way to it. says
     * whether it is in view */
    function pointTo(s: Slot, x: number, y: number, over = true) {
      view.screen(x, 0, y, pt);
      const edge = 34, up = pt.y - 70 > edge;
      const inView = pt.on && pt.x > edge && pt.y > edge && pt.x < cssW - edge && pt.y < cssH - edge;
      let angle = (up ? 1 : -1) * Math.PI / 2, ax = pt.x, ay = pt.y + (up ? -70 : 70);
      if (!inView || !over) {
        const cx = cssW / 2, cy = cssH / 2;
        angle = Math.atan2(pt.y - cy, pt.x - cx);
        const reach = Math.min(Math.abs((cx - edge) / Math.cos(angle) || Infinity), Math.abs((cy - edge) / Math.sin(angle) || Infinity));
        ax = cx + Math.cos(angle) * reach;
        ay = cy + Math.sin(angle) * reach;
      }
      move(s, ax, ay);
      const deg = String(Math.round((angle * 180) / Math.PI));
      label(s, deg, () => (s.el.style.setProperty("--turn", `${deg}deg`)));
      return inView;
    }

    // the thumb stick where the finger went down
    if (thumb) {
      move(stick, thumb.ox, thumb.oy);
      const kx = Math.round(thumb.x - thumb.ox), ky = Math.round(thumb.y - thumb.oy);
      label(stick, `${kx},${ky}`, () => (stick.el.style.setProperty("--knob", `translate(${kx}px, ${ky}px)`)));
    }
    show(stick, !!thumb);
  }

  /** another world from here on: what was floating up off the last one goes, the count of all shown stays */
  function reset() {
    for (const p of pops) p.live = false;
    for (const r of rings) r.live = false;
    for (const f of flights) {
      f.live = false;
      f.el.hidden = true;
    }
    seenBank.clear();
  }

  /** coins already in the world's money that the count up top has not been shown yet: bills in the air,
   * and any a collector banked since the last look. the count shows the money less these */
  function pending(w: World) {
    let n = 0;
    for (const f of flights) if (f.live) n += f.n;
    for (const a of w.agents) {
      const was = a.kind === "collector" ? seenBank.get(a.id) : undefined;
      if (was !== undefined) n += Math.max(0, (a.banked ?? 0) - was);
    }
    return n;
  }

  return {
    update, gain, ring, reset, pending, shown: () => ({ ...tally }), staffHolds: () => ({ ...staff }), careShown: () => ({ ...care }),
    banking: () => ({ ...bank, flying: flights.filter((f) => f.live).length }),
    dispose: () => flights.forEach((f) => f.el.remove()),
  };
}
