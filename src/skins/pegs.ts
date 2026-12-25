// peg people: a capsule body, a round blank head, arms with hands
// and legs in the colour of their pants. grey shirt and jeans until intake, with
// metal cuffs on the wrists; an orange jumpsuit after. the warden in blue with a
// cap and a badge, each kind of helper its own colour and hat. every pose is
// worked out here from the character's state and how far it has walked, so feet
// plant instead of sliding.
import { CapsuleGeometry, CylinderGeometry, Euler, SphereGeometry, Vector3 } from "three";
import type { Model, Palette, Part, Pose, Put, Skin } from "./types.ts";

const HIP = 6;
// slim, not round ("why am i so fat")
const BODY_R = 4.2;
// the same height as before slimming, so shoulders, hands and a carried tray stay where they were
const BODY_LEN = 8;
const BODY_H = BODY_LEN + BODY_R * 2;
const HEAD_R = 4.6;
const STRIDE = 22;
const TAU = Math.PI * 2;

const hex = (s: string) => parseInt(s.slice(1), 16);
// how the whole body sits, shared rather than made fresh every frame
const STANDING = { lift: 0, pitch: 0 } as const;
const SITTING = { lift: 1, pitch: 0 } as const;
const LYING = { lift: 9, pitch: -Math.PI / 2 } as const;
/** heads come in a few warm tones */
const HEADS = ["#f1d3a8", "#e6bb8e", "#d49f74", "#f6dcc0", "#c58b5f", "#a8714a"].map(hex);
const GREY = hex("#b9bec7");
const ORANGE = hex("#ff8a3d");
const BEANIE = hex("#e8672a");
const CROSS = hex("#e9877a");
const JEANS = hex("#4d6a9a");
const METAL = hex("#c5ced8");
const BADGE = hex("#ffcf33");
// the riot guard's kit: a round light-blue shield and a bright whistle
const SHIELD = hex("#8fd0f2");
const WHISTLE = hex("#ff5a5f");
/** the nurse's little heart: red, and never a cross */
export const HEART = hex("#e5383b");
// the gym: a steel bar with blue weights on it, and red gloves at the bag
const BAR = hex("#9aa3ad");
const PLATE = hex("#4f63d8");
const GLOVE = hex("#e5484d");
/** how fast legs go round on a treadmill, and fists at the bag, in radians a second */
const RUN_RATE = 11;
const PUNCH_RATE = 8;
/** an arm lifting a barbell: from the chest (about level) up over the head and back, every couple of seconds */
export const liftPitch = (t: number) => -1.45 - 1.55 * (0.5 - 0.5 * Math.cos(t * 2.6));
export const DRESS: Record<string, { body: number; hat: number; pants: number }> = {
  player: { body: hex("#3f6fd8"), hat: hex("#22325a"), pants: hex("#22325a") },
  escort: { body: hex("#6b778c"), hat: hex("#2f3a4d"), pants: hex("#2f3a4d") },
  carrier: { body: hex("#f4f1ea"), hat: hex("#ffffff"), pants: hex("#8a8f99") },
  clerk: { body: hex("#e0a040"), hat: hex("#2f8f6a"), pants: hex("#5a4a3a") },
  cleaner: { body: hex("#2fb39a"), hat: hex("#1f6f60"), pants: hex("#1f6f60") },
  collector: { body: hex("#4caf50"), hat: hex("#1e5e2a"), pants: hex("#5b4636") },
  // the riot guard: purple, with a white helmet
  calmer: { body: hex("#7a5cc7"), hat: hex("#f4f6fa"), pants: hex("#3d2f6b") },
  // the nurse: pink scrubs and a white cap with a red heart on it
  nurse: { body: hex("#ff9db4"), hat: hex("#ffffff"), pants: hex("#d9647f") },
};
/** how long an arm is, shoulder to wrist, before scaling */
export const ARM = 7;
const reach = new Vector3(), turn = new Euler();

