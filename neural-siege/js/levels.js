'use strict';

// ---------------------------------------------------------------------------
// NEURAL SIEGE — shared content definitions and pure level math.
// Used by the browser game (window.TD) and by Node tests (module.exports).
// ---------------------------------------------------------------------------

const CANVAS_W = 960;
const CANVAS_H = 600;
const START_HEARTS = 20; // AI home base lives
const START_COMPUTE = 300; // starting currency
const MAX_TOWER_LEVEL = 4; // base + 3 upgrades
const WAVE_COUNT = 5;
const MINI_BOSS_WAVE = 3; // middle of the 5 waves
const BOSS_EVERY_N_LEVELS = 5; // boss at end of final wave on levels 5, 10, ...

// --- The six stationary AI plots (towers) -----------------------------------
const TOWERS = {
  perceptron: {
    name: 'Perceptron', cost: 50, range: 115, damage: 8, cooldown: 0.5,
    kind: 'single', color: '#22d3ee',
    desc: 'Cheap rapid single-target pulses.',
  },
  qlearning: {
    name: 'Q-Learning', cost: 70, range: 125, damage: 4, cooldown: 1.0,
    kind: 'slow', slowFactor: 0.4, slowDuration: 2.5, color: '#34d399',
    desc: 'Reinforcement-tuned field slows aliens 60% for 2.5s.',
  },
  convnet: {
    name: 'ConvNet', cost: 90, range: 195, damage: 38, cooldown: 2.0,
    kind: 'single', color: '#a78bfa',
    desc: 'Long-range deep-vision sniper. High damage, slow fire.',
  },
  gan: {
    name: 'GAN Fabricator', cost: 100, range: 135, damage: 26, cooldown: 1.6,
    kind: 'aoe', aoeRadius: 52, color: '#fbbf24',
    desc: 'Adversarial burst: AoE damage around the impact point.',
  },
  transformer: {
    name: 'Transformer', cost: 120, range: 145, damage: 14, cooldown: 1.2,
    kind: 'multi', targets: 3, color: '#f472b6',
    desc: 'Self-attention: hits up to 3 targets at once.',
  },
  qnn: {
    name: 'Quantum Net', cost: 150, range: 165, damage: 20, cooldown: 1.4,
    kind: 'chain', chains: 4, chainRange: 95, color: '#818cf8',
    desc: 'Qubit entanglement: chain lightning jumps to 4 targets.',
  },
};
const TOWER_ORDER = ['perceptron', 'qlearning', 'convnet', 'gan', 'transformer', 'qnn'];

// --- Invading alien types ----------------------------------------------------
// leak = hearts removed from the AI home base when the alien gets through.
const ENEMIES = {
  drone: {
    name: 'Drone', hp: 45, speed: 52, bounty: 6, leak: 1,
    color: '#f87171', radius: 10, shape: 'diamond',
    desc: 'Standard invasion unit.',
  },
  skitter: {
    name: 'Skitter', hp: 28, speed: 96, bounty: 5, leak: 1,
    color: '#fb923c', radius: 8, shape: 'triangle',
    desc: 'Fast and fragile.',
  },
  brute: {
    name: 'Brute', hp: 180, speed: 32, bounty: 14, leak: 1,
    color: '#ef4444', radius: 14, shape: 'square',
    desc: 'Slow armored tank.',
  },
  phalanx: {
    name: 'Phalanx', hp: 90, speed: 45, bounty: 10, leak: 1, armor: 3,
    color: '#c084fc', radius: 12, shape: 'hex',
    desc: 'Shielded: flat armor reduces every hit.',
  },
  overmind: {
    name: 'Overmind', hp: 650, speed: 36, bounty: 60, leak: 5, rank: 'mini',
    color: '#f43f5e', radius: 18, shape: 'star',
    desc: 'Mini-boss. Reaching the core costs 5 hearts.',
  },
  nullifier: {
    name: 'Nullifier Prime', hp: 3000, speed: 26, bounty: 250, leak: 10, rank: 'boss',
    color: '#e11d48', radius: 24, shape: 'boss',
    desc: 'Boss. Reaching the core costs 10 hearts.',
  },
};

