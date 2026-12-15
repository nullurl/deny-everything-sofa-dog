// Deny Everything: a golden retriever, an exploded sofa cushion, total innocence.
// Pure-code editorial cartoon: hand-rolled rasterizer (2x supersampled) + PNG encoder.
// No dependencies; Node built-ins only. Writes /output/entry.png (1024x1024).

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// ---------------------------------------------------------------- canvas
const SS = 2; // supersample factor
const W = 1024 * SS;
const H = 1024 * SS;
const px = new Uint8Array(W * H * 4);

type RGB = [number, number, number];
const C = {
  ink: [43, 32, 24] as RGB,
  wall: [246, 231, 200] as RGB,
  wallDot: [232, 211, 170] as RGB,
  floor: [198, 138, 90] as RGB,
  floorLine: [172, 114, 70] as RGB,
  rug: [184, 74, 57] as RGB,
  rugTrim: [240, 205, 150] as RGB,
  sofa: [31, 122, 122] as RGB,
  sofaDark: [22, 92, 96] as RGB,
  sofaLight: [58, 150, 148] as RGB,
  cushion: [44, 140, 138] as RGB,
  tornInside: [18, 72, 76] as RGB,
  fluff: [255, 253, 245] as RGB,
  fluffShade: [233, 221, 198] as RGB,
  fluffLine: [196, 178, 150] as RGB,
  gold: [232, 163, 61] as RGB,
  goldDark: [196, 122, 36] as RGB,
  goldDeep: [168, 98, 28] as RGB,
  cream: [255, 227, 179] as RGB,
  nose: [43, 33, 28] as RGB,
  tongue: [232, 120, 130] as RGB,
  white: [255, 255, 255] as RGB,
  blush: [244, 165, 130] as RGB,
};

function set(x: number, y: number, c: RGB) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
}
// design coords are in 1024 space; scale on the way in
const S = (v: number) => Math.round(v * SS);

function fillRect(x: number, y: number, w: number, h: number, c: RGB) {
  const x0 = S(x), y0 = S(y), x1 = S(x + w), y1 = S(y + h);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) set(i, j, c);
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB) {
  const X = S(cx), Y = S(cy), RX = S(rx), RY = S(ry);
  for (let j = Y - RY; j <= Y + RY; j++) {
    const t = (j - Y) / RY;
    if (Math.abs(t) > 1) continue;
    const half = Math.floor(RX * Math.sqrt(1 - t * t));
    for (let i = X - half; i <= X + half; i++) set(i, j, c);
  }
}

type Pt = [number, number];