// what the nurse treats with: a little syringe of blue medicine, a pink bottle, a white bandage roll, an ice pack
const SYRINGE = hex("#eef6ff"), DOSE = hex("#8fd3f4"), BOTTLE = hex("#ff8fc8"), WHITE = hex("#ffffff"), ICE = hex("#8fd3f4");
/** the thing held out in the hand at (x, y, z), pointing forward. a shot is a barrel, its needle and a
 * plunger; medicine a bottle with a cap; a bandage a roll; ice a flat pack. nothing for anything else */
function tool(kind: string, x: number, y: number, z: number, s: number, put: Put) {
  if (kind === "shot") {
    put("hat", x, y, z + 1.5 * s, Math.PI / 2, 0, 0, 0.9 * s, 4.6 * s, 0.9 * s, SYRINGE);
    put("hat", x, y, z + 4.6 * s, Math.PI / 2, 0, 0, 0.22 * s, 2.4 * s, 0.22 * s, METAL);
    put("dot", x, y, z - 1.2 * s, 0, 0, 0, 0.8 * s, 0.8 * s, 0.5 * s, DOSE);
  } else if (kind === "medicine") {
    put("hat", x, y + 1.4 * s, z + 0.8 * s, 0, 0, 0, 1.3 * s, 3 * s, 1.3 * s, BOTTLE);
    put("dot", x, y + 3.2 * s, z + 0.8 * s, 0, 0, 0, 0.9 * s, 0.6 * s, 0.9 * s, WHITE);
  } else if (kind === "bandage") {
    put("hat", x, y, z + 1.2 * s, 0, 0, Math.PI / 2, 1.6 * s, 2.2 * s, 1.6 * s, WHITE);
  } else if (kind === "ice") {
    put("dot", x, y, z + 1.4 * s, 0, 0, 0, 2.4 * s, 0.9 * s, 1.8 * s, ICE);
  }
}

