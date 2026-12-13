// LANTERN DEPTHS — game state, movement, hunters, scoring and screens.
// One named mechanic shapes everything: your lantern light is your map.
// Oil burns as you walk, light reveals and remembers corridors, braziers
// refuel you, and when the light shrinks the Hollows hunt faster.
import { WORLDS, LEVELS, ACHIEVEMENTS } from './worlds.js';
import { generateMaze, bfsPath, bfsDistances, edgeKey, DIRS } from './maze.js';
import { draw, VIEW } from './render.js';
import { sfx, setMuted, isMuted, startDrone, stopDrone } from './audio.js';
import { clamp, dailySeed, formatTime, hashSeed } from './rng.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');

function loadSave() {
  const fallback = { stars: {}, best: {}, achievements: [], totals: { shards: 0, doors: 0, depth: 0, wins: 0 } };
  try {
    const raw = localStorage.getItem('lantern-depths-save');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return { ...fallback, ...parsed, totals: { ...fallback.totals, ...(parsed.totals || {}) } };
  } catch { return fallback; }
}

function persist() {
  try { localStorage.setItem('lantern-depths-save', JSON.stringify(state.save)); } catch { /* private mode */ }
}

const state = {
  screen: 'map',
  t: 0,
  mouse: { x: -99, y: -99 },
  buttons: [],
  save: loadSave(),
  selectedLevel: 0,
  selectedWorld: 0,
  shotMode: Boolean(shotMode),
  mode: 'campaign',
  levelIndex: 0,
  depth: 1,
  dailyLabel: '',
  world: WORLDS[0],
  levelDef: LEVELS[0],
  maze: null,
  seedKey: 'menu',
  player: { x: 0, y: 0, cx: 0, cy: 0, tx: 0, ty: 0, facing: 1, path: [] },
  chasers: [],
  explored: new Set(),
  trail: [],
  ghost: null,
  ghostRecord: [],
  oil: 100, hearts: 3, steps: 0, score: 0, shardsGot: 0, hints: 3, wicks: 0,
  keysHeld: new Set(),
  elapsed: 0,
  hintPath: null, hintUntil: 0,
  message: null,
  toasts: [],
  particles: [],
  floaters: [],
  shake: 0, flash: 0, invulnUntil: 0,
  flareUntil: 0, flareReadyAt: 0, flaresUsed: 0,
  combo: 0, comboUntil: 0, bestCombo: 0,
  moths: 0, mothPickups: [], relic: null, relicGot: false,
  dread: 0, dreadPeak: 0,
  result: null,
  keysDown: new Set(),
  lastHollowWarn: 0,
  objectiveText() {
    if (!this.maze) return '';
    const locked = this.maze.doors.filter((d) => !d.open);
    const held = locked.filter((d) => this.keysHeld.has(d.color));
    if (this.oil < 18) return 'Your light is dying. Reach a brazier before the Hollows quicken.';
    if (this.chasers.some((c) => Math.hypot(c.x - this.player.x, c.y - this.player.y) < 4.5) && this.oil >= 14)
      return 'Hollow close! Press F: FLARE burns 14 oil and drives it back.';
    if (held.length) return 'You carry a key. Find its matching locked door on the way to the exit.';
    if (locked.length) return `Find the ${['brass', 'verdigris', 'rose', 'frost'][locked[0].color]} key in a dead end, then open its door.`;
    if (this.mode === 'endless') return `Reach the exit to descend to depth ${this.depth + 1}. The maze grows; the oil does not.`;
    if (this.relic && !this.relicGot && this.explored.has(`${this.relic.x},${this.relic.y}`)) return 'The SUN RELIC glints nearby — carry it out for +600. Ember moths widen your light.';
    return 'Reach the glowing EXIT. Moths and star wicks widen your light; dread quickens the Hollows.';
  },
  replayDot() {
    if (!this.trail.length) return null;
    const cycle = Math.max(2, this.trail.length * 0.09);
    const at = (this.t % cycle) / cycle;
    const idx = Math.min(this.trail.length - 1, Math.floor(at * this.trail.length));
    return this.trail[idx];
  },
};

function toast(str) {
  state.toasts.push({ str, until: state.t + 3.6 });
}

function unlock(id) {
  if (state.save.achievements.includes(id)) return;
  state.save.achievements.push(id);
  const ach = ACHIEVEMENTS.find((a) => a.id === id);
  if (ach) toast(`${ach.name} — ${ach.desc}`);
  persist();
}

function say(str, seconds = 2.6) {
  state.message = { str, until: state.t + seconds };
}

function burst(cx, cy, color, count = 16, speed = 90) {
  if (!state._cellToScreen) return;
  const [sx, sy] = state._cellToScreen(cx, cy);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    state.particles.push({
      x: sx, y: sy, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 34,
      r: 1.6 + Math.random() * 2.6, color, life: 0.75, maxLife: 0.75,
    });
  }
}

function floater(cx, cy, str, color = '#ffcf7d') {
  if (!state._cellToScreen) return;
  const [sx, sy] = state._cellToScreen(cx, cy);
  state.floaters.push({ x: sx, y: sy - 26, str, color, life: 1.15, maxLife: 1.15 });
}