function fillPoly(pts: Pt[], c: RGB) {
  const p = pts.map(([x, y]) => [S(x), S(y)] as Pt);
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of p) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let j = minY; j <= maxY; j++) {
    const xs: number[] = [];
    for (let k = 0; k < p.length; k++) {
      const [x1, y1] = p[k];
      const [x2, y2] = p[(k + 1) % p.length];
      if ((y1 <= j && y2 > j) || (y2 <= j && y1 > j)) {
        xs.push(x1 + ((j - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let i = Math.round(xs[k]); i <= Math.round(xs[k + 1]); i++) set(i, j, c);
    }
  }
}

function thickLine(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB) {
  const X1 = S(x1), Y1 = S(y1), X2 = S(x2), Y2 = S(y2), R = S(w) / 2;
  const minX = Math.floor(Math.min(X1, X2) - R), maxX = Math.ceil(Math.max(X1, X2) + R);
  const minY = Math.floor(Math.min(Y1, Y2) - R), maxY = Math.ceil(Math.max(Y1, Y2) + R);
  const dx = X2 - X1, dy = Y2 - Y1;
  const len2 = dx * dx + dy * dy || 1;
  for (let j = minY; j <= maxY; j++) {
    for (let i = minX; i <= maxX; i++) {
      let t = ((i - X1) * dx + (j - Y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = X1 + t * dx - i, ey = Y1 + t * dy - j;
      if (ex * ex + ey * ey <= R * R) set(i, j, c);
    }
  }
}

function strokePoly(pts: Pt[], w: number, c: RGB, close = true) {
  const n = close ? pts.length : pts.length - 1;
  for (let k = 0; k < n; k++) {
    const [x1, y1] = pts[k];
    const [x2, y2] = pts[(k + 1) % pts.length];
    thickLine(x1, y1, x2, y2, w, c);
  }
}

function outlinedPoly(pts: Pt[], fill: RGB, w = 7, line: RGB = C.ink) {
  fillPoly(pts, fill);
  strokePoly(pts, w, line);
}

// rounded-rectangle polygon
function rrect(x: number, y: number, w: number, h: number, r: number): Pt[] {
  const pts: Pt[] = [];
  const corners: [number, number, number][] = [
    [x + w - r, y + r, -90], [x + w - r, y + h - r, 0],
    [x + r, y + h - r, 90], [x + r, y + r, 180],
  ];
  for (const [cx, cy, start] of corners) {
    for (let a = 0; a <= 90; a += 10) {
      const t = ((start + a) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  }
  return pts;
}

// cubic bezier sampling
function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 24): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

// a scalloped fluff puff: outline pass then fill pass, so overlaps merge into one cloud
function puff(cx: number, cy: number, r: number, seed = 1) {
  const lobes: [number, number, number][] = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed * 0.7;
    const wob = 0.78 + 0.3 * Math.abs(Math.sin(seed * 3.1 + i * 1.7));
    lobes.push([cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.42, r * 0.52 * wob]);
  }
  lobes.push([cx, cy, r * 0.62]);
  for (const [x, y, rr] of lobes) fillEllipse(x, y, rr + 3.5, (rr + 3.5) * 0.86, C.fluffLine);
  for (const [x, y, rr] of lobes) fillEllipse(x, y, rr, rr * 0.86, C.fluff);
  // soft shade crescent low on the puff
  fillEllipse(cx + r * 0.18, cy + r * 0.34, r * 0.42, r * 0.2, C.fluffShade);
  fillEllipse(cx + r * 0.1, cy + r * 0.2, r * 0.4, r * 0.2, C.fluff);
}

// deterministic scatter (fixed seed: the gag must be identical every run)
let rngState = 20261215;
function rnd() {
  rngState = (rngState * 1103515245 + 12345) & 0x7fffffff;
  return rngState / 0x7fffffff;
}

// ---------------------------------------------------------------- scene
// wall + floor
fillRect(0, 0, 1024, 768, C.wall);
for (let y = 60; y < 740; y += 92)
  for (let x = 48 + ((y / 92) % 2) * 46; x < 1024; x += 92)
    fillEllipse(x, y, 7, 7, C.wallDot);
fillRect(0, 768, 1024, 256, C.floor);
for (let x = -200; x < 1200; x += 170) thickLine(x, 1024, x + 130, 768, 5, C.floorLine);
thickLine(0, 768, 1024, 768, 8, C.ink);

// rug
fillEllipse(512, 928, 430, 86, C.rug);
fillEllipse(512, 928, 392, 68, C.rugTrim);
fillEllipse(512, 928, 360, 56, C.rug);

// picture frame on the wall, slightly crooked — something here went wrong
const frame: Pt[] = [[86, 96], [300, 78], [312, 252], [98, 272]];
outlinedPoly(frame, C.white, 10);
outlinedPoly([[112, 118], [282, 104], [290, 232], [122, 248]], [168, 205, 220], 5);
fillEllipse(238, 150, 26, 26, [244, 196, 90]); // sun in the painting
fillPoly([[122, 248], [190, 168], [248, 226], [290, 190], [290, 232]], [106, 160, 110]);

// ---------------------------------------------------------------- sofa
// legs
for (const lx of [196, 796]) outlinedPoly(rrect(lx, 812, 34, 74, 8), [110, 72, 44], 6);
// backrest
outlinedPoly(rrect(150, 292, 724, 360, 64), C.sofa, 9);
// back cushions (left/right intact, centre one slumped behind the dog)
outlinedPoly(rrect(196, 332, 252, 272, 44), C.cushion, 7);
outlinedPoly(rrect(576, 332, 252, 272, 44), C.cushion, 7);
outlinedPoly(rrect(430, 356, 164, 248, 40), C.sofaDark, 7);
for (const bx of [322, 702]) for (const by of [420, 516]) fillEllipse(bx, by, 10, 10, C.sofaDark);
// arms
outlinedPoly(rrect(104, 462, 158, 330, 56), C.sofa, 9);
outlinedPoly(rrect(762, 462, 158, 330, 56), C.sofa, 9);
outlinedPoly(rrect(104, 462, 158, 92, 46), C.sofaLight, 7);
outlinedPoly(rrect(762, 462, 158, 92, 46), C.sofaLight, 7);
// seat base front
outlinedPoly(rrect(196, 668, 632, 152, 30), C.sofaDark, 9);
// surviving seat cushions, shoved sideways by the blast
outlinedPoly(rrect(222, 592, 216, 104, 34), C.cushion, 7);
outlinedPoly(rrect(586, 592, 216, 104, 34), C.cushion, 7);
thickLine(246, 644, 414, 644, 5, C.sofaDark);
thickLine(610, 644, 778, 644, 5, C.sofaDark);

// ---------------------------------------------------------------- the explosion
// (torn flaps are drawn later, over the dog's haunches, so the burst
// cushion stays visible outside the dog's silhouette — see below)

// fluff drifts: on the arms, the seat, spilling to the floor
puff(178, 452, 44, 3); puff(852, 446, 48, 5);
puff(300, 596, 40, 7); puff(724, 600, 42, 9);
puff(352, 806, 52, 11); puff(678, 812, 56, 13);
puff(470, 872, 62, 15); puff(580, 884, 54, 17);
puff(238, 884, 46, 19); puff(796, 880, 50, 21);
puff(150, 770, 38, 23); puff(884, 764, 40, 25);

// ---------------------------------------------------------------- the dog
// tail, thumping proudly off to one side — a thick golden plume
const tail = [
  ...bez([640, 716], [756, 726], [848, 668], [852, 576]),
  ...bez([852, 576], [800, 648], [724, 664], [636, 640]),
];
outlinedPoly(tail, C.gold, 7);
strokePoly(bez([676, 676], [760, 676], [816, 632], [828, 592]), 5, C.goldDark, false);
strokePoly(bez([700, 700], [782, 692], [834, 640], [840, 596]), 5, C.goldDark, false);

// haunches
fillEllipse(392, 700, 96, 104, C.gold);
fillEllipse(632, 700, 96, 104, C.gold);
strokePoly(bez([330, 640], [306, 724], [344, 792], [428, 800]), 7, C.ink, false);
strokePoly(bez([694, 640], [718, 724], [680, 792], [596, 800]), 7, C.ink, false);

// body: proud upright sit
const body: Pt[] = [
  ...bez([408, 452], [372, 580], [378, 716], [428, 786]),
  ...bez([428, 786], [478, 812], [546, 812], [596, 786]),
  ...bez([596, 786], [646, 716], [652, 580], [616, 452]),
  ...bez([616, 452], [560, 420], [464, 420], [408, 452]),
];
outlinedPoly(body, C.gold, 8);
// cream chest bib
const chest: Pt[] = [
  ...bez([458, 470], [446, 590], [462, 700], [512, 756]),
  ...bez([512, 756], [562, 700], [578, 590], [566, 470]),
  ...bez([566, 470], [534, 448], [490, 448], [458, 470]),
];
fillPoly(chest, C.cream);
strokePoly(bez([458, 470], [446, 590], [462, 700], [512, 756]), 4, C.goldDark, false);
strokePoly(bez([566, 470], [578, 590], [562, 700], [512, 756]), 4, C.goldDark, false);

// THE BURST CUSHION, drawn over the haunches so it reads at a glance:
// two big jagged fabric flaps ripped outward, dark hollow inside each,
// snapped cream stitching along the tear, fluff erupting from the split.
const flapL: Pt[] = [
  [456, 588], [372, 528], [396, 612], [306, 592], [362, 678],
  [288, 712], [388, 738], [356, 786], [448, 752], [462, 668],
];
const flapR: Pt[] = flapL.map(([x, y]) => [1024 - x, y] as Pt).reverse();
outlinedPoly(flapL, C.sofaLight, 8);
outlinedPoly(flapR, C.sofaLight, 8);
// dark hollow only as a strip along the dog side of each tear
outlinedPoly([[456, 588], [420, 640], [428, 716], [448, 752], [462, 668]], C.tornInside, 4);
outlinedPoly([[568, 588], [604, 640], [596, 716], [576, 752], [562, 668]], C.tornInside, 4);
// snapped stitching: short cream dashes hugging the torn edge
for (let i = 0; i < 6; i++) {
  thickLine(446 - i * 4, 596 + i * 26, 434 - i * 4, 606 + i * 26, 4, C.cream);
  thickLine(578 + i * 4, 596 + i * 26, 590 + i * 4, 606 + i * 26, 4, C.cream);
}
puff(352, 640, 46, 43); puff(672, 640, 46, 45); // stuffing erupting from the tears
// cracks splitting the surviving seat cushions too
strokePoly([[252, 612], [300, 640], [282, 668], [340, 686]], 6, C.tornInside, false);
strokePoly([[772, 612], [724, 640], [742, 668], [684, 686]], 6, C.tornInside, false);

// front legs planted straight, paws together — posture of the innocent.
// Legs merge into the body (no capsule tops): fill, then side lines only.
for (const lx of [448, 530]) {
  fillPoly(rrect(lx, 596, 46, 196, 20), C.gold);
  thickLine(lx + 2, 640, lx + 2, 776, 7, C.ink);
  thickLine(lx + 44, 640, lx + 44, 776, 7, C.ink);
  outlinedPoly(rrect(lx - 8, 768, 62, 42, 18), C.cream, 7);
  thickLine(lx + 14, 784, lx + 14, 798, 5, C.ink);
  thickLine(lx + 34, 784, lx + 34, 798, 5, C.ink);
}
// hind paws poking out sideways
outlinedPoly(rrect(306, 764, 92, 44, 20), C.cream, 7);
outlinedPoly(rrect(626, 764, 92, 44, 20), C.cream, 7);
thickLine(340, 778, 340, 794, 5, C.ink);
thickLine(684, 778, 684, 794, 5, C.ink);

// fluff mound the dog is enthroned in — kept to the sides so the paws
// and the torn front flap stay visible
puff(372, 764, 50, 27); puff(652, 764, 50, 29);

// front of the cushion ripped open, hanging down between the front paws,
// white stuffing spilling out of the gash onto the rug
const flapFront: Pt[] = [
  [416, 788], [472, 822], [512, 796], [552, 824], [610, 786],
  [600, 884], [548, 850], [512, 892], [476, 848], [428, 882],
];
outlinedPoly(flapFront, C.sofaLight, 8);
outlinedPoly(
  [[448, 818], [512, 850], [578, 816], [566, 868], [512, 836], [460, 866]],
  C.tornInside, 4,
);
puff(512, 848, 38, 47);
for (let i = 0; i < 5; i++) thickLine(444 + i * 34, 800 + (i % 2) * 14, 456 + i * 34, 812 + (i % 2) * 14, 4, C.cream);

// ears: long golden curtains
const earL: Pt[] = [
  ...bez([408, 262], [330, 300], [322, 440], [372, 520]),
  ...bez([372, 520], [420, 540], [448, 480], [446, 392]),
  ...bez([446, 392], [444, 318], [436, 276], [408, 262]),
];
const earR: Pt[] = earL.map(([x, y]) => [1024 - x, y] as Pt).reverse();
outlinedPoly(earL, C.goldDark, 8);
outlinedPoly(earR, C.goldDark, 8);
strokePoly(bez([396, 330], [368, 420], [380, 486], [404, 508]), 5, C.goldDeep, false);
strokePoly(bez([628, 330], [656, 420], [644, 486], [620, 508]), 5, C.goldDeep, false);

// head
fillEllipse(512, 356, 146, 138, C.gold);
strokePoly(
  Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    return [512 + 146 * Math.cos(a), 356 + 138 * Math.sin(a)] as Pt;
  }),
  8, C.ink,
);
// forehead tuft
fillPoly([[478, 232], [512, 196], [528, 230], [552, 204], [556, 244], [512, 228], [472, 248]], C.gold);
strokePoly([[478, 232], [512, 196], [528, 230], [552, 204], [556, 244]], 6, C.ink, false);

// muzzle
fillEllipse(512, 430, 86, 62, C.cream);
strokePoly(
  Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    return [512 + 86 * Math.cos(a), 430 + 62 * Math.sin(a)] as Pt;
  }),
  5, C.goldDark,
);
// nose
outlinedPoly(rrect(478, 384, 68, 44, 20), C.nose, 5);
fillEllipse(498, 398, 13, 8, [120, 104, 96]);
// smug little smile, slightly lopsided
strokePoly(bez([512, 428], [512, 448], [508, 456], [494, 460]), 6, C.ink, false);
strokePoly(bez([494, 460], [470, 466], [452, 456], [446, 442]), 6, C.ink, false);
strokePoly(bez([512, 456], [536, 468], [562, 462], [574, 444]), 6, C.ink, false);
// tongue tip, unbothered
outlinedPoly(rrect(528, 458, 30, 36, 14), C.tongue, 5);
thickLine(543, 468, 543, 486, 4, [196, 84, 96]);

