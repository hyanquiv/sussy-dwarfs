export const DIRS = [
  { dir: 'N', opp: 'S', dx: 0, dy: -1 },
  { dir: 'E', opp: 'W', dx: 1, dy: 0 },
  { dir: 'S', opp: 'N', dx: 0, dy: 1 },
  { dir: 'W', opp: 'E', dx: -1, dy: 0 },
];

export const OPPOSITE = { N: 'S', E: 'W', S: 'N', W: 'E' };

export function coordKey(x, y) {
  return `${x},${y}`;
}

export function parseCoordKey(k) {
  const [x, y] = k.split(',').map(Number);
  return { x, y };
}

export function getRotatedOpenings(openings, rotation = 0) {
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

export function isTileFaceUp(tile) {
  return Boolean(tile && (!tile.isGoal || tile.revealed));
}

/**
 * BFS from Start (0, 0) through continuous open tunnels.
 * Only tiles with connected === true propagate connectivity further.
 * Also reports any unrevealed Goal tiles touched by an active tunnel.
 */
export function computeBoardConnectivity(board) {
  const startKey = coordKey(0, 0);
  const startTile = board[startKey];
  const reachableConnected = new Set();
  const reachableAll = new Set();
  const reachedHiddenGoalsMap = new Map();

  if (!startTile) {
    return { reachableConnected, reachableAll, reachedHiddenGoals: [] };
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
      if (!neighbor) continue;

      if (neighbor.isGoal && !neighbor.revealed) {
        if (!reachedHiddenGoalsMap.has(nKey)) {
          reachedHiddenGoalsMap.set(nKey, { key: nKey, x: nx, y: ny, entryDirs: [] });
        }
        const entry = reachedHiddenGoalsMap.get(nKey);
        if (!entry.entryDirs.includes(opp)) {
          entry.entryDirs.push(opp);
        }
        continue;
      }

      const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
      if (!nOpenings[opp]) continue;

      reachableAll.add(nKey);
      if (neighbor.connected && !reachableConnected.has(nKey)) {
        reachableConnected.add(nKey);
        queue.push({ x: nx, y: ny, key: nKey });
      }
    }
  }

  return {
    reachableConnected,
    reachableAll,
    reachedHiddenGoals: Array.from(reachedHiddenGoalsMap.values()),
  };
}

/**
 * Validates whether a path card can be placed at (x, y) with rotation (0 or 180).
 * Rules:
 * 1. Target cell must be empty.
 * 2. Rotation must be 0 or 180.
 * 3. All edges touching existing face-up tiles must match (tunnel-to-tunnel, rock-to-rock).
 * 4. At least one open tunnel edge must connect to a tile reachable from Start (0, 0).
 */
export function canPlacePathCard(board, card, x, y, rotation = 0, precomputedReachable = null) {
  if (!card || card.kind !== 'path') return false;
  if (rotation !== 0 && rotation !== 180) return false;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;

  const targetKey = coordKey(x, y);
  if (board[targetKey]) return false;

  const reachableConnected =
    precomputedReachable || computeBoardConnectivity(board).reachableConnected;
  const openings = getRotatedOpenings(card.openings, rotation);

  let connectsToReachableTunnel = false;

  for (const { dir, opp, dx, dy } of DIRS) {
    const nKey = coordKey(x + dx, y + dy);
    const neighbor = board[nKey];
    if (!isTileFaceUp(neighbor)) continue;

    const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
    if (openings[dir] !== nOpenings[opp]) {
      return false;
    }
    if (openings[dir] && reachableConnected.has(nKey)) {
      connectsToReachableTunnel = true;
    }
  }

  return connectsToReachableTunnel;
}

/**
 * Returns all valid placement coordinates { x, y } for a given path card and rotation.
 */