function pose(p: Pose, put: Put) {
  const s = p.kind === "player" ? 1.15 : p.kind === "agent" ? 1 : 1.08;
  const dress = DRESS[p.kind];
  const body = dress?.body ?? (p.uniform ? ORANGE : GREY);
  const skin = HEADS[p.look % HEADS.length];
  // upset looks as red in the face as cross; the view adds a little grey cloud over it
  const head = p.mood === "cross" || p.mood === "upset" ? CROSS : skin;
  const pants = dress?.pants ?? (p.uniform ? ORANGE : JEANS);
  const a = (p.walk / STRIDE) * TAU;
  const walking = p.action === "walk";
  // on a treadmill the legs go round on the clock, not on distance walked: it goes nowhere
  const running = p.action === "run";
  const swing = walking ? Math.sin(a) : running ? Math.sin(p.t * RUN_RATE) : 0;
  // a squabble is a hop on the spot, cartoon style
  const bob = walking ? Math.abs(Math.cos(a)) * 1.3 : running ? Math.abs(Math.cos(p.t * RUN_RATE)) * 1.8
    : p.action === "fight" ? Math.abs(Math.sin(p.t * 9)) * 3 : 0;
  const breathe = p.action === "sleep" ? Math.sin(p.t * 1.3) * 0.03 : walking || running ? 0 : Math.sin(p.t * 2.2) * 0.02;
  const jitter = p.action === "fight" ? Math.sin(p.t * 38) * 1.2 : 0;
  const sitting = p.action === "sit" || p.action === "eat";
  // upright when walking (she asked why her head pushed forward); only a mop leans
  const lean = p.action === "clean" ? 0.25 : 0;
  const hip = (HIP + bob) * s;

  // legs from the hips: swinging opposite, out in front when sitting
  for (const side of [-1, 1]) {
    const pitch = sitting ? -1.45 : p.action === "sleep" ? 0 : -swing * (running ? 1.25 : 1.0) * side;
    put("limb", side * 2.5 * s + jitter, hip, 0, pitch, 0, 0, s, s, s, pants);
  }
  // the body, leaning into the walk, breathing when still
  const top = hip + BODY_H * s * (1 + breathe);
  put("body", jitter, hip + (BODY_H * s * (1 + breathe)) / 2, 0, lean, 0, 0, s, s * (1 + breathe), s, body);
  // the pants: a short band round the hips, unless it is all one jumpsuit
  if (pants !== body) put("hat", jitter, hip + 2.6 * s, Math.sin(lean) * 2.6 * s, lean, 0, 0, BODY_R * 1.04 * s, 5.2 * s, BODY_R * 1.04 * s, pants);
  // a badge on a guard's chest
  if (p.kind === "player" || p.kind === "escort")
    put("dot", jitter + 2 * s, top - 6 * s, BODY_R * s + Math.sin(lean) * BODY_H * s * 0.6, lean, 0, 0, 1.3 * s, 1.3 * s, 0.6 * s, BADGE);
  // a riot guard's whistle, hanging on its chest
  if (p.kind === "calmer")
    put("dot", jitter - 1.8 * s, top - 5 * s, BODY_R * s + Math.sin(lean) * BODY_H * s * 0.6 + 0.4 * s, lean, 0, 0, 1.5 * s, 0.9 * s, 1.1 * s, WHISTLE);
  // the head, a little forward with the lean. no face: she likes them blank
  const hy = top + HEAD_R * s * 0.8, hz = Math.sin(lean) * BODY_H * s * 0.9;
  put("head", jitter, hy, hz, 0, 0, 0, s, s, s, head);

  // arms from the shoulders
  const shoulder = top - 4 * s, sz = Math.sin(lean) * BODY_H * s * 0.7;
  for (const side of [-1, 1]) {
    let pitch = swing * 0.95 * side, yaw = 0, roll = side * 0.18;
    if (p.carry > 0) pitch = -1.35;
    else if (p.action === "eat") pitch = side > 0 ? -1.6 - Math.abs(Math.sin(p.t * 5)) * 0.8 : -0.9;
    else if (p.action === "clean") (pitch = -0.8), (yaw = Math.sin(p.t * 8) * 0.6);
    // windmill punches, one arm then the other
    else if (p.action === "fight") pitch = -1.7 + Math.sin(p.t * 14 + (side > 0 ? Math.PI : 0)) * 1.1;
    else if (p.action === "wash") (pitch = -2.9), (roll = side * (0.5 + Math.sin(p.t * 9) * 0.3));
    else if (p.action === "sleep") pitch = 0;
    // a barbell up over the head and back down to the chest, both arms together
    else if (p.action === "lift") (pitch = liftPitch(p.t)), (roll = side * 0.32);
    // jabs at the bag, one arm then the other, straight out in front
    else if (p.action === "punch") pitch = -0.9 - 0.68 * Math.max(0, Math.sin(p.t * PUNCH_RATE + (side > 0 ? Math.PI : 0)));
    // treating: one hand held out to the patient with what she treats them with, a little dab with it
    else if (p.action === "treat") pitch = side > 0 ? -1.25 + Math.sin(p.t * (p.hold === "shot" ? 7 : 3)) * 0.12 : -0.35;
    else if (!walking && !running) pitch = Math.sin(p.t * 1.6 + side) * 0.05;
    const ax = side * (BODY_R + 1.2) * s + jitter, as = s * 0.85;
    put("limb", ax, shoulder, sz, pitch, yaw, roll, as, as, as, body);
    // a hand at the end of the arm (a red boxing glove at the bag); a cuff on the wrist until intake
    const hand = (along: number) => reach.set(0, -along * as, 0).applyEuler(turn.set(pitch, yaw, roll));
    hand(ARM + 0.4);
    const glove = p.action === "punch";
    put("dot", ax + reach.x, shoulder + reach.y, sz + reach.z, 0, 0, 0, (glove ? 2.9 : 2.1) * s, (glove ? 2.7 : 2.1) * s, (glove ? 3.1 : 2.1) * s, glove ? GLOVE : skin);
    if (p.action === "treat" && side > 0) tool(p.hold ?? "", ax + reach.x, shoulder + reach.y, sz + reach.z, s, put);
    // the barbell across both hands: a bar, and a round weight on each end
    if (p.action === "lift" && side > 0) {
      const bx = jitter, by = shoulder + reach.y, bz = sz + reach.z, half = ax + reach.x + 4 * s;
      put("hat", bx, by, bz, 0, 0, Math.PI / 2, 0.7 * s, half * 2, 0.7 * s, BAR);
      for (const end of [-1, 1]) put("hat", bx + end * half, by, bz, 0, 0, Math.PI / 2, 3.6 * s, 1.8 * s, 3.6 * s, PLATE);
    }
    // a riot guard holds a small round shield in its left hand, flat side out
    if (p.kind === "calmer" && side < 0)
      put("dot", ax + reach.x - 1.6 * s, shoulder + reach.y + 1 * s, sz + reach.z + 1.6 * s, 0, 0, 0, 3.6 * s, 4.2 * s, 0.9 * s, SHIELD);
    if (p.kind === "agent" && !p.uniform) {
      hand(ARM - 1.6);
      put("dot", ax + reach.x, shoulder + reach.y, sz + reach.z, pitch, yaw, roll, 2.3 * s, 1.1 * s, 2.3 * s, METAL);
    }
  }

  // hats
  const ht = hy + HEAD_R * s * 0.7;
  if (p.kind === "player" || p.kind === "escort") {
    put("hat", jitter, ht, hz, 0, 0, 0, 4.9 * s, 2.6 * s, 4.9 * s, dress.hat);
    put("hat", jitter, ht - 1.1 * s, hz + 2.6 * s, 0, 0, 0, 3.2 * s, 0.6 * s, 2.4 * s, dress.hat);
  } else if (p.kind === "carrier") {
    put("hat", jitter, ht + 2.2 * s, hz, 0, 0, 0, 4.1 * s, 5 * s, 4.1 * s, dress.hat);
    put("hat", jitter, ht + 5 * s, hz, 0, 0, 0, 5 * s, 2.4 * s, 5 * s, dress.hat);
  } else if (p.kind === "clerk") {
    put("hat", jitter, ht - 1.2 * s, hz, 0, 0, 0, 4.85 * s, 1.4 * s, 4.85 * s, dress.hat);
    put("hat", jitter, ht - 1.6 * s, hz + 2.8 * s, 0, 0, 0, 3.2 * s, 0.5 * s, 2.4 * s, dress.hat);
  } else if (p.kind === "collector") {
    // a green cap with its peak turned round to the back
    put("hat", jitter, ht - 0.9 * s, hz, 0, 0, 0, 4.85 * s, 1.8 * s, 4.85 * s, dress.hat);
    put("hat", jitter, ht - 1.4 * s, hz - 2.8 * s, 0, 0, 0, 3.2 * s, 0.5 * s, 2.4 * s, dress.hat);
  } else if (p.kind === "cleaner") {
    put("hat", jitter, ht - 1.4 * s, hz, 0, 0, 0, 4.8 * s, 1.6 * s, 4.8 * s, dress.hat);
  } else if (p.kind === "nurse") {
    // a small white cap with a red heart on the front: two round tops and a point
    put("hat", jitter, ht + 0.1 * s, hz, 0, 0, 0, 4.7 * s, 2.8 * s, 4.7 * s, dress.hat);
    put("dot", jitter - 0.7 * s, ht - 0.2 * s, hz + 4.6 * s, 0, 0, 0, 0.95 * s, 0.95 * s, 0.4 * s, HEART);
    put("dot", jitter + 0.7 * s, ht - 0.2 * s, hz + 4.6 * s, 0, 0, 0, 0.95 * s, 0.95 * s, 0.4 * s, HEART);
    put("dot", jitter, ht - 1 * s, hz + 4.6 * s, 0, 0, Math.PI / 4, 1 * s, 1 * s, 0.4 * s, HEART);
  } else if (p.kind === "calmer") {
    // a round-topped helmet: a deep crown down over the top of the head, and a rim all the way round
    put("hat", jitter, ht - 0.3 * s, hz, 0, 0, 0, 5.2 * s, 3.4 * s, 5.2 * s, dress.hat);
    put("hat", jitter, ht - 1.9 * s, hz, 0, 0, 0, 5.8 * s, 0.7 * s, 5.8 * s, dress.hat);
  } else if (p.uniform) {
    put("hat", jitter, ht - 0.6 * s, hz, 0, 0, 0, 4.7 * s, 2.2 * s, 4.7 * s, BEANIE);
  }
}