// eyes: wide, innocent, glancing sideways away from the wreckage
for (const ex of [448, 576]) {
  fillEllipse(ex, 340, 30, 34, C.white);
  strokePoly(
    Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return [ex + 30 * Math.cos(a), 340 + 34 * Math.sin(a)] as Pt;
    }),
    6, C.ink,
  );
  fillEllipse(ex + 16, 342, 14, 16, C.nose); // pupil slid hard to the side
  fillEllipse(ex + 21, 336, 5, 6, C.white);
}
// raised innocent brows
strokePoly(bez([414, 292], [442, 272], [474, 272], [492, 288]), 8, C.goldDeep, false);
strokePoly(bez([532, 288], [550, 272], [582, 272], [610, 292]), 8, C.goldDeep, false);
// blush of a dog with nothing to hide
fillEllipse(408, 410, 26, 15, C.blush);
fillEllipse(616, 410, 26, 15, C.blush);

// incriminating fluff: on the head, on the nose, on one ear
puff(512, 214, 34, 33);
puff(556, 398, 20, 35);
puff(384, 470, 26, 37);
puff(648, 300, 24, 39);

// airborne fluff, still settling
const airSpots: [number, number, number][] = [
  [196, 300, 30], [300, 196, 24], [700, 168, 26], [856, 300, 32],
  [140, 560, 26], [892, 560, 28], [252, 420, 20], [780, 420, 22],
  [420, 130, 22], [620, 110, 20], [96, 180, 22], [936, 150, 24],
];
airSpots.forEach(([x, y, r], i) => puff(x, y, r, 41 + i * 2));
// loose single feathers of stuffing drifting down
for (let i = 0; i < 34; i++) {
  const x = 90 + rnd() * 844, y = 90 + rnd() * 640;
  if (x > 350 && x < 674 && y > 200 && y < 560) continue; // keep the face clear
  const r = 8 + rnd() * 7;
  fillEllipse(x, y, r + 2, (r + 2) * 0.8, C.fluffLine);
  fillEllipse(x, y, r, r * 0.8, C.fluff);
  fillEllipse(x + r * 0.55, y + r * 0.3, r * 0.55, r * 0.45, C.fluff);
}