export function getValidPlacements(board, card, rotation = 0) {
  if (!card || card.kind !== 'path') return [];
  const { reachableConnected } = computeBoardConnectivity(board);
  const candidates = new Set();

  for (const k of reachableConnected) {
    const { x, y } = parseCoordKey(k);
    const tile = board[k];
    const openings = getRotatedOpenings(tile.openings, tile.rotation || 0);
    for (const { dir, dx, dy } of DIRS) {
      if (!openings[dir]) continue;
      const nk = coordKey(x + dx, y + dy);
      if (!board[nk]) {
        candidates.add(nk);
      }
    }
  }

  const valid = [];
  for (const ck of candidates) {
    const { x, y } = parseCoordKey(ck);
    if (canPlacePathCard(board, card, x, y, rotation, reachableConnected)) {
      valid.push({ x, y });
    }
  }
  return valid;
}

/**
 * Determines the best orientation (0 or 180) when revealing a Goal card.
 * Official rule: Stone goal cards are rotated (0° or 180°) to connect to the triggering tunnel,
 * allowing an exception if its other edge does not match an already-adjacent card.
 */
export function chooseGoalRevealRotation(board, goalTile, x, y, entryDirs) {
  if (goalTile.goalType === 'gold') return 0;

  let bestRotation = 0;
  let bestScore = -1;

  for (const rot of [0, 180]) {
    const openings = getRotatedOpenings(goalTile.openings, rot);

    // Primary priority: connect to the triggering entry direction(s)
    let entryMatches = 0;
    for (const d of entryDirs) {
      if (openings[d]) entryMatches++;
    }

    // Secondary priority: match as many existing face-up neighbors as possible
    let neighborMatches = 0;
    for (const { dir, opp, dx, dy } of DIRS) {
      const neighbor = board[coordKey(x + dx, y + dy)];
      if (!isTileFaceUp(neighbor)) continue;
      const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
      if (openings[dir] === nOpenings[opp]) {
        neighborMatches++;
      }
    }

    const score = entryMatches * 100 + neighborMatches;
    if (score > bestScore) {
      bestScore = score;
      bestRotation = rot;
    }
  }

  return bestRotation;
}

/**
 * Returns all removable path coordinates (for Rockfall / Derrumbamiento).
 * Excludes Start (0,0) and all 3 Goal cards.
 */
export function getRemovableTileCoords(board) {
  const coords = [];
  for (const tile of Object.values(board)) {
    if (!tile.isStart && !tile.isGoal) {
      coords.push({ x: tile.x, y: tile.y });
    }
  }
  return coords;
}

/**
 * Computes the shortest uninterrupted tunnel path (BFS) from Start (0, 0)
 * to a target face-up tile (targetX, targetY).
 * Only tiles with connected === true propagate traversal through their center.
 * Returns an ordered array of { x, y } coordinates from Start to Target, or [] if unreachable.
 */
export function findShortestPath(board, targetX, targetY) {
  if (!board) return [];
  const startKey = coordKey(0, 0);
  const targetKey = coordKey(targetX, targetY);
  const startTile = board[startKey];
  const targetTile = board[targetKey];
  if (!startTile || !targetTile || !isTileFaceUp(targetTile)) return [];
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
      if (!isTileFaceUp(neighbor)) continue;

      const nOpenings = getRotatedOpenings(neighbor.openings, neighbor.rotation || 0);
      if (!nOpenings[opp]) continue;

      visited.add(nKey);
      parent.set(nKey, key);

      if (nKey === targetKey) {
        const path = [];
        let cur = targetKey;
        while (cur) {
          path.push(parseCoordKey(cur));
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

/**
 * Convenience BFS helper: locates the revealed Gold treasure tile on the board
 * and returns the shortest path from Start (0, 0) to it.
 */
export function findShortestPathToGold(board) {
  if (!board) return [];
  const goldTile = Object.values(board).find(
    (tile) => tile && tile.isGoal && tile.revealed && tile.goalType === 'gold' && !tile.unreached
  );
  if (!goldTile) return [];
  return findShortestPath(board, goldTile.x, goldTile.y);
}