function blockedEdges() {
  const blocked = new Set();
  for (const door of state.maze.doors) {
    if (!door.open && !state.keysHeld.has(door.color)) {
      blocked.add(edgeKey(door.ax, door.ay, door.bx, door.by));
    }
  }
  return blocked;
}

function doorBetween(ax, ay, bx, by) {
  return state.maze.doors.find((d) => !d.open &&
    ((d.ax === ax && d.ay === ay && d.bx === bx && d.by === by) ||
     (d.ax === bx && d.ay === by && d.bx === ax && d.by === ay)));
}

function startRun(mode, levelIndex = state.selectedLevel, depth = 1, keepGhost = false) {
  state.mode = mode;
  state.depth = depth;
  let levelDef, seedKey;
  if (mode === 'daily') {
    const seed = dailySeed();
    state.dailyLabel = seed.replace('daily-', '');
    const worldIdx = hashSeed(seed) % WORLDS.length;
    levelDef = { world: worldIdx, name: 'Daily Descent', w: 19, h: 13, gen: ['braid', 'prim', 'kruskal', 'rooms'][hashSeed(seed + 'g') % 4],
      doors: 2, chasers: 2, traps: 8, portals: 1, oil: 85, drain: 0.85, par: 160 };
    seedKey = seed;
  } else if (mode === 'endless') {
    const worldIdx = (depth - 1) % WORLDS.length;
    levelDef = { world: worldIdx, name: `Depth ${depth}`,
      w: Math.min(29, 13 + depth * 2), h: Math.min(19, 10 + depth),
      gen: ['backtracker', 'prim', 'braid', 'kruskal', 'rooms'][(depth - 1) % 5],
      doors: Math.min(4, 1 + Math.floor(depth / 2)), chasers: Math.min(5, 1 + Math.floor(depth / 2)),
      traps: 3 + depth * 2, portals: depth >= 2 ? 1 : 0,
      oil: Math.max(62, 92 - depth * 4), drain: 0.65 + depth * 0.07, par: 90 + depth * 28 };
    seedKey = `endless-${depth}-${state.save.totals.wins}`;
  } else {
    state.levelIndex = levelIndex;
    levelDef = LEVELS[levelIndex];
    seedKey = `campaign-${levelIndex}`;
  }
  state.levelDef = levelDef;
  state.world = WORLDS[levelDef.world];
  state.seedKey = seedKey;
  state.maze = generateMaze(levelDef, seedKey);
  const { maze } = state;
  // Ember moths + the Sun Relic: optional depth off the solution route.
  // Moths join your swarm (wider light, slower oil burn); the relic is a
  // risky detour worth carrying out. Dread is the dark pushing back.
  {
    const dist = bfsDistances(maze.cells, maze.w, maze.h, maze.start, null);
    const takenCells = new Set([`${maze.start.x},${maze.start.y}`, `${maze.exit.x},${maze.exit.y}`,
      ...maze.keys.map((k) => `${k.x},${k.y}`), ...(maze.wicks || []).map((k) => `${k.x},${k.y}`),
      ...maze.braziers.map((k) => `${k.x},${k.y}`), ...maze.shards.map((k) => `${k.x},${k.y}`)]);
    const cells = [];
    for (let y = 0; y < maze.h; y++) for (let x = 0; x < maze.w; x++) {
      const d = dist[y * maze.w + x];
      if (d > 5 && d < 999 && !takenCells.has(`${x},${y}`)) {
        const walls = maze.cells[y * maze.w + x].walls.filter(Boolean).length;
        cells.push({ x, y, d, dead: walls >= 3, h: hashSeed(`${seedKey}-pickup-${x}-${y}`) });
      }
    }
    const byFar = [...cells].sort((a, b) => (b.dead - a.dead) || (b.d - a.d));
    state.relic = byFar.length ? { x: byFar[0].x, y: byFar[0].y, taken: false } : null;
    if (state.relic) takenCells.add(`${state.relic.x},${state.relic.y}`);
    const spread = cells.filter((c) => !takenCells.has(`${c.x},${c.y}`))
      .sort((a, b) => a.h - b.h);
    state.mothPickups = [];
    for (const c of spread) {
      if (state.mothPickups.length >= 3) break;
      if (state.mothPickups.some((m) => Math.hypot(m.x - c.x, m.y - c.y) < 5)) continue;
      state.mothPickups.push({ x: c.x, y: c.y, taken: false });
    }
  }
  state.player = { x: maze.start.x, y: maze.start.y, cx: maze.start.x, cy: maze.start.y,
    tx: maze.start.x, ty: maze.start.y, facing: 1, path: [], speed: 5.4 };
  state.chasers = maze.chaserSpawns.map((s, i) => ({
    x: s.x, y: s.y, cx: s.x, cy: s.y, tx: s.x, ty: s.y,
    path: [], repath: i * 0.23, alert: 0, stunUntil: 0, speed: 2.35 + levelDef.world * 0.14 + (mode === 'endless' ? depth * 0.08 : 0),
  }));
  state.explored = new Set();
  state.trail = [{ x: maze.start.x, y: maze.start.y }];
  state.ghost = keepGhost && state.ghostRecord.length > 1 ? state.ghostRecord : null;
  state.ghostRecord = [{ x: maze.start.x, y: maze.start.y, t: 0 }];
  state.oil = levelDef.oil;
  state.hearts = 3;
  state.steps = 0;
  state.score = 0;
  state.shardsGot = 0;
  state.wicks = 0;
  state.hints = 3;
  state.keysHeld = new Set();
  state.elapsed = 0;
  state.hintPath = null;
  state.particles = [];
  state.floaters = [];
  state.shake = 0; state.flash = 0; state.invulnUntil = 0;
  state.flareUntil = 0; state.flareReadyAt = 0; state.flaresUsed = 0;
  state.combo = 0; state.comboUntil = 0; state.bestCombo = 0;
  state.moths = 0; state.relicGot = false; state.dread = 0; state.dreadPeak = 0;
  state.result = null;
  state._lastArrive = { x: maze.start.x, y: maze.start.y };
  state.screen = 'playing';
  revealAround(maze.start.x, maze.start.y);
  say(`${state.world.name} — ${levelDef.name}. The exit is marked; your light is the map.`, 3.4);
  startDrone();
}

