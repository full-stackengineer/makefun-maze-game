// Maze generation and placement. Five generators, and every placed thing
// (key, door, brazier, trap, portal, Hollow) is positioned against the
// solution path so a level is always solvable and a wrong turn costs oil.
import { makeRng } from './rng.js';

export const DIRS = [
  { dx: 0, dy: -1, wall: 0, opp: 2 },
  { dx: 1, dy: 0, wall: 1, opp: 3 },
  { dx: 0, dy: 1, wall: 2, opp: 0 },
  { dx: -1, dy: 0, wall: 3, opp: 1 },
];

export function edgeKey(ax, ay, bx, by) {
  return ax < bx || (ax === bx && ay < by) ? `${ax},${ay}|${bx},${by}` : `${bx},${by}|${ax},${ay}`;
}

function blankCells(w, h) {
  const cells = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    cells.push({ x, y, walls: [true, true, true, true] });
  }
  return cells;
}

function carve(cells, w, ax, ay, bx, by) {
  const a = cells[ay * w + ax];
  const b = cells[by * w + bx];
  const dir = DIRS.find((d) => ax + d.dx === bx && ay + d.dy === by);
  if (!dir) return;
  a.walls[dir.wall] = false;
  b.walls[dir.opp] = false;
}

function neighbours(x, y, w, h) {
  const out = [];
  for (const d of DIRS) {
    const nx = x + d.dx, ny = y + d.dy;
    if (nx >= 0 && ny >= 0 && nx < w && ny < h) out.push({ x: nx, y: ny, dir: d });
  }
  return out;
}

function genBacktracker(w, h, rng) {
  const cells = blankCells(w, h);
  const seen = new Set(['0,0']);
  const stack = [{ x: 0, y: 0 }];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = neighbours(cur.x, cur.y, w, h).filter((n) => !seen.has(`${n.x},${n.y}`));
    if (!options.length) { stack.pop(); continue; }
    const next = rng.pick(options);
    carve(cells, w, cur.x, cur.y, next.x, next.y);
    seen.add(`${next.x},${next.y}`);
    stack.push({ x: next.x, y: next.y });
  }
  return cells;
}

function genPrim(w, h, rng) {
  const cells = blankCells(w, h);
  const inTree = new Set([`${rng.int(0, w - 1)},${rng.int(0, h - 1)}`]);
  let frontier = [];
  const addFrontier = (x, y) => {
    for (const n of neighbours(x, y, w, h)) {
      if (!inTree.has(`${n.x},${n.y}`)) frontier.push({ fromX: x, fromY: y, x: n.x, y: n.y });
    }
  };
  const [sx, sy] = [...inTree][0].split(',').map(Number);
  addFrontier(sx, sy);
  while (frontier.length && inTree.size < w * h) {
    const i = Math.floor(rng.next() * frontier.length);
    const edge = frontier[i];
    frontier.splice(i, 1);
    if (inTree.has(`${edge.x},${edge.y}`)) continue;
    carve(cells, w, edge.fromX, edge.fromY, edge.x, edge.y);
    inTree.add(`${edge.x},${edge.y}`);
    addFrontier(edge.x, edge.y);
  }
  return cells;
}

function genKruskal(w, h, rng) {
  const cells = blankCells(w, h);
  const parent = new Map();
  const find = (k) => {
    while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); }
    return k;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) parent.set(`${x},${y}`, `${x},${y}`);
  const edges = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x + 1 < w) edges.push([x, y, x + 1, y]);
    if (y + 1 < h) edges.push([x, y, x, y + 1]);
  }
  for (const [ax, ay, bx, by] of rng.shuffle(edges)) {
    const ra = find(`${ax},${ay}`), rb = find(`${bx},${by}`);
    if (ra !== rb) { parent.set(ra, rb); carve(cells, w, ax, ay, bx, by); }
  }
  return cells;
}

