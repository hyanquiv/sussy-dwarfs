import crypto from 'crypto';

export const TOOLS = ['pickaxe', 'lantern', 'cart'];

export const TOOL_LABELS = {
  pickaxe: 'Pico',
  lantern: 'Linterna',
  cart: 'Vagoneta',
};

export const ROLES = {
  MINER: 'miner',
  SABOTEADOR: 'saboteador',
  SELFISH: 'selfish',
};

export const ROLE_LABELS = {
  miner: 'Minero',
  saboteador: 'Saboteador',
  selfish: 'Enano Egoísta',
};

export const GOAL_LABELS = {
  0: 'meta superior',
  1: 'meta central',
  2: 'meta inferior',
};

export const GOAL_COORDS = [
  { x: 8, y: -2, goalIndex: 0 },
  { x: 8, y: 0, goalIndex: 1 },
  { x: 8, y: 2, goalIndex: 2 },
];

export const AVATAR_COLORS = [
  '#f59e0b',
  '#38bdf8',
  '#10b981',
  '#f43f5e',
  '#a855f7',
  '#fb923c',
  '#14b8a6',
  '#eab308',
  '#ec4899',
  '#6366f1',
];

/**
 * Cryptographically strong Fisher-Yates shuffle (returns a new array).
 */
export function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeOpenings(dirs) {
  return {
    N: dirs.includes('N'),
    E: dirs.includes('E'),
    S: dirs.includes('S'),
    W: dirs.includes('W'),
  };
}

export function createStartCard() {
  return {
    id: 'start_0',
    kind: 'path',
    isStart: true,
    isGoal: false,
    revealed: true,
    variant: 'start',
    openings: makeOpenings(['N', 'E', 'S', 'W']),
    connected: true,
    rotation: 0,
  };
}

export function createGoalCards() {
  const rawGoals = [
    {
      id: 'goal_gold',
      kind: 'path',
      isStart: false,
      isGoal: true,
      goalType: 'gold',
      variant: 'goal_gold',
      openings: makeOpenings(['N', 'E', 'S', 'W']),
      connected: true,
      revealed: false,
      rotation: 0,
    },
    {
      id: 'goal_stone_1',
      kind: 'path',
      isStart: false,
      isGoal: true,
      goalType: 'stone',
      variant: 'goal_stone_nw',
      // At 0° opens N & W; at 180° opens S & E -> covers all 4 directions!
      openings: makeOpenings(['N', 'W']),
      connected: true,
      revealed: false,
      rotation: 0,
    },
    {
      id: 'goal_stone_2',
      kind: 'path',
      isStart: false,
      isGoal: true,
      goalType: 'stone',
      variant: 'goal_stone_ne',
      // At 0° opens N & E; at 180° opens S & W -> covers all 4 directions!
      openings: makeOpenings(['N', 'E']),
      connected: true,
      revealed: false,
      rotation: 0,
    },
  ];
  return shuffle(rawGoals);
}

/**
 * Sussy Dwarfs playable deck:
 * - 40 Path cards (31 open paths + 9 unique dead-ends)
 * - 27 Action cards (9 sabotage, 6 single repair, 3 double repair, 3 rockfall, 6 map)
 * Total: 67 playable cards (+ 1 start + 3 goals = 44 path cards total)
 */