function lightRadiusCells() {
  // Oil sets the base light; every star wick found widens it for good.
  return 2.1 + (state.oil / 100) * 4.6 + (state.wicks || 0) * 0.55 + (state.moths || 0) * 0.38;
}

function revealAround(cx, cy, bonus = 0) {
  const radius = lightRadiusCells() + bonus;
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (x < 0 || y < 0 || x >= state.maze.w || y >= state.maze.h) continue;
    const d = Math.hypot(x - cx, y - cy);
    if (d <= radius + 0.4) state.explored.add(`${x},${y}`);
  }
}

// FLARE: spend oil to throw the lantern wide open for a heartbeat. The
// burst of light remembers every corridor it touches and drives nearby
// Hollows back, stunned — light as a weapon, paid for in oil.
function useFlare() {
  if (state.screen !== 'playing') return;
  if (state.t < state.flareReadyAt) { say('The lantern is still gathering itself…'); return; }
  if (state.oil < 14) { say('Not enough oil to flare. Find a brazier first.'); sfx.denied(); return; }
  state.oil = Math.max(0, state.oil - 14);
  state.flareUntil = state.t + 1.15;
  state.flareReadyAt = state.t + 6;
  state.flaresUsed += 1;
  state.dread = Math.max(0, state.dread - 42);
  const p = state.player;
  revealAround(p.cx, p.cy, 4.2);
  let driven = 0;
  for (const chaser of state.chasers) {
    if (Math.hypot(chaser.x - p.x, chaser.y - p.y) <= 5.5) {
      chaser.stunUntil = state.t + 2.6;
      chaser.alert = 1.4;
      chaser.path = [];
      driven += 1;
      burst(Math.round(chaser.x), Math.round(chaser.y), '#ffe9a8', 18, 120);
    }
  }
  burst(p.cx, p.cy, '#ffd34d', 42, 190);
  floater(p.cx, p.cy, driven ? `FLARE! ${driven} HOLLOW${driven === 1 ? '' : 'S'} DRIVEN BACK` : 'FLARE!', '#ffe9a8');
  say(driven ? 'The flare drives the Hollows back — run while they reel!' : 'Flare! The dark remembers every corridor the light touched.');
  sfx.flare();
}

function tryStep(dx, dy) {
  const p = state.player;
  if (p.cx !== p.tx || p.cy !== p.ty) return false;
  const nx = p.cx + dx, ny = p.cy + dy;
  const { maze } = state;
  if (nx < 0 || ny < 0 || nx >= maze.w || ny >= maze.h) return false;
  const dir = DIRS.find((d) => d.dx === dx && d.dy === dy);
  if (maze.cells[p.cy * maze.w + p.cx].walls[dir.wall]) {
    sfx.denied();
    return false;
  }
  const door = doorBetween(p.cx, p.cy, nx, ny);
  if (door) {
    if (!state.keysHeld.has(door.color)) {
      say('Locked. The matching key hides in a dead end — check your map.');
      sfx.denied();
      return false;
    }
    door.open = true;
    state.keysHeld.delete(door.color);
    state.score += 150;
    state.save.totals.doors += 1;
    if (state.save.totals.doors >= 5) unlock('keykeeper');
    persist();
    burst(nx, ny, '#ffd34d', 22, 110);
    floater(nx, ny, 'DOOR OPEN +150');
    sfx.door();
  }
  p.tx = nx; p.ty = ny;
  if (dx !== 0) p.facing = dx;
  return true;
}

