// the still parts of the jail in 3d: floors, walls, furniture, labels and price
// pads. built from a level, what has been bought and a palette, and rebuilt only
// when one of those changes. everything of one shape shares one instanced mesh,
// so the whole jail is a handful of draw calls.
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DodecahedronGeometry, DoubleSide, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PlaneGeometry, SphereGeometry, SRGBColorSpace, Vector2, type Material,
  type BufferGeometry,
} from "three";
import { doorMid, inside, WALL, walls } from "../engine/geom.ts";
import { helperCarry, isOpen, stampAt, stationTier } from "../engine/sim.ts";
import type { AnyStation, LevelDef, PadDef, RoomDef, World } from "../engine/types.ts";
import type { Palette } from "../skins/types.ts";

export const WALL_H = 15;
export const WALL_CAP = 1.8;
export const UPPER_WALL_H = 44;
/** how tall the desks stand, so what sits on them sits on top */
export const DESK_H = 13;
/** how far along the release desk the ink pad sits from the papers, where the stamp waits */
export const STAMP_PAD = 26;
/** the top of the papers' stack on the release desk */
export const PAPER_TOP = DESK_H + 1.8;
const TILE = 40;
/** the care room's own colours: mint bedding, a cream sheet and cabinet, a soft blue ice pack and a mint
 * cross. bright enough by night too */
const CARE_BED = "#9fdcc0", CARE_SHEET = "#fff4dc", ICE_PACK = "#8fd3f4", CARE_CROSS = "#4fb889";
/** a care bed about its seat: it runs `half` either way along z, the pillow centre sits `pillow` along
 * from the seat, and the sheet's top is `sheetTop` up. whoever rests in it is laid out to these */
export const CARE_BED_SHAPE = { half: 22, pillow: -14, sheetTop: 9.7 } as const;
export const HOME_BED_SHAPE = { offset: -2, half: 22, pillow: -14, sheetTop: 8.5 } as const;

type Shape = "box" | "cyl" | "ball" | "floor";
interface Piece { shape: Shape; x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; colour: string; rz?: number }
interface UpperWallPiece extends Piece { nx: number; nz: number }

/** Only the room's outer shell grows tall. Tall dividers between every bunk would obscure the next
 * cell even with the near side cut away. The existing low walls remain a separate, unchanged batch. */
export function upperWallPieces(l: LevelDef, w: World, pal: Palette): UpperWallPiece[] {
  const pieces: UpperWallPiece[] = [];
  const wall = new Color(pal.wall).lerp(new Color(pal.metal), 0.45);
  const paint = `#${wall.clone().lerp(new Color("#d2a093"), 0.22).getHexString()}`;
  const band = `#${wall.clone().lerp(new Color("#b97e6d"), 0.4).getHexString()}`;
  const cap = `#${wall.clone().lerp(new Color(pal.pillow), 0.32).getHexString()}`;
  const bottom = WALL_H + WALL_CAP;
  for (const room of l.rooms.filter(r => r.look !== "cell")) {
    for (const wl of walls({ ...l, rooms: [room] }, r => isOpen(w, r.locked), true)) {
      const x = wl.x + wl.w / 2, z = wl.y + wl.h / 2;
      const nx = wl.w === WALL ? (x < room.rect.x + room.rect.w / 2 ? -1 : 1) : 0;
      const nz = nx ? 0 : (z < room.rect.y + room.rect.h / 2 ? -1 : 1);
      const add = (y: number, h: number, extra: number, colour: string) =>
        pieces.push({ shape: "box", x, y, z, sx: wl.w + extra, sy: h, sz: wl.h + extra, ry: 0, colour, nx, nz });
      add((bottom + UPPER_WALL_H) / 2, UPPER_WALL_H - bottom, 2, paint);
      add(31, 1.4, 2.3, band);
      add(UPPER_WALL_H + WALL_CAP / 2, WALL_CAP, 4, cap);
    }
  }
  return pieces;
}

/** a wall as something that stands in the way of the eye: its footprint, how tall, and for a tall one which way
 * it faces out, to know when it is cut away */
export interface SightWall { x0: number; x1: number; z0: number; z1: number; top: number; nx: number; nz: number }
/** every wall as drawn: the low ones, and the tall ones over the rooms' outer walls */
export function sightWalls(l: LevelDef, w: World, pal: Palette): SightWall[] {
  const low = walls(l, (r) => isOpen(w, r.locked), true)
    .map((r) => ({ x0: r.x, x1: r.x + r.w, z0: r.y, z1: r.y + r.h, top: WALL_H + WALL_CAP, nx: 0, nz: 0 }));
  const tall = upperWallPieces(l, w, pal).filter((p) => p.sy > 10)
    .map((p) => ({ x0: p.x - p.sx / 2, x1: p.x + p.sx / 2, z0: p.z - p.sz / 2, z1: p.z + p.sz / 2, top: UPPER_WALL_H, nx: p.nx, nz: p.nz }));
  return [...low, ...tall];
}
/** what cuts the tall walls away this frame: where the warden is, and whether any are drawn tall at all (1 or 0).
 * the shader that draws them and `seesFloor` read this same object, so neither can think a wall is there when the
 * other does not. set once a frame, by `aimCut` */
export interface WallCut { wallFocus: { value: Vector2 }; wallsTall: { value: number } }
export const wallCut = (): WallCut => ({ wallFocus: { value: new Vector2() }, wallsTall: { value: 1 } });
/** from this many degrees of tilt the tall walls are drawn; lower than that they would hide the whole jail */
export const TALL_FROM = 30;
export function aimCut(cut: WallCut, x: number, y: number, tilt: number) {
  cut.wallFocus.value.set(x, y);
  cut.wallsTall.value = tilt >= TALL_FROM ? 1 : 0;
}
/** whether a spot on the floor can be seen from the eye, over and past the walls. a tall wall is in the way only
 * while it is drawn: the cut in `upperWallBatch` below, off the same `cut`, worked out here for one spot */
export function seesFloor(ws: SightWall[], eye: { x: number; y: number; z: number }, cut: WallCut, x: number, y: number): boolean {
  // never quite straight down an axis, so nothing divides by zero. asked for many spots a frame: it makes nothing
  const dx = x - eye.x || 1e-6, dz = y - eye.z || 1e-6, focus = cut.wallFocus.value;
  for (const b of ws) {
    if (b.nx || b.nz) {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      if (!cut.wallsTall.value || b.nx * (eye.x - cx) + b.nz * (eye.z - cz) >= 0 || b.nx * (focus.x - cx) + b.nz * (focus.y - cz) >= 0) continue;
    }
    // along the line from the eye (0) to the spot (1): from where it comes down to the wall's top, is it ever over the wall
    const xa = (b.x0 - eye.x) / dx, xb = (b.x1 - eye.x) / dx, za = (b.z0 - eye.z) / dz, zb = (b.z1 - eye.z) / dz;
    const from = Math.max(1 - b.top / eye.y, Math.min(xa, xb), Math.min(za, zb)), to = Math.min(1, Math.max(xa, xb), Math.max(za, zb));
    if (from <= to) return false;
  }
  return true;
}

/** The two sliding halves park beside a real open gap. Nothing closes over a resident route, and a
 * purchase opens the grille in the same scene rebuild that opens the room, without a second timer. */
