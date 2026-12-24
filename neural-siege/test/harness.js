'use strict';

// Shared headless harness: boots the real js/game.js against a stub DOM.
// Returns drivers to inspect the HUD and simulate clicks and frames.

const TD = require('../js/levels.js');

function makeClassList() {
  const set = new Set();
  return {
    add: c => set.add(c),
    remove: c => set.delete(c),
    contains: c => set.has(c),
    toggle: (c, force) => {
      const want = force === undefined ? !set.has(c) : force;
      if (want) set.add(c); else set.delete(c);
    },
  };
}

function makeElement(id) {
  const el = {
    id,
    children: [],
    style: {},
    dataset: {},
    handlers: {},
    textContent: '',
    innerHTML: '',
    className: '',
    onclick: null,
    appendChild(c) { this.children.push(c); },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 600 }; },
  };
  el.classList = makeClassList();
  return el;
}

function boot({ unlocked } = {}) {
  const ctx = new Proxy({}, {
    get(target, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });

  const elements = {};
  const $ = id => {
    if (!elements[id]) elements[id] = makeElement(id);
    return elements[id];
  };
  const canvas = $('game');
  canvas.getContext = () => ctx;
  for (const id of ['screen-menu', 'screen-won', 'screen-lost']) $(id).classList.add('hidden');

  global.document = {
    getElementById: $,
    createElement: () => makeElement('dynamic'),
    querySelectorAll: () => $('tower-bar').children,
  };
  const store = new Map();
  if (unlocked) store.set('neural-siege-unlocked', String(unlocked));
  global.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  let nowMs = 0;
  global.performance = { now: () => nowMs };
  let rafCb = null;
  global.requestAnimationFrame = cb => { rafCb = cb; };
  global.window = { TD, addEventListener() {} };

  // Fresh require so each boot re-runs the IIFE.
  const gamePath = require.resolve('../js/game.js');
  delete require.cache[gamePath];
  require(gamePath);

  function frame(ms = 16.6) {
    nowMs += ms;
    const cb = rafCb;
    rafCb = null;
    cb(nowMs);
  }
  function isOver() {
    return !$('screen-won').classList.contains('hidden') || !$('screen-lost').classList.contains('hidden');
  }
  function runSeconds(seconds, perFrame) {
    const frames = Math.round(seconds / 0.0166);
    for (let i = 0; i < frames; i++) {
      frame();
      if (perFrame && i % 20 === 0) perFrame(i);
      if (isOver()) return true;
    }
    return isOver();
  }

  return {
    TD, $, canvas,
    cards: () => $('level-grid').children,
    towerButtons: () => $('tower-bar').children,
    hearts: () => parseInt($('hud-hearts').textContent.replace(/\D/g, ''), 10),
    compute: () => parseInt($('hud-compute').textContent.replace(/\D/g, ''), 10),
    clickCanvas(x, y, button = 'click') {
      canvas.handlers[button]({ clientX: x, clientY: y, preventDefault() {} });
    },
    frame, runSeconds, isOver,
    won: () => !$('screen-won').classList.contains('hidden'),
    lost: () => !$('screen-lost').classList.contains('hidden'),
  };
}

// A simple greedy bot: buys the most expensive affordable plot and drops it
// at the valid candidate spot closest to the trail.
function makeAutoPlayer(game, mapIndex) {
  const path = game.TD.MAPS[mapIndex].path;
  const spots = [];
  for (let x = 40; x <= 920; x += 40) {
    for (let y = 40; y <= 560; y += 40) {
      const d = game.TD.distToPath(path, x, y);
      if (d >= 32 && d <= 100) spots.push({ x, y, d });
    }
  }
  spots.sort((a, b) => a.d - b.d);
  const priority = ['qnn', 'transformer', 'gan', 'convnet', 'qlearning', 'perceptron'];
  return () => {
    for (const type of priority) {
      const def = game.TD.TOWERS[type];
      if (game.compute() < def.cost) continue;
      const btn = game.towerButtons().find(b => b.dataset.type === type);
      btn.onclick();
      let placed = false;
      for (const spot of spots) {
        const before = game.compute();
        game.clickCanvas(spot.x, spot.y);
        if (game.compute() < before) { placed = true; break; }
      }
      if (!placed) btn.onclick();
      if (placed) return;
    }
  };
}

module.exports = { boot, makeAutoPlayer };