function arriveAtCell(cx, cy) {
  const { maze } = state;
  state.steps += 1;
  state.oil = Math.max(0, state.oil - 0.22);
  state.trail.push({ x: cx, y: cy });
  state.ghostRecord.push({ x: cx, y: cy, t: state.elapsed });
  revealAround(cx, cy);
  sfx.step();

  for (const shard of maze.shards) {
    if (!shard.taken && shard.x === cx && shard.y === cy) {
      shard.taken = true;
      state.shardsGot += 1;
      // ember chain: shards gathered in quick succession pay ever more
      state.combo = state.t < state.comboUntil ? state.combo + 1 : 1;
      state.comboUntil = state.t + 7;
      state.bestCombo = Math.max(state.bestCombo, state.combo);
      const shardScore = 100 + (state.combo - 1) * 50;
      state.score += shardScore;
      state.save.totals.shards += 1;
      if (state.save.totals.shards >= 50) unlock('shard-hoard');
      persist();
      burst(cx, cy, state.world.glow, 14, 80);
      floater(cx, cy, state.combo > 1 ? `+${shardScore}  EMBER CHAIN x${state.combo}` : '+100');
      sfx.shard();
    }
  }
  for (const key of maze.keys) {
    if (!key.taken && key.x === cx && key.y === cy) {
      key.taken = true;
      state.keysHeld.add(key.color);
      state.score += 250;
      burst(cx, cy, '#ffd34d', 20, 100);
      floater(cx, cy, 'KEY +250', '#ffd34d');
      say('Key in hand. Its door glows the same colour on your map.');
      sfx.key();
    }
  }
  for (const wick of maze.wicks || []) {
    if (!wick.taken && wick.x === cx && wick.y === cy) {
      wick.taken = true;
      state.wicks = (state.wicks || 0) + 1;
      state.score += 200;
      burst(cx, cy, '#fff3c4', 30, 120);
      floater(cx, cy, `STAR WICK ${state.wicks}/3 — LIGHT WIDENS!`, '#fff3c4');
      say('A star wick! Your lantern light is wider for the rest of this descent.');
      revealAround(cx, cy);
      sfx.key();
    }
  }
  for (const moth of state.mothPickups || []) {
    if (!moth.taken && moth.x === cx && moth.y === cy) {
      moth.taken = true;
      state.moths = Math.min(3, (state.moths || 0) + 1);
      state.score += 150;
      state.dread = Math.max(0, state.dread - 18);
      if (state.moths >= 3) unlock('mothkeeper');
      burst(cx, cy, '#ffd9ec', 22, 95);
      floater(cx, cy, `EMBER MOTH ${state.moths}/3 — LIGHT WIDENS!`, '#ffd9ec');
      say('An ember moth joins your lantern: wider light, slower oil burn.');
      revealAround(cx, cy);
      sfx.key();
    }
  }
  if (state.relic && !state.relic.taken && state.relic.x === cx && state.relic.y === cy) {
    state.relic.taken = true;
    state.relicGot = true;
    state.score += 600;
    state.dread = Math.min(100, state.dread + 22);
    burst(cx, cy, '#ffd34d', 36, 130);
    floater(cx, cy, 'SUN RELIC +600 — CARRY IT OUT!', '#ffd34d');
    say('You lift the Sun Relic. The dark notices: dread rises, Hollows quicken.');
    sfx.door();
  }
  for (const brazier of maze.braziers) {
    if (brazier.lit && brazier.x === cx && brazier.y === cy && state.oil < 96) {
      state.oil = Math.min(100, state.oil + 46);
      state.dread = Math.max(0, state.dread - 30);
      state.score += 25;
      burst(cx, cy, '#ff8a3d', 24, 95);
      floater(cx, cy, 'OIL +46', '#ffb347');
      revealAround(cx, cy);
      sfx.brazier();
    }
  }
  for (const trap of maze.traps) {
    if (trap.x === cx && trap.y === cy && trap.sprung <= 0) {
      trap.sprung = 1.6;
      state.oil = Math.max(0, state.oil - 7);
      state.score = Math.max(0, state.score - 40);
      state.shake = Math.max(state.shake, 0.45);
      burst(cx, cy, '#cfd6e4', 12, 90);
      floater(cx, cy, 'SPIKES! OIL -7', '#ff8fa0');
      sfx.trap();
    }
  }
  for (const portal of maze.portals) {
    const other = (portal.a.x === cx && portal.a.y === cy) ? portal.b
      : (portal.b.x === cx && portal.b.y === cy) ? portal.a : null;
    if (other && state.t > (state.portalCooldown || 0)) {
      state.portalCooldown = state.t + 1.2;
      burst(cx, cy, '#8be9ff', 20, 110);
      const p = state.player;
      p.x = p.cx = p.tx = other.x;
      p.y = p.cy = p.ty = other.y;
      p.path = [];
      state.trail.push({ x: other.x, y: other.y });
      revealAround(other.x, other.y);
      burst(other.x, other.y, '#8be9ff', 20, 110);
      floater(other.x, other.y, 'FOLDED!', '#8be9ff');
      sfx.portal();
      return;
    }
  }
  if (cx === maze.exit.x && cy === maze.exit.y) finishRun(true);
}

