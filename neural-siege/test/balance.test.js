'use strict';

// Balance sweep: auto-plays every map with the greedy bot and reports the
// outcome. Not a pass/fail gate for late maps (a human plays better), but
// early maps must be winnable and the report exposes difficulty spikes.
// Run: node test/balance.test.js

const { boot, makeAutoPlayer } = require('./harness.js');

const game = boot({ unlocked: 10 });
const results = [];

for (let level = 1; level <= game.TD.MAPS.length; level++) {
  game.cards()[level - 1].onclick();
  const autoPlayer = makeAutoPlayer(game, level - 1);
  const stats = game.TD.levelStats(level);
  const over = game.runSeconds(1500, autoPlayer);
  const result = {
    level,
    name: stats.name,
    path: stats.pathLength,
    enemies: stats.totalEnemies,
    boss: stats.hasBoss,
    ended: over ? (game.won() ? 'WIN' : 'LOSS') : 'TIMEOUT',
    hearts: game.hearts(),
  };
  results.push(result);
  console.log(
    `L${String(level).padStart(2)} ${result.name.padEnd(22)} ` +
    `path=${String(result.path).padStart(4)} aliens=${String(result.enemies).padStart(3)} ` +
    `${result.boss ? 'BOSS ' : '     '}${result.ended.padEnd(7)} hearts=${result.hearts}`
  );
}

const earlyWins = results.filter(r => r.level <= 4 && r.ended === 'WIN').length;
console.log(`\nEarly maps (1-4) won by bot: ${earlyWins}/4`);
if (earlyWins < 4) {
  console.error('FAIL - maps 1-4 should all be winnable by the greedy bot');
  process.exitCode = 1;
}