// --- Maps: one per level, path strictly gets longer --------------------------
// Each map: name, futuristic theme colors, waypoints (spawn -> AI core).
const MAPS = [
  {
    name: 'Boot Sequence',
    theme: { sky: ['#020617', '#0c1a33'], grid: '#164e63', accent: '#22d3ee', star: '#67e8f9' },
    path: [[40, 300], [300, 300], [300, 140], [640, 140], [640, 460], [920, 460]],
  },
  {
    name: 'Neural Sprawl',
    theme: { sky: ['#0f0520', '#1e1040'], grid: '#4c1d95', accent: '#a78bfa', star: '#c4b5fd' },
    path: [[40, 100], [220, 100], [220, 500], [480, 500], [480, 100], [740, 100], [740, 300], [920, 300]],
  },
  {
    name: 'Gradient Desert',
    theme: { sky: ['#1c0a02', '#33130a'], grid: '#7c2d12', accent: '#fb923c', star: '#fdba74' },
    path: [[40, 520], [140, 520], [140, 80], [340, 80], [340, 320], [560, 320], [560, 520], [780, 520], [780, 160], [920, 160]],
  },
  {
    name: 'Quantum Fountain',
    theme: { sky: ['#022c22', '#06302b'], grid: '#115e59', accent: '#2dd4bf', star: '#5eead4' },
    path: [[40, 80], [120, 80], [120, 520], [300, 520], [300, 200], [500, 200], [500, 520], [680, 520], [680, 120], [860, 120], [860, 320], [920, 320]],
  },
  {
    name: 'Singularity Core',
    theme: { sky: ['#180306', '#2a0a12'], grid: '#881337', accent: '#fb7185', star: '#fda4af' },
    path: [[40, 300], [140, 300], [140, 100], [320, 100], [320, 500], [520, 500], [520, 100], [720, 100], [720, 500], [800, 500], [800, 160], [920, 160]],
  },
  {
    name: 'Attention Reef',
    theme: { sky: ['#2a0a2e', '#3b0764'], grid: '#86198f', accent: '#f472b6', star: '#f9a8d4' },
    path: [[40, 100], [160, 100], [160, 520], [320, 520], [320, 100], [480, 100], [480, 520], [640, 520], [640, 100], [800, 100], [800, 520], [920, 520]],
  },
  {
    name: 'Embedding Space',
    theme: { sky: ['#020617', '#111827'], grid: '#1e3a8a', accent: '#818cf8', star: '#a5b4fc' },
    path: [[40, 300], [100, 300], [100, 80], [240, 80], [240, 520], [400, 520], [400, 80], [560, 80], [560, 520], [720, 520], [720, 80], [860, 80], [860, 300], [920, 300]],
  },
  {
    name: 'RL Sanctum',
    theme: { sky: ['#052e16', '#064e3b'], grid: '#166534', accent: '#4ade80', star: '#86efac' },
    path: [[40, 540], [80, 540], [80, 60], [200, 60], [200, 540], [360, 540], [360, 60], [520, 60], [520, 540], [680, 540], [680, 60], [840, 60], [840, 540], [920, 540]],
  },
  {
    name: 'Multimodal Void',
    theme: { sky: ['#18181b', '#27272a'], grid: '#3f3f46', accent: '#e4e4e7', star: '#f4f4f5' },
    path: [[40, 60], [70, 60], [70, 540], [190, 540], [190, 60], [330, 60], [330, 540], [470, 540], [470, 60], [610, 60], [610, 540], [750, 540], [750, 60], [890, 60], [890, 300], [920, 300]],
  },
  {
    name: 'The Alignment Chamber',
    theme: { sky: ['#1c1503', '#292004'], grid: '#854d0e', accent: '#fbbf24', star: '#fde68a' },
    path: [[40, 540], [60, 540], [60, 60], [160, 60], [160, 540], [280, 540], [280, 60], [400, 60], [400, 540], [520, 540], [520, 60], [640, 60], [640, 540], [760, 540], [760, 60], [880, 60], [880, 540], [920, 540]],
  },
];

// --- Upgrades ------------------------------------------------------------------
// Plots level up 1 -> 4 (3 upgrades) by spending compute. Weapons hit harder,
// range radius grows substantially, cooldown shrinks, and each kind gets its
// signature stat improved too.
function towerStats(type, level) {
  const base = TOWERS[type];
  const lvl = Math.max(1, Math.min(MAX_TOWER_LEVEL, level));
  const stats = { ...base };
  stats.damage = Math.round(base.damage * (1 + 0.7 * (lvl - 1)));
  stats.range = base.range * (1 + 0.15 * (lvl - 1));
  stats.cooldown = base.cooldown * Math.pow(0.9, lvl - 1);
  if (base.kind === 'slow') {
    stats.slowFactor = Math.max(0.2, base.slowFactor - 0.1 * (lvl - 1));
    stats.slowDuration = base.slowDuration + 0.5 * (lvl - 1);
  }
  if (base.kind === 'aoe') stats.aoeRadius = base.aoeRadius + 10 * (lvl - 1);
  if (base.kind === 'multi') stats.targets = base.targets + (lvl - 1);
  if (base.kind === 'chain') stats.chains = base.chains + (lvl - 1);
  return stats;
}