function finishRun(won, reason = '') {
  if (state.screen !== 'playing') return;
  const { maze, levelDef } = state;
  let stars = 0;
  if (won) {
    stars = 1;
    if (state.elapsed <= levelDef.par) stars = 2;
    if (state.elapsed <= levelDef.par && state.steps <= Math.ceil(maze.parSteps * 1.35)
      && state.shardsGot === maze.shards.length) stars = 3;
    const timeBonus = Math.max(0, Math.round((levelDef.par - state.elapsed) * 6));
    state.score += 500 + timeBonus + Math.round(state.oil) * 3 + state.hearts * 150
      + (state.relicGot ? 400 : 0) + (state.moths || 0) * 120;
    state.save.totals.wins += 1;
    unlock('first-exit');
    if (state.oil < 10) unlock('dark-walker');
    if (state.hearts === 3) unlock('untouched');
    if (state.explored.size / (maze.w * maze.h) >= 0.9) unlock('cartographer');
    if (state.elapsed <= levelDef.par - 30) unlock('swift');
    if (state.relicGot) unlock('relic-bearer');
    if (state.mode === 'daily') unlock('daily');
    if (state.mode === 'endless' && state.depth >= 5) unlock('deep');
    if (state.mode === 'campaign') {
      const idx = state.levelIndex;
      state.save.stars[idx] = Math.max(state.save.stars[idx] || 0, stars);
      if (!state.save.best[idx] || state.elapsed < state.save.best[idx]) state.save.best[idx] = Math.round(state.elapsed);
      if (idx === LEVELS.length - 1) unlock('starless');
    }
    if (state.mode === 'endless') {
      state.save.totals.depth = Math.max(state.save.totals.depth, state.depth);
    }
    persist();
    burst(maze.exit.x, maze.exit.y, '#ffe9a8', 42, 150);
    sfx.win();
  } else {
    sfx.lose();
  }
  stopDrone();
  state.result = {
    won, stars,
    subtitle: won
      ? `${state.world.name} · ${levelDef.name} — the lantern holds. Score ${state.score}.`
      : reason || 'Three touches in the dark, and the maze keeps its secret.',
  };
  state.screen = 'complete';
}

function hurtPlayer(chaser) {
  if (state.t < state.invulnUntil || state.screen !== 'playing') return;
  state.hearts -= 1;
  state.oil = Math.max(0, state.oil - 16);
  state.dread = Math.min(100, state.dread + 26);
  state.flash = 1;
  state.shake = 1;
  state.invulnUntil = state.t + 2.2;
  burst(state.player.cx, state.player.cy, '#ff5d73', 26, 130);
  floater(state.player.cx, state.player.cy, 'THE HOLLOW TOUCHES YOU!', '#ff8fa0');
  sfx.hurt();
  // the Hollow recoils to a far corridor, so a touch is a setback, not a spiral
  const dist = bfsDistances(state.maze.cells, state.maze.w, state.maze.h,
    { x: state.player.cx, y: state.player.cy }, blockedEdges());
  let far = { x: chaser.cx, y: chaser.cy }, bestD = -1;
  for (let y = 0; y < state.maze.h; y++) for (let x = 0; x < state.maze.w; x++) {
    const d = dist[y * state.maze.w + x];
    if (d > bestD && d < 999) { bestD = d; far = { x, y }; }
  }
  chaser.x = chaser.cx = chaser.tx = far.x;
  chaser.y = chaser.cy = chaser.ty = far.y;
  chaser.path = [];
  if (state.hearts <= 0) finishRun(false);
  else say(`${state.hearts} heart${state.hearts === 1 ? '' : 's'} left. The Hollow recoils — run for light.`);
}

function useHint() {
  if (state.screen !== 'playing') return;
  if (state.hints <= 0) { say('No hints left. Trust the map you have lit.'); sfx.denied(); return; }
  const p = state.player;
  let target = state.maze.exit;
  const locked = state.maze.doors.filter((d) => !d.open);
  const needKey = locked.find((d) => !state.keysHeld.has(d.color));
  if (needKey) {
    const key = state.maze.keys.find((k) => !k.taken && k.color === needKey.color);
    if (key) target = key;
  }
  const path = bfsPath(state.maze.cells, state.maze.w, state.maze.h,
    { x: p.cx, y: p.cy }, target, blockedEdges());
  if (!path) { say('No lit route from here — a locked door bars the way.'); return; }
  state.hints -= 1;
  state.score = Math.max(0, state.score - 60);
  state.hintPath = path;
  state.hintUntil = state.t + 5;
  for (const c of path) state.explored.add(`${c.x},${c.y}`);
  say(target === state.maze.exit ? 'Blue breadcrumbs mark the way out.' : 'Blue breadcrumbs lead to the key.');
  sfx.hint();
}

function moveEntity(e, dt, speed) {
  const dx = e.tx - e.x, dy = e.ty - e.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) { e.x = e.tx; e.y = e.ty; return true; }
  const step = Math.min(dist, speed * dt);
  e.x += (dx / dist) * step;
  e.y += (dy / dist) * step;
  if (Math.hypot(e.tx - e.x, e.ty - e.y) < 0.02) {
    e.x = e.tx; e.y = e.ty;
    e.cx = e.tx; e.cy = e.ty;
    return true;
  }
  return false;
}