function braid(cells, w, h, rng, amount) {
  // Knock out dead ends so the labyrinth loops: chases can be escaped,
  // but the map fills with tempting wrong circuits.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cell = cells[y * w + x];
    const open = cell.walls.filter((v) => !v).length;
    if (open === 1 && rng.chance(amount)) {
      const closed = neighbours(x, y, w, h).filter((n) => cell.walls[n.dir.wall]);
      if (closed.length) {
        const n = rng.pick(closed);
        carve(cells, w, x, y, n.x, n.y);
      }
    }
  }
  return cells;
}

function genRooms(w, h, rng) {
  const cells = genBacktracker(w, h, rng);
  const rooms = [];
  const tries = Math.floor(w * h / 18);
  for (let i = 0; i < tries; i++) {
    const rw = rng.int(2, 3), rh = rng.int(2, 3);
    const rx = rng.int(0, w - rw), ry = rng.int(0, h - rh);
    rooms.push({ x: rx, y: ry, w: rw, h: rh });
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) {
      if (x + 1 < rx + rw) carve(cells, w, x, y, x + 1, y);
      if (y + 1 < ry + rh) carve(cells, w, x, y, x, y + 1);
    }
  }
  return { cells, rooms };
}

export function generateMaze(level, seed) {
  const rng = makeRng(seed);
  const { w, h } = level;
  let cells, rooms = [];
  if (level.gen === 'prim') cells = genPrim(w, h, rng);
  else if (level.gen === 'kruskal') cells = genKruskal(w, h, rng);
  else if (level.gen === 'braid') cells = braid(genBacktracker(w, h, rng), w, h, rng, 0.75);
  else if (level.gen === 'rooms') { const r = genRooms(w, h, rng); cells = r.cells; rooms = r.rooms; }
  else cells = genBacktracker(w, h, rng);
  if (level.gen === 'kruskal') cells = braid(cells, w, h, rng, 0.25);

  const start = { x: 0, y: h - 1 };
  const distFromStart = bfsDistances(cells, w, h, start, null);
  // Exit: the farthest reachable cell from the start, biased to the top-right.
  let exit = { x: w - 1, y: 0 }, best = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = distFromStart[y * w + x];
    const score = d + (x / w) * 4 - (y / h) * 2;
    if (score > best) { best = score; exit = { x, y }; }
  }
  const solution = bfsPath(cells, w, h, start, exit, null) || [start, exit];
  const onSolution = new Set(solution.map((c) => `${c.x},${c.y}`));
  const deadEnds = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const open = cells[y * w + x].walls.filter((v) => !v).length;
    if (open === 1 && !(x === start.x && y === start.y) && !(x === exit.x && y === exit.y)) {
      deadEnds.push({ x, y });
    }
  }

  // Locked doors sit on the solution path; each key hides in a dead end
  // reachable while its door (and every later door) is still shut.
  const doors = [];
  const keys = [];
  const used = new Set([`${start.x},${start.y}`, `${exit.x},${exit.y}`]);
  const doorCount = Math.min(level.doors, Math.max(0, Math.floor(solution.length / 9)));
  for (let i = 0; i < doorCount; i++) {
    const at = Math.floor(((i + 1) / (doorCount + 1)) * (solution.length - 2)) + 1;
    const a = solution[at], b = solution[at + 1];
    if (!a || !b) continue;
    const door = { ax: a.x, ay: a.y, bx: b.x, by: b.y, color: i, open: false };
    doors.push(door);
  }
  for (let i = 0; i < doors.length; i++) {
    const blocked = new Set(doors.slice(i).map((d) => edgeKey(d.ax, d.ay, d.bx, d.by)));
    const reach = bfsDistances(cells, w, h, start, blocked);
    const candidates = deadEnds.filter((c) => reach[c.y * w + c.x] > 4 && !used.has(`${c.x},${c.y}`));
    const pool = candidates.length ? candidates
      : solution.filter((c) => reach[c.y * w + c.x] > 2 && !used.has(`${c.x},${c.y}`));
    if (!pool.length) { doors[i].open = true; continue; }
    pool.sort((p, q) => reach[q.y * w + q.x] - reach[p.y * w + p.x]);
    const spot = pool[Math.floor(rng.next() * Math.min(4, pool.length))];
    keys.push({ x: spot.x, y: spot.y, color: doors[i].color, taken: false });
    used.add(`${spot.x},${spot.y}`);
  }

  const freeCells = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!used.has(`${x},${y}`)) freeCells.push({ x, y, d: distFromStart[y * w + x] });
  }
  const take = (predicate, count, minGap = 0) => {
    const out = [];
    const pool = rng.shuffle(freeCells.filter(predicate));
    for (const c of pool) {
      if (out.length >= count) break;
      if (used.has(`${c.x},${c.y}`)) continue;
      if (out.some((o) => Math.abs(o.x - c.x) + Math.abs(o.y - c.y) < minGap)) continue;
      out.push({ x: c.x, y: c.y });
      used.add(`${c.x},${c.y}`);
    }
    return out;
  };

  const braziers = take((c) => c.d > 6, Math.max(2, Math.floor(w / 6)), 5)
    .map((c) => ({ ...c, lit: true }));
  const shards = take(() => true, Math.floor(w * h / 14), 2)
    .map((c) => ({ ...c, taken: false }));
  const traps = take((c) => onSolution.has(`${c.x},${c.y}`) && c.d > 5, level.traps, 3)
    .map((c) => ({ ...c, sprung: 0 }));
  const portalSpots = take((c) => c.d > 8, level.portals * 2, 6);
  const portals = [];
  for (let i = 0; i + 1 < portalSpots.length; i += 2) {
    portals.push({ a: portalSpots[i], b: portalSpots[i + 1], hue: i / 2 });
  }
  const chaserSpawns = take((c) => c.d > Math.floor(solution.length * 0.45), level.chasers, 6);
  // Star wicks: three rare pickups hidden off the solution path. Each one
  // permanently widens the lantern's light for the rest of the run, so a
  // detour into the dark buys a bigger map for everything after it.
  const deadEndSet = new Set(deadEnds.map((c) => `${c.x},${c.y}`));
  let wicks = take((c) => deadEndSet.has(`${c.x},${c.y}`) && c.d > 7, 3, 6)
    .map((c) => ({ ...c, taken: false }));
  if (wicks.length < 3) {
    const extra = take((c) => c.d > 9 && !onSolution.has(`${c.x},${c.y}`), 3 - wicks.length, 6)
      .map((c) => ({ ...c, taken: false }));
    wicks = wicks.concat(extra);
  }

  return {
    w, h, cells, rooms, start, exit, solution, doors, keys,
    braziers, shards, traps, portals, chaserSpawns, wicks,
    parSteps: solution.length - 1,
  };
}