export function createPlayableDeck() {
  const cards = [];
  let seq = 1;
  const nextId = (prefix) => `${prefix}_${seq++}`;

  // 31 Open path cards (connected: true)
  const openPathSpecs = [
    { variant: 'cross', dirs: ['N', 'E', 'S', 'W'], count: 5 },
    { variant: 't_h', dirs: ['N', 'E', 'W'], count: 5 },
    { variant: 't_v', dirs: ['N', 'S', 'E'], count: 5 },
    { variant: 'straight_h', dirs: ['E', 'W'], count: 3 },
    { variant: 'straight_v', dirs: ['N', 'S'], count: 4 },
    { variant: 'curve_se', dirs: ['S', 'E'], count: 4 },
    { variant: 'curve_sw', dirs: ['S', 'W'], count: 5 },
  ];

  for (const spec of openPathSpecs) {
    for (let i = 0; i < spec.count; i++) {
      cards.push({
        id: nextId('path'),
        kind: 'path',
        variant: spec.variant,
        openings: makeOpenings(spec.dirs),
        connected: true,
      });
    }
  }

  // 9 Dead-end path cards (connected: false) - 1 of each unique configuration
  const deadEndSpecs = [
    { variant: 'dead_n', dirs: ['N'] },
    { variant: 'dead_e', dirs: ['E'] },
    { variant: 'dead_ns', dirs: ['N', 'S'] },
    { variant: 'dead_ew', dirs: ['E', 'W'] },
    { variant: 'dead_se', dirs: ['S', 'E'] },
    { variant: 'dead_sw', dirs: ['S', 'W'] },
    { variant: 'dead_new', dirs: ['N', 'E', 'W'] },
    { variant: 'dead_nse', dirs: ['N', 'S', 'E'] },
    { variant: 'dead_nesw', dirs: ['N', 'E', 'S', 'W'] },
  ];

  for (const spec of deadEndSpecs) {
    cards.push({
      id: nextId('dead'),
      kind: 'path',
      variant: spec.variant,
      openings: makeOpenings(spec.dirs),
      connected: false,
    });
  }

  // 9 Sabotage cards (3 of each tool)
  for (const tool of TOOLS) {
    for (let i = 0; i < 3; i++) {
      cards.push({
        id: nextId('sab'),
        kind: 'action',
        actionType: 'sabotage',
        tool,
      });
    }
  }

  // 6 Single Repair cards (2 of each tool)
  for (const tool of TOOLS) {
    for (let i = 0; i < 2; i++) {
      cards.push({
        id: nextId('rep'),
        kind: 'action',
        actionType: 'repair',
        tools: [tool],
      });
    }
  }

  // 3 Double Repair cards (all 3 tool pairs)
  const repairPairs = [
    ['pickaxe', 'lantern'],
    ['pickaxe', 'cart'],
    ['lantern', 'cart'],
  ];
  for (const pair of repairPairs) {
    cards.push({
      id: nextId('rep2'),
      kind: 'action',
      actionType: 'repair',
      tools: pair,
    });
  }

  // 3 Rockfall cards
  for (let i = 0; i < 3; i++) {
    cards.push({
      id: nextId('rock'),
      kind: 'action',
      actionType: 'rockfall',
    });
  }

  // 6 Map cards
  for (let i = 0; i < 6; i++) {
    cards.push({
      id: nextId('map'),
      kind: 'action',
      actionType: 'map',
    });
  }

  return shuffle(cards);
}

/**
 * Exact 28 Gold Nugget cards:
 * - 16x value 1
 * - 8x value 2
 * - 4x value 3
 */
export function createGoldDeck() {
  const cards = [];
  let seq = 1;
  for (let i = 0; i < 16; i++) cards.push({ id: `gold_${seq++}`, value: 1 });
  for (let i = 0; i < 8; i++) cards.push({ id: `gold_${seq++}`, value: 2 });
  for (let i = 0; i < 4; i++) cards.push({ id: `gold_${seq++}`, value: 3 });
  return shuffle(cards);
}

/**
 * Role distribution by player count (always leaves 1 dwarf card unused face-down).
 * Optional selfishDwarf replaces 1 miner in the pool.
 */
export const ROLE_DISTRIBUTION = {
  3: { saboteadores: 1, miners: 3 },
  4: { saboteadores: 1, miners: 4 },
  5: { saboteadores: 2, miners: 4 },
  6: { saboteadores: 2, miners: 5 },
  7: { saboteadores: 3, miners: 5 },
  8: { saboteadores: 3, miners: 6 },
  9: { saboteadores: 3, miners: 7 },
  10: { saboteadores: 4, miners: 7 },
};

export function createRoleDeck(playerCount, options = {}) {
  const dist = ROLE_DISTRIBUTION[playerCount];
  if (!dist) {
    throw new Error(`Número de jugadores inválido: ${playerCount} (debe ser entre 3 y 10).`);
  }
  const roles = [];
  for (let i = 0; i < dist.saboteadores; i++) roles.push(ROLES.SABOTEADOR);

  const minerCount = options.selfishDwarf ? dist.miners - 1 : dist.miners;
  for (let i = 0; i < minerCount; i++) roles.push(ROLES.MINER);
  if (options.selfishDwarf) roles.push(ROLES.SELFISH);

  return shuffle(roles);
}

export function getInitialHandSize(playerCount) {
  if (playerCount <= 5) return 6;
  if (playerCount <= 7) return 5;
  return 4;
}

export function getSaboteadorPayout(saboteadorCount) {
  if (saboteadorCount <= 0) return 0;
  if (saboteadorCount === 1) return 4;
  if (saboteadorCount <= 3) return 3;
  return 2;
}