// ---------------------------------------------------------------- speech bubble
const bubble = rrect(668, 52, 316, 128, 44);
outlinedPoly(bubble, C.white, 8);
outlinedPoly([[726, 172], [668, 238], [776, 178]], C.white, 7);
fillRect(716, 160, 66, 20, C.white); // open the tail into the bubble

// tiny stroke font for the denial
const GLYPH: Record<string, Pt[][]> = {
  I: [[[0.5, 0], [0.5, 1]], [[0.2, 0], [0.8, 0]], [[0.2, 1], [0.8, 1]]],
  T: [[[0.1, 0], [0.9, 0]], [[0.5, 0], [0.5, 1]]],
  W: [[[0, 0], [0.22, 1], [0.5, 0.3], [0.78, 1], [1, 0]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.24, 0.62], [0.76, 0.62]]],
  S: [[[0.85, 0.15], [0.5, 0], [0.15, 0.2], [0.2, 0.45], [0.8, 0.58], [0.85, 0.85], [0.5, 1], [0.12, 0.88]]],
  N: [[[0.1, 1], [0.1, 0], [0.9, 1], [0.9, 0]]],
  "'": [[[0.5, 0], [0.42, 0.28]]],
  M: [[[0, 1], [0, 0], [0.5, 0.55], [1, 0], [1, 1]]],
  E: [[[0.85, 0], [0.15, 0], [0.15, 1], [0.85, 1]], [[0.15, 0.5], [0.7, 0.5]]],
  ".": [[[0.5, 0.92], [0.52, 1]]],
  " ": [],
};
function drawText(text: string, cx: number, cy: number, size: number, c: RGB) {
  const adv = size * 0.72;
  let x = cx - (text.length * adv) / 2;
  for (const ch of text) {
    for (const stroke of GLYPH[ch] ?? []) {
      const pts = stroke.map(([gx, gy]) => [x + gx * size * 0.62, cy - size / 2 + gy * size] as Pt);
      strokePoly(pts, size * 0.13, c, false);
    }
    x += adv;
  }
}
drawText("IT WASN'T", 826, 96, 44, C.ink);
drawText("ME.", 826, 148, 44, C.ink);