export function doorBarPieces(l: LevelDef, w: World, pal: Palette): Piece[] {
  const pieces: Piece[] = [];
  for (const room of l.rooms.filter(r => r.look === "cell")) for (const door of room.doors) {
    const { mid, out } = doorMid(room, door), tx = -out.y, tz = out.x;
    const open = isOpen(w, room.locked), width = door.width / 2 - 3;
    const box = (along: number, y: number, across: number, h: number) => pieces.push({ shape: "box",
      x: mid.x + out.x * 5 + tx * along, y, z: mid.y + out.y * 5 + tz * along,
      sx: tx ? across : 1.2, sy: h, sz: tz ? across : 1.2, ry: 0, colour: pal.metal });
    for (const side of [-1, 1]) {
      const centre = side * (open ? door.width / 2 + width / 2 + 2 : width / 2);
      for (let bar = 0; bar < 4; bar++) box(centre + (bar / 3 - 0.5) * (width - 1.2), 14, 1.2, 24);
      for (const y of [2, 26]) box(centre, y, width, 1.4);
    }
  }
  return pieces;
}

/** A dedicated opaque material cuts just the upper walls, never shared furniture or people. The camera's
 * place comes from its own uniform, which already describes the frame being drawn, and the rest from the
 * shared `cut`, so there is no one-frame-late instance-buffer rewrite. A far wall also cuts when the player
 * is outside it, so a neighbouring room cannot hide the warden walking down the hall. Below TALL_FROM
 * degrees the whole upper layer cuts. */
