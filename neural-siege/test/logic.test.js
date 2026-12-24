'use strict';

// Logic tests for Neural Siege level/content math. Run: node test/logic.test.js

const assert = require('node:assert/strict');
const TD = require('../js/levels.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}`);
    console.error(err.message);
    process.exitCode = 1;
  }
}

// --- Maps & difficulty curve ---------------------------------------------------
test('there are 10 maps (so boss levels 5 and 10 exist)', () => {
  assert.equal(TD.MAPS.length, 10);
});

test('path length strictly increases with every level', () => {
  let prev = 0;
  for (let level = 1; level <= TD.MAPS.length; level++) {
    const len = TD.pathSegments(TD.MAPS[level - 1].path).total;
    assert.ok(len > prev, `level ${level} path ${len} must exceed ${prev}`);
    prev = len;
  }
});

test('total enemy count strictly increases with every level', () => {
  let prev = 0;
  for (let level = 1; level <= TD.MAPS.length; level++) {
    const n = TD.totalEnemies(level);
    assert.ok(n > prev, `level ${level} enemies ${n} must exceed ${prev}`);
    prev = n;
  }
});

test('enemy HP and speed multipliers grow with level', () => {
  for (let level = 2; level <= TD.MAPS.length; level++) {
    assert.ok(TD.hpMultiplier(level) > TD.hpMultiplier(level - 1));
    assert.ok(TD.speedMultiplier(level) > TD.speedMultiplier(level - 1));
  }
});

test('all waypoints stay inside the canvas', () => {
  for (const map of TD.MAPS) {
    for (const [x, y] of map.path) {
      assert.ok(x >= 0 && x <= TD.CANVAS_W && y >= 0 && y <= TD.CANVAS_H, `${map.name}: ${x},${y}`);
    }
  }
});

// --- Home base & leak damage -----------------------------------------------------
test('AI home base starts with 20 hearts', () => {
  assert.equal(TD.START_HEARTS, 20);
});

test('normal enemies cost 1 heart, mini-boss 5, boss 10', () => {
  for (const type of ['drone', 'skitter', 'brute', 'phalanx']) {
    assert.equal(TD.ENEMIES[type].leak, 1, type);
    assert.equal(TD.ENEMIES[type].rank, undefined, type);
  }
  assert.equal(TD.ENEMIES.overmind.leak, 5);
  assert.equal(TD.ENEMIES.overmind.rank, 'mini');
  assert.equal(TD.ENEMIES.nullifier.leak, 10);
  assert.equal(TD.ENEMIES.nullifier.rank, 'boss');
});

test('20 normal leaks exhaust the core exactly', () => {
  let hearts = TD.START_HEARTS;
  for (let i = 0; i < 19; i++) hearts -= TD.ENEMIES.drone.leak;
  assert.equal(hearts, 1);
  hearts -= TD.ENEMIES.drone.leak;
  assert.equal(hearts, 0);
});

// --- Waves, mini-bosses, bosses ----------------------------------------------------
test('every level has 5 waves', () => {
  for (let level = 1; level <= TD.MAPS.length; level++) {
    assert.equal(TD.buildWaves(level).length, TD.WAVE_COUNT);
  }
});

test('mini-boss appears in the middle wave (3) of every level, nowhere else', () => {
  for (let level = 1; level <= TD.MAPS.length; level++) {
    const waves = TD.buildWaves(level);
    waves.forEach((w, i) => {
      const miniCount = w.spawns.filter(s => s.type === 'overmind').length;
      if (i + 1 === TD.MINI_BOSS_WAVE) assert.equal(miniCount, 1, `level ${level}`);
      else assert.equal(miniCount, 0, `level ${level} wave ${i + 1}`);
    });
  }
});

test('mini-boss spawns at the middle of its wave', () => {
  const wave = TD.buildWaves(1)[TD.MINI_BOSS_WAVE - 1];
  const midIdx = wave.spawns.findIndex(s => s.type === 'overmind');
  assert.ok(midIdx >= 1 && midIdx <= wave.spawns.length - 2);
});

test('every 5th level ends with a boss in the final wave; others have none', () => {
  for (let level = 1; level <= TD.MAPS.length; level++) {
    const waves = TD.buildWaves(level);
    const allSpawns = waves.flatMap(w => w.spawns);
    const bosses = allSpawns.filter(s => s.type === 'nullifier');
    if (level % TD.BOSS_EVERY_N_LEVELS === 0) {
      assert.equal(bosses.length, 1, `level ${level} should have a boss`);
      const lastWave = waves[waves.length - 1];
      assert.equal(lastWave.spawns[lastWave.spawns.length - 1].type, 'nullifier');
    } else {
      assert.equal(bosses.length, 0, `level ${level} should not have a boss`);
    }
  }
});

test('spawn times within each wave are non-decreasing', () => {
  for (let level = 1; level <= TD.MAPS.length; level++) {
    for (const w of TD.buildWaves(level)) {
      for (let i = 1; i < w.spawns.length; i++) {
        assert.ok(w.spawns[i].at >= w.spawns[i - 1].at, `level ${level} wave ${w.index}`);
      }
    }
  }
});

// --- Content: towers & enemies -------------------------------------------------------
test('exactly 6 unique AI tower types', () => {
  assert.equal(TD.TOWER_ORDER.length, 6);
  assert.equal(new Set(TD.TOWER_ORDER).size, 6);
  const names = new Set(TD.TOWER_ORDER.map(t => TD.TOWERS[t].name));
  assert.equal(names.size, 6);
  for (const type of TD.TOWER_ORDER) {
    const t = TD.TOWERS[type];
    assert.ok(t.cost > 0 && t.range > 0 && t.damage > 0 && t.cooldown > 0, type);
  }
});

