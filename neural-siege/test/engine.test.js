'use strict';

// Headless engine smoke test: boots the real js/game.js against a stub DOM.
// Run: node test/engine.test.js

const assert = require('node:assert/strict');
const { boot, makeAutoPlayer } = require('./harness.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok - ${name}`); }
  catch (err) { console.error(`FAIL - ${name}`); console.error(err); process.exitCode = 1; }
}

test('boots to map select with 10 maps, level 2+ locked', () => {
  const game = boot();
  assert.equal(game.cards().length, 10);
  assert.ok(!game.$('screen-menu').classList.contains('hidden'));
  assert.ok(game.cards()[1].className.includes('locked'));
  assert.ok(!game.cards()[0].className.includes('locked'));
  assert.equal(game.towerButtons().length, 6);
});

test('starting map 1 gives 20 hearts and 300 compute', () => {
  const game = boot();
  game.cards()[0].onclick();
  assert.equal(game.hearts(), 20);
  assert.equal(game.compute(), 300);
  assert.ok(game.$('screen-menu').classList.contains('hidden'));
});

test('cannot build on the trail; can build beside it; selling refunds 70%', () => {
  const game = boot();
  game.cards()[0].onclick();
  game.towerButtons()[0].onclick(); // Perceptron (50)
  game.clickCanvas(170, 300); // on the trail -> rejected
  assert.equal(game.compute(), 300);
  game.clickCanvas(170, 240); // beside the trail -> accepted
  assert.equal(game.compute(), 250);
  game.clickCanvas(170, 360);
  assert.equal(game.compute(), 200);
  game.clickCanvas(170, 240, 'contextmenu'); // sell -> +35
  assert.equal(game.compute(), 235);
});

test('with no defenses the core falls (20 leaks -> 0 hearts -> lost)', () => {
  const game = boot();
  game.cards()[0].onclick();
  const over = game.runSeconds(500);
  assert.ok(over, 'level should end');
  assert.ok(game.lost(), 'should be lost');
  assert.equal(game.hearts(), 0);
});

test('auto-player with a reasonable build can secure map 1', () => {
  const game = boot();
  game.cards()[0].onclick();
  const autoPlayer = makeAutoPlayer(game, 0);
  const over = game.runSeconds(900, autoPlayer);
  assert.ok(over, 'level should end within 15 sim-minutes');
  assert.ok(game.won(), `expected win, got hearts=${game.hearts()}`);
  assert.ok(game.hearts() > 0);
});

test('deployed plots can be upgraded 3 times up to max level', () => {
  const game = boot();
  game.cards()[0].onclick(); // 300 compute
  game.towerButtons()[0].onclick(); // select Perceptron
  game.clickCanvas(170, 240); // place (50) -> 250
  assert.equal(game.compute(), 250);
  game.towerButtons()[0].onclick(); // deselect build mode
  game.clickCanvas(170, 240); // select the placed tower -> panel opens
  assert.ok(!game.$('tower-panel').classList.contains('hidden'));
  assert.equal(game.$('tp-name').textContent, 'Perceptron · Lv 1');
  assert.ok(game.$('btn-upgrade').textContent.includes('⚡40'));
  game.$('btn-upgrade').onclick(); // -> Lv 2, -40
  assert.equal(game.compute(), 210);
  assert.equal(game.$('tp-name').textContent, 'Perceptron · Lv 2');
  assert.ok(game.$('tp-stats').textContent.includes(`DMG ${game.TD.towerStats('perceptron', 2).damage}`));
  game.$('btn-upgrade').onclick(); // -> Lv 3, -80
  assert.equal(game.compute(), 130);
  assert.equal(game.$('tp-name').textContent, 'Perceptron · Lv 3');
  game.$('btn-upgrade').onclick(); // -> Lv 4, -120
  assert.equal(game.compute(), 10);
  assert.equal(game.$('tp-name').textContent, 'Perceptron · Lv 4');
  assert.equal(game.$('btn-upgrade').textContent, 'MAX LEVEL');
  assert.ok(game.$('btn-upgrade').disabled);
  game.$('btn-upgrade').onclick(); // no-op at max level
  assert.equal(game.compute(), 10);
  game.runSeconds(2); // smoke: render + fire at max tier without errors
  // selling refunds 70% of total invested (50+40+80+120=290 -> 203)
  game.$('btn-sell').onclick();
  assert.equal(game.compute(), 213);
  assert.ok(game.$('tower-panel').classList.contains('hidden'));
});

test('upgrades are refused when compute is insufficient', () => {
  const game = boot();
  game.cards()[0].onclick(); // 300 compute
  game.towerButtons()[2].onclick(); // select ConvNet (90)
  game.clickCanvas(170, 240); // place -> 210
  game.towerButtons()[2].onclick(); // deselect
  game.clickCanvas(170, 240); // select placed ConvNet
  assert.equal(game.$('tp-name').textContent, 'ConvNet · Lv 1');
  game.$('btn-upgrade').onclick(); // Lv 2 costs 72 -> 138
  assert.equal(game.compute(), 138);
  assert.equal(game.$('tp-name').textContent, 'ConvNet · Lv 2');
  // next upgrade costs 144 > 138: button disabled and handler refuses
  assert.ok(game.$('btn-upgrade').textContent.includes('⚡144'));
  assert.ok(game.$('btn-upgrade').disabled);
  game.$('btn-upgrade').onclick();
  assert.equal(game.compute(), 138);
  assert.equal(game.$('tp-name').textContent, 'ConvNet · Lv 2');
});

console.log(`\n${passed} engine tests passed${process.exitCode ? ' (with failures)' : ''}`);
