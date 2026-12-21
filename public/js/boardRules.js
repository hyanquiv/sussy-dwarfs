/**
 * Client-side mirror of board placement validation rules for instant green highlights
 * and ghost preview feedback. Server always validates authoritatively.
 */

const DIRS = [
  { dir: 'N', opp: 'S', dx: 0, dy: -1 },
  { dir: 'E', opp: 'W', dx: 1, dy: 0 },
  { dir: 'S', opp: 'N', dx: 0, dy: 1 },
  { dir: 'W', opp: 'E', dx: -1, dy: 0 },
];

export function coordKey(x, y) {
  return `${x},${y}`;
}

export function getRotatedOpenings(openings, rotation = 0) {
  if (!openings) return { N: false, E: false, S: false, W: false };
  if (rotation === 180) {
    return {
      N: Boolean(openings.S),
      E: Boolean(openings.W),
      S: Boolean(openings.N),
      W: Boolean(openings.E),
    };
  }
  return {
    N: Boolean(openings.N),
    E: Boolean(openings.E),
    S: Boolean(openings.S),
    W: Boolean(openings.W),
  };
}

function isFaceUp(tile) {
  return Boolean(tile && (!tile.isGoal || tile.revealed));
}

export function computeBoardReachabilityClient(board) {
  const reachableConnected = new Set();
  const reachableAll = new Set();
  const startKey = coordKey(0, 0);
  if (!board || !board[startKey]) {
    return { reachableConnected, reachableAll };
  }

  const queue = [{ x: 0, y: 0, key: startKey }];
  reachableConnected.add(startKey);
  reachableAll.add(startKey);

  while (queue.length > 0) {
    const { x, y, key } = queue.shift();
    const tile = board[key];
    const openings = getRotatedOpenings(tile.openings, tile.rotation || 0);

    for (const { dir, opp, dx, dy } of DIRS) {
      if (!openings[dir]) continue;
      const nx = x + dx;
      const ny = y + dy;
      const nKey = coordKey(nx, ny);
      const neighbor = board[nKey];
      if (!isFaceUp(neighbor)) continue;

      const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
      if (!nOpenings[opp]) continue;

      reachableAll.add(nKey);
      if (neighbor.connected && !reachableConnected.has(nKey)) {
        reachableConnected.add(nKey);
        queue.push({ x: nx, y: ny, key: nKey });
      }
    }
  }
  return { reachableConnected, reachableAll };
}

export function computeReachableConnected(board) {
  return computeBoardReachabilityClient(board).reachableConnected;
}

/**
 * Client-side BFS shortest path from Start (0, 0) to a face-up target tile (targetX, targetY).
 * Mirrors server-side findShortestPath so the victory rail animation always works accurately.
 */
export function findShortestPathClient(board, targetX, targetY) {
  if (!board) return [];
  const startKey = coordKey(0, 0);
  const targetKey = coordKey(targetX, targetY);
  const startTile = board[startKey];
  const targetTile = board[targetKey];
  if (!startTile || !targetTile || !isFaceUp(targetTile)) return [];
  if (startKey === targetKey) return [{ x: 0, y: 0 }];

  const visited = new Set([startKey]);
  const parent = new Map();
  const queue = [{ x: 0, y: 0, key: startKey }];

  while (queue.length > 0) {
    const { x, y, key } = queue.shift();
    const tile = board[key];
    if (!tile || !tile.connected) continue;
    const openings = getRotatedOpenings(tile.openings, tile.rotation || 0);

    for (const { dir, opp, dx, dy } of DIRS) {
      if (!openings[dir]) continue;
      const nx = x + dx;
      const ny = y + dy;
      const nKey = coordKey(nx, ny);
      if (visited.has(nKey)) continue;

      const neighbor = board[nKey];
      if (!isFaceUp(neighbor)) continue;

      const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
      if (!nOpenings[opp]) continue;

      visited.add(nKey);
      parent.set(nKey, key);

      if (nKey === targetKey) {
        const path = [];
        let cur = targetKey;
        while (cur) {
          const [px, py] = cur.split(',').map(Number);
          path.push({ x: px, y: py });
          cur = parent.get(cur) || null;
        }
        path.reverse();
        return path;
      }

      if (neighbor.connected) {
        queue.push({ x: nx, y: ny, key: nKey });
      }
    }
  }

  return [];
}

export function findShortestPathToGoldClient(board) {
  if (!board) return [];
  const goldTile = Object.values(board).find(
    (tile) => tile && tile.isGoal && tile.revealed && tile.goalType === 'gold' && !tile.unreached
  );
  if (!goldTile) return [];
  return findShortestPathClient(board, goldTile.x, goldTile.y);
}

export function canPlacePathCardClient(board, card, x, y, rotation = 0, preReachable = null) {
  if (!card || card.kind !== 'path') return false;
  if (rotation !== 0 && rotation !== 180) return false;
  if (board[coordKey(x, y)]) return false;

  const reachable = preReachable || computeReachableConnected(board);
  const openings = getRotatedOpenings(card.openings, rotation);
  let touchesReachable = false;

  for (const { dir, opp, dx, dy } of DIRS) {
    const nKey = coordKey(x + dx, y + dy);
    const neighbor = board[nKey];
    if (!isFaceUp(neighbor)) continue;

    const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
    if (openings[dir] !== nOpenings[opp]) return false;
    if (openings[dir] && reachable.has(nKey)) touchesReachable = true;
  }

  return touchesReachable;
}

export function getValidPlacementsClient(board, card, rotation = 0) {
  if (!board || !card || card.kind !== 'path') return [];
  const reachable = computeReachableConnected(board);
  const candidates = new Set();

  for (const k of reachable) {
    const [x, y] = k.split(',').map(Number);
    const tile = board[k];
    const openings = getRotatedOpenings(tile.openings, tile.rotation || 0);
    for (const { dir, dx, dy } of DIRS) {
      if (!openings[dir]) continue;
      const nk = coordKey(x + dx, y + dy);
      if (!board[nk]) candidates.add(nk);
    }
  }

  const valid = [];
  for (const ck of candidates) {
    const [x, y] = ck.split(',').map(Number);
    if (canPlacePathCardClient(board, card, x, y, rotation, reachable)) {
      valid.push({ x, y });
    }
  }
  return valid;
}

export function getValidActionTargets(state, card) {
  if (!state || !card || card.kind !== 'action') {
    return { playerIds: [], boardCoords: [], goalIndices: [] };
  }

  if (card.actionType === 'sabotage') {
    const playerIds = state.players
      .filter((p) => !p.brokenTools.includes(card.tool) && p.brokenTools.length < 3)
      .map((p) => p.id);
    return { playerIds, boardCoords: [], goalIndices: [] };
  }

  if (card.actionType === 'repair') {
    const playerIds = state.players
      .filter((p) => card.tools.some((t) => p.brokenTools.includes(t)))
      .map((p) => p.id);
    return { playerIds, boardCoords: [], goalIndices: [] };
  }

  if (card.actionType === 'rockfall') {
    const boardCoords = Object.values(state.board || {})
      .filter((tile) => !tile.isStart && !tile.isGoal)
      .map((tile) => ({ x: tile.x, y: tile.y }));
    return { playerIds: [], boardCoords, goalIndices: [] };
  }

  if (card.actionType === 'map') {
    const goalIndices = Object.values(state.board || {})
      .filter((tile) => tile.isGoal && !tile.revealed)
      .map((tile) => tile.goalIndex);
    return { playerIds: [], boardCoords: [], goalIndices };
  }

  return { playerIds: [], boardCoords: [], goalIndices: [] };
}