function update(dt) {
  state.t += dt;
  state.shake = Math.max(0, state.shake - dt * 2.4);
  state.flash = Math.max(0, state.flash - dt * 2.2);
  state.toasts = state.toasts.filter((toast) => state.t < toast.until);
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 130 * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const f of state.floaters) { f.life -= dt; f.y -= 34 * dt; }
  state.floaters = state.floaters.filter((f) => f.life > 0);
  if (state.screen !== 'playing') return;

  state.elapsed += dt;
  state.oil = Math.max(0, state.oil - state.levelDef.drain * (1 - (state.moths || 0) * 0.12) * dt);
  // DREAD: low oil and near Hollows feed it; bright light starves it.
  // High dread quickens every Hollow — flare and braziers push it back.
  {
    const nearest = state.chasers.length
      ? Math.min(...state.chasers.map((c) => Math.hypot(c.x - state.player.x, c.y - state.player.y))) : 99;
    let delta = -2.6;
    if (state.oil < 35) delta += 3.4;
    if (state.oil < 18) delta += 3.2;
    if (nearest < 4.5) delta += 4.2;
    if (state.relicGot) delta += 0.9;
    state.dread = clamp(state.dread + delta * dt, 0, 100);
    state.dreadPeak = Math.max(state.dreadPeak, state.dread);
  }
  if (state.mode === 'trial' && state.elapsed > state.levelDef.par * 1.4) {
    finishRun(false, 'Time trial over — the lantern guttered out at the deadline.');
    return;
  }
  for (const trap of state.maze.traps) trap.sprung = Math.max(0, trap.sprung - dt);
  if (state.combo && state.t >= state.comboUntil) state.combo = 0;

  const p = state.player;
  const arrived = moveEntity(p, dt, p.speed);
  if (arrived && (p.cx !== state._lastArrive?.x || p.cy !== state._lastArrive?.y)) {
    if (state._lastArrive) arriveAtCell(p.cx, p.cy);
    state._lastArrive = { x: p.cx, y: p.cy };
    if (state.screen !== 'playing') return;
  }
  if (p.cx === p.tx && p.cy === p.ty) {
    let stepped = false;
    if (p.path.length) {
      const next = p.path[0];
      if (tryStep(next.x - p.cx, next.y - p.cy)) { p.path.shift(); stepped = true; }
      else p.path = [];
    }
    if (!stepped) {
      const held = [...state.keysDown];
      const order = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
      for (const [name, dx, dy] of order) {
        if (held.includes(name) && tryStep(dx, dy)) break;
      }
    }
  }
  revealAround(p.cx, p.cy);

  const darkBoost = (state.oil < 22 ? 1.45 : state.oil < 45 ? 1.18 : 1) * (state.dread >= 70 ? 1.16 : state.dread >= 45 ? 1.07 : 1);
  for (const chaser of state.chasers) {
    chaser.alert = Math.max(0, chaser.alert - dt);
    if (state.t < chaser.stunUntil) continue; // reeling from a flare
    chaser.repath -= dt;
    if (chaser.cx === chaser.tx && chaser.cy === chaser.ty) {
      if (!chaser.path.length || chaser.repath <= 0) {
        chaser.repath = 0.55;
        const path = bfsPath(state.maze.cells, state.maze.w, state.maze.h,
          { x: chaser.cx, y: chaser.cy }, { x: p.cx, y: p.cy }, null);
        chaser.path = path ? path.slice(1) : [];
        const distToPlayer = Math.hypot(chaser.x - p.x, chaser.y - p.y);
        if (distToPlayer < 5 && state.t - state.lastHollowWarn > 6) {
          state.lastHollowWarn = state.t;
          chaser.alert = 1.2;
          sfx.hollow();
          say('A Hollow is hunting your light…');
        }
      }
      if (chaser.path.length) {
        const next = chaser.path.shift();
        chaser.tx = next.x; chaser.ty = next.y;
      }
    }
    moveEntity(chaser, dt, chaser.speed * darkBoost);
    if (Math.hypot(chaser.x - p.x, chaser.y - p.y) < 0.55) hurtPlayer(chaser);
    if (state.screen !== 'playing') return;
  }
}

// ---- input --------------------------------------------------------------

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};

window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) {
    state.keysDown.add(KEYMAP[e.code]);
    if (state.screen === 'playing') state.player.path = [];
    e.preventDefault();
  }
  if (e.code === 'KeyH') useHint();
  if (e.code === 'KeyF') useFlare();
  if (e.code === 'KeyM') { setMuted(!isMuted()); say(isMuted() ? 'Sound off.' : 'Sound on.'); }
  if (e.code === 'KeyR' && (state.screen === 'playing' || state.screen === 'complete')) {
    startRun(state.mode, state.levelIndex, state.depth, true);
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state.screen === 'playing') state.screen = 'paused';
    else if (state.screen === 'paused') state.screen = 'playing';
    else if (state.screen === 'howto') state.screen = state._howtoFrom || 'paused';
    else if (e.code === 'Escape' && state.screen === 'complete') state.screen = 'map';
  }
  if (e.code === 'Enter' || e.code === 'Space') {
    if (state.screen === 'map') startRun('campaign', state.selectedLevel);
    else if (e.code === 'Space' && state.screen === 'playing') useFlare();
    e.preventDefault();
  }
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) state.keysDown.delete(KEYMAP[e.code]);
});

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (1280 / rect.width),
    y: (e.clientY - rect.top) * (800 / rect.height),
  };
}