export function upperWallBatch(pieces: UpperWallPiece[], cut: WallCut) {
  const geometry = new BoxGeometry(1, 1, 1);
  geometry.setAttribute("wallNormal", new InstancedBufferAttribute(new Float32Array(pieces.flatMap(p => [p.nx, p.nz])), 2));
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = s => {
    s.uniforms.wallFocus = cut.wallFocus;
    s.uniforms.wallsTall = cut.wallsTall;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 wallNormal;\nuniform vec2 wallFocus;\nuniform float wallsTall;\nvarying float vWallCut;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vec3 wallCentre = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
vec2 wallFacing = (mat3(modelMatrix) * vec3(wallNormal.x, 0.0, wallNormal.y)).xz;
float nearSide = step(0.0, dot(wallFacing, cameraPosition.xz - wallCentre.xz));
float outside = step(0.0, dot(wallFacing, wallFocus - wallCentre.xz));
vWallCut = max(max(nearSide, outside), 1.0 - wallsTall);`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vWallCut;")
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (vWallCut > 0.5) discard;");
  };
  const mesh = new InstancedMesh(geometry, material, pieces.length);
  const dummy = new Object3D(), tint = new Color();
  pieces.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.scale.set(p.sx, p.sy, p.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, tint.set(p.colour));
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/** Outside the walkable rectangle: decoration cannot become a new obstacle or purchase target. */
export function yardPieces(l: LevelDef, pal: Palette): Piece[] {
  const pieces: Piece[] = [];
  const add = (shape: Shape, x: number, y: number, z: number, sx: number, sy: number, sz: number, colour: string) =>
    pieces.push({ shape, x, y, z, sx, sy, sz, ry: 0, colour });
  const box = (x: number, z: number, w: number, d: number, h: number, colour: string, y = 0) => add("box", x, y + h / 2, z, w, h, d, colour);
  const road = l.stations.find((s) => s.kind === "spawn") as S<"spawn"> | undefined;
  const roadY = road?.roadY ?? l.size.h;
  const grass = `#${new Color(pal.background).lerp(new Color("#4f7946"), 0.55).getHexString()}`;
  const leaf = `#${new Color(pal.background).lerp(new Color("#426c3b"), 0.78).getHexString()}`;
  const leafLight = `#${new Color(leaf).lerp(new Color(pal.pillow), 0.15).getHexString()}`;
  box(l.size.w / 2, -160, l.size.w + 640, 300, 0.06, grass);
  box(-170, roadY / 2 - 10, 300, roadY - 20, 0.06, grass);
  box(l.size.w + 170, roadY / 2 - 10, 300, roadY - 20, 0.06, grass);

  // Keep this first yard pass low; tall scenery needs the later camera cutaway work.
  for (const x of [-70, l.size.w + 70]) {
    for (const z of [90, 360, 690]) {
      add("cyl", x, 6.5, z, 1.8, 13, 1.8, pal.wood);
      add("ball", x, 19, z, 9, 9, 9, leaf);
      add("ball", x - 5, 16, z + 3, 6.5, 6.5, 6.5, leaf);
      add("ball", x + 4, 20, z - 2, 6, 6, 6, leafLight);
    }
    for (let z = 40; z < roadY - 40; z += 90) add("cyl", x < 0 ? -26 : l.size.w + 26, 8.5, z, 1.4, 17, 1.4, pal.metal);
    for (const h of [7, 13]) box(x < 0 ? -26 : l.size.w + 26, roadY / 2, 1.6, roadY - 64, 1.6, pal.metal, h);
  }
  for (let x = -26; x <= l.size.w + 26; x += 64) add("cyl", x, 8.5, -24, 1.4, 17, 1.4, pal.metal);
  for (const h of [7, 13]) box(l.size.w / 2, -24, l.size.w + 52, 1.6, 1.6, pal.metal, h);
  return pieces;
}

/** the care room: a bed at each seat (frame, mint mattress, cream sheet, pillow), a bedside table with an
 * ice pack in each row with an open bed, and a small cabinet with a mint cross by the south wall. a bed
 * not yet bought is drawn grey; nothing is drawn while the room itself is still rubble */
export function carePieces(l: LevelDef, s: AnyStation, open: (id?: string) => boolean, buried: Set<string>, pal: Palette): Piece[] {
  const pieces: Piece[] = [];
  if (s.kind !== "facility" || !s.seats.length) return pieces;
  const box = (x: number, z: number, w: number, d: number, h: number, colour: string, y = 0) =>
    pieces.push({ shape: "box", x, y: y + h / 2, z, sx: w, sy: h, sz: d, ry: 0, colour });
  const room = l.rooms.find((r) => inside(s.seats[0].at, r.rect));
  if (room && buried.has(room.id)) return pieces;
  const rows = new Set<number>();
  for (const seat of s.seats) {
    const ok = open(seat.locked), bx = seat.at.x, bz = seat.at.y;
    const { half, pillow, sheetTop } = CARE_BED_SHAPE;
    box(bx, bz, 24, half * 2, 6, ok ? pal.metal : pal.locked);
    box(bx, bz + 1, 21, half * 2 - 4, 2.5, ok ? CARE_BED : pal.locked, 6);
    box(bx, bz + 6, 22, 24, sheetTop - 8.5, ok ? CARE_SHEET : pal.locked, 8.5);
    box(bx, bz + pillow, 16, 8, 2.5, ok ? pal.pillow : pal.locked, 8.5);
    if (ok) rows.add(bz);
  }
  const xs = s.seats.map((seat) => seat.at.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  for (const z of rows) {
    box(mid, z - 10, 10, 10, 8, pal.wood);
    box(mid, z - 10, 6, 4, 2, ICE_PACK, 8);
  }
  if (room && rows.size) {
    // against the south wall, out of the way in from the north door, its cross facing the room
    const cz = room.rect.y + room.rect.h - 10;
    box(mid, cz, 26, 9, 22, CARE_SHEET);
    box(mid, cz - 4.6, 8, 0.4, 2.4, CARE_CROSS, 13);
    box(mid, cz - 4.6, 2.4, 0.4, 8, CARE_CROSS, 10);
  }
  return pieces;
}

/** the gym's kit colours: a dark rubber base and belt, a blue screen, and the mat under the barbell */
export const GYM_COLOURS = { base: "#4b525b", belt: "#2f3540", screen: "#7fc8f8", mat: "#5a5f69" } as const;
/** where a punching bag hangs from its seat, and the pivot its chain swings from, in world units */
export const BAG_AT = { dx: 13, pivot: 30, drop: 9, r: 5.5, h: 18 } as const;
/** the gym: at each seat what is done there. a treadmill running east, a rack and a mat for the barbell,
 * a stand the bag hangs from (the bag itself swings, so the view draws it). kit not bought yet is grey;
 * nothing is drawn while the room is still rubble */
export function gymPieces(l: LevelDef, s: AnyStation, open: (id?: string) => boolean, buried: Set<string>, pal: Palette, gold = false): Piece[] {
  const pieces: Piece[] = [];
  if (s.kind !== "facility" || !s.seats.length) return pieces;
  const room = l.rooms.find((r) => inside(s.seats[0].at, r.rect));
  if (room && buried.has(room.id)) return pieces;
  const box = (x: number, z: number, w: number, d: number, h: number, colour: string, y = 0) =>
    pieces.push({ shape: "box", x, y: y + h / 2, z, sx: w, sy: h, sz: d, ry: 0, colour });
  for (const seat of s.seats) {
    // gold kit bought: the metal shines gold and the bases go a warm brass, kit not open yet stays grey
    const ok = open(seat.locked), { x, y: z } = seat.at;
    const tint = (c: string) => (!ok ? pal.locked : !gold ? c : c === pal.metal ? GOLD : c === GYM_COLOURS.base || c === GYM_COLOURS.belt ? BRASS : c);
    if (seat.look === "treadmill") {
      box(x, z, 36, 16, 3, tint(GYM_COLOURS.base));
      box(x - 2, z, 30, 12, 0.6, tint(GYM_COLOURS.belt), 3);
      for (const side of [-1, 1]) {
        box(x + 15, z + side * 6, 2, 2, 20, tint(pal.metal));
        box(x + 6, z + side * 7, 18, 1.2, 1.2, tint(pal.metal), 14);
      }
      box(x + 15, z, 4, 14, 3, tint(GYM_COLOURS.screen), 19);
    } else if (seat.look === "barbell") {
      box(x, z, 28, 22, 0.5, tint(GYM_COLOURS.mat));
      for (const side of [-1, 1]) {
        box(x + side * 13, z - 10, 2.4, 2.4, 26, tint(pal.metal));
        box(x + side * 13, z - 8.5, 2.4, 3, 1.6, tint(pal.metal), 22);
      }
    } else if (seat.look === "bag") {
      box(x + 24, z, 10, 10, 1.5, tint(GYM_COLOURS.base));
      box(x + 24, z, 3, 3, 40, tint(pal.metal));
      box(x + BAG_AT.dx + 5.5, z, 13, 2.5, 2.5, tint(pal.metal), 38);
      box(x + BAG_AT.dx, z, 0.8, 0.8, 38 - BAG_AT.pivot, tint(pal.metal), BAG_AT.pivot);
    }
  }
  return pieces;
}

/** Furnish the purchased capability inside existing bed/prop footprints. No routes or sim seats move. */
export function roomTierPieces(l: LevelDef, w: World, pal: Palette): Piece[] {
  const pieces: Piece[] = [];
  const box = (x: number, z: number, sx: number, sz: number, sy: number, colour: string, bottom = 0) =>
    pieces.push({ shape: "box", x, y: bottom + sy / 2, z, sx, sy, sz, ry: 0, colour });
  const linen = `#${new Color(pal.bed).lerp(new Color(pal.pillow), 0.4).getHexString()}`;
  const quilt = `#${new Color(pal.wood).lerp(new Color(pal.pillow), 0.55).getHexString()}`;
  for (const s of l.stations) {
    const tier = stationTier(w, s);
    if (!tier || ("locked" in s && !isOpen(w, s.locked))) continue;
    const best = tier === s.tiers?.at(-1);
    if (s.kind === "house") {
      for (const seat of s.seats) {
        const x = seat.at.x, z = seat.at.y + HOME_BED_SHAPE.offset;
        box(x, z - 21, 23, 2, 10, pal.wood);
        box(x, z + 5, 20, 25, 0.6, best ? quilt : linen, 8.5);
        box(x, z - 6, 20, 1.2, 0.3, pal.pillow, 9.1);
        box(x, z + 20, 23, 2, 6, pal.wood);
        if (best) {
          box(x, z + 4, 18, 26, 3, pal.wood, 1);
          box(x + 9.5, z + 4, 1, 5, 0.8, pal.metal, 2.5);
          for (const dx of [-6, 0, 6]) box(x + dx, z + 6, 0.6, 21, 0.2, linen, 9.1);
        }
      }
    } else if (s.kind === "source") {
      const p = s.prop;
      box(p.x + p.w / 2, p.y + 3, p.w - 4, 3, 12, pal.porcelain, 14);
      for (let i = 0; i < 4; i++) box(p.x + 14 + i * 14, p.y + p.h - 1, 4, 2, 3, pal.dark, 7);
      if (best) {
        box(p.x + 36, p.y + 10, 64, 18, 5, pal.metal, 25);
        box(p.x + 36, p.y + 5, 8, 7, 9, pal.metal, 30);
        box(p.x + 36, p.y + 19, 48, 1, 1, pal.pillow, 27);
      }
    } else if (s.kind === "sink") {
      const p = s.prop;
      box(p.x + p.w / 2, p.y + p.h / 2, p.w - 8, 16, 0.5, best ? quilt : linen, 10);
      for (const dx of [-p.w / 2 + 12, p.w / 2 - 12])
        box(p.x + p.w / 2 + dx, p.y + p.h / 2, 2, 16, 0.2, pal.pillow, 10.5);
      if (best) for (const seat of s.seats) if (isOpen(w, seat.locked)) {
        const out = seat.at.y < p.y ? -1 : 1;
        box(seat.at.x, seat.at.y + out * 5, 10, 2, 8, pal.wood, 4);
        box(seat.at.x, seat.at.y, 10, 9, 0.6, linen, 6);
      }
    } else if (s.kind === "facility" && s.look === "shower") {
      for (const seat of s.seats) if (isOpen(w, seat.locked)) {
        box(seat.at.x, seat.at.y + 13, 30, 1.2, 24, best ? quilt : pal.porcelain, 2);
        for (const dx of [-15, 15]) box(seat.at.x + dx, seat.at.y, 1, 26, 0.3, pal.metal, 1.6);
        if (best) {
          box(seat.at.x, seat.at.y + 12, 18, 1.5, 4, pal.metal, 12);
          for (const dx of [-6, 6]) box(seat.at.x + dx, seat.at.y + 10.5, 2.5, 1.5, 2.5, pal.pillow, 13);
        }
      }
    }
  }
  return pieces;
}

/** Small floor plaques, not walls: chevrons for staff pace and the cook's actual tray capacity. */
export function trainingPieces(l: LevelDef, w: World, pal: Palette): Piece[] {
  const pieces: Piece[] = [];
  const box = (x: number, z: number, sx: number, sz: number, sy: number, colour: string, bottom = 0, ry = 0) =>
    pieces.push({ shape: "box", x, y: bottom + sy / 2, z, sx, sy, sz, ry, colour });
  const pace = l.pads.filter(p => p.unlock.helperSpeed !== undefined);
  if (pace[0] && isOpen(w, pace[0].after)) {
    const { x, y: z } = pace[0].at, stage = pace.findLastIndex(p => isOpen(w, p.id)) + 2;
    box(x, z, 28, 26, 1.2, pal.wood);
    for (let i = 0; i < stage; i++) {
      const dx = (i - (stage - 1) / 2) * 8;
      box(x + dx - 2, z - 3, 10, 1.7, .5, pal.pillow, 1.2, -Math.PI / 4);
      box(x + dx - 2, z + 3, 10, 1.7, .5, pal.pillow, 1.2, Math.PI / 4);
    }
  }
  const carry = l.pads.find(p => p.unlock.helperCarry !== undefined);
  if (carry && isOpen(w, carry.after)) {
    const { x, y: z } = carry.at;
    box(x, z, 28, 26, 1.2, pal.wood);
    for (let i = 0; i < helperCarry(w, l); i++) {
      box(x, z, 18, 12, .5, pal.metal, 1.2 + i * 1.2);
      box(x, z, 14, 8, .2, pal.pillow, 1.7 + i * 1.2);
    }
  }
  return pieces;
}

/** where to stand at the intake desk, said without a word: a round mat with a ring round it and two footprints on
 * it, toes to the desk. a step back from the middle of the spot, or the desk hides the front half of it at the
 * opening view; still well inside the spot's own reach, which it does not change */
export function standHere(desk: S<"checkin">, pal: Palette): Piece[] {
  const to = Math.sign(desk.prop.y + desk.prop.h / 2 - desk.at.y) || 1, { x } = desk.at, z = desk.at.y - 8 * to;
  const flat = (dx: number, dz: number, sx: number, sz: number, top: number, colour: string, shape: Shape = "cyl"): Piece =>
    ({ shape, x: x + dx, y: top - 0.2, z: z + dz * to, sx, sy: 0.4, sz, ry: 0, colour });
  return [
    flat(0, 0, 18, 11, 1.55, pal.feet), flat(0, 0, 16.5, 9.7, 1.65, pal.spot),
    // a wide sole turned out a little, a small heel, and the narrow of the shoe joining them
    ...[-1, 1].flatMap((side) => [
      flat(side * 6.2, 3.4, 3.4, 4.4, 1.75, pal.feet), flat(side * 4.8, -5.4, 2.4, 2.4, 1.75, pal.feet), flat(side * 5.3, -2, 3.2, 5.6, 1.75, pal.feet, "box"),
    ]),
  ];
}

/** the way through every open doorway: stripes across the gap, running the way he walks, on the floor either side of
 * the wall. a gap between two rooms has none, so a door reads as a door. a shut room has none until it is bought,
 * nor does a door he may not use. all inside the gap: paint, nothing to walk round */
export function doorMarks(l: LevelDef, w: World, pal: Palette): Piece[] {
  const wide = 6, step = 11, long = 22;
  return l.rooms.filter((r) => isOpen(w, r.locked)).flatMap((room) => room.doors.filter((d) => d.actors !== false).flatMap((d) => {
    const { mid, out } = doorMid(room, d), n = Math.floor((d.width + step - wide) / step);
    return Array.from({ length: n }, (_, i): Piece => {
      const along = (i - (n - 1) / 2) * step;
      return {
        shape: "box", x: mid.x - out.y * along, y: 1.25, z: mid.y + out.x * along,
        sx: out.x ? long : wide, sy: 0.4, sz: out.x ? wide : long, ry: 0, colour: pal.way,
      };
    });
  }));
}

/** gold, and a warm brass for what stands under it */
export const GOLD = "#ffcf33", BRASS = "#c9953a";
/** the later pads' things, drawn in their own bright colours, the same by day and by night */
export const DECOR_COLOURS = {
  flowers: ["#ff6b9a", "#ffd23f", "#b79be6", "#ff8a3d", "#ffffff"], leaf: "#5aa35a",
  rainbow: ["#ff6b6b", "#ffb34d", "#ffe066", "#7ccf7c", "#5cb8ee", "#b79be6"],
  stone: "#d8cfc2", water: "#7fc8f8", spray: "#cdeeff", duck: "#ffd23f", beak: "#ff8a3d", teddy: "#b07a4f", muzzle: "#e2b98f",
  brick: "#c8643f", hoop: "#ff7a2f", board: "#ffffff", envelope: "#ff6b6b", band: "#ffd23f", cap: "#5cb8ee", basket: "#8a5a3b",
} as const;
/** decor high up in the sky beyond the north fence: the view hides it once the camera turns round past it */
export const SKY = new Set(["balloon", "rainbow"]);
/** the looks of the decor bought in this world */
export const decorShown = (l: LevelDef, w: World) => new Set((l.decor ?? []).filter((d) => isOpen(w, d.pad)).map((d) => d.look));

/** what the later pads put in the jail, each where the content says, once bought: flower beds along the
 * cells' south wall, a poster in every open cell, bunting over the corridor, a basketball hoop by the east
 * fence, lights round the canteen, a fountain, a rubber duck in each open shower, a teddy on each open care
 * bed, a pizza oven in the kitchen, a gold statue, and up in the sky a hot air balloon and a rainbow. nothing
 * here walls anything off. `sky` picks the sky ones alone, or everything else */
export function decorPieces(l: LevelDef, w: World, pal: Palette, sky = false): Piece[] {
  const out: Piece[] = [], C = DECOR_COLOURS;
  const box = (x: number, z: number, sx: number, sz: number, h: number, colour: string, y = 0, ry = 0, rz = 0) =>
    out.push({ shape: "box", x, y: y + h / 2, z, sx, sy: h, sz, ry, rz, colour });
  const cyl = (x: number, z: number, r: number, h: number, colour: string, y = 0) => out.push({ shape: "cyl", x, y: y + h / 2, z, sx: r, sy: h, sz: r, ry: 0, colour });
  const ball = (x: number, y: number, z: number, r: number, colour: string, sy = r) => out.push({ shape: "ball", x, y, z, sx: r, sy, sz: r, ry: 0, colour });
  const room = (id: string) => l.rooms.find((r) => r.id === id);
  for (const d of l.decor ?? []) {
    if (!isOpen(w, d.pad) || SKY.has(d.look) !== sky) continue;
    const { x, y: z } = d.at;
    if (d.look === "flowers") {
      // planters against the cells' south wall, either side of its door, a flower every 13
      const block = l.rooms.find((r) => r.look === "block" && Math.abs(r.rect.y + r.rect.h - z) < 1);
      if (!block) continue;
      const door = block.doors.find((dr) => dr.side === "s");
      const wz = z + WALL / 2 + 3.5, gap = door ? [block.rect.x + door.at - 14, block.rect.x + door.at + door.width + 14] : [Infinity, Infinity];
      for (const [from, to] of [[block.rect.x + 18, gap[0]], [gap[1], block.rect.x + block.rect.w - 18]]) {
        if (!(to > from)) continue;
        box((from + to) / 2, wz, to - from, 6, 4, pal.wood);
        let k = 0;
        for (let fx = from + 6; fx <= to - 6; fx += 13, k++) {
          ball(fx, 5.5, wz, 2.6, C.leaf);
          ball(fx, 8, wz, 2.2, C.flowers[k % C.flowers.length]);
        }
      }
    } else if (d.look === "posters") {
      // on the inside of each open cell's back wall, between the bunk and the toilet
      let k = 0;
      for (const h of l.stations) {
        if (h.kind !== "house" || !isOpen(w, h.locked)) continue;
        const r = room(h.room)?.rect;
        if (!r) continue;
        const px = r.x + 40, pz = r.y + WALL / 2 + 0.5;
        box(px, pz, 15, 0.6, 11, "#ffffff", 3);
        box(px, pz + 0.5, 12, 0.5, 8, C.rainbow[k % C.rainbow.length], 4.5);
        ball(px, 8.5, pz + 1, 2, k % 2 ? "#ffffff" : C.band);
        k++;
      }
    } else if (d.look === "bunting") {
      // a string of little flags along the corridor, up over everyone's heads
      const to = 690;
      box((x + 10 + to) / 2, z, to - x - 10, 0.6, 0.6, pal.dark, 34);
      let k = 0;
      for (let fx = x + 16; fx <= to - 4; fx += 12, k++) box(fx, z, 4, 0.5, 4, C.rainbow[k % C.rainbow.length], 29.5, 0, Math.PI / 4);
    } else if (d.look === "hoop") {
      // a pole by the fence, the board facing back into the yard, the rim and net, and a ball on the ground
      cyl(x + 4, z, 1.6, 34, pal.metal);
      box(x - 2, z, 1.2, 20, 14, C.board, 24);
      box(x - 2.8, z, 0.4, 8, 6, C.hoop, 26);
      cyl(x - 9, z, 5, 0.8, C.hoop, 25);
      cyl(x - 9, z, 4, 5, "#f4f4f4", 20);
      ball(x - 24, 3.2, z + 16, 3.2, C.hoop);
    } else if (d.look === "lights") {
      // coloured bulbs strung round the canteen, up by the top of its walls
      const r = room("canteen")?.rect;
      if (!r) continue;
      let k = 0;
      const bulb = (bx: number, bz: number) => ball(bx, 30, bz, 1.8, C.rainbow[k++ % C.rainbow.length]);
      for (let bx = r.x + 12; bx <= r.x + r.w - 12; bx += 14) (bulb(bx, r.y + 7), bulb(bx, r.y + r.h - 7));
      for (let bz = r.y + 21; bz <= r.y + r.h - 21; bz += 14) (bulb(r.x + 7, bz), bulb(r.x + r.w - 7, bz));
    } else if (d.look === "fountain") {
      cyl(x, z, 22, 6, C.stone);
      cyl(x, z, 19, 0.6, C.water, 6);
      cyl(x, z, 3, 16, C.stone, 6);
      cyl(x, z, 9, 2.5, C.stone, 16);
      cyl(x, z, 7.5, 0.5, C.water, 18.5);
      ball(x, 22, z, 3.5, C.spray);
      for (let k = 0; k < 6; k++) ball(x + Math.cos(k * 1.047) * 11, 10, z + Math.sin(k * 1.047) * 11, 1.2, C.spray);
    } else if (d.look === "ducks") {
      // one in each open shower, bobbing by the drain
      for (const st of l.stations) {
        if (st.kind !== "facility" || st.look !== "shower") continue;
        for (const seat of st.seats) {
          if (!isOpen(w, seat.locked)) continue;
          const dx = seat.at.x + 9, dz = seat.at.y + 6;
          ball(dx, 3.2, dz, 3.2, C.duck, 2.6);
          ball(dx + 2.6, 6.4, dz, 2.2, C.duck);
          box(dx + 5, dz, 2, 1.6, 1, C.beak, 5.8);
        }
      }
    } else if (d.look === "teddies") {
      // a little bear sat by the pillow of each open care bed
      for (const st of l.stations) {
        if (st.kind !== "facility" || st.look !== "care") continue;
        for (const seat of st.seats) {
          if (!isOpen(w, seat.locked)) continue;
          const tx = seat.at.x + 7, tz = seat.at.y + CARE_BED_SHAPE.pillow + 4, top = CARE_BED_SHAPE.sheetTop;
          ball(tx, top + 2.6, tz, 2.8, C.teddy);
          ball(tx, top + 6.6, tz, 2.2, C.teddy);
          for (const s of [-1, 1]) ball(tx + s * 1.8, top + 8.4, tz, 0.9, C.teddy);
          ball(tx, top + 6.2, tz + 1.9, 0.9, C.muzzle);
        }
      }
    } else if (d.look === "oven") {
      // a brick dome on a base, its mouth to the kitchen door, and a little chimney
      box(x, z, 22, 18, 8, pal.metal);
      ball(x, 8, z, 10, C.brick, 8);
      box(x - 9.6, z, 0.6, 7, 5, pal.dark, 8);
      cyl(x + 4, z - 5, 1.8, 8, pal.metal, 14);
    } else if (d.look === "statue") {
      // the warden in gold on a stone plinth, waving
      box(x, z, 22, 22, 6, C.stone);
      box(x, z, 15, 15, 3, C.stone, 6);
      for (const s of [-1, 1]) cyl(x + s * 2.4, z, 1.9, 6, GOLD, 9);
      cyl(x, z, 5, 9, GOLD, 15);
      ball(x, 28, z, 4.4, GOLD);
      cyl(x, z, 4.8, 1.6, GOLD, 31.2);
      box(x - 6.5, z, 2.2, 2.2, 8, GOLD, 19, 0, 0.5);
      box(x + 6.5, z, 2.2, 2.2, 8, GOLD, 22, 0, -0.7);
    } else if (d.look === "balloon") {
      ball(x, 95, z, 26, C.envelope, 30);
      ball(x, 95, z, 26.4, C.band, 7);
      ball(x, 118, z, 13, C.cap, 9);
      for (const sx of [-5, 5]) for (const sz of [-5, 5]) cyl(x + sx, z + sz, 0.4, 12, pal.dark, 62);
      box(x, z, 12, 12, 10, C.basket, 52);
    } else if (d.look === "rainbow") {
      // six bands in an arch over the land beyond the north fence
      const N = 24;
      C.rainbow.forEach((colour, k) => {
        const a = 400 - k * 7, b = 170 - k * 7;
        for (let i = 0; i < N; i++) {
          const t0 = (Math.PI * i) / N, t1 = (Math.PI * (i + 1)) / N, tm = (t0 + t1) / 2;
          const len = Math.hypot(a * (Math.cos(t1) - Math.cos(t0)), b * (Math.sin(t1) - Math.sin(t0)));
          const angle = Math.atan2(b * Math.cos(tm), -a * Math.sin(tm));
          out.push({ shape: "box", x: x + a * Math.cos(tm), y: b * Math.sin(tm), z, sx: len + 1, sy: 7, sz: 2, ry: 0, rz: angle, colour });
        }
      });
    }
  }
  return out;
}

/** lambert, with a soft tile grid drawn from where each pixel sits in the world */
function tiled(): MeshLambertMaterial {
  const m = new MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vTile;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvec4 tileWorld = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\ntileWorld = instanceMatrix * tileWorld;\n#endif\nvTile = (modelMatrix * tileWorld).xz;",
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vTile;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
vec2 tileEdge = abs(fract(vTile / ${TILE.toFixed(1)} - 0.5) - 0.5) * ${TILE.toFixed(1)};
float tileLine = 1.0 - smoothstep(0.5, 1.5, min(tileEdge.x, tileEdge.y));
diffuseColor.rgb *= 1.0 - 0.07 * tileLine;`,
      );
  };
  return m;
}

/** a word painted flat on the floor */
function floorLabel(text: string, colour: string, size = 22): Mesh {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = `800 ${size * 4}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
  ctx.font = font;
  c.width = Math.ceil(ctx.measureText(text).width + 16);
  c.height = size * 5;
  ctx.font = font;
  ctx.fillStyle = colour;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, c.width / 2, c.height / 2);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const mesh = new Mesh(new PlaneGeometry(c.width / 4 / 2.2, c.height / 4 / 2.2), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** the dashed square a price pad is drawn with, white so each pad can tint it */
let padTexture: CanvasTexture | null = null;
function padFrame() {
  if (padTexture) return padTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.beginPath();
  ctx.roundRect(8, 8, 112, 112, 22);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 9;
  ctx.setLineDash([18, 12]);
  ctx.stroke();
  padTexture = new CanvasTexture(c);
  return padTexture;
}

/** the highest any rubble reaches, under a standing person's head, so the warden and the next pad
 * stay in sight over it */
export const RUBBLE_TOP = 19;
/** stone colours: warm and cool greys, each pulled a little toward the palette's locked floor so
 * the heap sits right by day and by night */
const STONES = ["#b7a58f", "#9fa4ac", "#cdbfaa", "#8d9199", "#ab9c88"];
const STONE_MIX = 0.2;

/** one stone of a heap: where it sits, its half sizes, how it is turned, how far it reaches from its
 * middle once turned (ex, ey, ez), and which colour */
export interface Stone {
  x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number;
  ex: number; ey: number; ez: number; tone: number;
}

/** the rooms drawn full of rubble: shut by a pad that names the room, and that pad not bought. the
 * same things the sim reads to keep the room shut, nothing of its own */
export function rubbleRooms(l: LevelDef, w: World): RoomDef[] {
  return l.rooms.filter((r) => !!r.locked && !isOpen(w, r.locked) && l.pads.some((p) => p.id === r.locked && p.unlock.room === r.id));
}

/** a stone, faceted: twelve flat faces read as rock from any side */
export const stoneGeometry = (): BufferGeometry => new DodecahedronGeometry(1, 0);

/** a little dice of the room's own, from its id, so the heap is the same every time and the jail's
 * dice are never rolled for it */
function roomDice(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const heaps = new WeakMap<RoomDef, Stone[]>();
/** how the rubble lies in a room: big stones over the whole floor, smaller ones heaped toward the
 * middle, two on top. every stone stays inside the walls and under RUBBLE_TOP. worked out once a room */
export function rubbleStones(r: RoomDef): Stone[] {
  const kept = heaps.get(r);
  if (kept) return kept;
  const next = roomDice(r.id);
  const { x, y, w, h } = r.rect, inset = WALL / 2 + 1;
  const out: Stone[] = [];
  const turn = new Matrix4(), euler = new Euler();
  // u, v place it across the floor (0 to 1), `size` is about its half width, `lift` how high it rests
  const put = (u: number, v: number, size: number, lift: number) => {
    let sx = size * (0.9 + next() * 0.3), sy = size * (0.55 + next() * 0.25), sz = size * (0.8 + next() * 0.3);
    const rx = (next() - 0.5) * 0.6, ry = next() * Math.PI * 2, rz = (next() - 0.5) * 0.6;
    // how far the turned stone reaches along each axis: the stone fits in its scaled unit ball
    const e = turn.makeRotationFromEuler(euler.set(rx, ry, rz)).elements;
    const reach = (a: number, b: number, c: number) => Math.hypot(a * sx, b * sy, c * sz);
    // a stone that would stand over the top is made smaller, never moved up
    const fit = Math.min(1, (RUBBLE_TOP - lift) / (1.55 * reach(e[1], e[5], e[9])));
    sx *= fit;
    sy *= fit;
    sz *= fit;
    const ex = reach(e[0], e[4], e[8]), ey = reach(e[1], e[5], e[9]), ez = reach(e[2], e[6], e[10]);
    // its middle kept a reach in from the walls, wherever u and v put it
    const span = (lo: number, len: number, r: number, t: number) => lo + inset + r + Math.min(1, Math.max(0, t)) * (len - 2 * (inset + r));
    // and sunk a little into the floor or the stones under it
    out.push({ x: span(x, w, ex, u), y: lift + ey * 0.55, z: span(y, h, ez, v), sx, sy, sz, rx, ry, rz, ex, ey, ez, tone: Math.floor(next() * STONES.length) });
  };
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 3; col++) put((col + 0.5 + (next() - 0.5) * 0.5) / 3, (row + 0.5 + (next() - 0.5) * 0.5) / 5, 9 + next() * 2.5, 0);
  for (let k = 0; k < 6; k++) put(0.25 + next() * 0.5, 0.25 + next() * 0.5, 7 + next() * 2, 4 + next() * 2);
  for (let k = 0; k < 2; k++) put(0.4 + next() * 0.2, 0.4 + next() * 0.2, 5.5 + next(), 9 + next());
  heaps.set(r, out);
  return out;
}

/** the colour a stone is drawn in, over a locked floor of the colour `floor` */
export const stoneColour = (s: Stone, floor: Color, out: Color) => out.set(STONES[s.tone]).lerp(floor, STONE_MIX);

export interface PadMesh { pad: PadDef; frame: Mesh; fill: Mesh; w: number; h: number }
/** `rubble` is the ids of the rooms drawn full of rubble, `stones` how many stones that took */
/** `decor` is how many pieces the later pads' things took; `sky` the ones up beyond the north fence, from `skyZ` north */
export interface Built {
  group: Group; pads: PadMesh[]; rubble: string[]; stones: number; care: number; gym: number; tiers: number; training: number; decor: number;
  sky: Group; skyZ: number; cut: WallCut;
  /** how many pieces the doorway stripes and the mat with the footprints took */
  marks: { stripes: number; feet: number }; dispose(): void;
}

type S<K extends AnyStation["kind"]> = Extract<AnyStation, { kind: K }>;

export function buildScene(l: LevelDef, w: World, pal: Palette): Built {
  const pieces: Piece[] = [];
  let care = 0, gym = 0, feet = 0;
  const add = (shape: Shape, x: number, y: number, z: number, sx: number, sy: number, sz: number, colour: string, ry = 0) =>
    pieces.push({ shape, x, y, z, sx, sy, sz, ry, colour });
  /** a box standing on the floor at x,z (centre), w wide, d deep, h tall */
  const box = (x: number, z: number, w: number, d: number, h: number, colour: string, y = 0) => add("box", x, y + h / 2, z, w, h, d, colour);
  const cyl = (x: number, z: number, r: number, h: number, colour: string, y = 0) => add("cyl", x, y + h / 2, z, r, h, r, colour);
  const ball = (x: number, y: number, z: number, r: number, colour: string) => add("ball", x, y, z, r, r, r, colour);
  const open = (id?: string) => isOpen(w, id);
  const group = new Group();
  const disposables: { dispose(): void }[] = [];

  // the ground, the road and its dashes
  const spawn = l.stations.find((s) => s.kind === "spawn") as S<"spawn"> | undefined;
  const roadY = spawn?.roadY ?? l.size.h;
  add("floor", l.size.w / 2, -0.5, roadY / 2 - 300, l.size.w + 2400, 1, roadY + 1200, pal.hall);
  box(l.size.w / 2, roadY + 300, l.size.w + 2400, 640, 0.6, pal.road);
  for (let x = -600; x < l.size.w + 600; x += 32) box(x, roadY + 22, 16, 3, 0.8, pal.roadLine);

  // the cells still to clear are full of rubble: nothing finished shows in them until bought
  const rubble = rubbleRooms(l, w);
  const buried = new Set(rubble.map((r) => r.id));
  const roomOf = (house?: string) => (l.stations.find((s) => s.kind === "house" && s.id === house) as S<"house"> | undefined)?.room;

  // floors, biggest first so a cell sits on top of its block
  const rooms = [...l.rooms].sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h);
  rooms.forEach((r, k) => {
    const ok = open(r.locked);
    add("floor", r.rect.x + r.rect.w / 2, 0.2 + k * 0.05, r.rect.y + r.rect.h / 2, r.rect.w, 0.6, r.rect.h, ok ? (pal.floors[r.look] ?? pal.hall) : pal.locked);
    if (buried.has(r.id)) return;
    if (r.look === "cell") {
      // two jail bunks: a metal frame, a thin grey mattress and a flat pillow
      for (const dy of [30, 82]) {
        const bx = r.rect.x + 18, bz = r.rect.y + dy + HOME_BED_SHAPE.offset;
        box(bx, bz, 24, 44, 6, ok ? pal.metal : pal.locked);
        box(bx, bz + 1, 21, 40, 2.5, ok ? pal.bed : pal.locked, 6);
        box(bx, bz - 14, 16, 8, 2.5, ok ? pal.pillow : pal.locked, 8.5);
      }
    }
    if (!ok) {
      // a padlock in the middle
      const cx = r.rect.x + r.rect.w / 2, cz = r.rect.y + Math.min(r.rect.h / 2, 60);
      box(cx, cz, 16, 6, 12, pal.dark, 1);
      add("cyl", cx, 17, cz, 5, 2, 5, pal.dark);
    }
    if (ok && r.label) {
      const at = r.labelAt ?? { x: r.rect.x + r.rect.w / 2, y: r.rect.y + r.rect.h - 24 };
      const label = floorLabel(r.label, pal.label);
      label.position.set(at.x, 1.5, at.y);
      group.add(label);
      disposables.push(label.geometry, label.material as Material, (label.material as MeshBasicMaterial).map!);
    }
  });

  const wall = `#${new Color(pal.wall).lerp(new Color(pal.metal), 0.45).getHexString()}`;
  const cap = `#${new Color(wall).lerp(new Color(pal.pillow), 0.32).getHexString()}`;
  for (const wl of walls(l, (r) => open(r.locked), true)) {
    const x = wl.x + wl.w / 2, z = wl.y + wl.h / 2;
    box(x, z, wl.w + 2, wl.h + 2, WALL_H, wall);
    box(x, z, wl.w + 4, wl.h + 4, WALL_CAP, cap, WALL_H);
    box(x, z, wl.w + 3, wl.h + 3, 2, pal.metal);
  }
  // Jambs sit beyond the gap, never reducing its usable width. Full-height cutaways come separately.
  for (const room of l.rooms) if (open(room.locked)) for (const door of room.doors) {
    const { mid, out } = doorMid(room, door);
    for (const sign of [-1, 1]) {
      const offset = sign * (door.width / 2 + 2);
      box(mid.x - out.y * offset, mid.y + out.x * offset, 4, 4, WALL_H + WALL_CAP + 1, cap);
    }
  }
  pieces.push(...yardPieces(l, pal));
  pieces.push(...doorBarPieces(l, w, pal));
  const beforeStripes = pieces.length;
  pieces.push(...doorMarks(l, w, pal));
  const stripes = pieces.length - beforeStripes;
  const beforeTiers = pieces.length;
  pieces.push(...roomTierPieces(l, w, pal));
  const tiers = pieces.length - beforeTiers;
  const beforeTraining = pieces.length;
  pieces.push(...trainingPieces(l, w, pal));
  const training = pieces.length - beforeTraining;
  const beforeDecor = pieces.length;
  pieces.push(...decorPieces(l, w, pal));
  const skyPieces = decorPieces(l, w, pal, true);
  const decor = pieces.length - beforeDecor + skyPieces.length;

  // stand-here spots and furniture
  const spot = (x: number, z: number) => add("cyl", x, 1.4, z, 17, 0.4, 11, pal.spot);
  for (const s of l.stations) {
    if (s.kind === "checkin") {
      const before = pieces.length;
      pieces.push(...standHere(s, pal));
      feet += pieces.length - before;
      box(s.prop.x + s.prop.w / 2, s.prop.y + s.prop.h / 2, s.prop.w, s.prop.h, 13, pal.wood);
      // a pile of folded orange shirts
      for (let k = 0; k < 3; k++) box(s.prop.x + 26, s.prop.y + s.prop.h / 2, 16, 12, 2.2, k % 2 ? "#ff8a3d" : "#ffffff", 13 + k * 2.2);
      // a little computer: a screen on a stand, and a keyboard
      const mx = s.prop.x + s.prop.w - 26, mz = s.prop.y + s.prop.h / 2;
      box(mx, mz, 3, 3, 4, pal.dark, 13);
      box(mx, mz, 18, 2, 12, pal.dark, 17);
      // facing the warden's spot behind the desk
      const toward = Math.sign(s.at.y - mz) || -1;
      box(mx, mz + toward * 1.1, 15, 0.4, 9, "#7fc8f8", 18.5);
      box(mx, mz + toward * 7, 14, 5, 1, "#e8eef4", 13);
      if (s.gate) {
        // a walk-through scanner: two posts, a top with a light, and a red beam
        box(s.gate.x - 24, s.gate.y, 6, 8, 30, pal.metal);
        box(s.gate.x + 24, s.gate.y, 6, 8, 30, pal.metal);
        box(s.gate.x, s.gate.y, 58, 10, 7, pal.dark, 30);
        box(s.gate.x, s.gate.y, 42, 1, 0.8, "#e5484d", 14);
        ball(s.gate.x, 40, s.gate.y, 3, "#7ccf7c");
      }
    } else if (s.kind === "house" && open(s.locked)) spot(s.at.x, s.at.y);
    else if (s.kind === "source") {
      spot(s.at.x, s.at.y);
      box(s.prop.x + s.prop.w / 2, s.prop.y + s.prop.h / 2, s.prop.w, s.prop.h, 14, pal.metal);
      cyl(s.prop.x + 22, s.prop.y + s.prop.h / 2, 9, 1.5, "#4b525b", 14);
      cyl(s.prop.x + 48, s.prop.y + s.prop.h / 2, 9, 1.5, "#4b525b", 14);
      // the waiting stack of trays
      for (let k = 0; k < 5; k++) {
        box(s.prop.x + s.prop.w - 22, s.prop.y + s.prop.h / 2, 18, 12, 1.6, pal.tray, 14 + k * 2.4);
      }
    } else if (s.kind === "release") {
      spot(s.at.x, s.at.y);
      box(s.prop.x + s.prop.w / 2, s.prop.y + s.prop.h / 2, s.prop.w, s.prop.h, 13, pal.wood);
      // the ink pad, and the release papers where the stamp comes down: a little stack. the big
      // rubber stamp itself moves, so it is drawn in view.ts
      const paper = stampAt(s);
      box(paper.x - STAMP_PAD, paper.y, 20, 12, 2, "#e5484d", 13);
      for (let k = 0; k < 3; k++) box(paper.x, paper.y, 16, 20, 0.6, "#ffffff", 13 + k * 0.6);
    } else if (s.kind === "sink") {
      const ok = open(s.locked);
      const c = ok ? pal.wood : pal.locked;
      box(s.prop.x + s.prop.w / 2, s.prop.y + s.prop.h / 2, s.prop.w, s.prop.h, 10, c);
      s.seats.forEach((seat) => cyl(seat.at.x, seat.at.y, 6, 6, ok && open(seat.locked) ? "#c98a4f" : pal.locked));
    } else if (s.kind === "facility" && s.look === "care") {
      // counted off what was actually added, so the page can say how much of the care room it drew
      const before = pieces.length;
      pieces.push(...carePieces(l, s, open, buried, pal));
      care += pieces.length - before;
    } else if (s.kind === "facility" && s.look === "gym") {
      const before = pieces.length;
      pieces.push(...gymPieces(l, s, open, buried, pal, decorShown(l, w).has("goldkit")));
      gym += pieces.length - before;
    } else if (s.kind === "facility") {
      s.seats.forEach((seat) => {
        const ok = open(seat.locked);
        // a toilet under rubble is not drawn: it shows when its cell is cleared
        if (!ok && buried.has(roomOf(seat.house) ?? "")) return;
        if (s.look === "toilet") {
          cyl(seat.at.x - 3, seat.at.y, 7, 6, ok ? pal.porcelain : pal.locked);
          box(seat.at.x + 7, seat.at.y, 6, 14, 12, ok ? pal.porcelain : pal.locked);
        } else {
          box(seat.at.x, seat.at.y, 32, 28, 1.6, ok ? pal.glass : pal.locked);
          cyl(seat.at.x, seat.at.y + 14, 1.4, 34, pal.metal);
          ball(seat.at.x, 34, seat.at.y + 11, 3.5, pal.metal);
        }
      });
    } else if (s.kind === "spawn") {
      // the stop sign
      cyl(s.at.x - 66, s.at.y, 1.6, 30, pal.dark);
      add("cyl", s.at.x - 66, 34, s.at.y, 8, 2, 8, pal.bus);
    }
  }

  // one instanced mesh per shape
  const shapes: Record<Shape, () => BufferGeometry> = {
    box: () => new BoxGeometry(1, 1, 1),
    floor: () => new BoxGeometry(1, 1, 1),
    cyl: () => new CylinderGeometry(1, 1, 1, 18),
    ball: () => new SphereGeometry(1, 14, 10),
  };
  const dummy = new Object3D(), tint = new Color();
  const batch = (list: Piece[], into: Group) => {
    for (const shape of Object.keys(shapes) as Shape[]) {
      const mine = list.filter((p) => p.shape === shape);
      if (!mine.length) continue;
      const material = shape === "floor" ? tiled() : new MeshLambertMaterial();
      const mesh = new InstancedMesh(shapes[shape](), material, mine.length);
      mine.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.ry, p.rz ?? 0);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, tint.set(p.colour));
      });
      mesh.instanceMatrix.needsUpdate = true;
      into.add(mesh);
      // Instance matrices and colours belong to the mesh, not its shared geometry.
      disposables.push(mesh, mesh.geometry, material);
    }
  };
  batch(pieces, group);
  // the sky: its own few meshes, so the view can hide it when the camera has turned round past it
  const sky = new Group();
  batch(skyPieces, sky);
  group.add(sky);
  const skyZ = skyPieces.length ? Math.max(...skyPieces.map((p) => p.z)) : -Infinity;

  const cut = wallCut();
  const upper = upperWallBatch(upperWallPieces(l, w, pal), cut);
  group.add(upper);
  disposables.push(upper, upper.geometry, upper.material as Material);

  // the rubble: every stone of every buried cell in one instanced mesh, made only when the scene is
  // rebuilt (something bought), never as coins go in
  const stones = rubble.flatMap(rubbleStones);
  if (stones.length) {
    const material = new MeshLambertMaterial({ flatShading: true });
    const mesh = new InstancedMesh(stoneGeometry(), material, stones.length);
    const floor = new Color(pal.locked);
    stones.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.rx, s.ry, s.rz);
      dummy.scale.set(s.sx, s.sy, s.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, stoneColour(s, floor, tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    disposables.push(mesh, mesh.geometry, material);
  }

  // price pads: a tinted dashed square and a fill that grows as coins go in
  const pads: PadMesh[] = [];
  const frameGeo = new PlaneGeometry(1, 1), fillGeo = new PlaneGeometry(1, 1).applyMatrix4(new Matrix4().makeTranslation(0.5, 0, 0));
  disposables.push(frameGeo, fillGeo);
  for (const pad of l.pads) {
    const pw = 52, ph = 40;
    const frame = new Mesh(frameGeo, new MeshBasicMaterial({ map: padFrame(), transparent: true, depthWrite: false, side: DoubleSide }));
    frame.rotation.x = -Math.PI / 2;
    frame.scale.set(pw, ph, 1);
    frame.position.set(pad.at.x, 1.8, pad.at.y);
    const fill = new Mesh(fillGeo, new MeshBasicMaterial({ color: pal.padFill, transparent: true, opacity: 0.55, depthWrite: false }));
    fill.rotation.x = -Math.PI / 2;
    fill.position.set(pad.at.x - pw / 2 + 4, 1.9, pad.at.y);
    fill.scale.set(0.0001, ph - 8, 1);
    group.add(frame, fill);
    disposables.push(frame.material as Material, fill.material as Material);
    pads.push({ pad, frame, fill, w: pw - 8, h: ph - 8 });
  }

  return {
    group,
    pads,
    rubble: rubble.map((r) => r.id),
    stones: stones.length,
    care,
    gym,
    tiers,
    training,
    decor,
    sky,
    skyZ,
    cut,
    marks: { stripes, feet },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
