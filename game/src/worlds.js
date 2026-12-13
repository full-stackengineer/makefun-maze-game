// Six named worlds, three descents each. Difficulty grows for a reason:
// bigger mazes, more locked doors, faster Hollows, thinner oil, new tools.
export const WORLDS = [
  {
    id: 'ember', name: 'EMBER HALLS', epithet: 'Where the first lantern was lit',
    floorA: '#e8c491', floorB: '#dbb57e', wallTop: '#4a2a16', wallFace: '#211106',
    wallEdge: '#c98a4e', glow: '#ffb347', accent: '#ffcf7d', decor: 'torch',
    sky: ['#1a0f0a', '#2b1710'],
  },
  {
    id: 'verdigris', name: 'VERDIGRIS VAULTS', epithet: 'Copper doors, green dark',
    floorA: '#a9dcb9', floorB: '#92cba4', wallTop: '#173f31', wallFace: '#0a2018',
    wallEdge: '#8fd0ae', glow: '#7dffc4', accent: '#b6ffd9', decor: 'moss',
    sky: ['#081511', '#10241c'],
  },
  {
    id: 'frost', name: 'FROSTGLASS', epithet: 'The maze remembers every footstep',
    floorA: '#b5def5', floorB: '#9ccbe9', wallTop: '#2c4d66', wallFace: '#122636',
    wallEdge: '#d7f2ff', glow: '#aee6ff', accent: '#e3f7ff', decor: 'crystal',
    sky: ['#0a141d', '#142636'],
  },
  {
    id: 'chapel', name: 'SUNKEN CHAPEL', epithet: 'Bells under black water',
    floorA: '#c6bcf0', floorB: '#b0a2e0', wallTop: '#332b57', wallFace: '#171233',
    wallEdge: '#b3a8e8', glow: '#c9b8ff', accent: '#e6dcff', decor: 'candle',
    sky: ['#100e20', '#1d1936'],
  },
  {
    id: 'library', name: 'ASHEN LIBRARY', epithet: 'Every corridor is a burned page',
    floorA: '#ecd3a4', floorB: '#dec08e', wallTop: '#4f371d', wallFace: '#241608',
    wallEdge: '#e0bd8a', glow: '#ffd28a', accent: '#ffe9bd', decor: 'books',
    sky: ['#171008', '#291b0e'],
  },
  {
    id: 'deep', name: 'THE STARLESS DEEP', epithet: 'No light down here but yours',
    floorA: '#d3aee8', floorB: '#bf94d9', wallTop: '#3a2150', wallFace: '#1a0c2b',
    wallEdge: '#cf8fe8', glow: '#ff9de2', accent: '#ffd0f2', decor: 'rune',
    sky: ['#0d0714', '#1c0f2b'],
  },
];