export const model: Model = {
  parts: {
    body: () => new CapsuleGeometry(BODY_R, BODY_LEN, 6, 14),
    head: () => new SphereGeometry(HEAD_R, 16, 12),
    // a limb hangs from its top, so turning it swings it from the hip or shoulder
    limb: () => new CapsuleGeometry(2, 3, 4, 8).translate(0, -3.5, 0),
    // a unit cylinder, sized by each hat
    hat: () => new CylinderGeometry(1, 1, 1, 16),
    // a unit ball, for hands, cuffs and badges
    dot: () => new SphereGeometry(1, 10, 8),
  } satisfies Record<Part, unknown>,
  // hats: up to three of a character's own, and a barbell's bar and two weights while lifting
  perCharacter: { body: 1, head: 1, limb: 4, hat: 6, dot: 7 },
  pose,
  root: (p) => (p.action === "sleep" ? LYING : p.action === "sit" || p.action === "eat" ? SITTING : STANDING),
  carryAt: { forward: 9, up: 21, step: 2.6 },
  height: HIP + BODY_H + HEAD_R * 2 + 4,
};

const light: Palette = {
  background: "#e6efe4",
  hall: "#efe6d6",
  floors: {
    block: "#e4e0ee", cell: "#f0e3f5", canteen: "#ffe3c2", kitchen: "#dcedf4",
    washroom: "#d2eef6", intake: "#f2e8cd", release: "#dcf1d6", care: "#d6eee3", gym: "#f6dcd0",
  },
  locked: "#b9b4ab",
  wall: "#9aa6cf",
  wood: "#d9a066",
  metal: "#c5ced8",
  porcelain: "#ffffff",
  // jail bunks: a plain grey mattress and a dull pillow, nothing dream house
  bed: "#8f97a3",
  pillow: "#d6dade",
  road: "#a9adb7",
  roadLine: "#ffffff",
  spot: "#c3dbf2",
  // the warden's own blue, deep enough to stand out on the spot
  feet: "#2f4fa8",
  // the yellow of the arrow to the desk: this way
  way: "#f2b84b",
  pad: "#2fa35f",
  padLocked: "#9b95a3",
  padFill: "#5fd08a",
  label: "#7d6f5e",
  // money is green bills, the name stays coin with the rest of the code
  coin: "#6cc070",
  tray: "#e8eef4",
  food: ["#ff9f40", "#7ccf7c", "#ff6b6b"],
  poop: "#8a5a3b",
  puddle: "#6cc3f0",
  bus: "#f2b84b",
  glass: "#cfeeff",
  dark: "#3a2e2b",
};
const dark: Palette = {
  ...light,
  background: "#1b1d24",
  hall: "#3a3742",
  floors: {
    block: "#3d3a4a", cell: "#463f55", canteen: "#4d4136", kitchen: "#36434c",
    washroom: "#324750", intake: "#47402f", release: "#33443a", care: "#30483f", gym: "#4d3a36",
  },
  locked: "#25232b",
  wall: "#7d88b0",
  road: "#4a4d56",
  roadLine: "#9a9da6",
  label: "#c9bca9",
  padLocked: "#7c7686",
};

export const pegs: Skin = {
  id: "pegs",
  name: "peg people",
  noun: "inmates",
  squabble: "hey!",
  shouts: ["hey!", "watch this!", "pow!", "take that!", "bonk!", "oof!"],
  palette: (d) => (d ? dark : light),
  model,
};
