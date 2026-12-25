// The figure is a small skeleton. A pose is one direction per bone, so limbs keep
// their length while blending between poses.
export type Vec = [number, number, number];

type Bone = { from: number; to: number; length: number };

// Joints: 0 pelvis, 1 chest, 2 head, 3/4 shoulders, 5/6 elbows, 7/8 hands,
// 9/10 hips, 11/12 knees, 13/14 ankles, 15/16 toes. Even numbers from 4 are mirrored.
export const JOINTS = 17;

const BONES: Bone[] = [
  { from: 0, to: 1, length: 0.5 },
  { from: 1, to: 2, length: 0.34 },
  { from: 1, to: 3, length: 0.2 },
  { from: 1, to: 4, length: 0.2 },
  { from: 3, to: 5, length: 0.31 },
  { from: 4, to: 6, length: 0.31 },
  { from: 5, to: 7, length: 0.3 },
  { from: 6, to: 8, length: 0.3 },
  { from: 0, to: 9, length: 0.12 },
  { from: 0, to: 10, length: 0.12 },
  { from: 9, to: 11, length: 0.46 },
  { from: 10, to: 12, length: 0.46 },
  { from: 11, to: 13, length: 0.46 },
  { from: 12, to: 14, length: 0.46 },
  { from: 13, to: 15, length: 0.15 },
  { from: 14, to: 16, length: 0.15 },
];

export type Pose = Vec[];

const mirror = (v: Vec): Vec => [-v[0], v[1], v[2]];

type Side = { arm: Vec; fore: Vec; thigh: Vec; shin: Vec; foot?: Vec };

function pose(spine: Vec, neck: Vec, left: Side, right: Side = left): Pose {
  const foot: Vec = [0.25, -0.05, 1];
  return [
    spine, neck,
    [1, -0.04, 0], [-1, -0.04, 0],
    left.arm, mirror(right.arm),
    left.fore, mirror(right.fore),
    [1, -0.25, 0], [-1, -0.25, 0],
    left.thigh, mirror(right.thigh),
    left.shin, mirror(right.shin),
    left.foot ?? foot, mirror(right.foot ?? foot),
  ];
}

const up: Vec = [0, 1, 0];
const strideFront: Side = { arm: [0.25, -0.75, -0.75], fore: [0.05, -0.35, 0.9], thigh: [0.05, -0.15, 1], shin: [0, -1, -0.25] };
const strideBack: Side = { arm: [0.2, -0.6, 0.8], fore: [-0.15, 0.85, 0.5], thigh: [0.05, -1, -0.3], shin: [0, -0.8, -0.65], foot: [0.1, -0.7, 0.6] };
const legsWide = { thigh: [0.55, -1, 0] as Vec, shin: [0.32, -1, -0.05] as Vec };
const legsIn = { thigh: [0.1, -1, 0.04] as Vec, shin: [0.03, -1, -0.04] as Vec };

const run: Pose[] = [pose([0, 1, 0.16], up, strideFront, strideBack), pose([0, 1, 0.16], up, strideBack, strideFront)];
const jack: Pose[] = [
  pose(up, up, { arm: [0.35, -1, 0], fore: [0.1, -1, 0.2], ...legsIn }),
  pose(up, up, { arm: [0.8, 0.75, 0], fore: [-0.1, 1, 0], ...legsWide }),
];
const squat: Pose[] = [
  pose(up, up, { arm: [0.2, -0.5, 0.8], fore: [-0.3, 0.6, 0.8], thigh: [0.3, -1, 0.05], shin: [0.1, -1, -0.05] }),
  pose([0, 1, 0.55], [0, 1, 0.1], { arm: [0.1, 0, 1], fore: [-0.35, 0.35, 1], thigh: [0.55, -0.12, 0.9], shin: [0.02, -1, -0.45] }),
];
const reach: Pose[] = [-1, 1].map((s) =>
  pose([0.32 * s, 1, 0], [0.4 * s, 1, 0],
    { arm: [s > 0 ? 0.55 : 0.1, s > 0 ? -0.5 : 1, 0], fore: [s > 0 ? -0.8 : -0.6, s > 0 ? -0.3 : 0.9, 0.1], ...legsWide },
    { arm: [s > 0 ? 0.1 : 0.55, s > 0 ? 1 : -0.5, 0], fore: [s > 0 ? -0.6 : -0.8, s > 0 ? 0.9 : -0.3, 0.1], ...legsWide }),
);
const slump: Pose[] = [0, 1].map((b) =>
  pose([0, 0.8, 0.5 + b * 0.1], [0, 0.45 - b * 0.12, 0.9],
    { arm: [0.35, -0.55, 0.85], fore: [-0.75, -0.1, 0.65], thigh: [0.25, 0.75, 0.85], shin: [0, -1, 0.3] }),
);

export type Move = { frames: Pose[]; tempo: number; hop: number };

export const RUN: Move = { frames: run, tempo: 1.35, hop: 0.09 };
export const SLUMP: Move = { frames: slump, tempo: 0.22, hop: 0 };
export const MOVES: Move[] = [
  { frames: jack, tempo: 0.95, hop: 0.12 },
  { frames: squat, tempo: 0.5, hop: 0 },
  { frames: reach, tempo: 0.42, hop: 0 },
  RUN,
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function blend(a: Pose, b: Pose, t: number): Pose {
  return a.map((v, i) => [mix(v[0], b[i][0], t), mix(v[1], b[i][1], t), mix(v[2], b[i][2], t)]);
}

export function sample(move: Move, seconds: number): { pose: Pose; hop: number } {
  const swing = 0.5 - 0.5 * Math.cos(seconds * move.tempo * Math.PI * 2);
  return { pose: blend(move.frames[0], move.frames[1], swing), hop: move.hop * 4 * swing * (1 - swing) };
}

/** Writes world positions into `out`, with the lowest joint resting on y = 0 plus `hop`. */
export function solve(p: Pose, hop: number, out: Float32Array) {
  out.fill(0);
  BONES.forEach(({ from, to, length }, i) => {
    const [x, y, z] = p[i];
    const k = length / (Math.hypot(x, y, z) || 1);
    out[to * 3] = out[from * 3] + x * k;
    out[to * 3 + 1] = out[from * 3 + 1] + y * k;
    out[to * 3 + 2] = out[from * 3 + 2] + z * k;
  });
  let low = Infinity;
  for (let j = 0; j < JOINTS; j++) low = Math.min(low, out[j * 3 + 1]);
  for (let j = 0; j < JOINTS; j++) out[j * 3 + 1] += hop - low;
}