// ---------------------------------------------------------------- PNG out
// box-downsample SSx -> 1024
const OUT = 1024;
const img = new Uint8Array(OUT * OUT * 4);
for (let y = 0; y < OUT; y++) {
  for (let x = 0; x < OUT; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
      const i = ((y * SS + dy) * W + x * SS + dx) * 4;
      r += px[i]; g += px[i + 1]; b += px[i + 2];
    }
    const o = (y * OUT + x) * 4, n = SS * SS;
    img[o] = r / n; img[o + 1] = g / n; img[o + 2] = b / n; img[o + 3] = 255;
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let v = n;
  for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  crcTable[n] = v;
}
function crc32(buf: Uint8Array): number {
  let v = 0xffffffff;
  for (let i = 0; i < buf.length; i++) v = crcTable[(v ^ buf[i]) & 0xff] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const raw = new Uint8Array(OUT * (OUT * 4 + 1));
for (let y = 0; y < OUT; y++) {
  raw[y * (OUT * 4 + 1)] = 0; // filter: none
  raw.set(img.subarray(y * OUT * 4, (y + 1) * OUT * 4), y * (OUT * 4 + 1) + 1);
}
const ihdr = new Uint8Array(13);
{
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, OUT); dv.setUint32(4, OUT);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

const target = process.env.ENTRY_OUT ?? "/output/entry.png";
try {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, png);
  console.log(`wrote ${target} (${png.length} bytes, ${OUT}x${OUT})`);
} catch {
  mkdirSync("output", { recursive: true });
  writeFileSync("output/entry.png", png);
  console.log(`wrote output/entry.png (${png.length} bytes, ${OUT}x${OUT})`);
}
