# Neural Siege 🛡️🤖

An AI-themed tower defense game on HTML5 canvas. Alien swarms invade along a data-trail
toward your **AI home base (the Core)**. Deploy six kinds of stationary AI plots beside
the trail and stop them from draining the Core's **20 hearts**.

Open `index.html` in a browser to play. No build step, no dependencies.

## Rules

- **Core lives:** 20 hearts per map. Leaks remove hearts:
  - normal aliens (Drone, Skitter, Brute, Phalanx): **−1**
  - mini-boss (Overmind, middle of wave 3): **−5**
  - boss (Nullifier Prime, end of wave 5 on maps 5 and 10): **−10**
- **Waves:** 5 per map, auto-starting with a short countdown. Every alien has a
  visible health bar; bosses show numeric HP.
- **Compute (⚡):** currency. Earn bounties per kill, spend on plots and upgrades.
  Starting budget grows per map (300 + 75 × (level − 1)).
- **Upgrades:** click a deployed plot to open its panel, then spend compute to level
  it up — **3 upgrades, max Lv 4**. Each level: +70% damage, **+15% range radius**,
  −10% cooldown, plus its signature stat improves (stronger slow, bigger AoE,
  +1 target, +1 chain). Upgrades only happen when you can afford them (button
  disables otherwise). Each tier gets a new look: reinforcement ring (Lv 2),
  side weapon pods + energy glow (Lv 3), gold muzzle + rotating ring (Lv 4).
  Upgrade cost = 0.8 × base cost × current level. Selling refunds 70% of everything
  invested (plot + upgrades).
- **Controls:** `1`–`6` select a plot, click beside the trail to deploy,
  right-click a deployed plot to sell (70% refund), `Space` pause, `F` cycle speed.

## The six AI plots

| Plot | Cost | Mechanic |
|---|---|---|
| Perceptron | 50 | Rapid single-target pulses |
| Q-Learning | 70 | Slows aliens 60% for 2.5s |
| ConvNet | 90 | Long-range high-damage sniper |
| GAN Fabricator | 100 | Adversarial AoE burst |
| Transformer | 120 | Self-attention: hits 3 targets |
| Quantum Net | 150 | Chain lightning across 4 targets |

## Upgrades

| | Lv 1 → 2 | Lv 2 → 3 | Lv 3 → 4 |
|---|---|---|---|
| Cost | 0.8 × plot cost | 1.6 × plot cost | 2.4 × plot cost |
| Damage | +70% | +70% again | +70% again |
| Range / cooldown | +15% / −10% | +15% / −10% again | +15% / −10% again |

## Aliens

Drone · Skitter (fast) · Brute (tank) · Phalanx (armor) · Overmind (mini-boss) ·
Nullifier Prime (boss). New types unlock as you progress; HP and speed scale per map.

## Maps

10 hand-authored maps, each with its own futuristic theme. Difficulty is mathematical:
path length and alien count strictly increase per map (verified by tests), and every
5th map ends with a boss wave.

## Development

```
node test/logic.test.js      # content & difficulty-curve math (20 tests)
node test/engine.test.js     # headless engine smoke test (5 tests)
node test/balance.test.js    # auto-plays all 10 maps, reports outcomes
```

`test/harness.js` boots the real game against a stub DOM, so the engine is tested
without a browser.