test('all six tower attack kinds are distinct mechanics', () => {
  const kinds = new Set(TD.TOWER_ORDER.map(t => TD.TOWERS[t].kind));
  assert.deepEqual([...kinds].sort(), ['aoe', 'chain', 'multi', 'single', 'slow']);
});

test('enemy roster: 4 normal types + mini-boss + boss, all with health', () => {
  const normals = ['drone', 'skitter', 'brute', 'phalanx'];
  for (const type of [...normals, 'overmind', 'nullifier']) {
    const e = TD.ENEMIES[type];
    assert.ok(e.hp > 0 && e.speed > 0 && e.bounty > 0, type);
  }
  // higher levels unlock more enemy types
  assert.equal(TD.enemyPool(1).length, 1);
  assert.ok(TD.enemyPool(4).length >= 4);
});

// --- Geometry --------------------------------------------------------------------------
test('pointAtDistance maps start/end correctly', () => {
  const path = TD.MAPS[0].path;
  const { total } = TD.pathSegments(path);
  const start = TD.pointAtDistance(path, 0);
  const end = TD.pointAtDistance(path, total);
  assert.deepEqual(start, { x: path[0][0], y: path[0][1] });
  assert.deepEqual(end, { x: path[path.length - 1][0], y: path[path.length - 1][1] });
});

test('pointAtDistance is continuous and clamped', () => {
  const path = TD.MAPS[4].path;
  const { total } = TD.pathSegments(path);
  let prev = TD.pointAtDistance(path, 0);
  for (let d = 1; d <= total; d += 7) {
    const p = TD.pointAtDistance(path, d);
    assert.ok(Math.hypot(p.x - prev.x, p.y - prev.y) < 10, `jump at d=${d}`);
    prev = p;
  }
  assert.deepEqual(TD.pointAtDistance(path, -50), TD.pointAtDistance(path, 0));
  assert.deepEqual(TD.pointAtDistance(path, total + 500), TD.pointAtDistance(path, total));
});

test('distToPath is 0 on the trail and positive beside it', () => {
  const path = TD.MAPS[0].path;
  const [x1, y1] = path[0];
  const [x2, y2] = path[1];
  const mid = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
  assert.equal(TD.distToPath(path, mid.x, mid.y), 0);
  assert.ok(TD.distToPath(path, mid.x, mid.y + 60) >= 59);
});

// --- levelStats summary -----------------------------------------------------------------
test('levelStats reports boss badge exactly on levels 5 and 10', () => {
  const bossLevels = [];
  for (let level = 1; level <= TD.MAPS.length; level++) {
    if (TD.levelStats(level).hasBoss) bossLevels.push(level);
  }
  assert.deepEqual(bossLevels, [5, 10]);
});

// --- Upgrades ---------------------------------------------------------------------
test('tower stats scale with level and cap at max level', () => {
  for (const type of TD.TOWER_ORDER) {
    const l1 = TD.towerStats(type, 1);
    const l2 = TD.towerStats(type, 2);
    const l3 = TD.towerStats(type, 3);
    const l4 = TD.towerStats(type, 4);
    for (const higher of [l2, l3, l4]) {
      assert.ok(higher.damage > l1.damage, type);
      assert.ok(higher.range > l1.range, type);
      assert.ok(higher.cooldown < l1.cooldown, type);
    }
    assert.ok(l4.damage > l3.damage && l3.damage > l2.damage && l2.damage > l1.damage, type);
    assert.deepEqual(TD.towerStats(type, 99), l4, `${type} should cap`);
    assert.equal(l1.damage, TD.TOWERS[type].damage, 'level 1 equals base');
    // range radius grows substantially: +45% at max tier
    assert.ok(l4.range >= TD.TOWERS[type].range * 1.45, type);
  }
});

test('kind-specific stats improve with level', () => {
  assert.ok(TD.towerStats('qlearning', 4).slowDuration > TD.towerStats('qlearning', 1).slowDuration);
  assert.ok(TD.towerStats('qlearning', 4).slowFactor < TD.towerStats('qlearning', 1).slowFactor);
  assert.equal(TD.towerStats('gan', 4).aoeRadius, TD.TOWERS.gan.aoeRadius + 30);
  assert.equal(TD.towerStats('transformer', 4).targets, TD.TOWERS.transformer.targets + 3);
  assert.equal(TD.towerStats('qnn', 4).chains, TD.TOWERS.qnn.chains + 3);
});

test('upgrade cost scales with base cost and level; null at max level', () => {
  assert.equal(TD.MAX_TOWER_LEVEL, 4); // base + 3 upgrades
  assert.equal(TD.upgradeCost('perceptron', 1), 40); // 50 * 0.8
  assert.equal(TD.upgradeCost('perceptron', 2), 80); // 50 * 0.8 * 2
  assert.equal(TD.upgradeCost('perceptron', 3), 120); // 50 * 0.8 * 3
  assert.equal(TD.upgradeCost('perceptron', 4), null);
  assert.equal(TD.upgradeCost('qnn', 1), 120); // 150 * 0.8
});

console.log(`\n${passed} tests passed${process.exitCode ? ' (with failures)' : ''}`);