// gen: backtracker | prim | kruskal | braid | rooms
export const LEVELS = [
  { world: 0, name: 'First Oil',        w: 11, h: 9,  gen: 'backtracker', doors: 0, chasers: 0, traps: 0, portals: 0, oil: 100, drain: 0.55, par: 55 },
  { world: 0, name: 'The Brass Key',    w: 13, h: 10, gen: 'prim',        doors: 1, chasers: 0, traps: 2, portals: 0, oil: 95,  drain: 0.6,  par: 75 },
  { world: 0, name: 'Hollow at the Door', w: 15, h: 11, gen: 'kruskal',   doors: 1, chasers: 1, traps: 3, portals: 0, oil: 90,  drain: 0.65, par: 95 },
  { world: 1, name: 'Green Water',      w: 15, h: 11, gen: 'braid',       doors: 1, chasers: 1, traps: 4, portals: 0, oil: 90,  drain: 0.7,  par: 100 },
  { world: 1, name: 'Two Locks',        w: 17, h: 12, gen: 'backtracker', doors: 2, chasers: 1, traps: 5, portals: 0, oil: 88,  drain: 0.72, par: 120 },
  { world: 1, name: 'The Drowned Stair', w: 19, h: 13, gen: 'rooms',      doors: 2, chasers: 2, traps: 6, portals: 1, oil: 85,  drain: 0.75, par: 140 },
  { world: 2, name: 'Thin Ice',         w: 17, h: 12, gen: 'prim',        doors: 2, chasers: 1, traps: 8, portals: 1, oil: 85,  drain: 0.78, par: 125 },
  { world: 2, name: 'Mirror Halls',     w: 19, h: 13, gen: 'braid',       doors: 2, chasers: 2, traps: 8, portals: 1, oil: 82,  drain: 0.8,  par: 145 },
  { world: 2, name: 'The Frozen Bell',  w: 21, h: 14, gen: 'kruskal',     doors: 3, chasers: 2, traps: 10, portals: 1, oil: 80, drain: 0.85, par: 170 },
  { world: 3, name: 'Black Water',      w: 19, h: 13, gen: 'rooms',       doors: 2, chasers: 2, traps: 8, portals: 2, oil: 82,  drain: 0.85, par: 150 },
  { world: 3, name: 'Vespers',          w: 21, h: 14, gen: 'backtracker', doors: 3, chasers: 2, traps: 10, portals: 2, oil: 80, drain: 0.9,  par: 175 },
  { world: 3, name: 'The Sunken Choir', w: 23, h: 15, gen: 'prim',        doors: 3, chasers: 3, traps: 12, portals: 2, oil: 78,  drain: 0.95, par: 200 },
  { world: 4, name: 'Marginalia',       w: 21, h: 14, gen: 'braid',       doors: 3, chasers: 2, traps: 10, portals: 2, oil: 80,  drain: 0.95, par: 180 },
  { world: 4, name: 'The Index',        w: 23, h: 15, gen: 'kruskal',     doors: 3, chasers: 3, traps: 12, portals: 2, oil: 78,  drain: 1.0,  par: 205 },
  { world: 4, name: 'Ashes, Ashes',     w: 25, h: 16, gen: 'rooms',       doors: 4, chasers: 3, traps: 14, portals: 2, oil: 75,  drain: 1.05, par: 235 },
  { world: 5, name: 'No Stars',         w: 23, h: 15, gen: 'backtracker', doors: 3, chasers: 3, traps: 12, portals: 2, oil: 75,  drain: 1.1,  par: 215 },
  { world: 5, name: 'The Hollow Court', w: 25, h: 16, gen: 'prim',        doors: 4, chasers: 4, traps: 14, portals: 3, oil: 72,  drain: 1.15, par: 250 },
  { world: 5, name: 'Last Lantern',     w: 27, h: 17, gen: 'braid',       doors: 4, chasers: 4, traps: 16, portals: 3, oil: 70,  drain: 1.2,  par: 290 },
];

export const KEY_COLORS = ['#ffd34d', '#7dffc4', '#ff9de2', '#aee6ff'];

export const ACHIEVEMENTS = [
  { id: 'first-exit', name: 'First Light', desc: 'Reach an exit' },
  { id: 'keykeeper', name: 'Keykeeper', desc: 'Open 5 locked doors' },
  { id: 'dark-walker', name: 'Dark Walker', desc: 'Finish with oil under 10' },
  { id: 'untouched', name: 'Untouched', desc: 'Finish without a Hollow touch' },
  { id: 'shard-hoard', name: 'Shard Hoard', desc: 'Collect 50 ember shards' },
  { id: 'cartographer', name: 'Cartographer', desc: 'Explore 90% of a maze' },
  { id: 'daily', name: 'Daily Descent', desc: 'Finish a daily challenge' },
  { id: 'deep', name: 'Into the Deep', desc: 'Reach Endless depth 5' },
  { id: 'swift', name: 'Swift Lantern', desc: 'Beat par by 30 seconds' },
  { id: 'starless', name: 'Starless', desc: 'Finish the Last Lantern' },
  { id: 'mothkeeper', name: 'Mothkeeper', desc: 'Gather all 3 ember moths' },
  { id: 'relic-bearer', name: 'Relic Bearer', desc: 'Carry the Sun Relic out' },
];

export const GENERATOR_NAMES = {
  backtracker: 'Winding descent',
  prim: 'Branching vaults',
  kruskal: 'Shattered grid',
  braid: 'Looped labyrinth',
  rooms: 'Halls and corridors',
};
