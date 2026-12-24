'use strict';

// ---------------------------------------------------------------------------
// NEURAL SIEGE — game engine (browser). Requires js/levels.js loaded first.
// ---------------------------------------------------------------------------

(() => {
  const TD = window.TD;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // --- Deterministic RNG for decorative background ---------------------------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const S = {
    screen: 'menu', // menu | playing | won | lost
    level: 1,
    unlocked: Math.max(1, Math.min(TD.MAPS.length, +(localStorage.getItem('neural-siege-unlocked') || 1))),
    hearts: TD.START_HEARTS,
    compute: TD.START_COMPUTE,
    towers: [],
    enemies: [],
    projectiles: [],
    effects: [],
    waves: [],
    waveIndex: -1, // -1 = inter-wave countdown before wave 1
    spawnQueue: [],
    interWave: 4,
    selectedTower: null,
    selectedPlaced: null,
    hoverTower: null,
    speed: 1,
    paused: false,
    time: 0,
    kills: 0,
    leaks: 0,
  };

  let map = null; // current map { name, theme, path }
  let geom = null; // { segs, total }
  let stars = [];

  // --- Setup ------------------------------------------------------------------
  function loadLevel(level) {
    S.level = level;
    map = TD.MAPS[level - 1];
    geom = TD.pathSegments(map.path);
    S.hearts = TD.START_HEARTS;
    S.compute = TD.startingCompute(level);
    S.towers = [];
    S.enemies = [];
    S.projectiles = [];
    S.effects = [];
    S.waves = TD.buildWaves(level);
    S.waveIndex = -1;
    S.spawnQueue = [];
    S.interWave = 4;
    S.selectedTower = null;
    S.selectedPlaced = null;
    updateTowerPanel();
    S.speed = 1;
    S.paused = false;
    S.time = 0;
    S.kills = 0;
    S.leaks = 0;
    initDecor(level);
    S.screen = 'playing';
    showScreen(null);
    updateHud();
  }

  function initDecor(level) {
    const rng = mulberry32(level * 1013);
    stars = Array.from({ length: 90 }, () => ({
      x: rng() * TD.CANVAS_W,
      y: rng() * TD.CANVAS_H,
      r: rng() * 1.6 + 0.3,
      tw: rng() * Math.PI * 2,
    }));
  }

  // --- Enemy helpers ------------------------------------------------------------
  function spawnEnemy(type) {
    const def = TD.ENEMIES[type];
    const hpMul = TD.hpMultiplier(S.level);
    const hp = Math.round(def.hp * hpMul);
    S.enemies.push({
      type, def,
      hp, maxHp: hp,
      d: 0,
      x: geom.segs.length ? map.path[0][0] : 0,
      y: geom.segs.length ? map.path[0][1] : 0,
      speed: def.speed * TD.speedMultiplier(S.level),
      slowUntil: 0,
      slowFactor: 1,
      angle: 0,
    });
  }

  function damageEnemy(e, amount) {
    const dealt = Math.max(1, Math.round(amount - (e.def.armor || 0)));
    e.hp -= dealt;
    if (e.hp <= 0) killEnemy(e);
    return dealt;
  }

  function killEnemy(e) {
    const idx = S.enemies.indexOf(e);
    if (idx >= 0) S.enemies.splice(idx, 1);
    S.compute += Math.round(e.def.bounty * TD.bountyMultiplier(S.level));
    S.kills++;
    addEffect({ kind: 'boom', x: e.x, y: e.y, t: 0, dur: 0.4, color: e.def.color, r: e.def.radius * 2.2 });
  }

  function leakEnemy(e) {
    const idx = S.enemies.indexOf(e);
    if (idx >= 0) S.enemies.splice(idx, 1);
    S.hearts -= e.def.leak;
    S.leaks++;
    const end = map.path[map.path.length - 1];
    addEffect({ kind: 'boom', x: end[0], y: end[1], t: 0, dur: 0.6, color: '#ef4444', r: 40 });
    updateHud();
    if (S.hearts <= 0) {
      S.hearts = 0;
      S.screen = 'lost';
      showScreen('lost');
    }
  }

  // --- Effects ------------------------------------------------------------------
  function addEffect(e) { S.effects.push(e); }

  function tracer(x1, y1, x2, y2, color) {
    addEffect({ kind: 'tracer', x1, y1, x2, y2, t: 0, dur: 0.15, color });
  }

  // --- Towers -------------------------------------------------------------------
  function enemiesInRange(t, range) {
    return S.enemies.filter(e => Math.hypot(e.x - t.x, e.y - t.y) <= range);
  }

  function firstTarget(t, range) {
    // Enemy furthest along the path (closest to the AI core).
    let best = null;
    for (const e of enemiesInRange(t, range)) {
      if (!best || e.d > best.d) best = e;
    }
    return best;
  }

  function fireTower(t) {
    const def = t.stats;
    const target = firstTarget(t, def.range);
    if (!target) return false;
    t.angle = Math.atan2(target.y - t.y, target.x - t.x);
    switch (def.kind) {
      case 'single':
        S.projectiles.push({
          kind: 'bolt', x: t.x, y: t.y, target, speed: 420,
          damage: def.damage, color: def.color,
        });
        break;
      case 'slow':
        damageEnemy(target, def.damage);
        target.slowUntil = S.time + def.slowDuration;
        target.slowFactor = def.slowFactor;
        tracer(t.x, t.y, target.x, target.y, def.color);
        break;
      case 'multi': {
        const targets = enemiesInRange(t, def.range).sort((a, b) => b.d - a.d).slice(0, def.targets);
        for (const e of targets) {
          damageEnemy(e, def.damage);
          tracer(t.x, t.y, e.x, e.y, def.color);
        }
        break;
      }
      case 'aoe':
        S.projectiles.push({
          kind: 'orb', x: t.x, y: t.y, tx: target.x, ty: target.y, speed: 260,
          damage: def.damage, aoeRadius: def.aoeRadius, color: def.color,
        });
        break;
      case 'chain': {
        let current = target;
        const hit = new Set();
        let from = { x: t.x, y: t.y };
        for (let jump = 0; jump < def.chains && current; jump++) {
          hit.add(current);
          tracer(from.x, from.y, current.x, current.y, def.color);
          damageEnemy(current, def.damage);
          from = current;
          let next = null;
          let bestDist = def.chainRange;
          for (const e of S.enemies) {
            if (hit.has(e)) continue;
            const dd = Math.hypot(e.x - from.x, e.y - from.y);
            if (dd < bestDist) { bestDist = dd; next = e; }
          }
          current = next;
        }
        break;
      }
    }
    return true;
  }

  function updateTowers(dt) {
    for (const t of S.towers) {
      t.cooldown -= dt;
      if (t.cooldown <= 0) {
        if (fireTower(t)) t.cooldown = t.def.cooldown;
        else t.cooldown = 0.1;
      }
    }
  }

  // --- Placement ------------------------------------------------------------------
  function canPlace(x, y) {
    if (x < 24 || y < 24 || x > TD.CANVAS_W - 24 || y > TD.CANVAS_H - 24) return false;
    if (TD.distToPath(map.path, x, y) < 30) return false; // keep the trail clear
    for (const t of S.towers) {
      if (Math.hypot(t.x - x, t.y - y) < 34) return false;
    }
    const end = map.path[map.path.length - 1];
    if (Math.hypot(end[0] - x, end[1] - y) < 50) return false; // don't smother the core
    return true;
  }

  function placeTower(type, x, y) {
    const def = TD.TOWERS[type];
    if (S.compute < def.cost) return false;
    if (!canPlace(x, y)) return false;
    S.compute -= def.cost;
    S.towers.push({
      type, def, stats: TD.towerStats(type, 1), level: 1, invested: def.cost,
      x, y, cooldown: 0, angle: -Math.PI / 2,
    });
    updateHud();
    return true;
  }

  function towerAt(x, y) {
    for (const t of S.towers) {
      if (Math.hypot(t.x - x, t.y - y) <= 18) return t;
    }
    return null;
  }

  function sellTower(t) {
    S.compute += Math.round(t.invested * 0.7);
    S.towers.splice(S.towers.indexOf(t), 1);
    if (S.selectedPlaced === t) {
      S.selectedPlaced = null;
      updateTowerPanel();
    }
    updateHud();
  }

  // --- Upgrades -------------------------------------------------------------------
  function selectPlaced(t) {
    S.selectedPlaced = t;
    updateTowerPanel();
  }

  function upgradeSelected() {
    const t = S.selectedPlaced;
    if (!t || S.screen !== 'playing') return;
    const cost = TD.upgradeCost(t.type, t.level);
    if (cost === null || S.compute < cost) return;
    S.compute -= cost;
    t.invested += cost;
    t.level++;
    t.stats = TD.towerStats(t.type, t.level);
    addEffect({ kind: 'boom', x: t.x, y: t.y, t: 0, dur: 0.4, color: t.def.color, r: 26 });
    updateTowerPanel();
    updateHud();
  }

  function updateTowerPanel() {
    const panel = $('tower-panel');
    const t = S.selectedPlaced;
    if (!t || S.screen !== 'playing') {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    const s = t.stats;
    $('tp-name').textContent = `${t.def.name} · Lv ${t.level}`;
    $('tp-name').style.color = t.def.color;
    const rate = (1 / s.cooldown).toFixed(2);
    let special = '';
    if (s.kind === 'slow') special = ` · slow ${Math.round((1 - s.slowFactor) * 100)}% for ${s.slowDuration.toFixed(1)}s`;
    if (s.kind === 'aoe') special = ` · AoE r=${Math.round(s.aoeRadius)}`;
    if (s.kind === 'multi') special = ` · ${s.targets} targets`;
    if (s.kind === 'chain') special = ` · chains ${s.chains}`;
    $('tp-stats').textContent = `DMG ${s.damage} · RNG ${Math.round(s.range)} · ${rate}/s${special}`;
    const cost = TD.upgradeCost(t.type, t.level);
    const btn = $('btn-upgrade');
    if (cost === null) {
      btn.textContent = 'MAX LEVEL';
      btn.disabled = true;
    } else {
      btn.textContent = `Upgrade to Lv ${t.level + 1} · ⚡${cost}`;
      btn.disabled = S.compute < cost;
    }
    $('btn-sell').textContent = `Sell · +⚡${Math.round(t.invested * 0.7)}`;
  }

  // --- Wave flow ----------------------------------------------------------------------
  // Spawn entries carry absolute `at` times within their wave; a per-wave
  // clock releases them. Between waves there is a short countdown.
  let waveClock = 0;

  function startNextWave() {
    S.waveIndex++;
    if (S.waveIndex >= S.waves.length) return;
    S.spawnQueue = S.waves[S.waveIndex].spawns.map(s => ({ ...s }));
    waveClock = 0;
    S.interWave = 4;
    updateHud();
  }

  function updateWaves(dt) {
    if (S.waveIndex >= 0) {
      waveClock += dt;
      while (S.spawnQueue.length > 0 && S.spawnQueue[0].at <= waveClock) {
        spawnEnemy(S.spawnQueue.shift().type);
      }
    }
    const fieldClear = S.spawnQueue.length === 0 && S.enemies.length === 0;
    if (!fieldClear) return;
    if (S.waveIndex >= 0 && S.waveIndex >= S.waves.length - 1) {
      winLevel();
      return;
    }
    S.interWave -= dt;
    if (S.interWave <= 0) startNextWave();
  }

  function winLevel() {
    if (S.screen !== 'playing') return;
    S.screen = 'won';
    if (S.level === TD.MAPS.length) {
      S.unlocked = TD.MAPS.length;
    } else {
      S.unlocked = Math.max(S.unlocked, S.level + 1);
    }
    localStorage.setItem('neural-siege-unlocked', String(S.unlocked));
    $('won-text').textContent =
      `${S.kills} aliens destroyed · ${S.leaks} leaks · ${S.hearts} hearts remaining on the core.`;
    showScreen('won');
  }

  // --- Update ----------------------------------------------------------------------
  function update(dt) {
    S.time += dt;
    updateWaves(dt);

    for (const e of [...S.enemies]) {
      if (S.time < e.slowUntil) e.speedNow = e.speed * e.slowFactor;
      else e.speedNow = e.speed;
      e.d += e.speedNow * dt;
      if (e.d >= geom.total) {
        leakEnemy(e);
        continue;
      }
      const p = TD.pointAtDistance(map.path, e.d);
      const p2 = TD.pointAtDistance(map.path, Math.min(e.d + 4, geom.total));
      e.angle = Math.atan2(p2.y - p.y, p2.x - p.x);
      e.x = p.x;
      e.y = p.y;
    }

    updateTowers(dt);

    for (const p of [...S.projectiles]) {
      if (p.kind === 'bolt') {
        if (!S.enemies.includes(p.target)) { S.projectiles.splice(S.projectiles.indexOf(p), 1); continue; }
        const dx = p.target.x - p.x;
        const dy = p.target.y - p.y;
        const dist = Math.hypot(dx, dy);
        const step = p.speed * dt;
        if (dist <= step + p.target.def.radius) {
          damageEnemy(p.target, p.damage);
          S.projectiles.splice(S.projectiles.indexOf(p), 1);
        } else {
          p.x += (dx / dist) * step;
          p.y += (dy / dist) * step;
        }
      } else if (p.kind === 'orb') {
        const dx = p.tx - p.x;
        const dy = p.ty - p.y;
        const dist = Math.hypot(dx, dy);
        const step = p.speed * dt;
        if (dist <= step + 4) {
          for (const e of [...S.enemies]) {
            if (Math.hypot(e.x - p.tx, e.y - p.ty) <= p.aoeRadius) damageEnemy(e, p.damage);
          }
          addEffect({ kind: 'boom', x: p.tx, y: p.ty, t: 0, dur: 0.35, color: p.color, r: p.aoeRadius });
          S.projectiles.splice(S.projectiles.indexOf(p), 1);
        } else {
          p.x += (dx / dist) * step;
          p.y += (dy / dist) * step;
        }
      }
    }

    for (const fx of [...S.effects]) {
      fx.t += dt;
      if (fx.t >= fx.dur) S.effects.splice(S.effects.indexOf(fx), 1);
    }
  }

  // --- Rendering ---------------------------------------------------------------------
  function drawBackground() {
    const th = map.theme;
    const g = ctx.createLinearGradient(0, 0, TD.CANVAS_W, TD.CANVAS_H);
    g.addColorStop(0, th.sky[0]);
    g.addColorStop(1, th.sky[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, TD.CANVAS_W, TD.CANVAS_H);

    // stars
    for (const s of stars) {
      const alpha = 0.35 + 0.35 * Math.sin(S.time * 2 + s.tw);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = th.star;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // perspective grid
    ctx.strokeStyle = th.grid;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 1;
    for (let x = 0; x <= TD.CANVAS_W; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, TD.CANVAS_H); ctx.stroke();
    }
    for (let y = 0; y <= TD.CANVAS_H; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(TD.CANVAS_W, y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawPath() {
    const th = map.theme;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // outer glow
    ctx.strokeStyle = th.accent;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 26;
    strokePath();
    // road
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#0b1020';
    ctx.lineWidth = 20;
    strokePath();
    // edges
    ctx.strokeStyle = th.accent;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.8;
    strokePath();
    // animated center dashes
    ctx.setLineDash([12, 16]);
    ctx.lineDashOffset = -S.time * 40;
    ctx.strokeStyle = th.accent;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 2;
    strokePath();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function strokePath() {
    ctx.beginPath();
    ctx.moveTo(map.path[0][0], map.path[0][1]);
    for (let i = 1; i < map.path.length; i++) ctx.lineTo(map.path[i][0], map.path[i][1]);
    ctx.stroke();
  }

  function drawBase() {
    const [bx, by] = map.path[map.path.length - 1];
    const th = map.theme;
    const pulse = 1 + 0.08 * Math.sin(S.time * 3);
    const g = ctx.createRadialGradient(bx, by, 4, bx, by, 42 * pulse);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, th.accent);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, 42 * pulse, 0, Math.PI * 2);
    ctx.fill();
    // rotating rings
    ctx.strokeStyle = th.accent;
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.arc(bx, by, 24 + i * 8, S.time * (1 + i * 0.5), S.time * (1 + i * 0.5) + Math.PI * 1.4);
      ctx.stroke();
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('AI CORE', bx, by + 56);
  }

  function drawSpawn() {
    const [sx, sy] = map.path[0];
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, 16 + 3 * Math.sin(S.time * 4), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f43f5e';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RIFT', sx, sy - 24);
  }

  function drawTower(t) {
    const def = t.def;
    const lvl = t.level;
    const baseR = 13 + (lvl - 1) * 1.5;
    if (S.selectedTower === t.type || S.hoverTower === t || S.selectedPlaced === t) {
      ctx.strokeStyle = def.color;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.stats.range, 0, Math.PI * 2);
      ctx.fillStyle = def.color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // energy glow from Lv 3 up
    if (lvl >= 3) {
      const g = ctx.createRadialGradient(t.x, t.y, 2, t.x, t.y, baseR + 12);
      g.addColorStop(0, def.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.25 + 0.1 * Math.sin(S.time * 4);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(t.x, t.y, baseR + 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // base
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.x, t.y, baseR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // reinforcement ring from Lv 2 up
    if (lvl >= 2) {
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.arc(t.x, t.y, baseR + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // rotating containment ring at max tier
    if (lvl >= TD.MAX_TOWER_LEVEL) {
      ctx.beginPath();
      ctx.arc(t.x, t.y, baseR + 8, S.time * 2, S.time * 2 + Math.PI * 1.5);
      ctx.stroke();
    }
    // weapon barrel(s)
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    const barrelLen = 18 + (lvl - 1) * 4;
    ctx.fillStyle = def.color;
    ctx.fillRect(0, -3, barrelLen, 6);
    if (lvl >= 3) {
      // side pods: enhanced weapon array
      ctx.fillRect(4, -8, barrelLen * 0.6, 3);
      ctx.fillRect(4, 5, barrelLen * 0.6, 3);
    }
    if (lvl >= TD.MAX_TOWER_LEVEL) {
      // gold-plated muzzle at max tier
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(barrelLen - 4, -3, 4, 6);
    }
    ctx.restore();
    // core dot
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 4, 0, Math.PI * 2);
    ctx.fill();
    // level pips
    for (let i = 0; i < lvl; i++) {
      ctx.beginPath();
      ctx.arc(t.x - 12 + i * 8, t.y - baseR - 8, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawEnemyShape(e) {
    const r = e.def.radius;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle);
    ctx.fillStyle = e.def.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    switch (e.def.shape) {
      case 'diamond':
        ctx.moveTo(r, 0); ctx.lineTo(0, r * 0.7); ctx.lineTo(-r, 0); ctx.lineTo(0, -r * 0.7);
        break;
      case 'triangle':
        ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, r * 0.7); ctx.lineTo(-r * 0.7, -r * 0.7);
        break;
      case 'square':
        ctx.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
        break;
      case 'hex':
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        break;
      case 'star': {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const rr = i % 2 === 0 ? r : r * 0.45;
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        break;
      }
      case 'boss':
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const rr = i % 2 === 0 ? r : r * 0.6;
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        break;
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // slow debuff indicator
    if (S.time < e.slowUntil) {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawHealthBar(e) {
    const w = e.def.rank ? 46 : 26;
    const h = 4;
    const x = e.x - w / 2;
    const y = e.y - e.def.radius - 12;
    const frac = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#fbbf24' : '#f87171';
    ctx.fillRect(x, y, w * frac, h);
    if (e.def.rank) {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.max(0, Math.ceil(e.hp))}/${e.maxHp}`, e.x, y - 4);
    }
  }

  function drawEffects() {
    for (const fx of S.effects) {
      const k = 1 - fx.t / fx.dur;
      ctx.globalAlpha = Math.max(0, k);
      if (fx.kind === 'tracer') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
      } else if (fx.kind === 'boom') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.r * (1 - k) + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawProjectiles() {
    for (const p of S.projectiles) {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.kind === 'orb' ? 6 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlacementGhost() {
    if (!S.selectedTower || !mouse.inside) return;
    const def = TD.TOWERS[S.selectedTower];
    const ok = canPlace(mouse.x, mouse.y) && S.compute >= def.cost;
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = ok ? '#4ade80' : '#f87171';
    ctx.fillStyle = ok ? 'rgba(74,222,128,0.12)' : 'rgba(248,113,113,0.12)';
    ctx.beginPath();
    ctx.arc(mouse.x, mouse.y, def.range, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mouse.x, mouse.y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function render() {
    if (!map) return;
    drawBackground();
    drawPath();
    drawSpawn();
    drawBase();
    for (const t of S.towers) drawTower(t);
    for (const e of S.enemies) {
      drawEnemyShape(e);
      drawHealthBar(e);
    }
    drawProjectiles();
    drawEffects();
    drawPlacementGhost();
  }

  // --- Main loop -----------------------------------------------------------------------
  function showError(err) {
    const banner = document.getElementById('error-banner');
    if (banner) {
      banner.textContent = `Error: ${err.message}\n${err.stack || ''}`;
      banner.style.display = 'block';
    }
  }

  let last = performance.now();
  function loop(now) {
    const rawDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    try {
      if (S.screen === 'playing' && !S.paused) {
        const dt = rawDt * S.speed;
        // fixed sub-steps keep high speed stable
        let remaining = dt;
        while (remaining > 0) {
          const step = Math.min(remaining, 0.05);
          update(step);
          remaining -= step;
          if (S.screen !== 'playing') break;
        }
        updateHud();
      } else {
        S.time += rawDt; // keep the menu backdrop animated
      }
      render();
    } catch (err) {
      showError(err);
      return; // stop the loop; the banner shows what went wrong
    }
    requestAnimationFrame(loop);
  }

  // --- HUD & screens ---------------------------------------------------------------------
  const $ = id => document.getElementById(id);

  function updateHud() {
    if (S.screen === 'menu') return;
    $('hud-hearts').textContent = `♥ ${S.hearts}`;
    $('hud-hearts').style.color = S.hearts > 10 ? '#4ade80' : S.hearts > 5 ? '#fbbf24' : '#f87171';
    $('hud-compute').textContent = `⚡ ${S.compute}`;
    $('hud-wave').textContent = `Wave ${Math.max(1, S.waveIndex + 1)}/${TD.WAVE_COUNT}`;
    $('hud-level').textContent = `L${S.level} · ${map.name}`;
    $('hud-enemies').textContent = `Aliens: ${S.enemies.length + S.spawnQueue.length}`;
    const nextIn = S.spawnQueue.length === 0 && S.enemies.length === 0 && S.waveIndex < TD.WAVE_COUNT - 1
      ? `next wave in ${Math.max(0, Math.ceil(S.interWave))}s` : '';
    $('hud-status').textContent = S.paused ? 'PAUSED' : nextIn;
    $('btn-speed').textContent = `${S.speed}x`;
    for (const btn of document.querySelectorAll('.tower-btn')) {
      const def = TD.TOWERS[btn.dataset.type];
      btn.classList.toggle('selected', S.selectedTower === btn.dataset.type);
      btn.classList.toggle('poor', S.compute < def.cost);
    }
    updateTowerPanel();
  }

  function showScreen(which) {
    for (const id of ['screen-menu', 'screen-won', 'screen-lost']) {
      $(id).classList.add('hidden');
    }
    if (which && $(`screen-${which}`)) $(`screen-${which}`).classList.remove('hidden');
  }

  function buildLevelSelect() {
    const grid = $('level-grid');
    grid.innerHTML = '';
    for (let i = 1; i <= TD.MAPS.length; i++) {
      const stats = TD.levelStats(i);
      const locked = i > S.unlocked;
      const card = document.createElement('button');
      card.className = 'level-card' + (locked ? ' locked' : '');
      card.innerHTML = `
        <div class="lc-top">L${i} ${locked ? '🔒' : ''}</div>
        <div class="lc-name">${stats.name}</div>
        <div class="lc-stats">path ${stats.pathLength}px · ${stats.totalEnemies} aliens</div>
        <div class="lc-badges">
          <span class="badge mini">mini-boss</span>
          ${stats.hasBoss ? '<span class="badge boss">BOSS</span>' : ''}
        </div>`;
      if (!locked) card.onclick = () => loadLevel(i);
      grid.appendChild(card);
    }
    showScreen('menu');
  }

  function buildTowerBar() {
    const bar = $('tower-bar');
    bar.innerHTML = '';
    TD.TOWER_ORDER.forEach((type, i) => {
      const def = TD.TOWERS[type];
      const btn = document.createElement('button');
      btn.className = 'tower-btn';
      btn.dataset.type = type;
      btn.style.borderColor = def.color;
      btn.innerHTML = `
        <canvas class="tb-icon" width="56" height="56"></canvas>
        <span class="tb-key">${i + 1}</span>
        <span class="tb-name" style="color:${def.color}">${def.name}</span>
        <span class="tb-cost">⚡${def.cost}</span>`;
      btn.onclick = () => selectTower(type);
      bar.appendChild(btn);
      drawTowerIcon(btn.querySelector('canvas'), type);
    });
  }

  // Graphic icon for each plot in the tower bar: colored base, barrel and a
  // kind-specific accent, drawn on a small canvas.
  function drawTowerIcon(iconCanvas, type) {
    if (!iconCanvas || !iconCanvas.getContext) return;
    const def = TD.TOWERS[type];
    const c = iconCanvas.getContext('2d');
    const cx = iconCanvas.width / 2;
    const cy = iconCanvas.height / 2 + 4;
    c.clearRect(0, 0, iconCanvas.width, iconCanvas.height);
    c.strokeStyle = def.color;
    c.globalAlpha = 0.5;
    c.lineWidth = 2;
    if (def.kind === 'slow' || def.kind === 'aoe') {
      c.beginPath();
      c.arc(cx, cy, 21, 0, Math.PI * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#0f172a';
    c.strokeStyle = def.color;
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(cx, cy, 12, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.save();
    c.translate(cx, cy);
    c.rotate(-Math.PI / 4);
    c.fillStyle = def.color;
    const len = type === 'convnet' ? 24 : 18;
    c.fillRect(0, -3, len, 6);
    if (def.kind !== 'single' && def.kind !== 'slow') {
      c.fillRect(3, -8, len * 0.6, 3);
      c.fillRect(3, 5, len * 0.6, 3);
    }
    c.restore();
    c.fillStyle = def.color;
    c.beginPath();
    c.arc(cx, cy, 4, 0, Math.PI * 2);
    c.fill();
    if (def.kind === 'multi') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        c.beginPath();
        c.arc(cx + Math.cos(a) * 21, cy + Math.sin(a) * 21, 2.5, 0, Math.PI * 2);
        c.fill();
      }
    }
    if (def.kind === 'chain') {
      c.strokeStyle = def.color;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx - 24, cy - 12);
      c.lineTo(cx - 16, cy - 20);
      c.lineTo(cx - 9, cy - 11);
      c.lineTo(cx - 1, cy - 21);
      c.stroke();
    }
  }

  function selectTower(type) {
    if (S.screen !== 'playing') return;
    S.selectedTower = S.selectedTower === type ? null : type;
    updateHud();
  }

  // --- Input -----------------------------------------------------------------------------
  const mouse = { x: 0, y: 0, inside: false };

  function canvasPos(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (evt.clientX - rect.left) * (TD.CANVAS_W / rect.width),
      y: (evt.clientY - rect.top) * (TD.CANVAS_H / rect.height),
    };
  }

  canvas.addEventListener('mousemove', evt => {
    const p = canvasPos(evt);
    mouse.x = p.x; mouse.y = p.y; mouse.inside = true;
    S.hoverTower = towerAt(p.x, p.y);
  });
  canvas.addEventListener('mouseleave', () => { mouse.inside = false; S.hoverTower = null; });

  canvas.addEventListener('click', evt => {
    if (S.screen !== 'playing') return;
    const p = canvasPos(evt);
    if (S.selectedTower) {
      placeTower(S.selectedTower, p.x, p.y);
    } else {
      selectPlaced(towerAt(p.x, p.y));
    }
  });

  canvas.addEventListener('contextmenu', evt => {
    evt.preventDefault();
    if (S.screen !== 'playing') return;
    const p = canvasPos(evt);
    const t = towerAt(p.x, p.y);
    if (t) sellTower(t);
    else S.selectedTower = null;
  });

  window.addEventListener('keydown', evt => {
    if (evt.key >= '1' && evt.key <= '6') {
      selectTower(TD.TOWER_ORDER[+evt.key - 1]);
    } else if (evt.key === 'Escape') {
      S.selectedTower = null;
      selectPlaced(null);
      updateHud();
    } else if (evt.key === ' ') {
      evt.preventDefault();
      if (S.screen === 'playing') { S.paused = !S.paused; updateHud(); }
    } else if (evt.key === 'f') {
      S.speed = S.speed === 1 ? 2 : S.speed === 2 ? 3 : 1;
    }
  });

  // Buttons
  $('btn-fullscreen').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (canvas.requestFullscreen) canvas.requestFullscreen();
  };
  $('btn-upgrade').onclick = upgradeSelected;
  $('btn-sell').onclick = () => { if (S.selectedPlaced) sellTower(S.selectedPlaced); };
  $('btn-speed').onclick = () => { S.speed = S.speed === 1 ? 2 : S.speed === 2 ? 3 : 1; };
  $('btn-pause').onclick = () => { if (S.screen === 'playing') { S.paused = !S.paused; updateHud(); } };
  $('btn-menu').onclick = () => { S.screen = 'menu'; buildLevelSelect(); };
  $('btn-next').onclick = () => {
    if (S.level < TD.MAPS.length) loadLevel(S.level + 1);
    else { S.screen = 'menu'; buildLevelSelect(); }
  };
  $('btn-replay').onclick = () => loadLevel(S.level);
  $('btn-retry').onclick = () => loadLevel(S.level);
  $('btn-won-menu').onclick = () => { S.screen = 'menu'; buildLevelSelect(); };
  $('btn-lost-menu').onclick = () => { S.screen = 'menu'; buildLevelSelect(); };

  // --- Boot ------------------------------------------------------------------------------
  // Backdrop map so the canvas is never blank, even behind the map-select overlay.
  map = TD.MAPS[0];
  geom = TD.pathSegments(map.path);
  initDecor(1);
  buildTowerBar();
  buildLevelSelect();
  requestAnimationFrame(loop);
})();