canvas.addEventListener('mousemove', (e) => { state.mouse = canvasPos(e); });
canvas.addEventListener('click', (e) => {
  const pos = canvasPos(e);
  state.mouse = pos;
  for (const b of state.buttons) {
    if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) {
      handleButton(b.id);
      return;
    }
  }
  if (state.screen === 'playing' && state._cellToScreen) {
    // click a corridor: walk there along the shortest lit route
    let best = null, bestD = 1e9;
    for (let y = 0; y < state.maze.h; y++) for (let x = 0; x < state.maze.w; x++) {
      const [sx, sy] = state._cellToScreen(x, y);
      const d = Math.hypot(sx - pos.x, sy - pos.y);
      if (d < bestD) { bestD = d; best = { x, y }; }
    }
    if (best && bestD < 90 && pos.x > VIEW.x && pos.x < VIEW.x + VIEW.w) {
      const path = bfsPath(state.maze.cells, state.maze.w, state.maze.h,
        { x: state.player.cx, y: state.player.cy }, best, blockedEdges());
      if (path && path.length > 1) {
        state.player.path = path.slice(1);
        sfx.click();
      } else if (best.x === state.maze.exit.x && best.y === state.maze.exit.y) {
        say('A locked door bars that route. Find its key first.');
      }
    }
  }
});

let touchStart = null;
canvas.addEventListener('touchstart', (e) => {
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
canvas.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  const dx = e.changedTouches[0].clientX - touchStart.x;
  const dy = e.changedTouches[0].clientY - touchStart.y;
  touchStart = null;
  if (Math.hypot(dx, dy) < 24 || state.screen !== 'playing') return;
  const dir = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
  const p = state.player;
  const path = [];
  let cx = p.cx, cy = p.cy;
  for (let i = 0; i < 6; i++) {
    const nx = cx + dir[0], ny = cy + dir[1];
    const d = DIRS.find((dd) => dd.dx === dir[0] && dd.dy === dir[1]);
    if (nx < 0 || ny < 0 || nx >= state.maze.w || ny >= state.maze.h) break;
    if (state.maze.cells[cy * state.maze.w + cx].walls[d.wall]) break;
    path.push({ x: nx, y: ny });
    cx = nx; cy = ny;
  }
  if (path.length) p.path = path;
}, { passive: true });

function handleButton(id) {
  sfx.click();
  if (id.startsWith('level-')) {
    const idx = Number(id.slice(6));
    state.selectedLevel = idx;
    state.selectedWorld = LEVELS[idx].world;
    return;
  }
  switch (id) {
    case 'play': startRun('campaign', state.selectedLevel); break;
    case 'trial': startRun('trial', state.selectedLevel); break;
    case 'daily': startRun('daily'); break;
    case 'endless': startRun('endless', 0, 1); break;
    case 'hint': useHint(); break;
    case 'flare': useFlare(); break;
    case 'pause': if (state.screen === 'playing') state.screen = 'paused'; break;
    case 'resume': state.screen = 'playing'; break;
    case 'restart': startRun(state.mode, state.levelIndex, state.depth, true); break;
    case 'retry': startRun(state.mode, state.levelIndex, state.depth, true); break;
    case 'next': startRun('campaign', Math.min(LEVELS.length - 1, state.levelIndex + 1)); break;
    case 'deeper': startRun('endless', 0, state.depth + 1); break;
    case 'howto': state._howtoFrom = state.screen; state.screen = 'howto'; break;
    case 'close-howto': state.screen = state._howtoFrom || 'paused'; break;
    case 'map': stopDrone(); state.screen = 'map'; break;
    default: break;
  }
}

// ---- screenshot staging (real game states, deterministically posed) -----

function stageShot(kind) {
  if (kind === 'map') {
    state.screen = 'map';
    state.selectedLevel = 7;
    state.selectedWorld = 2;
    state.save.stars = { 0: 3, 1: 3, 2: 2, 3: 3, 4: 2, 5: 2, 6: 3 };
    state.save.best = { 0: 41, 1: 63, 2: 88, 3: 92, 4: 104, 5: 121, 6: 108 };
    state.save.achievements = ['first-exit', 'keykeeper', 'untouched', 'shard-hoard'];
    state.save.totals = { shards: 63, doors: 9, depth: 4, wins: 9 };
    state.t = 2.4;
    return;
  }
  if (kind === 'deep') {
    startRun('campaign', 16);
    poseMidRun(0.52, 64, 2);
    return;
  }
  if (kind === 'complete') {
    startRun('campaign', 5);
    poseMidRun(1, 58, 3);
    state.elapsed = 118;
    state.steps = state.maze.parSteps + 21;
    state.shardsGot = state.maze.shards.length - 1;
    state.score = 2140;
    state.moths = 3; state.relicGot = true; state.dreadPeak = 71; if (state.relic) state.relic.taken = true;
    state.result = { won: true, stars: 2, subtitle: `${state.world.name} · ${state.levelDef.name} — the lantern holds. Score 2140.` };
    state.screen = 'complete';
    state.t = 3.1;
    return;
  }
  // cover: a rich mid-run moment in the Verdigris Vaults
  startRun('campaign', 5);
  poseMidRun(0.46, 82, 3);
}

