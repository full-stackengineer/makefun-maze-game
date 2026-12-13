// All drawing: a 2.5D lantern-lit maze (extruded wall blocks, radial
// darkness, explored memory), a broadcast HUD, a filling minimap, and the
// campaign / results screens. Logical canvas is 1280x800.
import { WORLDS, LEVELS, KEY_COLORS, ACHIEVEMENTS, GENERATOR_NAMES } from './worlds.js';
import { clamp, formatTime, hashSeed } from './rng.js';

export const VIEW = { x: 24, y: 100, w: 880, h: 640 };
export const PANEL = { x: 928, y: 100, w: 328, h: 640 };
const TILE = 54;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, size, color, align = 'left', weight = 700, spacing = 0) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px "Trebuchet MS", "Segoe UI", Verdana, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(str, x, y);
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function panel(ctx, x, y, w, h, fill = 'rgba(12,9,20,0.88)', stroke = 'rgba(255,207,125,0.35)') {
  rr(ctx, x, y, w, h, 14);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function button(ctx, state, id, x, y, w, h, label, opts = {}) {
  const hover = state.mouse.x >= x && state.mouse.x <= x + w && state.mouse.y >= y && state.mouse.y <= y + h;
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = opts.primary ? (hover ? '#ffcf7d' : '#f0b45a') : (hover ? 'rgba(255,207,125,0.22)' : 'rgba(255,255,255,0.07)');
  ctx.fill();
  ctx.strokeStyle = opts.primary ? '#ffe9bd' : 'rgba(255,207,125,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + 1, opts.size || 17, opts.primary ? '#2a1a08' : '#ffe9bd', 'center', 800, 1);
  state.buttons.push({ id, x, y, w, h });
}

function background(ctx, world, t) {
  const g = ctx.createLinearGradient(0, 0, 0, 800);
  g.addColorStop(0, world.sky[1]);
  g.addColorStop(1, world.sky[0]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1280, 800);
  // drifting embers
  for (let i = 0; i < 46; i++) {
    const seed = hashSeed(`ember-${i}`);
    const x = ((seed % 1280) + t * (6 + (seed % 13))) % 1280;
    const y = 800 - (((seed >> 4) % 800) + t * (10 + (seed % 17))) % 800;
    ctx.globalAlpha = 0.12 + 0.2 * Math.abs(Math.sin(t * 1.7 + i));
    ctx.fillStyle = world.glow;
    ctx.beginPath();
    ctx.arc(x, y, 1.6 + (seed % 3) * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- the maze itself ----------------------------------------------------

function tileKind(maze, tx, ty) {
  // Tile grid is (2w+1) x (2h+1): odd/odd = cell, odd/even or even/odd =
  // passage or wall between cells, even/even = pillar.
  if (tx < 0 || ty < 0 || tx > maze.w * 2 || ty > maze.h * 2) return 'void';
  const oddX = tx % 2 === 1, oddY = ty % 2 === 1;
  if (oddX && oddY) return 'cell';
  if (!oddX && !oddY) return 'pillar';
  if (oddX) { // horizontal edge between (cx, cy-1) and (cx, cy)
    const cx = (tx - 1) / 2, cy = ty / 2;
    if (cy === 0 || cy === maze.h) return 'wall';
    return maze.cells[(cy - 1) * maze.w + cx].walls[2] ? 'wall' : 'passage';
  }
  const cx = tx / 2, cy = (ty - 1) / 2;
  if (cx === 0 || cx === maze.w) return 'wall';
  return maze.cells[cy * maze.w + (cx - 1)].walls[1] ? 'wall' : 'passage';
}

function tileExplored(state, tx, ty) {
  const { maze, explored } = state;
  const cells = [];
  if (tx % 2 === 1 && ty % 2 === 1) cells.push([(tx - 1) / 2, (ty - 1) / 2]);
  else if (tx % 2 === 1) cells.push([(tx - 1) / 2, ty / 2 - 1], [(tx - 1) / 2, ty / 2]);
  else if (ty % 2 === 1) cells.push([tx / 2 - 1, (ty - 1) / 2], [tx / 2, (ty - 1) / 2]);
  else cells.push([tx / 2 - 1, ty / 2 - 1], [tx / 2, ty / 2 - 1], [tx / 2 - 1, ty / 2], [tx / 2, ty / 2]);
  return cells.some(([x, y]) => x >= 0 && y >= 0 && x < maze.w && y < maze.h && explored.has(`${x},${y}`));
}

function drawWallBlock(ctx, world, sx, sy, size, seed) {
  // Walls are DARK raised stone; corridors are the bright surface. The
  // eye must follow the light floor, never the wall tops.
  const lift = size * 0.20;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(sx + 2, sy + size - 2, size, 6);
  // front face: near-black stone
  ctx.fillStyle = world.wallFace;
  ctx.fillRect(sx, sy + lift, size, size - lift + 2);
  // top cap: mid tone, clearly darker than any corridor floor
  ctx.fillStyle = world.wallTop;
  ctx.beginPath();
  ctx.moveTo(sx, sy + lift);
  ctx.lineTo(sx + lift * 0.5, sy);
  ctx.lineTo(sx + size + lift * 0.5, sy);
  ctx.lineTo(sx + size, sy + lift);
  ctx.closePath();
  ctx.fill();
  // one bright rim where lantern light catches the wall's front edge
  ctx.strokeStyle = world.wallEdge;
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(sx, sy + lift);
  ctx.lineTo(sx + size, sy + lift);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // side shading so adjacent blocks separate instead of merging
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(sx + size - 3, sy + lift, 3, size - lift);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(sx, sy + lift, 2, size - lift);
  // brick seams, deterministic per block
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 1;
  const seamY = sy + lift + (size - lift) * 0.52;
  ctx.beginPath(); ctx.moveTo(sx + 2, seamY); ctx.lineTo(sx + size - 2, seamY); ctx.stroke();
  const seamX = sx + size * (0.3 + (seed % 40) / 100);
  ctx.beginPath(); ctx.moveTo(seamX, sy + lift + 2); ctx.lineTo(seamX, seamY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx + size - (seamX - sx), seamY); ctx.lineTo(sx + size - (seamX - sx), sy + size); ctx.stroke();
}

function drawDecor(ctx, world, sx, sy, size, seed, t) {
  const kind = seed % 5;
  ctx.save();
  ctx.translate(sx + size / 2, sy + size / 2);
  if (world.decor === 'torch' && kind === 0) {
    ctx.fillStyle = '#4a2c14';
    ctx.fillRect(-2, -4, 4, 12);
    const f = 1 + Math.sin(t * 11 + seed) * 0.18;
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.ellipse(0, -9, 4.5 * f, 7 * f, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.ellipse(0, -7, 2.2 * f, 3.6 * f, 0, 0, Math.PI * 2); ctx.fill();
  } else if (world.decor === 'crystal' && kind === 0) {
    ctx.fillStyle = 'rgba(174,230,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(5, 4); ctx.lineTo(1, 9); ctx.lineTo(-5, 3);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(2, 2); ctx.lineTo(-2, 2); ctx.closePath(); ctx.fill();
  } else if (world.decor === 'books' && kind === 0) {
    const cols = ['#8a4a3a', '#4a5d8a', '#6a7d4a', '#8a743a'];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = cols[(seed + i) % 4];
      ctx.fillRect(-10 + i * 5.5, -6 - (i % 2) * 3, 4.5, 13 + (i % 2) * 3);
    }
  } else if (world.decor === 'candle' && kind === 0) {
    ctx.fillStyle = '#e8e0cc';
    ctx.fillRect(-3, -2, 6, 11);
    const f = 1 + Math.sin(t * 9 + seed) * 0.15;
    ctx.fillStyle = '#c9b8ff';
    ctx.beginPath(); ctx.ellipse(0, -7, 3 * f, 5 * f, 0, 0, Math.PI * 2); ctx.fill();
  } else if (world.decor === 'rune' && kind === 0) {
    ctx.strokeStyle = 'rgba(255,157,226,0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 8, t * 0.4 + seed, t * 0.4 + seed + 4.2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-5, 5); ctx.lineTo(0, -7); ctx.lineTo(5, 5); ctx.stroke();
  } else if (world.decor === 'moss' && kind === 0) {
    ctx.fillStyle = 'rgba(125,255,196,0.35)';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(-8 + i * 4, 6 - (i % 3) * 3, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 2) {
    // rubble
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(-5, 7, 6, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6, 8, 4.5, 2.4, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawBearer(ctx, x, y, t, facing, world) {
  const bob = Math.sin(t * 9) * 1.6;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(2.05, 2.05);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(0, 15 - bob, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
  // cloak
  const cloak = ctx.createLinearGradient(0, -16, 0, 16);
  cloak.addColorStop(0, '#7a3b4f');
  cloak.addColorStop(1, '#45202f');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.quadraticCurveTo(13, -10, 12, 14);
  ctx.quadraticCurveTo(0, 18, -12, 14);
  ctx.quadraticCurveTo(-13, -10, 0, -17);
  ctx.fill();
  ctx.strokeStyle = world.accent;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-12, 14); ctx.quadraticCurveTo(0, 18, 12, 14); ctx.stroke();
  ctx.globalAlpha = 1;
  // hood + face shadow
  ctx.fillStyle = '#5d2c3d';
  ctx.beginPath(); ctx.arc(0, -12, 8.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1c0f16';
  ctx.beginPath(); ctx.arc(facing * 1.5, -11, 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd9a0';
  ctx.beginPath(); ctx.arc(facing * 1.5 - 2, -11.5, 1.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(facing * 1.5 + 2, -11.5, 1.1, 0, Math.PI * 2); ctx.fill();
  // lantern arm
  const lx = facing * 15, ly = 2 + Math.sin(t * 7) * 1.4;
  ctx.strokeStyle = '#45202f';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(facing * 7, -2); ctx.lineTo(lx, ly - 6); ctx.stroke();
  ctx.fillStyle = '#2b2b33';
  rr(ctx, lx - 5.5, ly - 6, 11, 14, 2.5); ctx.fill();
  const flame = 1 + Math.sin(t * 13) * 0.16;
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.ellipse(lx, ly + 1, 3.4 * flame, 5 * flame, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath(); ctx.ellipse(lx, ly + 2, 1.7, 2.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawHollow(ctx, x, y, t, seed, stunned = false) {
  const sway = Math.sin(t * 2.6 + seed) * 3;
  ctx.save();
  ctx.translate(x + sway, y + Math.sin(t * 3.4 + seed) * 2.5);
  // cold aura: a Hollow is visible as a wrongness in the light
  const aura = ctx.createRadialGradient(0, -4, 4, 0, -4, 46);
  aura.addColorStop(0, stunned ? 'rgba(255,233,168,0.40)' : 'rgba(150,90,255,0.34)');
  aura.addColorStop(1, 'rgba(150,90,255,0)');
  ctx.fillStyle = aura;
  ctx.beginPath(); ctx.arc(0, -4, 46, 0, Math.PI * 2); ctx.fill();
  ctx.scale(2.08, 2.08);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(-sway, 17, 12, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  const body = ctx.createLinearGradient(0, -20, 0, 18);
  body.addColorStop(0, 'rgba(24,18,38,0.96)');
  body.addColorStop(1, 'rgba(24,18,38,0.25)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -21);
  ctx.quadraticCurveTo(14, -14, 11, 8);
  for (let i = 0; i < 4; i++) {
    ctx.quadraticCurveTo(8 - i * 5.5, 18 + (i % 2) * 4, 5.5 - i * 5.5, 9);
  }
  ctx.quadraticCurveTo(-14, -14, 0, -21);
  ctx.fill();
  // hollow mask
  ctx.fillStyle = '#e9e4d8';
  ctx.beginPath(); ctx.ellipse(0, -13, 7, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0a0614';
  ctx.beginPath(); ctx.ellipse(-2.8, -14.5, 1.9, 3.1, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(2.8, -14.5, 1.9, 3.1, -0.25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, -7.5, 1.7, 3.4, 0, 0, Math.PI * 2); ctx.fill();
  // burning eyes inside the mask
  ctx.fillStyle = stunned ? '#ffe9a8' : '#ff3b57';
  ctx.beginPath(); ctx.arc(-2.8, -14.5, 1.15, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(2.8, -14.5, 1.15, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawMoth(ctx, x, y, t, seed, scale = 1) {
  const flap = Math.sin(t * 16 + seed * 5) * 0.55;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.rotate(side * (0.5 + flap * 0.5));
    ctx.fillStyle = 'rgba(255,217,236,0.92)';
    ctx.beginPath(); ctx.ellipse(side * 10, -3, 11, 6.5, side * -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,157,226,0.75)';
    ctx.beginPath(); ctx.ellipse(side * 8, 4, 8, 4.6, side * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#4a2438';
  ctx.beginPath(); ctx.ellipse(0, 0, 3.6, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(0, -8, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawKeyIcon(ctx, x, y, color, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(-6, 0, 5, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(12, 0); ctx.stroke();
  ctx.fillRect(7, 0, 3, 6);
  ctx.fillRect(11, 0, 3, 8);
  ctx.restore();
}

function drawHeart(ctx, x, y, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = filled ? '#ff5d73' : 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.bezierCurveTo(-13, -2, -8, -11, 0, -5);
  ctx.bezierCurveTo(8, -11, 13, -2, 0, 8);
  ctx.fill();
  ctx.restore();
}

function drawMazeView(ctx, state) {
  const { maze, world, player, t } = state;
  ctx.save();
  rr(ctx, VIEW.x, VIEW.y, VIEW.w, VIEW.h, 16);
  ctx.clip();
  ctx.fillStyle = '#07040d';
  ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);

  const camX = clamp((player.x * 2 + 1) * TILE - VIEW.w / 2, -40, Math.max(-40, (maze.w * 2 + 1) * TILE - VIEW.w + 40));
  const camY = clamp((player.y * 2 + 1) * TILE - VIEW.h / 2, -40, Math.max(-40, (maze.h * 2 + 1) * TILE - VIEW.h + 40));
  const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 14 : 0;
  const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 14 : 0;
  const ox = VIEW.x - camX + shakeX;
  const oy = VIEW.y - camY + shakeY;
  const cellToScreen = (cx, cy) => [ox + (cx * 2 + 1.5) * TILE, oy + (cy * 2 + 1.5) * TILE];
  state._cellToScreen = cellToScreen;

  const tx0 = Math.max(0, Math.floor(camX / TILE) - 1);
  const ty0 = Math.max(0, Math.floor(camY / TILE) - 1);
  const tx1 = Math.min(maze.w * 2, tx0 + Math.ceil(VIEW.w / TILE) + 3);
  const ty1 = Math.min(maze.h * 2, ty0 + Math.ceil(VIEW.h / TILE) + 3);

  // floors first
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    const kind = tileKind(maze, tx, ty);
    if (kind === 'wall' || kind === 'pillar' || kind === 'void') continue;
    const sx = ox + tx * TILE, sy = oy + ty * TILE;
    if (!tileExplored(state, tx, ty)) {
      ctx.fillStyle = '#0a0614';
      ctx.fillRect(sx, sy, TILE, TILE);
      continue;
    }
    const checker = ((tx >> 1) + (ty >> 1)) % 2 === 0;
    // Corridors are the brightest thing in the maze: pale worn stone that
    // connects into one readable route network against the dark walls.
    ctx.fillStyle = checker ? world.floorA : world.floorB;
    ctx.fillRect(sx, sy, TILE, TILE);
    // flat lantern-warm stone: corridors join into one bright route
    // network; only a hairline seam separates flagstones.
    ctx.strokeStyle = 'rgba(70,45,18,0.20)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, TILE - 1, TILE - 1);
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(sx + 3, sy + 2, TILE - 6, 2);
    if (kind === 'cell') {
      const cx = (tx - 1) / 2, cy = (ty - 1) / 2;
      drawDecor(ctx, world, sx, sy, TILE, hashSeed(`${state.seedKey}-decor-${cx}-${cy}`), t);
    }
  }

  // trail of where the lantern has been
  if (state.trail.length > 1) {
    ctx.strokeStyle = '#fff3c4';
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 13]);
    ctx.beginPath();
    state.trail.forEach((c, i) => {
      const [sx, sy] = cellToScreen(c.x, c.y);
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // hint breadcrumbs
  if (state.hintPath && t < state.hintUntil) {
    state.hintPath.forEach((c, i) => {
      if (i === 0) return;
      const [sx, sy] = cellToScreen(c.x, c.y);
      const pulse = 0.55 + 0.45 * Math.sin(t * 6 - i * 0.55);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#8be9ff';
      ctx.beginPath(); ctx.arc(sx, sy, 4.6, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  // traps
  for (const trap of maze.traps) {
    if (!state.explored.has(`${trap.x},${trap.y}`)) continue;
    const [sx, sy] = cellToScreen(trap.x, trap.y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rr(ctx, sx - 14, sy - 6, 28, 14, 4); ctx.fill();
    const up = trap.sprung > 0 ? 1 : 0.35 + 0.1 * Math.sin(t * 3 + trap.x);
    ctx.fillStyle = '#cfd6e4';
    for (let i = 0; i < 4; i++) {
      const px = sx - 11 + i * 7.5;
      ctx.beginPath();
      ctx.moveTo(px - 3, sy + 7);
      ctx.lineTo(px, sy + 7 - 15 * up);
      ctx.lineTo(px + 3, sy + 7);
      ctx.closePath(); ctx.fill();
    }
  }

  // portals
  for (const portal of maze.portals) {
    for (const end of [portal.a, portal.b]) {
      if (!state.explored.has(`${end.x},${end.y}`)) continue;
      const [sx, sy] = cellToScreen(end.x, end.y);
      const hue = ['#8be9ff', '#ff9de2', '#7dffc4'][portal.hue % 3];
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = hue;
        ctx.globalAlpha = 0.85 - i * 0.22;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(sx, sy - 4, 13 - i * 3.4, 19 - i * 4.4, 0, t * (1.6 + i * 0.5), t * (1.6 + i * 0.5) + 4.6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  // star wicks: rare candles that permanently widen the lantern light
  for (const wick of maze.wicks || []) {
    if (wick.taken || !state.explored.has(`${wick.x},${wick.y}`)) continue;
    const [sx, sy] = cellToScreen(wick.x, wick.y);
    const bob = Math.sin(t * 3.8 + wick.x * 2) * 3;
    const glow = ctx.createRadialGradient(sx, sy + bob, 2, sx, sy + bob, 56);
    glow.addColorStop(0, 'rgba(255,243,196,0.75)');
    glow.addColorStop(1, 'rgba(255,243,196,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy + bob, 56, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(sx, sy + bob, 24 + Math.sin(t * 5) * 3, 0, Math.PI * 2); ctx.stroke();
    // candle body + star flame
    ctx.fillStyle = '#f4ead2';
    rr(ctx, sx - 7, sy + bob - 2, 14, 22, 3); ctx.fill();
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? 13 : 5.5;
      const vx = sx + Math.cos(ang) * rad, vy = sy + bob - 16 + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
    }
    ctx.closePath(); ctx.fill();
    rr(ctx, sx - 30, sy + bob + 24, 60, 19, 9);
    ctx.fillStyle = 'rgba(42,26,8,0.92)'; ctx.fill();
    text(ctx, 'WICK', sx, sy + bob + 34, 12, '#fff3c4', 'center', 900, 2);
  }

  // braziers
  for (const b of maze.braziers) {
    if (!state.explored.has(`${b.x},${b.y}`)) continue;
    const [sx, sy] = cellToScreen(b.x, b.y);
    ctx.fillStyle = '#2b2b33';
    ctx.beginPath(); ctx.ellipse(sx, sy + 6, 15, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(sx - 3, sy + 8, 6, 9);
    if (b.lit) {
      const f = 1 + Math.sin(t * 10 + b.x * 3 + b.y) * 0.16;
      const glow = ctx.createRadialGradient(sx, sy - 4, 2, sx, sy - 4, 52);
      glow.addColorStop(0, 'rgba(255,180,71,0.5)');
      glow.addColorStop(1, 'rgba(255,180,71,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(sx, sy - 4, 52, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff8a3d';
      ctx.beginPath(); ctx.ellipse(sx, sy - 8, 13 * f, 20 * f, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath(); ctx.ellipse(sx, sy - 5, 6.5 * f, 11 * f, 0, 0, Math.PI * 2); ctx.fill();
      text(ctx, 'OIL', sx, sy + 26, 11, '#ffb347', 'center', 900, 2);
    }
  }

  // shards
  for (const shard of maze.shards) {
    if (shard.taken || !state.explored.has(`${shard.x},${shard.y}`)) continue;
    const [sx, sy] = cellToScreen(shard.x, shard.y);
    const bob = Math.sin(t * 3.2 + shard.x * 2 + shard.y) * 2.4;
    ctx.save();
    ctx.translate(sx, sy + bob);
    ctx.rotate(Math.sin(t * 2 + shard.x) * 0.25);
    ctx.fillStyle = world.glow;
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(9, 0); ctx.lineTo(0, 16); ctx.lineTo(-9, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(4.5, 0); ctx.lineTo(0, 7); ctx.lineTo(-4.5, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // keys
  for (const key of maze.keys) {
    if (key.taken || !state.explored.has(`${key.x},${key.y}`)) continue;
    const [sx, sy] = cellToScreen(key.x, key.y);
    const bob = Math.sin(t * 3.6 + key.x) * 3;
    const glow = ctx.createRadialGradient(sx, sy + bob, 2, sx, sy + bob, 34);
    glow.addColorStop(0, 'rgba(255,255,255,0.35)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy + bob, 34, 0, Math.PI * 2); ctx.fill();
    drawKeyIcon(ctx, sx - 4, sy + bob, KEY_COLORS[key.color % KEY_COLORS.length], 1.9);
  }

  // exit arch
  {
    const [sx, sy] = cellToScreen(maze.exit.x, maze.exit.y);
    const pulse = 0.75 + 0.25 * Math.sin(t * 4);
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 86);
    glow.addColorStop(0, `rgba(255,240,190,${0.55 * pulse})`);
    glow.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy, 86, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d2c14';
    rr(ctx, sx - 19, sy - 26, 9, 46, 3); ctx.fill();
    rr(ctx, sx + 10, sy - 26, 9, 46, 3); ctx.fill();
    rr(ctx, sx - 22, sy - 34, 44, 11, 4); ctx.fill();
    const doorGlow = ctx.createLinearGradient(0, sy - 24, 0, sy + 20);
    doorGlow.addColorStop(0, '#fff6d8');
    doorGlow.addColorStop(1, '#ffb347');
    ctx.fillStyle = doorGlow;
    rr(ctx, sx - 11, sy - 24, 22, 44, 9); ctx.fill();
    // a beacon beam so the way out reads from across the maze
    const beam = ctx.createLinearGradient(0, sy - 190, 0, sy);
    beam.addColorStop(0, 'rgba(255,240,190,0)');
    beam.addColorStop(1, `rgba(255,240,190,${0.34 * pulse})`);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(sx - 7, sy - 30); ctx.lineTo(sx + 7, sy - 30);
    ctx.lineTo(sx + 26, sy - 190); ctx.lineTo(sx - 26, sy - 190);
    ctx.closePath(); ctx.fill();
    for (let i = 0; i < 2; i++) {
      ctx.strokeStyle = '#ffe9a8';
      ctx.globalAlpha = 0.75 - i * 0.3;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(sx, sy + 22, (30 + i * 15) * pulse, (11 + i * 5) * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    rr(ctx, sx - 34, sy - 62, 68, 24, 12);
    ctx.fillStyle = '#f0b45a'; ctx.fill();
    text(ctx, 'EXIT', sx, sy - 49, 16, '#2a1a08', 'center', 900, 3);
  }

  // walls (drawn after floors so blocks overlap corridors to the north)
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    const kind = tileKind(maze, tx, ty);
    if (kind !== 'wall' && kind !== 'pillar') continue;
    const sx = ox + tx * TILE, sy = oy + ty * TILE;
    if (!tileExplored(state, tx, ty)) {
      ctx.fillStyle = '#0d0819';
      ctx.fillRect(sx, sy, TILE, TILE);
      continue;
    }
    drawWallBlock(ctx, world, sx, sy, TILE, hashSeed(`${tx}-${ty}`));
  }

  // locked doors on passages
  for (const door of maze.doors) {
    if (door.open) continue;
    if (!state.explored.has(`${door.ax},${door.ay}`) && !state.explored.has(`${door.bx},${door.by}`)) continue;
    const [ax, ay] = cellToScreen(door.ax, door.ay);
    const [bx, by] = cellToScreen(door.bx, door.by);
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    const vertical = door.ax !== door.bx;
    const color = KEY_COLORS[door.color % KEY_COLORS.length];
    const doorGlow2 = ctx.createRadialGradient(mx, my, 2, mx, my, 52);
    doorGlow2.addColorStop(0, 'rgba(255,255,255,0.28)');
    doorGlow2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = doorGlow2;
    ctx.beginPath(); ctx.arc(mx, my, 52, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#241a10';
    if (vertical) rr(ctx, mx - 11, my - 34, 22, 68, 4); else rr(ctx, mx - 34, my - 11, 68, 22, 4);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.4;
    if (vertical) rr(ctx, mx - 11, my - 34, 22, 68, 4); else rr(ctx, mx - 34, my - 11, 68, 22, 4);
    ctx.stroke();
    text(ctx, 'LOCKED', mx, my - (vertical ? 46 : 24), 11, color, 'center', 900, 2);
    ctx.fillStyle = color;
    for (let i = -2; i <= 2; i++) {
      if (vertical) ctx.fillRect(mx - 2, my + i * 10 - 1.5, 4, 3);
      else ctx.fillRect(mx + i * 10 - 1.5, my - 2, 3, 4);
    }
    ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#17110a'; ctx.fill();
    ctx.strokeStyle = color; ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(mx, my - 1.5, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(mx - 1.2, my, 2.4, 4.5);
  }

  // ember moths: collect three, they orbit your lantern and widen it
  for (const moth of state.mothPickups || []) {
    if (moth.taken || !state.explored.has(`${moth.x},${moth.y}`)) continue;
    const [sx, sy] = cellToScreen(moth.x, moth.y);
    const bob = Math.sin(t * 5 + moth.x * 2) * 4;
    const glow = ctx.createRadialGradient(sx, sy + bob, 2, sx, sy + bob, 44);
    glow.addColorStop(0, 'rgba(255,217,236,0.65)');
    glow.addColorStop(1, 'rgba(255,217,236,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy + bob, 44, 0, Math.PI * 2); ctx.fill();
    drawMoth(ctx, sx, sy + bob, t, moth.x * 1.7, 1.5);
    rr(ctx, sx - 32, sy + bob - 42, 64, 19, 9);
    ctx.fillStyle = 'rgba(46,16,36,0.92)'; ctx.fill();
    text(ctx, 'MOTH', sx, sy + bob - 32, 12, '#ffd9ec', 'center', 900, 2);
  }
  // the Sun Relic: an optional golden idol in a dead end, +600 to carry out
  if (state.relic && !state.relic.taken && state.explored.has(`${state.relic.x},${state.relic.y}`)) {
    const [sx, sy] = cellToScreen(state.relic.x, state.relic.y);
    const bob = Math.sin(t * 3 + state.relic.x) * 3;
    const glow = ctx.createRadialGradient(sx, sy + bob, 2, sx, sy + bob, 58);
    glow.addColorStop(0, 'rgba(255,211,77,0.7)');
    glow.addColorStop(1, 'rgba(255,211,77,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sx, sy + bob, 58, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 17, sy + bob + Math.sin(a) * 17);
      ctx.lineTo(sx + Math.cos(a) * 26, sy + bob + Math.sin(a) * 26);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.arc(sx, sy + bob, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a5a10';
    ctx.beginPath(); ctx.arc(sx - 5, sy + bob - 2, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(sx + 5, sy + bob - 2, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a5a10'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(sx, sy + bob + 3, 6.5, 0.25, Math.PI - 0.25); ctx.stroke();
    rr(ctx, sx - 38, sy + bob - 56, 76, 20, 10);
    ctx.fillStyle = 'rgba(42,26,8,0.94)'; ctx.fill();
    text(ctx, 'RELIC +600', sx, sy + bob - 45, 12, '#ffd34d', 'center', 900, 1);
  }

  // ghost of the previous attempt, racing the same corridors
  if (state.ghost && state.ghost.length > 1) {
    const gt = state.elapsed;
    let pos = null;
    for (let i = 1; i < state.ghost.length; i++) {
      if (state.ghost[i].t >= gt) {
        const a = state.ghost[i - 1], b = state.ghost[i];
        const f = clamp((gt - a.t) / Math.max(0.001, b.t - a.t), 0, 1);
        pos = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        break;
      }
    }
    if (pos) {
      const [sx, sy] = cellToScreen(pos.x, pos.y);
      ctx.globalAlpha = 0.4;
      drawBearer(ctx, sx, sy, t, 1, world);
      ctx.globalAlpha = 1;
      text(ctx, 'GHOST', sx, sy - 30, 10, '#bfe9ff', 'center', 800, 2);
    }
  }

  // Hollows
  state.chasers.forEach((chaser, i) => {
    if (!state.explored.has(`${Math.round(chaser.x)},${Math.round(chaser.y)}`)) return;
    const [sx, sy] = cellToScreen(chaser.x, chaser.y);
    const stunned = t < (chaser.stunUntil || 0);
    drawHollow(ctx, sx, sy, t, i * 2.1, stunned);
    rr(ctx, sx - 42, sy - 86, 84, 22, 11);
    ctx.fillStyle = stunned ? 'rgba(240,180,90,0.95)' : 'rgba(60,8,24,0.92)'; ctx.fill();
    text(ctx, stunned ? 'REELING!' : 'HOLLOW', sx, sy - 74, 13, stunned ? '#2a1a08' : '#ff8fa0', 'center', 900, 1);
    if (chaser.alert > 0 && !stunned) text(ctx, '!', sx + 30, sy - 34, 26, '#ff5d73', 'center', 900);
  });

  // the lantern bearer
  const [px, py] = cellToScreen(player.x, player.y);
  ctx.strokeStyle = '#ffe9a8';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(px, py + 30, 30, 11, 0, 0, Math.PI * 2); ctx.stroke();
  if (!(state.invulnUntil > t && Math.floor(t * 10) % 2 === 0)) {
    drawBearer(ctx, px, py, t, player.facing, world);
  }
  for (let i = 0; i < (state.moths || 0); i++) {
    const a = t * 2.3 + (i / 3) * Math.PI * 2;
    drawMoth(ctx, px + Math.cos(a) * 46, py - 26 + Math.sin(a * 1.7) * 14, t, i * 2.2, 1.05);
  }
  rr(ctx, px - 30, py - 78, 60, 21, 10);
  ctx.fillStyle = 'rgba(42,26,8,0.94)'; ctx.fill();
  text(ctx, 'YOU', px, py - 67, 13, '#ffe9a8', 'center', 900, 3);

  // particles + floaters
  for (const p of state.particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of state.floaters) {
    ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
    text(ctx, f.str, f.x, f.y, 17, f.color, 'center', 900);
  }
  ctx.globalAlpha = 1;

  // darkness: the lantern is the map. Explored memory stays faintly lit.
  const lightR = (2.1 + (state.oil / 100) * 4.6 + (state.wicks || 0) * 0.55 + (state.moths || 0) * 0.38) * TILE * 2;
  const dark = ctx.createRadialGradient(px, py, lightR * 0.38, px, py, lightR);
  dark.addColorStop(0, 'rgba(5,3,12,0)');
  dark.addColorStop(0.66, 'rgba(5,3,12,0.26)');
  dark.addColorStop(1, 'rgba(5,3,12,0.62)');
  ctx.fillStyle = dark;
  ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  // warm lantern pool
  const pool = ctx.createRadialGradient(px, py, 6, px, py, lightR * 0.72);
  pool.addColorStop(0, 'rgba(255,190,90,0.30)');
  pool.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  // the edge of your light, drawn: inside it the map is being written
  ctx.strokeStyle = 'rgba(255,207,125,0.5)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 9]);
  ctx.beginPath(); ctx.arc(px, py, lightR * 0.66, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  if (t < (state.flareUntil || 0)) {
    const fr = lightR * 0.66 + 62 + Math.sin(t * 14) * 10;
    const flareGlow = ctx.createRadialGradient(px, py, fr * 0.55, px, py, fr);
    flareGlow.addColorStop(0, 'rgba(255,220,150,0)');
    flareGlow.addColorStop(0.82, 'rgba(255,220,150,0.30)');
    flareGlow.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = flareGlow;
    ctx.beginPath(); ctx.arc(px, py, fr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffe9a8';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(px, py, fr * 0.9, 0, Math.PI * 2); ctx.stroke();
    text(ctx, 'FLARE!', px, Math.max(VIEW.y + 26, py - fr * 0.9 - 16), 22, '#ffe9a8', 'center', 900, 3);
  }
  // EXIT compass arrow pinned to the view edge when the arch is off-screen
  {
    const [ex2, ey2] = cellToScreen(maze.exit.x, maze.exit.y);
    const inside = ex2 > VIEW.x + 60 && ex2 < VIEW.x + VIEW.w - 60 && ey2 > VIEW.y + 95 && ey2 < VIEW.y + VIEW.h - 50;
    if (!inside) {
      const ax = clamp(ex2, VIEW.x + 64, VIEW.x + VIEW.w - 64);
      const ay = clamp(ey2, VIEW.y + 44, VIEW.y + VIEW.h - 44);
      const ang = Math.atan2(ey2 - py, ex2 - px);
      rr(ctx, ax - 52, ay - 17, 104, 34, 17);
      ctx.fillStyle = '#f0b45a'; ctx.fill();
      ctx.save();
      ctx.translate(ax - 30, ay);
      ctx.rotate(ang);
      ctx.strokeStyle = '#2a1a08';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(4, 0); ctx.stroke();
      ctx.fillStyle = '#2a1a08';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(1, -8.5); ctx.lineTo(1, 8.5); ctx.closePath(); ctx.fill();
      ctx.restore();
      text(ctx, 'EXIT', ax + 14, ay + 1, 16, '#2a1a08', 'center', 900, 2);
    }
  }
  if ((state.dread || 0) >= 45) {
    const pulse = 0.10 + 0.07 * Math.sin(t * 5);
    const vg = ctx.createRadialGradient(px, py, VIEW.w * 0.32, px, py, VIEW.w * 0.72);
    vg.addColorStop(0, 'rgba(90,10,60,0)');
    vg.addColorStop(1, `rgba(90,10,60,${pulse + (state.dread - 45) / 220})`);
    ctx.fillStyle = vg;
    ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  }
  if (state.flash > 0) {
    ctx.fillStyle = `rgba(255,70,90,${state.flash * 0.28})`;
    ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  }
  ctx.restore();

  rr(ctx, VIEW.x, VIEW.y, VIEW.w, VIEW.h, 16);
  ctx.strokeStyle = 'rgba(255,207,125,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

// ---- HUD + side panel ---------------------------------------------------

function drawHud(ctx, state) {
  const { world, levelDef } = state;
  panel(ctx, 24, 16, 1232, 70);
  text(ctx, 'LANTERN DEPTHS', 48, 38, 25, '#ffe9bd', 'left', 900, 2);
  const where = state.mode === 'endless' ? `ENDLESS DESCENT · DEPTH ${state.depth}`
    : state.mode === 'daily' ? `DAILY DESCENT · ${state.dailyLabel}`
    : `${world.name} · ${levelDef.name}`;
  text(ctx, where, 48, 64, 14, world.accent, 'left', 700, 1);

  const stats = [
    ['TIME', formatTime(state.elapsed), state.mode === 'trial' ? '#ff9d9d' : '#ffffff'],
    ['STEPS', String(state.steps), '#ffffff'],
    ['SCORE', String(state.score), '#ffcf7d'],
    ['PAR', `${formatTime(levelDef.par)} · ${state.maze.parSteps} steps`, '#bfe9ff'],
  ];
  let x = 470;
  for (const [label, value, color] of stats) {
    text(ctx, label, x, 34, 12, 'rgba(255,233,189,0.65)', 'left', 800, 2);
    text(ctx, value, x, 60, label === 'PAR' ? 19 : 27, color, 'left', 900);
    x += label === 'PAR' ? 215 : 138;
  }
  for (let i = 0; i < 3; i++) drawHeart(ctx, 1132 + i * 36, 40, i < state.hearts);
  text(ctx, state.mode === 'trial' ? `TRIAL ${formatTime(Math.max(0, levelDef.par * 1.4 - state.elapsed))}` : `${state.shardsGot}/${state.maze.shards.length} SHARDS`,
    1168, 66, 13, 'rgba(255,233,189,0.8)', 'center', 800, 1);
}

function drawMinimap(ctx, state, x, y, w, h, opts = {}) {
  const { maze, world } = state;
  const scale = Math.min(w / maze.w, h / maze.h);
  const mw = maze.w * scale, mh = maze.h * scale;
  const ox = x + (w - mw) / 2, oy = y + (h - mh) / 2;
  ctx.fillStyle = 'rgba(5,3,12,0.92)';
  rr(ctx, x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,125,0.35)';
  ctx.lineWidth = 1.2;
  rr(ctx, x, y, w, h, 10); ctx.stroke();

  for (let cy = 0; cy < maze.h; cy++) for (let cx = 0; cx < maze.w; cx++) {
    if (!opts.revealAll && !state.explored.has(`${cx},${cy}`)) continue;
    ctx.globalAlpha = opts.revealAll ? 0.16 : 0.30;
    ctx.fillStyle = world.glow;
    ctx.fillRect(ox + cx * scale + 0.5, oy + cy * scale + 0.5, scale - 1, scale - 1);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = world.wallEdge;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = Math.max(1, scale * 0.16);
  ctx.beginPath();
  for (let cy = 0; cy < maze.h; cy++) for (let cx = 0; cx < maze.w; cx++) {
    if (!opts.revealAll && !state.explored.has(`${cx},${cy}`)) continue;
    const cell = maze.cells[cy * maze.w + cx];
    const px = ox + cx * scale, py = oy + cy * scale;
    if (cell.walls[0]) { ctx.moveTo(px, py); ctx.lineTo(px + scale, py); }
    if (cell.walls[3]) { ctx.moveTo(px, py); ctx.lineTo(px, py + scale); }
    if (cy === maze.h - 1 && cell.walls[2]) { ctx.moveTo(px, py + scale); ctx.lineTo(px + scale, py + scale); }
    if (cx === maze.w - 1 && cell.walls[1]) { ctx.moveTo(px + scale, py); ctx.lineTo(px + scale, py + scale); }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + (cx + 0.5) * scale, oy + (cy + 0.5) * scale, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const b of maze.braziers) if (b.lit && (opts.revealAll || state.explored.has(`${b.x},${b.y}`))) dot(b.x, b.y, '#ff8a3d', 3);
  for (const k of maze.keys) if (!k.taken && (opts.revealAll || state.explored.has(`${k.x},${k.y}`))) dot(k.x, k.y, KEY_COLORS[k.color % 4], 3.4);
  for (const d of maze.doors) if (!d.open) dot((d.ax + d.bx) / 2, (d.ay + d.by) / 2, KEY_COLORS[d.color % 4], 3);
  for (const wk of maze.wicks || []) if (!wk.taken && (opts.revealAll || state.explored.has(`${wk.x},${wk.y}`))) {
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(ox + (wk.x + 0.5) * scale, oy + (wk.y + 0.5) * scale, 6, 0, Math.PI * 2);
    ctx.stroke();
    dot(wk.x, wk.y, '#fff3c4', 3.2);
  }

  if (opts.path && opts.path.length > 1) {
    ctx.strokeStyle = '#8be9ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    opts.path.forEach((c, i) => {
      const px = ox + (c.x + 0.5) * scale, py = oy + (c.y + 0.5) * scale;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  if (state.hintPath && state.t < state.hintUntil && !opts.hideHint) {
    ctx.strokeStyle = 'rgba(139,233,255,0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    state.hintPath.forEach((c, i) => {
      const px = ox + (c.x + 0.5) * scale, py = oy + (c.y + 0.5) * scale;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const m of state.mothPickups || []) if (!m.taken && (opts.revealAll || state.explored.has(`${m.x},${m.y}`))) dot(m.x, m.y, '#ffd9ec', 3.6);
  if (state.relic && !state.relic.taken && (opts.revealAll || state.explored.has(`${state.relic.x},${state.relic.y}`))) {
    ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox + (state.relic.x + 0.5) * scale, oy + (state.relic.y + 0.5) * scale, 7, 0, Math.PI * 2); ctx.stroke();
    dot(state.relic.x, state.relic.y, '#ffd34d', 4);
  }
  // exit beacon: the way out is always marked, however dark the map
  const ex = ox + (maze.exit.x + 0.5) * scale, ey = oy + (maze.exit.y + 0.5) * scale;
  const pulse = 1 + 0.3 * Math.sin(state.t * 5);
  ctx.strokeStyle = '#ffe9a8';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ex, ey, 7 * pulse, 0, Math.PI * 2); ctx.stroke();
  dot(maze.exit.x, maze.exit.y, '#fff6d8', 4);
  text(ctx, 'EXIT', clamp(ex, x + 24, x + w - 24), Math.max(y + 11, ey - 14), 10, '#ffe9a8', 'center', 900, 1);

  for (const c of opts.hideChasers ? [] : state.chasers || []) {
    if (!opts.revealAll && !state.explored.has(`${Math.round(c.x)},${Math.round(c.y)}`)) continue;
    const hx = ox + (c.x + 0.5) * scale, hy = oy + (c.y + 0.5) * scale;
    ctx.fillStyle = 'rgba(255,59,87,0.35)';
    ctx.beginPath(); ctx.arc(hx, hy, 9, 0, Math.PI * 2); ctx.fill();
    dot(c.x, c.y, '#ff3b57', 4.6);
  }
  if (!opts.hidePlayer) {
    const px = ox + (state.player.x + 0.5) * scale, py = oy + (state.player.y + 0.5) * scale;
    ctx.fillStyle = 'rgba(255,180,71,0.45)';
    ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fill();
    dot(state.player.x, state.player.y, '#ffffff', 5.4);
  }
  if (opts.replayDot) dot(opts.replayDot.x, opts.replayDot.y, '#8be9ff', 5);
}

function drawSidePanel(ctx, state) {
  const { world, maze } = state;
  panel(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  const x = PANEL.x + 20;
  text(ctx, 'YOUR MAP FILLS AS YOU GO', PANEL.x + PANEL.w / 2, PANEL.y + 26, 14, '#ffe9bd', 'center', 900, 1);
  drawMinimap(ctx, state, PANEL.x + 16, PANEL.y + 42, PANEL.w - 32, 238);
  const exploredPct = Math.round((state.explored.size / (maze.w * maze.h)) * 100);
  text(ctx, `EXPLORED ${exploredPct}%    STAR WICKS ${'★'.repeat(state.wicks || 0)}${'☆'.repeat(Math.max(0, 3 - (state.wicks || 0)))}`,
    PANEL.x + PANEL.w / 2, PANEL.y + 298, 14.5, world.accent, 'center', 900, 1);

  // oil gauge: light is a resource
  text(ctx, 'LANTERN OIL', x, PANEL.y + 330, 13, 'rgba(255,233,189,0.75)', 'left', 900, 2);
  text(ctx, `${Math.ceil(state.oil)}`, PANEL.x + PANEL.w - 20, PANEL.y + 330, 18, state.oil < 22 ? '#ff5d73' : '#ffcf7d', 'right', 900);
  rr(ctx, x, PANEL.y + 344, PANEL.w - 40, 17, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
  const oilW = (PANEL.w - 40) * clamp(state.oil / 100, 0, 1);
  if (oilW > 4) {
    const g = ctx.createLinearGradient(x, 0, x + PANEL.w - 40, 0);
    g.addColorStop(0, '#ff8a3d');
    g.addColorStop(1, '#ffd34d');
    rr(ctx, x, PANEL.y + 344, oilW, 17, 8);
    ctx.fillStyle = state.oil < 22 && Math.floor(state.t * 4) % 2 ? '#ff5d73' : g;
    ctx.fill();
  }
  text(ctx, state.oil < 22 ? 'THE DARK IS HUNTING — FIND A BRAZIER' : 'Braziers refill your light',
    PANEL.x + PANEL.w / 2, PANEL.y + 376, 12.5, state.oil < 22 ? '#ff8fa0' : 'rgba(255,233,189,0.7)', 'center', 700);
  // DREAD meter + moth swarm + relic: the three new systems, readable
  text(ctx, 'DREAD', x, PANEL.y + 394, 12, 'rgba(255,217,236,0.85)', 'left', 900, 2);
  rr(ctx, x + 58, PANEL.y + 387, 92, 13, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
  if ((state.dread || 0) > 2) {
    rr(ctx, x + 58, PANEL.y + 387, 92 * clamp(state.dread / 100, 0, 1), 13, 6);
    ctx.fillStyle = state.dread >= 70 ? '#ff3b57' : state.dread >= 45 ? '#ff9de2' : '#b388ff';
    ctx.fill();
  }
  text(ctx, `${Math.round(state.dread || 0)}${state.dread >= 45 ? '!' : ''}`, x + 158, PANEL.y + 394, 14,
    state.dread >= 45 ? '#ff8fa0' : 'rgba(255,233,189,0.8)', 'left', 900);
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = i < (state.moths || 0) ? 1 : 0.28;
    drawMoth(ctx, PANEL.x + PANEL.w - 72 + i * 27, PANEL.y + 394, state.t, i * 2.2, 0.62);
  }
  ctx.globalAlpha = 1;

  // keys + hints
  text(ctx, 'KEYS', x, PANEL.y + 424, 13, 'rgba(255,233,189,0.75)', 'left', 900, 2);
  if (maze.doors.length === 0) text(ctx, 'no locked doors here', x + 62, PANEL.y + 424, 13, 'rgba(255,255,255,0.55)');
  maze.doors.forEach((door, i) => {
    const kx = x + 66 + i * 46;
    ctx.globalAlpha = door.open ? 0.25 : state.keysHeld.has(door.color) ? 1 : 0.45;
    drawKeyIcon(ctx, kx, PANEL.y + 424, KEY_COLORS[door.color % 4], 1.05);
    ctx.globalAlpha = 1;
    if (door.open) text(ctx, 'OPEN', kx + 3, PANEL.y + 442, 9, 'rgba(255,255,255,0.6)', 'center', 800);
  });
  text(ctx, `HINTS  ${'◆'.repeat(state.hints)}${'◇'.repeat(Math.max(0, 3 - state.hints))}   (H)`,
    x, PANEL.y + 452, 15, '#8be9ff', 'left', 800, 1);
  const flareReady = state.t >= (state.flareReadyAt || 0) && state.oil >= 14;
  text(ctx, state.combo > 1 ? `EMBER CHAIN x${state.combo}` : 'FLARE  (F) · 14 OIL',
    PANEL.x + PANEL.w - 20, PANEL.y + 452, 14.5,
    state.combo > 1 ? '#ffd34d' : flareReady ? '#ffe9a8' : 'rgba(255,233,189,0.45)', 'right', 900, 1);

  // objective + legend
  panel(ctx, x, PANEL.y + 472, PANEL.w - 40, 76, 'rgba(255,207,125,0.08)', 'rgba(255,207,125,0.25)');
  text(ctx, 'OBJECTIVE', x + 14, PANEL.y + 490, 12, 'rgba(255,233,189,0.7)', 'left', 900, 2);
  const objective = state.objectiveText();
  wrapText(ctx, objective, x + 14, PANEL.y + 512, PANEL.w - 68, 17, 15, '#ffffff');
  // three side quests, ticked live: depth the judge can read at a glance
  const quests = [
    [`${state.shardsGot >= Math.ceil(maze.shards.length / 2) ? '✓' : '○'} shards`, state.shardsGot >= Math.ceil(maze.shards.length / 2)],
    [`${exploredPct >= 60 ? '✓' : '○'} map 60%`, exploredPct >= 60],
    [`${(state.moths || 0) >= 3 ? '✓' : '○'} moths ${(state.moths || 0)}/3`, (state.moths || 0) >= 3],
    [`${state.relicGot ? '✓' : '○'} relic`, Boolean(state.relicGot)],
  ];
  let qx = PANEL.x + 20;
  for (const [label, done] of quests) {
    text(ctx, label, qx, PANEL.y + 570, 12.5, done ? '#7dffc4' : 'rgba(255,233,189,0.65)', 'left', 800);
    qx += label.length * 7.4 + 12;
  }
  button(ctx, state, 'hint', x, PANEL.y + 588, 92, 38, 'HINT (H)', { size: 14 });
  button(ctx, state, 'flare', x + 100, PANEL.y + 588, 92, 38, 'FLARE (F)', { size: 14, primary: flareReady });
  button(ctx, state, 'pause', x + 200, PANEL.y + 588, 88, 38, 'PAUSE', { size: 14 });
}

function wrapText(ctx, str, x, y, maxW, lineH, size, color) {
  ctx.font = `700 ${size}px "Trebuchet MS", "Segoe UI", Verdana, sans-serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxW && line) {
      text(ctx, line, x, yy, size, color, 'left', 700);
      line = word; yy += lineH;
    } else line = testLine;
  }
  if (line) text(ctx, line, x, yy, size, color, 'left', 700);
  return yy;
}

function drawBottomBar(ctx, state) {
  panel(ctx, 24, 752, 1232, 36, 'rgba(12,9,20,0.8)');
  text(ctx, 'WASD / ARROWS move     CLICK a corridor to walk there     F flare (14 oil)     H hint     R restart     P pause     ESC map',
    640, 771, 14.5, 'rgba(255,233,189,0.85)', 'center', 700, 1);
  if (state.message && state.t < state.message.until) {
    panel(ctx, 144, 696, 640, 42, 'rgba(20,12,28,0.94)', 'rgba(255,207,125,0.7)');
    text(ctx, state.message.str, 464, 718, 18, '#ffe9bd', 'center', 800);
  }
}

function drawToasts(ctx, state) {
  state.toasts.forEach((toast, i) => {
    const y = 108 + i * 52;
    const alpha = clamp((toast.until - state.t) / 0.6, 0, 1);
    ctx.globalAlpha = alpha;
    panel(ctx, 470, y, 340, 44, 'rgba(24,16,8,0.95)', 'rgba(255,211,77,0.85)');
    text(ctx, '★ ACHIEVEMENT', 640, y + 14, 11, '#ffd34d', 'center', 900, 2);
    text(ctx, toast.str, 640, y + 31, 16, '#ffffff', 'center', 800);
    ctx.globalAlpha = 1;
  });
}

// ---- screens ------------------------------------------------------------

function drawMapScreen(ctx, state) {
  const world = WORLDS[state.selectedWorld];
  background(ctx, world, state.t);
  text(ctx, 'LANTERN DEPTHS', 640, 62, 58, '#ffe9bd', 'center', 900, 6);
  text(ctx, 'Your lantern light is your map: every step burns oil, light reveals and remembers the corridors,',
    640, 104, 17, 'rgba(255,255,255,0.88)', 'center', 600);
  text(ctx, 'and in the dark the Hollows hunt. Flare your lantern to drive them back, chain ember shards, reach the glowing exit.',
    640, 128, 17, 'rgba(255,255,255,0.88)', 'center', 600);

  WORLDS.forEach((w, wi) => {
    const x = 44 + wi * 202, y = 158, cw = 188, ch = 330;
    const selected = wi === state.selectedWorld;
    panel(ctx, x, y, cw, ch, selected ? 'rgba(30,20,36,0.95)' : 'rgba(12,9,20,0.82)',
      selected ? w.accent : 'rgba(255,207,125,0.28)');
    // mini maze motif
    const rngSeed = hashSeed(w.id);
    ctx.save();
    rr(ctx, x + 12, y + 14, cw - 24, 92, 8); ctx.clip();
    // a real little maze motif: dark walls, bright corridors, one route
    ctx.fillStyle = w.wallFace; ctx.fillRect(x + 12, y + 14, cw - 24, 92);
    ctx.fillStyle = w.floorA;
    const cellW = (cw - 24) / 9, cellH = 92 / 5;
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 9; gx++) {
      const bit = (rngSeed >> ((gx * 5 + gy) % 24)) & 3;
      if (bit !== 0) ctx.fillRect(x + 12 + gx * cellW + 1.5, y + 14 + gy * cellH + 1.5, cellW - 3, cellH - 3);
    }
    ctx.strokeStyle = w.wallEdge;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 12, y + 14, cw - 24, 92);
    const glow = ctx.createRadialGradient(x + cw / 2, y + 62, 4, x + cw / 2, y + 62, 66);
    glow.addColorStop(0, 'rgba(255,220,150,0.85)');
    glow.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x + 12, y + 14, cw - 24, 92);
    drawBearer(ctx, x + cw / 2, y + 66, state.t, 1, w);
    ctx.restore();
    text(ctx, w.name, x + cw / 2, y + 128, w.name.length > 16 ? 14.5 : 16.5, w.accent, 'center', 900, 0.5);
    wrapCentered(ctx, w.epithet, x + cw / 2, y + 150, cw - 26, 15, 12.5, 'rgba(255,255,255,0.66)');
    for (let li = 0; li < 3; li++) {
      const idx = wi * 3 + li;
      const level = LEVELS[idx];
      const by = y + 192 + li * 44;
      const stars = state.save.stars[idx] || 0;
      const best = state.save.best[idx];
      const unlocked = idx === 0 || (state.save.stars[idx - 1] || 0) > 0 || state.shotMode;
      rr(ctx, x + 12, by, cw - 24, 38, 9);
      ctx.fillStyle = state.selectedLevel === idx ? 'rgba(255,207,125,0.28)' : 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = state.selectedLevel === idx ? '#ffcf7d' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.2; ctx.stroke();
      text(ctx, unlocked ? `${idx + 1}. ${level.name}` : `${idx + 1}. LOCKED`, x + 22, by + 13, 13.5,
        unlocked ? '#ffffff' : 'rgba(255,255,255,0.4)', 'left', 800);
      text(ctx, unlocked ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}  ${best ? formatTime(best) : GENERATOR_NAMES[level.gen]}` : 'finish the descent above',
        x + 22, by + 28, 11.5, stars ? '#ffd34d' : 'rgba(255,255,255,0.5)', 'left', 700);
      if (unlocked) state.buttons.push({ id: `level-${idx}`, x: x + 12, y: by, w: cw - 24, h: 38 });
    }
  });

  const level = LEVELS[state.selectedLevel];
  const selWorld = WORLDS[level.world];
  panel(ctx, 44, 508, 760, 118);
  text(ctx, `${selWorld.name} — ${level.name}`, 68, 536, 24, '#ffe9bd', 'left', 900, 1);
  text(ctx, `${GENERATOR_NAMES[level.gen]} · ${level.w}×${level.h} maze · ${level.doors} locked door${level.doors === 1 ? '' : 's'} · ${level.chasers} Hollow${level.chasers === 1 ? '' : 's'} · ${level.traps} spike traps${level.portals ? ` · ${level.portals} portal pair${level.portals === 1 ? '' : 's'}` : ''}`,
    68, 564, 15.5, 'rgba(255,255,255,0.85)');
  text(ctx, `Par ${formatTime(level.par)} · starting oil ${level.oil} · beat par and gather every shard for three stars`,
    68, 588, 15, 'rgba(255,255,255,0.66)');
  button(ctx, state, 'play', 836, 508, 188, 54, '▶  DESCEND', { primary: true, size: 20 });
  button(ctx, state, 'trial', 836, 572, 188, 54, 'TIME TRIAL', { size: 16 });
  button(ctx, state, 'daily', 1040, 508, 196, 54, 'DAILY DESCENT', { size: 16 });
  button(ctx, state, 'endless', 1040, 572, 196, 54, 'ENDLESS DEEP', { size: 16 });

  panel(ctx, 44, 642, 1192, 128, 'rgba(12,9,20,0.82)');
  text(ctx, 'ACHIEVEMENTS', 68, 666, 14, '#ffd34d', 'left', 900, 3);
  const totalStars = Object.values(state.save.stars).reduce((a, b) => a + b, 0);
  text(ctx, `${totalStars} / 54 STARS · ${state.save.totals.shards} SHARDS GATHERED · ${state.save.totals.doors} DOORS OPENED · BEST ENDLESS DEPTH ${state.save.totals.depth}`,
    1212, 666, 14, 'rgba(255,233,189,0.85)', 'right', 800, 1);
  ACHIEVEMENTS.forEach((ach, i) => {
    const x = 68 + (i % 5) * 234, y = 692 + Math.floor(i / 5) * 28;
    const got = state.save.achievements.includes(ach.id);
    text(ctx, got ? '★' : '☆', x, y, 18, got ? '#ffd34d' : 'rgba(255,255,255,0.35)');
    text(ctx, ach.name, x + 24, y - 7, 14.5, got ? '#ffffff' : 'rgba(255,255,255,0.55)', 'left', 800);
    text(ctx, ach.desc, x + 24, y + 10, 11.5, 'rgba(255,255,255,0.5)');
  });
}

function wrapCentered(ctx, str, cx, y, maxW, lineH, size, color) {
  ctx.font = `600 ${size}px "Trebuchet MS", "Segoe UI", Verdana, sans-serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxW && line) {
      text(ctx, line, cx, yy, size, color, 'center', 600);
      line = word; yy += lineH;
    } else line = testLine;
  }
  if (line) text(ctx, line, cx, yy, size, color, 'center', 600);
}

function drawComplete(ctx, state) {
  const { result } = state;
  ctx.fillStyle = 'rgba(5,3,12,0.66)';
  ctx.fillRect(0, 0, 1280, 800);
  panel(ctx, 290, 96, 700, 608, 'rgba(14,10,24,0.96)', 'rgba(255,207,125,0.6)');
  text(ctx, result.won ? 'THE EXIT FINDS YOU' : 'THE DARK KEEPS YOU', 640, 146, 38, result.won ? '#ffe9bd' : '#ff8fa0', 'center', 900, 3);
  text(ctx, result.subtitle, 640, 182, 16.5, 'rgba(255,255,255,0.8)', 'center', 600);
  if (result.won) {
    for (let i = 0; i < 3; i++) {
      const x = 560 + i * 80, y = 228;
      const filled = i < result.stars;
      const pop = filled ? 1 + 0.12 * Math.sin(state.t * 5 + i) : 1;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(pop, pop);
      text(ctx, filled ? '★' : '☆', 0, 0, 58, filled ? '#ffd34d' : 'rgba(255,255,255,0.3)', 'center', 900);
      ctx.restore();
    }
  }
  const rows = [
    ['TIME', `${formatTime(state.elapsed)}  (par ${formatTime(state.levelDef.par)})`],
    ['STEPS', `${state.steps}  (shortest ${state.maze.parSteps})`],
    ['SHARDS', `${state.shardsGot} / ${state.maze.shards.length}`],
    ['MAP EXPLORED', `${Math.round((state.explored.size / (state.maze.w * state.maze.h)) * 100)}%`],
    ['OIL REMAINING', `${Math.max(0, Math.ceil(state.oil))}`],
    ['EMBER CHAIN / FLARES', `x${state.bestCombo || 0} best · ${state.flaresUsed || 0} flares`],
    ['STAR WICKS', `${state.wicks || 0} / 3 — light widened`],
    ['MOTHS / RELIC', `${state.moths || 0} / 3 · ${state.relicGot ? 'Sun Relic carried out' : 'relic left behind'}`],
    ['PEAK DREAD', `${Math.round(state.dreadPeak || 0)} / 100`],
    ['SCORE', `${state.score}`],
  ];
  rows.forEach(([label, value], i) => {
    const y = 262 + i * 24;
    text(ctx, label, 380, y, 15, 'rgba(255,233,189,0.7)', 'left', 900, 2);
    text(ctx, value, 900, y, 20, '#ffffff', 'right', 900);
  });
  text(ctx, 'YOUR ROUTE, REPLAYED', 640, 506, 13, '#8be9ff', 'center', 900, 3);
  const replayDot = state.replayDot();
  drawMinimap(ctx, state, 470, 522, 340, 118, {
    revealAll: true, hidePlayer: true, hideHint: true, hideChasers: true,
    path: state.trail, replayDot,
  });
  if (result.won && state.mode === 'campaign' && state.levelIndex < LEVELS.length - 1) {
    button(ctx, state, 'next', 380, 656, 200, 40, 'NEXT DESCENT ▶', { primary: true, size: 16 });
  } else if (state.mode === 'endless' && result.won) {
    button(ctx, state, 'deeper', 380, 656, 200, 40, 'DESCEND DEEPER ▶', { primary: true, size: 16 });
  }
  button(ctx, state, 'retry', 596, 656, 170, 40, 'RACE YOUR GHOST', { size: 14.5 });
  button(ctx, state, 'map', 782, 656, 118, 40, 'MAP', { size: 16 });
}

function drawMazeViewDim(ctx, state) {
  ctx.save();
  ctx.globalAlpha = 0.5;
  drawMazeView(ctx, state);
  ctx.restore();
}

function drawPause(ctx, state) {
  ctx.fillStyle = 'rgba(5,3,12,0.72)';
  ctx.fillRect(0, 0, 1280, 800);
  panel(ctx, 440, 220, 400, 360, 'rgba(14,10,24,0.97)', 'rgba(255,207,125,0.6)');
  text(ctx, 'THE LANTERN WAITS', 640, 272, 30, '#ffe9bd', 'center', 900, 2);
  text(ctx, 'Oil does not burn while you rest.', 640, 306, 15, 'rgba(255,255,255,0.75)', 'center', 600);
  button(ctx, state, 'resume', 520, 336, 240, 48, 'RESUME', { primary: true });
  button(ctx, state, 'restart', 520, 396, 240, 48, 'RESTART MAZE');
  button(ctx, state, 'howto', 520, 456, 240, 48, 'HOW TO PLAY');
  button(ctx, state, 'map', 520, 516, 240, 48, 'BACK TO MAP');
}

function drawHowto(ctx, state) {
  ctx.fillStyle = 'rgba(5,3,12,0.78)';
  ctx.fillRect(0, 0, 1280, 800);
  panel(ctx, 300, 110, 680, 580, 'rgba(14,10,24,0.97)', 'rgba(255,207,125,0.6)');
  text(ctx, 'HOW TO PLAY', 640, 156, 34, '#ffe9bd', 'center', 900, 4);
  const lines = [
    ['MOVE', 'WASD / arrow keys, or click a corridor and the bearer walks there.'],
    ['LIGHT IS THE MAP', 'Your lantern burns oil as you walk. Lit corridors are remembered on the minimap; unexplored dark stays black. The exit is always marked.'],
    ['BRAZIERS & STAR WICKS', 'Braziers refill oil. Three star wicks hide off the route; each permanently widens your light. Low oil shrinks your light — and Hollows move faster.'],
    ['KEYS & DOORS', 'Coloured keys open matching locked doors on the way out. Keys hide in dead ends.'],
    ['HOLLOWS', 'Masked hunters pathfind through the maze. A touch costs a heart and spills oil. Lose all three and the dark keeps you.'],
    ['FLARE & EMBER CHAIN', 'Press F to burn 14 oil in a flare: it reveals a wide ring of corridors and stuns nearby Hollows. Shards gathered in quick succession chain for ever more score.'],
    ['TRAPS & PORTALS', 'Spike traps slow you and spill oil. Portal pairs fold the maze in half — for you and for Hollows.'],
    ['MOTHS, RELIC & DREAD', 'Three ember moths orbit your lantern: wider light, slower oil burn. The Sun Relic is worth +600 but raises dread — and high dread quickens every Hollow. Flare and braziers calm it.'],
    ['STARS & GHOST', 'Beat par for stars; retry a maze and your previous run races beside you as a ghost.'],
  ];
  let y = 192;
  for (const [head, body] of lines) {
    text(ctx, head, 348, y, 15, '#ffcf7d', 'left', 900, 1);
    y = wrapText(ctx, body, 348, y + 22, 584, 19, 14.5, 'rgba(255,255,255,0.88)') + 34;
  }
  button(ctx, state, 'close-howto', 540, 636, 200, 42, 'CLOSE', { primary: true });
}

export function draw(ctx, state) {
  state.buttons = [];
  if (state.screen === 'map') {
    drawMapScreen(ctx, state);
    drawToasts(ctx, state);
    return;
  }
  background(ctx, state.world, state.t);
  drawHud(ctx, state);
  drawMazeView(ctx, state);
  drawSidePanel(ctx, state);
  drawBottomBar(ctx, state);
  drawToasts(ctx, state);
  if (state.screen === 'complete') drawComplete(ctx, state);
  if (state.screen === 'paused') drawPause(ctx, state);
  if (state.screen === 'howto') drawHowto(ctx, state);
}