export function openNeighbours(cells, w, h, x, y, blockedEdges) {
  const cell = cells[y * w + x];
  const out = [];
  for (const d of DIRS) {
    if (cell.walls[d.wall]) continue;
    const nx = x + d.dx, ny = y + d.dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if (blockedEdges && blockedEdges.has(edgeKey(x, y, nx, ny))) continue;
    out.push({ x: nx, y: ny, dir: d });
  }
  return out;
}

export function bfsDistances(cells, w, h, from, blockedEdges) {
  const dist = new Array(w * h).fill(-1);
  const queue = [from];
  dist[from.y * w + from.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const n of openNeighbours(cells, w, h, cur.x, cur.y, blockedEdges)) {
      if (dist[n.y * w + n.x] === -1) {
        dist[n.y * w + n.x] = dist[cur.y * w + cur.x] + 1;
        queue.push(n);
      }
    }
  }
  return dist;
}

export function bfsPath(cells, w, h, from, to, blockedEdges) {
  if (from.x === to.x && from.y === to.y) return [{ x: from.x, y: from.y }];
  const prev = new Map();
  const queue = [from];
  const seen = new Set([`${from.x},${from.y}`]);
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const n of openNeighbours(cells, w, h, cur.x, cur.y, blockedEdges)) {
      const k = `${n.x},${n.y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      prev.set(k, cur);
      if (n.x === to.x && n.y === to.y) {
        const path = [{ x: to.x, y: to.y }];
        let step = cur;
        while (step) {
          path.unshift({ x: step.x, y: step.y });
          step = prev.get(`${step.x},${step.y}`);
        }
        return path;
      }
      queue.push(n);
    }
  }
  return null;
}