function poseMidRun(fraction, oil, hearts) {
  const { maze } = state;
  const at = Math.min(maze.solution.length - 2, Math.max(2, Math.floor(maze.solution.length * fraction)));
  const here = maze.solution[at];
  state.trail = maze.solution.slice(0, at + 1).map((c) => ({ x: c.x, y: c.y }));
  state.player.x = state.player.cx = state.player.tx = here.x;
  state.player.y = state.player.cy = state.player.ty = here.y;
  state._lastArrive = { x: here.x, y: here.y };
  state.oil = oil;
  state.hearts = hearts;
  state.elapsed = 47 + fraction * 80;
  state.steps = at + 14;
  state.score = 640 + Math.floor(fraction * 700);
  state.hints = 2;
  // explored memory: everything the lantern passed, plus branches it glimpsed
  state.explored = new Set();
  for (const c of state.trail) {
    state.oil = 52;
    revealAround(c.x, c.y);
  }
  state.oil = oil;
  revealAround(here.x, here.y);
  let taken = 0;
  for (const shard of maze.shards) {
    if (state.explored.has(`${shard.x},${shard.y}`) && taken < 5) { shard.taken = true; taken++; }
  }
  state.shardsGot = taken;
  const firstKey = maze.keys[0];
  if (firstKey && fraction > 0.3) {
    firstKey.taken = true;
    state.keysHeld.add(firstKey.color);
  }
  // a Hollow closing in, visible in the light
  if (state.chasers.length) {
    const behind = maze.solution[Math.max(0, at - 4)];
    const chaser = state.chasers[0];
    chaser.x = chaser.cx = chaser.tx = behind.x;
    chaser.y = chaser.cy = chaser.ty = behind.y;
    chaser.alert = 1;
    state.explored.add(`${behind.x},${behind.y}`);
  }
  if (state.chasers.length > 1) {
    const ahead = maze.solution[Math.min(maze.solution.length - 1, at + 6)];
    const chaser = state.chasers[1];
    chaser.x = chaser.cx = chaser.tx = ahead.x;
    chaser.y = chaser.cy = chaser.ty = ahead.y;
    state.explored.add(`${ahead.x},${ahead.y}`);
  }
  state.wicks = 2;
  if (maze.wicks && maze.wicks.length) {
    // pose the last star wick a few corridors ahead, inside the light
    const spot = maze.solution[Math.min(maze.solution.length - 2, at + 3)];
    maze.wicks.forEach((wk, i) => { wk.taken = i < 2; });
    const last = maze.wicks[maze.wicks.length - 1];
    last.x = spot.x; last.y = spot.y; last.taken = false;
    state.explored.add(`${spot.x},${spot.y}`);
  }
  state.moths = 2;
  state.dread = 58;
  state.dreadPeak = 64;
  if (state.mothPickups && state.mothPickups.length) {
    state.mothPickups.forEach((m, i) => { m.taken = i < 2; });
    const spot2 = maze.solution[Math.min(maze.solution.length - 2, at + 5)];
    const lastMoth = state.mothPickups[state.mothPickups.length - 1];
    lastMoth.x = spot2.x; lastMoth.y = spot2.y; lastMoth.taken = false;
    state.explored.add(`${spot2.x},${spot2.y}`);
  }
  if (state.relic) {
    const spot3 = maze.solution[Math.max(0, at - 2)];
    state.relic.x = spot3.x; state.relic.y = spot3.y; state.relic.taken = false;
    state.explored.add(`${spot3.x},${spot3.y}`);
  }
  state.combo = 4;
  state.bestCombo = 4;
  state.comboUntil = 9999;
  state.flaresUsed = 1;
  state.flareUntil = 9999;
  state.message = { str: 'FLARE! The Hollows reel — follow the EXIT beacon.', until: 9999 };
  state.t = 2.7;
  state.screen = 'playing';
}

// ---- boot + loop --------------------------------------------------------

if (shotMode) {
  setMuted(true);
  stageShot(shotMode);
} else {
  const firstUnfinished = LEVELS.findIndex((_, i) => !(state.save.stars[i] > 0));
  state.selectedLevel = firstUnfinished === -1 ? 0 : firstUnfinished;
  state.selectedWorld = LEVELS[state.selectedLevel].world;
  state.screen = 'map';
}

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!shotMode) update(dt);
  else state.t += dt * 0.35; // gentle flame flicker while posing screenshots
  draw(ctx, state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// exposed for local play-testing in the console
window.__lantern = { state, startRun, useHint, useFlare, formatTime };