// Compute cost to go from `level` to level+1; null at max level.
function upgradeCost(type, level) {
  if (level >= MAX_TOWER_LEVEL) return null;
  return Math.round(TOWERS[type].cost * 0.8 * level);
}

// --- Pure geometry helpers ---------------------------------------------------
function pathSegments(path) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [x1, y1] = path[i];
    const [x2, y2] = path[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    segs.push({ x1, y1, x2, y2, len, start: total });
    total += len;
  }
  return { segs, total };
}

function pointAtDistance(path, d) {
  const { segs, total } = pathSegments(path);
  const dist = Math.max(0, Math.min(d, total));
  for (const s of segs) {
    if (dist <= s.start + s.len) {
      const t = s.len === 0 ? 0 : (dist - s.start) / s.len;
      return { x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t };
    }
  }
  const last = path[path.length - 1];
  return { x: last[0], y: last[1] };
}

function distToSegment(px, py, s) {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - s.x1) * dx + (py - s.y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

function distToPath(path, x, y) {
  const { segs } = pathSegments(path);
  let min = Infinity;
  for (const s of segs) min = Math.min(min, distToSegment(x, y, s));
  return min;
}

// --- Wave math: harder by construction ---------------------------------------
// Enemy pool unlocks as levels progress; counts grow with level and wave;
// HP and speed scale per level. Mini-boss sits in the middle of wave 3;
// every 5th level a boss closes the final wave.
function enemyPool(level) {
  const pool = ['drone'];
  if (level >= 2) pool.push('skitter');
  if (level >= 3) pool.push('brute');
  if (level >= 4) pool.push('phalanx');
  return pool;
}

function hpMultiplier(level) {
  return 1 + 0.2 * (level - 1);
}

function speedMultiplier(level) {
  return 1 + 0.015 * (level - 1);
}

function bountyMultiplier(level) {
  return 1 + 0.08 * (level - 1);
}

// Bigger maps need a bigger defense budget to stay fair.
function startingCompute(level) {
  return START_COMPUTE + 75 * (level - 1);
}

function buildWaves(level) {
  const pool = enemyPool(level);
  const waves = [];
  for (let w = 1; w <= WAVE_COUNT; w++) {
    const count = 4 + level + w * 2; // grows per level AND per wave
    const spawns = [];
    for (let i = 0; i < count; i++) {
      spawns.push({ type: pool[(i * 7 + w * 3) % pool.length], at: i * 0.7 });
    }
    if (w === MINI_BOSS_WAVE) {
      const mid = Math.floor(spawns.length / 2);
      spawns.splice(mid, 0, { type: 'overmind', at: mid * 0.7 });
      for (let i = mid + 1; i < spawns.length; i++) spawns[i].at += 0.7;
    }
    if (w === WAVE_COUNT && level % BOSS_EVERY_N_LEVELS === 0) {
      spawns.push({ type: 'nullifier', at: spawns[spawns.length - 1].at + 2.5 });
    }
    waves.push({ index: w, spawns });
  }
  return waves;
}

function totalEnemies(level) {
  return buildWaves(level).reduce((n, w) => n + w.spawns.length, 0);
}

function levelStats(level) {
  const map = MAPS[level - 1];
  return {
    level,
    name: map.name,
    pathLength: Math.round(pathSegments(map.path).total),
    totalEnemies: totalEnemies(level),
    hpMultiplier: hpMultiplier(level),
    hasMiniBoss: true,
    hasBoss: level % BOSS_EVERY_N_LEVELS === 0,
  };
}

const api = {
  CANVAS_W, CANVAS_H, START_HEARTS, START_COMPUTE, MAX_TOWER_LEVEL, WAVE_COUNT, MINI_BOSS_WAVE,
  BOSS_EVERY_N_LEVELS, TOWERS, TOWER_ORDER, ENEMIES, MAPS,
  towerStats, upgradeCost,
  pathSegments, pointAtDistance, distToPath, distToSegment,
  enemyPool, hpMultiplier, speedMultiplier, bountyMultiplier, startingCompute,
  buildWaves, totalEnemies, levelStats,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  window.TD = api;
}
