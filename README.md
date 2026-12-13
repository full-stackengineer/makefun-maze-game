# Lantern Depths

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/full-stackengineer/makefun-maze-game/rank.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/full-stackengineer/makefun-maze-game/reward.svg)](https://make.fun/c/best-maze-game-20261212-1200)

Entered in the make.fun [best maze game bounty](https://make.fun/c/best-maze-game-20261212-1200).

**Your lantern light is your map.** Every step burns oil; light reveals and
remembers the corridors, braziers refuel you, and when the light shrinks the
masked Hollows hunt faster. Carry coloured keys through locked doors, gather
ember shards, dodge spike traps, fold through portals, and reach the glowing
exit — timed, step-counted, and raced against your own ghost. Burn 14 oil
to **flare** the lantern wide open: the burst reveals a ring of corridors
and drives nearby Hollows back, stunned. Shards gathered in quick
succession build an **ember chain** worth ever more score. Three **star
wicks** hide off the route in every maze; each one permanently widens your
lantern light for the rest of the descent, and three live side quests
(half the shards, map 60%, untouched) tick off in the HUD as you play.

## What's inside

- 6 named worlds × 3 descents = 18 campaign mazes with a difficulty curve
- 5 maze generators (winding, branching, shattered, looped, halls-and-corridors)
- Fog-of-war lantern light, a minimap that fills as you explore, marked exit
- Keys and locked doors, braziers, spike traps, portal pairs, pathfinding Hollows
- Par time and par steps, three-star ratings, best times, score
- Daily Descent (date-seeded), Endless Deep, Time Trial
- Lantern flare (light as a weapon, paid in oil), ember-chain shard scoring
- Star wicks that widen your light, live side quests, bright-corridor 2.5D view
- Hint breadcrumbs, ghost replay of your previous attempt, route replay on the results screen
- 10 achievements, synthesised sound (no audio files), keyboard + mouse + touch

## Play

Static files, no build step, no network: serve `game/` with any static server
(`node serve.ts` in this repo) and open `game/index.html` in desktop Chrome.

Controls: WASD / arrows to move, click a corridor to walk there, F to flare
the lantern (14 oil), H for a hint,
R to restart, P to pause, M to mute, Esc for the map.

## Layout

- `main.ts` — hands the game in (copies `game/` + `screenshots/`, writes `dossier.json`)
- `game/` — the game: `index.html` and ES modules under `game/src/`
  (`worlds.js` level data, `maze.js` generators, `render.js` drawing,
  `main.js` state and input, `audio.js` synth, `rng.js` seeded randomness)
- `screenshots/` — real renders of the game
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

MIT licensed; see `LICENSE`.
