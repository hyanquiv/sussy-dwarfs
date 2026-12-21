import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGoalCards,
  createGoldDeck,
  createPlayableDeck,
  createRoleDeck,
  createStartCard,
  getInitialHandSize,
  getSaboteadorPayout,
  ROLES,
} from '../game/cards.js';
import { canPlacePathCard, coordKey, findShortestPath, findShortestPathToGold } from '../game/board.js';
import { GameRoom, GOLD_DRAFT_PICK_DURATION_SEC } from '../game/engine.js';
import { RoomManager } from '../game/roomManager.js';
import { createServer } from '../index.js';

test('Exact official deck counts (44 path, 27 action, 28 gold, roles 3..10)', () => {
  const start = createStartCard();
  const goals = createGoalCards();
  const playable = createPlayableDeck();
  const gold = createGoldDeck();

  assert.equal(start.isStart, true);
  assert.equal(goals.length, 3);
  assert.equal(goals.filter((g) => g.goalType === 'gold').length, 1);
  assert.equal(goals.filter((g) => g.goalType === 'stone').length, 2);

  const pathCards = playable.filter((c) => c.kind === 'path');
  const actionCards = playable.filter((c) => c.kind === 'action');

  assert.equal(pathCards.length, 40);
  assert.equal(pathCards.filter((c) => c.connected).length, 31);
  assert.equal(pathCards.filter((c) => !c.connected).length, 9);
  assert.equal(1 + goals.length + pathCards.length, 44);

  assert.equal(actionCards.length, 27);
  assert.equal(actionCards.filter((c) => c.actionType === 'sabotage').length, 9);
  assert.equal(actionCards.filter((c) => c.actionType === 'repair' && c.tools.length === 1).length, 6);
  assert.equal(actionCards.filter((c) => c.actionType === 'repair' && c.tools.length === 2).length, 3);
  assert.equal(actionCards.filter((c) => c.actionType === 'rockfall').length, 3);
  assert.equal(actionCards.filter((c) => c.actionType === 'map').length, 6);

  assert.equal(gold.length, 28);
  assert.equal(gold.filter((g) => g.value === 1).length, 16);
  assert.equal(gold.filter((g) => g.value === 2).length, 8);
  assert.equal(gold.filter((g) => g.value === 3).length, 4);

  const expectedRoles = {
    3: { s: 1, m: 3, hand: 6 },
    4: { s: 1, m: 4, hand: 6 },
    5: { s: 2, m: 4, hand: 6 },
    6: { s: 2, m: 5, hand: 5 },
    7: { s: 3, m: 5, hand: 5 },
    8: { s: 3, m: 6, hand: 4 },
    9: { s: 3, m: 7, hand: 4 },
    10: { s: 4, m: 7, hand: 4 },
  };
  for (const [nStr, exp] of Object.entries(expectedRoles)) {
    const n = Number(nStr);
    const roles = createRoleDeck(n);
    assert.equal(roles.length, n + 1, `Expected N+1 roles for ${n} players`);
    assert.equal(roles.filter((r) => r === ROLES.SABOTEADOR).length, exp.s);
    assert.equal(roles.filter((r) => r === ROLES.MINER).length, exp.m);
    assert.equal(getInitialHandSize(n), exp.hand);
  }

  assert.equal(getSaboteadorPayout(0), 0);
  assert.equal(getSaboteadorPayout(1), 4);
  assert.equal(getSaboteadorPayout(2), 3);
  assert.equal(getSaboteadorPayout(3), 3);
  assert.equal(getSaboteadorPayout(4), 2);
});

test('Board placement: matching sides, 0/180 rotation, dead-ends, dynamic expansion', () => {
  const room = new GameRoom('TEST');
  const p1 = room.addPlayer('Ana', 's1');
  room.addPlayer('Luis', 's2');
  room.addPlayer('Carlos', 's3');
  room.startGame(p1.id);

  // Verify initial coordinates
  assert.ok(room.board[coordKey(0, 0)]?.isStart);
  assert.ok(room.board[coordKey(8, -2)]?.isGoal);
  assert.ok(room.board[coordKey(8, 0)]?.isGoal);
  assert.ok(room.board[coordKey(8, 2)]?.isGoal);
  assert.equal(Object.keys(room.board).length, 4);

  const straightEW = { id: 'c1', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  const straightNS = { id: 'c2', kind: 'path', openings: { N: true, E: false, S: true, W: false }, connected: true };
  const deadEW = { id: 'c3', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: false };

  // Valid to place E-W straight at (1, 0) and (-1, 0) (dynamic expansion beyond x=0!)
  assert.equal(canPlacePathCard(room.board, straightEW, 1, 0, 0), true);
  assert.equal(canPlacePathCard(room.board, straightEW, -1, 0, 0), true);

  // Invalid 90 degree rotation
  assert.equal(canPlacePathCard(room.board, straightEW, 1, 0, 90), false);

  // Invalid N-S straight at (1, 0) because Start opens E -> rock mismatch
  assert.equal(canPlacePathCard(room.board, straightNS, 1, 0, 0), false);

  // Invalid to place solely adjacent to face-down Goal at (7, 0)
  assert.equal(canPlacePathCard(room.board, straightEW, 7, 0, 0), false);

  // Place dead-end at (1, 0); cannot build further at (2, 0) past a dead-end!
  room.board[coordKey(1, 0)] = { ...deadEW, x: 1, y: 0, rotation: 0, revealed: true };
  assert.equal(canPlacePathCard(room.board, straightEW, 2, 0, 0), false);
});

test('Actions, Anti-Cheat state sanitization, Sabotage/Repair, Rockfall, and Map', () => {
  const room = new GameRoom('ANTI');
  const host = room.addPlayer('Ana', 's1');
  room.addPlayer('Luis', 's2');
  room.addPlayer('Sofi', 's3');
  room.startGame(host.id);
  // Use actual shuffled seat order (Round 1 always starts at seat 0)
  const [p1, p2, p3] = room.players;
  assert.equal(room.currentPlayerIndex, 0);

  // Anti-cheat check: p1 must NOT see p2/p3 roles, hands, gold totals, or unrevealed goals
  const stateP1 = room.getStateForPlayer(p1.id);
  for (const op of stateP1.players) {
    assert.equal(op.role, null);
    assert.equal(op.totalGold, null);
    assert.equal(op.hand, undefined);
  }
  const hiddenGoal = stateP1.board[coordKey(8, 0)];
  assert.equal(hiddenGoal.revealed, false);
  assert.equal(hiddenGoal.goalType, undefined);
  assert.equal(hiddenGoal.peekedByMe, false);

  // Give p1 a Map card and peek goal 0 -> ONLY p1 sees peekedGoalType!
  const mapCard = { id: 'test_map', kind: 'action', actionType: 'map' };
  p1.hand[0] = mapCard;
  const mapEvents = room.playActionCard(p1.id, { cardId: mapCard.id, goalIndex: 0 });
  assert.equal(mapEvents[0].privatePayload.recipientId, p1.id);

  const stateP1AfterMap = room.getStateForPlayer(p1.id);
  const stateP2AfterMap = room.getStateForPlayer(p2.id);
  assert.equal(stateP1AfterMap.board[coordKey(8, -2)].peekedByMe, true);
  assert.ok(['gold', 'stone'].includes(stateP1AfterMap.board[coordKey(8, -2)].peekedGoalType));
  assert.equal(stateP2AfterMap.board[coordKey(8, -2)].peekedByMe, false);
  assert.equal(stateP2AfterMap.board[coordKey(8, -2)].peekedGoalType, null);

  // p2 sabotages p3's pickaxe
  const sabPick = { id: 'test_sab', kind: 'action', actionType: 'sabotage', tool: 'pickaxe' };
  p2.hand[0] = sabPick;
  room.playActionCard(p2.id, { cardId: sabPick.id, targetPlayerId: p3.id });
  assert.deepEqual(p3.brokenTools, ['pickaxe']);

  // p3 is blocked from playing a path card!
  const pathCard = { id: 'test_path', kind: 'path', openings: { N: true, E: true, S: true, W: true }, connected: true };
  p3.hand[0] = pathCard;
  assert.throws(() => room.playPathCard(p3.id, { cardId: pathCard.id, x: 1, y: 0, rotation: 0 }), /rota/);

  // p3 repairs self with double repair card (pickaxe/lantern)
  const dblRep = { id: 'test_rep2', kind: 'action', actionType: 'repair', tools: ['pickaxe', 'lantern'] };
  p3.hand[1] = dblRep;
  room.playActionCard(p3.id, { cardId: dblRep.id, targetPlayerId: p3.id, targetTool: 'pickaxe' });
  assert.deepEqual(p3.brokenTools, []);

  // p1 places path at (1, 0), then p2 uses Rockfall on (1, 0)
  p1.hand[0] = { id: 'test_path2', kind: 'path', openings: { N: true, E: true, S: true, W: true }, connected: true };
  room.playPathCard(p1.id, { cardId: 'test_path2', x: 1, y: 0, rotation: 0 });
  assert.ok(room.board[coordKey(1, 0)]);

  const rockCard = { id: 'test_rock', kind: 'action', actionType: 'rockfall' };
  p2.hand[0] = rockCard;
  assert.throws(() => room.playActionCard(p2.id, { cardId: rockCard.id, x: 0, y: 0 }), /inicio/);
  room.playActionCard(p2.id, { cardId: rockCard.id, x: 1, y: 0 });
  assert.equal(room.board[coordKey(1, 0)], undefined);
});

test('Miner Victory, Counter-Clockwise Secret Gold Draft, BrokenNoGold & Selfish Dwarf rules', () => {
  // 1. Test Miner victory with brokenNoGold = true & selfishDwarf = true
  const room = new GameRoom('GOLD');
  const host = room.addPlayer('Ana', 's0');
  room.addPlayer('Luis', 's1');
  room.addPlayer('Carlos', 's2');
  room.addPlayer('Sofi', 's3');
  room.updateOptions(host.id, { brokenNoGold: true, selfishDwarf: true });
  room.startGame(host.id);

  // Use actual shuffled seat order (kept consistent across all 3 rounds)
  const [p0, p1, p2, p3] = room.players;
  assert.equal(room.currentPlayerIndex, 0);

  // Force deterministic roles: p0=miner, p1=saboteador, p2=selfish, p3=miner (broken)
  p0.role = ROLES.MINER;
  p1.role = ROLES.SABOTEADOR;
  p2.role = ROLES.SELFISH;
  p3.role = ROLES.MINER;
  p3.brokenTools = ['lantern'];

  // Put gold at (8, 0) and build path from (1, 0) to (6, 0)
  room.board[coordKey(8, 0)].goalType = 'gold';
  room.board[coordKey(8, 0)].openings = { N: true, E: true, S: true, W: true };
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = {
      id: `bridge_${x}`,
      kind: 'path',
      openings: { N: false, E: true, S: false, W: true },
      connected: true,
      rotation: 0,
      revealed: true,
      x,
      y: 0,
    };
  }

  // p0 connects (7, 0) -> reaches gold at (8, 0)
  room.currentPlayerIndex = 0;
  p0.hand[0] = { id: 'win_card', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(p0.id, { cardId: 'win_card', x: 7, y: 0, rotation: 0 });

  assert.equal(room.phase, 'gold_draft');
  // Only p0 is eligible (p1 is saboteador, p2 is selfish, p3 has broken lantern with brokenNoGold ON!)
  assert.deepEqual(room.goldDraft.eligiblePlayerIds, [p0.id]);
  assert.equal(room.goldDraft.availableCards.length, 4);

  // Verify privacy of gold draft: p0 sees cards, p1 does NOT
  assert.equal(room.getStateForPlayer(p0.id).goldDraft.availableCards.length, 4);
  assert.equal(room.getStateForPlayer(p1.id).goldDraft.availableCards, null);

  // p0 picks all 4 cards
  while (room.phase === 'gold_draft') {
    const id = room.goldDraft.availableCards[0].id;
    room.pickGoldCard(p0.id, { goldCardId: id });
  }
  assert.equal(room.phase, 'round_end');
  assert.equal(p0.goldCards.length, 4);
  assert.equal(p2.goldCards.length, 0);
  assert.equal(p3.goldCards.length, 0);

  // 2. Round 2: Test Selfish Dwarf connecting the treasure -> wins 4 nuggets alone!
  room.advanceAfterRound(host.id);
  assert.equal(room.round, 2);
  // Starting player must be to the left (next clockwise) of p0 who played last card -> p1!
  assert.equal(room.currentPlayerIndex, 1);

  p2.role = ROLES.SELFISH;
  p0.role = ROLES.MINER;
  room.board[coordKey(8, 0)].goalType = 'gold';
  room.board[coordKey(8, 0)].openings = { N: true, E: true, S: true, W: true };
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = {
      id: `b2_${x}`,
      kind: 'path',
      openings: { N: false, E: true, S: false, W: true },
      connected: true,
      rotation: 0,
      revealed: true,
      x,
      y: 0,
    };
  }
  room.currentPlayerIndex = 2;
  p2.hand[0] = { id: 'selfish_win', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(p2.id, { cardId: 'selfish_win', x: 7, y: 0, rotation: 0 });

  assert.equal(room.phase, 'round_end');
  assert.equal(room.roundSummary.winnerTeam, 'selfish');
  assert.equal(p2.goldCards.reduce((s, c) => s + c.value, 0), 4);

  // 3. Round 3: Test Saboteador win when deck + all hands empty -> then final game_over
  room.advanceAfterRound(host.id);
  assert.equal(room.round, 3);
  p0.role = ROLES.MINER;
  p1.role = ROLES.SABOTEADOR;
  p2.role = ROLES.MINER;
  p3.role = ROLES.MINER;

  room.deck = [];
  p0.hand = [];
  p1.hand = [];
  p2.hand = [];
  p3.hand = [{ id: 'last_card', kind: 'action', actionType: 'map' }];
  room.currentPlayerIndex = 3;

  room.discardCard(p3.id, { cardId: 'last_card' });
  assert.equal(room.phase, 'round_end');
  assert.equal(room.roundSummary.winnerTeam, 'saboteadores');
  assert.equal(p1.goldCards.reduce((s, c) => s + c.value, 0), 4); // 1 saboteador = 4 nuggets!

  // Advance after round 3 -> game_over with revealed gold totals!
  room.advanceAfterRound(host.id);
  assert.equal(room.phase, 'game_over');
  const finalState = room.getStateForPlayer(p0.id);
  assert.ok(Array.isArray(finalState.finalStandings));
  assert.equal(finalState.finalStandings.length, 4);
  assert.ok(finalState.players.every((pl) => typeof pl.totalGold === 'number'));
});

test('HTTP server serves static frontend and health endpoint on a single port', async () => {
  const { httpServer, io } = createServer();
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const indexRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(indexRes.status, 200);
    const html = await indexRes.text();
    assert.match(html, /SUSSY DWARFS/);
    assert.match(html, /\/socket\.io\/socket\.io\.js/);
  } finally {
    io.close();
    httpServer.close();
  }
});

test('10-player Miner draft draws 9 gold cards, Stone reveal exception, and resilient reconnect', () => {
  const room = new GameRoom('TENP');
  const host = room.addPlayer('Enano0', 'sock_0');
  for (let i = 1; i < 10; i++) {
    room.addPlayer(`Enano${i}`, `sock_${i}`);
  }
  room.startGame(host.id);
  const players = room.players;
  assert.equal(room.currentPlayerIndex, 0);

  // Verify initial hand size for 10 players is 4
  assert.equal(players[0].hand.length, 4);

  // Force Stone goal at (8, -2) with curve_nw (0° = N,W; 180° = S,E)
  // Place an adjacent path card at (8, -1) with ROCK on its North side to trigger the official Stone mismatch exception!
  const stoneGoal = room.board[coordKey(8, -2)];
  stoneGoal.goalType = 'stone';
  stoneGoal.variant = 'goal_stone_ne'; // 0° = N,E ; 180° = S,W -> approaching from W forces 180° (S,W), so S tunnel meets (8,-1)'s N rock!
  stoneGoal.openings = { N: true, E: true, S: false, W: false };
  stoneGoal.revealed = false;

  room.board[coordKey(8, -1)] = {
    id: 'adj_rock',
    kind: 'path',
    openings: { N: false, E: true, S: false, W: true }, // North edge is ROCK!
    connected: true,
    rotation: 0,
    revealed: true,
    x: 8,
    y: -1,
  };

  // Build path from (0,0) -> (0,-2) -> (6,-2)
  room.board[coordKey(0, -1)] = { id: 'p01', kind: 'path', openings: { N: true, E: false, S: true, W: false }, connected: true, rotation: 0, revealed: true, x: 0, y: -1 };
  room.board[coordKey(0, -2)] = { id: 'p02', kind: 'path', openings: { N: false, E: true, S: true, W: false }, connected: true, rotation: 0, revealed: true, x: 0, y: -2 };
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, -2)] = { id: `top_${x}`, kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true, rotation: 0, revealed: true, x, y: -2 };
  }

  room.currentPlayerIndex = 0;
  players[0].hand[0] = { id: 'hit_stone', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(players[0].id, { cardId: 'hit_stone', x: 7, y: -2, rotation: 0 });

  // Stone goal must now be revealed, rotated 180° to connect to W, and round must STILL be 'playing'!
  assert.equal(stoneGoal.revealed, true);
  assert.equal(stoneGoal.rotation, 180);
  assert.equal(room.phase, 'playing');

  // Test resilient reconnect: player disconnects & reconnects with token -> keeps exact seat, role, hand, peeks!
  const p5 = players[5];
  const savedRole = p5.role;
  const savedHandIds = p5.hand.map((c) => c.id);
  room.markDisconnected(p5.socketId);
  assert.equal(p5.connected, false);
  const reconnected = room.reconnectPlayer(p5.token, 'sock_5_new');
  assert.equal(reconnected.id, p5.id);
  assert.equal(p5.connected, true);
  assert.equal(p5.role, savedRole);
  assert.deepEqual(p5.hand.map((c) => c.id), savedHandIds);

  // Now connect Gold at (8, 0) by player 0 (make player 0 a Miner) -> 10-player draft must draw EXACTLY 9 gold cards!
  players[0].role = ROLES.MINER;
  players[9].role = ROLES.MINER;
  const goldGoal = room.board[coordKey(8, 0)];
  goldGoal.goalType = 'gold';
  goldGoal.openings = { N: true, E: true, S: true, W: true };
  goldGoal.revealed = false;
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = { id: `mid_${x}`, kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true, rotation: 0, revealed: true, x, y: 0 };
  }
  room.currentPlayerIndex = 0;
  players[0].hand[0] = { id: 'hit_gold_10p', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(players[0].id, { cardId: 'hit_gold_10p', x: 7, y: 0, rotation: 0 });

  assert.equal(room.phase, 'gold_draft');
  assert.equal(room.goldDraft.availableCards.length, 9);
  // Counter-clockwise check: connector is index 0 -> next eligible counter-clockwise must be index 9!
  assert.equal(room.goldDraft.eligiblePlayerIds[0], players[0].id);
  assert.equal(room.goldDraft.eligiblePlayerIds[1], players[9].id);
  room.clearTurnTimer();
});

test('Server-authoritative turn timer: lobby config, turnEndsAt sync, auto-pass timeout, and phase pauses', async () => {
  let timeoutCallbackCalls = 0;
  let lastCallbackEvents = null;

  const room = new GameRoom('TIME', {
    onTurnTimeout: (_r, events) => {
      timeoutCallbackCalls++;
      lastCallbackEvents = events;
    },
  });
  const p0 = room.addPlayer('Ana', 's0');
  const p1 = room.addPlayer('Luis', 's1');
  const p2 = room.addPlayer('Sofi', 's2');

  // Default turn duration is 45s
  assert.equal(room.options.turnDurationSec, 45);

  // Non-host cannot change turn duration
  assert.throws(() => room.updateOptions(p1.id, { turnDurationSec: 30 }), /anfitrión/);

  // Invalid duration rejected
  assert.throws(() => room.updateOptions(p0.id, { turnDurationSec: 15 }), /inválida/);

  // Valid options: 30, 60, 0 (Sin límite), 45
  room.updateOptions(p0.id, { turnDurationSec: 30 });
  assert.equal(room.options.turnDurationSec, 30);
  room.updateOptions(p0.id, { turnDurationSec: 60 });
  assert.equal(room.options.turnDurationSec, 60);
  room.updateOptions(p0.id, { turnDurationSec: 0 });
  assert.equal(room.options.turnDurationSec, 0);

  // Start with Sin límite (0) -> turnEndsAt must be null
  room.startGame(p0.id);
  const unlimitedState = room.getStateForPlayer(p0.id);
  assert.equal(unlimitedState.turnDurationSec, 0);
  assert.equal(unlimitedState.turnEndsAt, null);
  assert.equal(typeof unlimitedState.serverNow, 'number');

  // Return to lobby, configure 30s and start timed game
  room.returnToLobby(p0.id);
  room.updateOptions(p0.id, { turnDurationSec: 30 });
  room.startGame(p0.id);
  const [s0, s1, s2] = room.players;
  assert.equal(room.currentPlayerIndex, 0);

  const timedState = room.getStateForPlayer(s0.id);
  assert.equal(timedState.turnDurationSec, 30);
  assert.ok(typeof timedState.turnEndsAt === 'number');
  const remaining = timedState.turnEndsAt - timedState.serverNow;
  assert.ok(remaining > 28000 && remaining <= 30000, `Expected ~30s remaining, got ${remaining}`);

  // Test automatic timer expiration via real server timeout
  const deckBefore = room.deck.length;
  const discardBefore = room.discardCount;
  const s0HandBefore = s0.hand.length;

  room._startTurnTimer(45);
  await new Promise((resolve) => setTimeout(resolve, 110));

  assert.equal(timeoutCallbackCalls, 1);
  assert.equal(lastCallbackEvents[0].type, 'turn_timeout');
  assert.equal(lastCallbackEvents[0].actorId, s0.id);
  assert.equal(lastCallbackEvents[0].discarded, true);
  assert.equal(room.discardCount, discardBefore + 1);
  assert.equal(room.deck.length, deckBefore - 1);
  assert.equal(s0.hand.length, s0HandBefore); // discarded 1, drew 1
  assert.equal(room.currentPlayerIndex, 1); // advanced to s1
  assert.ok(room.turnEndsAt !== null); // fresh timer running for s1

  const timeoutLog = room.actionLog.find((l) => l.type === 'timeout');
  assert.ok(timeoutLog);
  assert.equal(timeoutLog.icon, 'timeout');
  assert.match(timeoutLog.text, new RegExp(`Tiempo agotado: ${s0.name} pasó turno automáticamente`));

  // Test timeout when active player has 0 cards in hand (passes without discarding)
  s1.hand = [];
  const discardBeforeEmpty = room.discardCount;
  const deckBeforeEmpty = room.deck.length;
  const emptyEvents = room.autoPassOnTimeout();
  assert.equal(emptyEvents[0].type, 'turn_timeout');
  assert.equal(emptyEvents[0].discarded, false);
  assert.equal(room.discardCount, discardBeforeEmpty);
  assert.equal(room.deck.length, deckBeforeEmpty - 1); // drew 1 card from remaining deck
  assert.equal(room.currentPlayerIndex, 2); // advanced to s2

  // Test timer PAUSES during gold_draft and round_end, and RESUMES on next round
  s2.role = ROLES.MINER;
  room.board[coordKey(8, 0)].goalType = 'gold';
  room.board[coordKey(8, 0)].openings = { N: true, E: true, S: true, W: true };
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = {
      id: `t_bridge_${x}`,
      kind: 'path',
      openings: { N: false, E: true, S: false, W: true },
      connected: true,
      rotation: 0,
      revealed: true,
      x,
      y: 0,
    };
  }
  s2.hand[0] = { id: 't_win', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(s2.id, { cardId: 't_win', x: 7, y: 0, rotation: 0 });

  assert.equal(room.phase, 'gold_draft');
  assert.equal(room.turnEndsAt, null);
  assert.equal(room._turnTimer, null);
  assert.equal(room.getStateForPlayer(p0.id).turnEndsAt, null);

  // Finish gold draft -> round_end must stay paused
  while (room.phase === 'gold_draft') {
    const pickerId = room.goldDraft.currentPickerId;
    const cardId = room.goldDraft.availableCards[0].id;
    room.pickGoldCard(pickerId, { goldCardId: cardId });
  }
  assert.equal(room.phase, 'round_end');
  assert.equal(room.turnEndsAt, null);

  // Start round 2 -> timer resumes!
  room.advanceAfterRound(p0.id);
  assert.equal(room.phase, 'playing');
  assert.equal(room.round, 2);
  assert.ok(room.turnEndsAt !== null);

  room.clearTurnTimer();
});

test('Audio endpoints handle optional BGM safely without serving HTML for missing audio', async () => {
  const { httpServer, io } = createServer();
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  try {
    const statusRes = await fetch(`http://127.0.0.1:${port}/api/audio/bgm-status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.url, '/audio/bgm.mp3');
    assert.equal(typeof statusJson.available, 'boolean');

    const readmeRes = await fetch(`http://127.0.0.1:${port}/audio/README.txt`);
    assert.equal(readmeRes.status, 200);
    const readmeText = await readmeRes.text();
    assert.match(readmeText, /bgm\.mp3/);

    if (!statusJson.available) {
      const missingRes = await fetch(`http://127.0.0.1:${port}/audio/bgm.mp3`);
      assert.equal(missingRes.status, 404);
    }
  } finally {
    io.close();
    httpServer.close();
  }
});

test('Fisher-Yates seat shuffle on start & rematch, Round 1 starts at seat 0, consistent across 3 rounds, and logged', () => {
  const room = new GameRoom('SHUF');
  const names = ['Ana', 'Carlos', 'Luis', 'Henry', 'Sofi', 'Mateo'];
  const host = room.addPlayer(names[0], 's0');
  for (let i = 1; i < names.length; i++) {
    room.addPlayer(names[i], `s${i}`);
  }

  // Run multiple rematches to verify Fisher-Yates genuinely produces distinct seat orders
  const observedOrders = new Set();
  for (let match = 0; match < 8; match++) {
    room.startGame(host.id);
    const order = room.players.map((p) => p.name);
    observedOrders.add(order.join(','));

    // All players preserved, Round 1 starts at position 0
    assert.equal(room.players.length, names.length);
    assert.deepEqual([...order].sort(), [...names].sort());
    assert.equal(room.startPlayerIndex, 0);
    assert.equal(room.currentPlayerIndex, 0);

    // State reflects exact shuffled seat order and seatIndex
    const state = room.getStateForPlayer(host.id);
    assert.deepEqual(
      state.players.map((p) => p.name),
      order
    );
    assert.deepEqual(
      state.players.map((p) => p.seatIndex),
      [0, 1, 2, 3, 4, 5]
    );
    assert.equal(state.currentPlayerId, room.players[0].id);

    // Turn order logged with dice icon
    const orderLog = room.actionLog.find((l) => l.icon === 'dice');
    assert.ok(orderLog, 'Expected turn order entry in actionLog');
    assert.equal(orderLog.text, `Orden de turnos: ${order.join(' → ')}`);

    if (match === 0) {
      // Verify seat order remains identical across Rounds 1, 2, and 3
      const round1Order = room.players.map((p) => p.id);

      // End Round 1 by exhausting cards on seat 2 -> Round 2 must start at seat 3
      room.deck = [];
      room.players.forEach((p) => (p.hand = []));
      room.currentPlayerIndex = 2;
      room.players[2].hand = [{ id: 'r1_last', kind: 'action', actionType: 'map' }];
      room.discardCard(room.players[2].id, { cardId: 'r1_last' });
      assert.equal(room.phase, 'round_end');

      room.advanceAfterRound(host.id);
      assert.equal(room.round, 2);
      assert.deepEqual(
        room.players.map((p) => p.id),
        round1Order
      );
      assert.equal(room.currentPlayerIndex, 3);

      // End Round 2 on seat 5 -> Round 3 must wrap to seat 0
      room.deck = [];
      room.players.forEach((p) => (p.hand = []));
      room.currentPlayerIndex = 5;
      room.players[5].hand = [{ id: 'r2_last', kind: 'action', actionType: 'map' }];
      room.discardCard(room.players[5].id, { cardId: 'r2_last' });
      assert.equal(room.phase, 'round_end');

      room.advanceAfterRound(host.id);
      assert.equal(room.round, 3);
      assert.deepEqual(
        room.players.map((p) => p.id),
        round1Order
      );
      assert.equal(room.currentPlayerIndex, 0);
    }

    room.returnToLobby(host.id);
  }

  assert.ok(
    observedOrders.size > 1,
    `Expected Fisher-Yates shuffle to produce >1 distinct order across 8 matches, got ${observedOrders.size}`
  );
  room.clearTurnTimer();
});

test('Default BGM volume is 0.01 (1%) in audio engine and HTML sliders', async () => {
  const { sound } = await import('../../public/js/audio.js');
  assert.equal(sound.bgmVolume, 0.01);
  assert.equal(sound.effectiveBgmVolume, 0.01);

  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  const bgmSliders = [...html.matchAll(/<input[\s\S]*?data-audio-slider="bgm"[\s\S]*?\/>/g)];
  assert.equal(bgmSliders.length, 2);
  for (const [sliderMarkup] of bgmSliders) {
    assert.match(sliderMarkup, /min="0"/);
    assert.match(sliderMarkup, /max="100"/);
    assert.match(sliderMarkup, /step="1"/);
    assert.match(sliderMarkup, /value="1"/);
  }
  const bgmValueLabels = [...html.matchAll(/data-audio-value="bgm">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(bgmValueLabels, ['1%', '1%']);
});

test('Unanimous end-round vote: only when deck is empty, cancellable, cancels on treasure, awards saboteadores on unanimity', () => {
  const room = new GameRoom('VOTE');
  const host = room.addPlayer('Ana', 's0');
  room.addPlayer('Luis', 's1');
  room.addPlayer('Sofi', 's2');
  room.addPlayer('Mateo', 's3');
  room.startGame(host.id);
  const [p0, p1, p2, p3] = room.players;

  // Deterministic roles: 1 saboteador (p1) -> normal payout = 4 nuggets
  p0.role = ROLES.MINER;
  p1.role = ROLES.SABOTEADOR;
  p2.role = ROLES.MINER;
  p3.role = ROLES.MINER;

  // Deck still has cards -> vote option inactive and rejected by server
  assert.ok(room.deck.length > 0);
  assert.equal(room.getStateForPlayer(p0.id).endRoundVote.active, false);
  assert.throws(() => room.toggleEndRoundVote(p0.id), /mazo está vacío/);

  // Empty the deck -> vote option becomes active!
  room.deck = [];
  const stateEmpty = room.getStateForPlayer(p0.id);
  assert.equal(stateEmpty.deckCount, 0);
  assert.equal(stateEmpty.endRoundVote.active, true);
  assert.equal(stateEmpty.endRoundVote.voteCount, 0);
  assert.equal(stateEmpty.endRoundVote.totalPlayers, 4);
  assert.equal(stateEmpty.endRoundVote.myVote, false);

  // Any player (even off-turn p2!) can cast and cancel their vote
  const ev1 = room.toggleEndRoundVote(p2.id);
  assert.equal(ev1[0].type, 'end_round_vote_updated');
  assert.equal(ev1[0].voted, true);
  assert.equal(ev1[0].voteCount, 1);
  assert.equal(room.getStateForPlayer(p2.id).endRoundVote.myVote, true);
  assert.equal(room.getStateForPlayer(p0.id).endRoundVote.myVote, false);

  // p2 changes mind and cancels vote
  const evCancel = room.toggleEndRoundVote(p2.id);
  assert.equal(evCancel[0].voted, false);
  assert.equal(evCancel[0].voteCount, 0);
  assert.equal(room.getStateForPlayer(p2.id).endRoundVote.myVote, false);

  // Partial vote (3 of 4) must NOT end the round
  room.toggleEndRoundVote(p0.id);
  room.toggleEndRoundVote(p1.id);
  room.toggleEndRoundVote(p2.id);
  assert.equal(room.phase, 'playing');
  assert.equal(room.endRoundVotes.size, 3);

  // If a player connects the treasure while vote is active, vote cancels and Miners win normally!
  room.board[coordKey(8, 0)].goalType = 'gold';
  room.board[coordKey(8, 0)].openings = { N: true, E: true, S: true, W: true };
  room.board[coordKey(8, 0)].revealed = false;
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = {
      id: `v_bridge_${x}`,
      kind: 'path',
      openings: { N: false, E: true, S: false, W: true },
      connected: true,
      rotation: 0,
      revealed: true,
      x,
      y: 0,
    };
  }
  room.currentPlayerIndex = 0;
  p0.hand[0] = { id: 'v_win', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(p0.id, { cardId: 'v_win', x: 7, y: 0, rotation: 0 });
  assert.equal(room.phase, 'gold_draft');
  assert.equal(room.endRoundVotes.size, 0);
  assert.equal(room.getStateForPlayer(p0.id).endRoundVote.active, false);

  // Finish gold draft and start Round 2
  while (room.phase === 'gold_draft') {
    const pickerId = room.goldDraft.currentPickerId;
    room.pickGoldCard(pickerId, { goldCardId: room.goldDraft.availableCards[0].id });
  }
  room.advanceAfterRound(host.id);
  assert.equal(room.round, 2);

  // Round 2: deterministic 2 saboteadores (p1, p3) -> 3 nuggets each on unanimous agreement!
  p0.role = ROLES.MINER;
  p1.role = ROLES.SABOTEADOR;
  p2.role = ROLES.MINER;
  p3.role = ROLES.SABOTEADOR;
  const p1GoldBefore = p1.goldCards.reduce((s, c) => s + c.value, 0);
  const p3GoldBefore = p3.goldCards.reduce((s, c) => s + c.value, 0);

  room.deck = [];
  const totalHandCardsBefore = room.players.reduce((s, p) => s + p.hand.length, 0);
  const discardBefore = room.discardCount;
  assert.ok(totalHandCardsBefore > 0);

  // All 4 players vote in favor -> unanimity reached!
  room.toggleEndRoundVote(p0.id);
  room.toggleEndRoundVote(p1.id);
  room.toggleEndRoundVote(p2.id);
  const finalEvents = room.toggleEndRoundVote(p3.id);

  assert.equal(finalEvents[0].type, 'end_round_agreed');
  assert.equal(finalEvents[0].discardedCards, totalHandCardsBefore);
  assert.equal(finalEvents[1].type, 'round_ended');
  assert.equal(finalEvents[1].winnerTeam, 'saboteadores');

  // All hands discarded and discardCount updated
  assert.ok(room.players.every((p) => p.hand.length === 0));
  assert.equal(room.discardCount, discardBefore + totalHandCardsBefore);
  assert.equal(room.phase, 'round_end');
  assert.equal(room.endRoundVotes.size, 0);

  // Exact log entry recorded
  const agreedLog = room.actionLog.find((l) => l.type === 'end_round_agreed');
  assert.ok(agreedLog);
  assert.equal(agreedLog.icon, 'white_flag');
  assert.equal(agreedLog.text, 'Todos acordaron terminar la ronda (sin ruta posible)');

  // Saboteadores got their normal 3-nugget payout (2 saboteadores = 3 nuggets each)
  assert.equal(p1.goldCards.reduce((s, c) => s + c.value, 0), p1GoldBefore + 3);
  assert.equal(p3.goldCards.reduce((s, c) => s + c.value, 0), p3GoldBefore + 3);

  room.clearTurnTimer();
});

test('2D flat Mine Rock theme: no 2.5D board tilt, reachability lighting, and valid SVG rails on all path cards', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../../public/css/styles.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');

  // Strictly NO 2.5D tilt or 2D/2.5D toggle button
  assert.doesNotMatch(css, /rotateX\s*\(/i);
  assert.doesNotMatch(html, /2\.5D/i);

  // Discreet vote button exists with exact tooltip text
  assert.match(
    html,
    /Si todos aceptan, se descartan las manos restantes y ganan los saboteadores/
  );

  // Client reachability distinguishes connected tunnels from rockfall-severed tunnels
  const { computeBoardReachabilityClient } = await import('../../public/js/boardRules.js');
  const board = {
    '0,0': { x: 0, y: 0, isStart: true, revealed: true, connected: true, rotation: 0, openings: { N: true, E: true, S: true, W: true } },
    '1,0': { x: 1, y: 0, revealed: true, connected: true, rotation: 0, openings: { N: false, E: true, S: false, W: true } },
    // (2,0) was removed by Rockfall -> (3,0) and (4,0) are now disconnected!
    '3,0': { x: 3, y: 0, revealed: true, connected: true, rotation: 0, openings: { N: false, E: true, S: false, W: true } },
    '4,0': { x: 4, y: 0, revealed: true, connected: false, rotation: 0, openings: { N: false, E: true, S: false, W: true } },
  };
  const { reachableConnected, reachableAll } = computeBoardReachabilityClient(board);
  assert.equal(reachableConnected.has('0,0'), true);
  assert.equal(reachableConnected.has('1,0'), true);
  assert.equal(reachableConnected.has('3,0'), false);
  assert.equal(reachableAll.has('3,0'), false);
  assert.equal(reachableAll.has('4,0'), false);

  // Verify SVG generation for Start, Goals, and all 40 playable path cards (open + dead-end)
  const { renderPathCardSvg } = await import('../../public/js/svg.js');
  const startSvg = renderPathCardSvg(createStartCard());
  assert.match(startSvg, /tunnel-rails/);
  assert.doesNotMatch(startSvg, /opacity="[^"]*"[^>]*opacity="/);

  const playablePaths = createPlayableDeck().filter((c) => c.kind === 'path');
  assert.equal(playablePaths.length, 40);
  for (const card of playablePaths) {
    const svg = renderPathCardSvg(card);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
    if (card.connected) {
      assert.match(svg, /class="tunnel-rails"/);
    } else {
      assert.match(svg, /class="tunnel-rails-dead"/);
      assert.match(svg, /class="dead-end-rubble"/);
    }
  }
});

test('BFS shortest path to Gold (server & client), skips dead-ends & chooses shorter route', async () => {
  const { findShortestPathClient, findShortestPathToGoldClient } = await import(
    '../../public/js/boardRules.js'
  );

  // Construct a board with:
  // - A dead-end at (1, 0) blocking the direct row y=0
  // - A shorter route via y=-1: (0,0)->(0,-1)->(1,-1)->(2,-1)->(3,-1)->(4,-1)->(5,-1)->(6,-1)->(7,-1)->(8,-1)->(8,0) [11 tiles]
  // - A longer detour via y=1..2: (0,0)->(0,1)->(0,2)->...->(8,2)->(8,1)->(8,0) [13 tiles]
  const tile = (x, y, dirs, connected = true, rotation = 0) => ({
    id: `t_${x}_${y}`,
    kind: 'path',
    x,
    y,
    rotation,
    connected,
    revealed: true,
    isStart: x === 0 && y === 0,
    isGoal: false,
    openings: {
      N: dirs.includes('N'),
      E: dirs.includes('E'),
      S: dirs.includes('S'),
      W: dirs.includes('W'),
    },
  });

  const board = {};
  board[coordKey(0, 0)] = tile(0, 0, ['N', 'E', 'S', 'W'], true);
  // Dead-end at (1, 0) must NOT be traversed even though it has E/W openings!
  board[coordKey(1, 0)] = tile(1, 0, ['E', 'W'], false);
  for (let x = 2; x <= 7; x++) {
    board[coordKey(x, 0)] = tile(x, 0, ['E', 'W'], true);
  }

  // Upper shorter route through y = -1 (uses a 180-rotated curve at (0,-1): N+W rotated 180° = S+E!)
  board[coordKey(0, -1)] = tile(0, -1, ['N', 'W'], true, 180);
  for (let x = 1; x <= 7; x++) {
    board[coordKey(x, -1)] = tile(x, -1, ['E', 'W'], true);
  }
  board[coordKey(8, -1)] = tile(8, -1, ['S', 'W'], true);

  // Lower longer detour through y = 2
  board[coordKey(0, 1)] = tile(0, 1, ['N', 'S'], true);
  board[coordKey(0, 2)] = tile(0, 2, ['N', 'E'], true);
  for (let x = 1; x <= 7; x++) {
    board[coordKey(x, 2)] = tile(x, 2, ['E', 'W'], true);
  }
  board[coordKey(8, 2)] = tile(8, 2, ['N', 'W'], true);
  board[coordKey(8, 1)] = tile(8, 1, ['N', 'S'], true);

  // Gold goal at (8, 0)
  board[coordKey(8, 0)] = {
    ...tile(8, 0, ['N', 'E', 'S', 'W'], true),
    isGoal: true,
    goalType: 'gold',
    goalIndex: 1,
    revealed: true,
  };

  const serverPath = findShortestPathToGold(board);
  const clientPath = findShortestPathToGoldClient(board);

  assert.equal(serverPath.length, 11);
  assert.deepEqual(serverPath[0], { x: 0, y: 0 });
  assert.deepEqual(serverPath[1], { x: 0, y: -1 });
  assert.deepEqual(serverPath[serverPath.length - 1], { x: 8, y: 0 });
  assert.ok(!serverPath.some((p) => p.x === 1 && p.y === 0), 'BFS must never pass through a dead-end');
  assert.deepEqual(clientPath, serverPath);

  // Direct findShortestPath agrees identically
  assert.deepEqual(findShortestPath(board, 8, 0), serverPath);
  assert.deepEqual(findShortestPathClient(board, 8, 0), clientPath);
});

test('Round-end closing payloads: winningPath on treasure win & automatic unreached gold reveal on defeat', async () => {
  const room = new GameRoom('CLOSE', { goldDraftIntroDelayMs: 0 });
  const host = room.addPlayer('Ana', 's0');
  room.addPlayer('Luis', 's1');
  room.addPlayer('Sofi', 's2');
  room.startGame(host.id);
  const [p0, p1, p2] = room.players;

  // Round 1: Miners win -> winningPath must be in event and roundSummary
  p0.role = ROLES.MINER;
  p1.role = ROLES.MINER;
  p2.role = ROLES.SABOTEADOR;

  room.board[coordKey(8, 0)].goalType = 'gold';
  room.board[coordKey(8, 0)].openings = { N: true, E: true, S: true, W: true };
  room.board[coordKey(8, 0)].revealed = false;
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = {
      id: `c_bridge_${x}`,
      kind: 'path',
      openings: { N: false, E: true, S: false, W: true },
      connected: true,
      rotation: 0,
      revealed: true,
      x,
      y: 0,
    };
  }
  room.currentPlayerIndex = 0;
  p0.hand[0] = { id: 'c_win', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  const winEvents = room.playPathCard(p0.id, { cardId: 'c_win', x: 7, y: 0, rotation: 0 });

  const draftStartEvent = winEvents.find((e) => e.type === 'gold_draft_started');
  assert.ok(draftStartEvent);
  assert.equal(draftStartEvent.winningPath.length, 9);
  assert.deepEqual(draftStartEvent.winningPath[0], { x: 0, y: 0 });
  assert.deepEqual(draftStartEvent.winningPath[8], { x: 8, y: 0 });
  assert.deepEqual(room.roundSummary.winningPath, draftStartEvent.winningPath);
  assert.equal(room.roundSummary.unreachedGoldGoal, null);

  // Finish draft and start Round 2
  while (room.phase === 'gold_draft') {
    room.pickGoldCard(room.goldDraft.currentPickerId, { goldCardId: room.goldDraft.availableCards[0].id });
  }
  room.advanceAfterRound(host.id);
  assert.equal(room.round, 2);

  // Round 2: Miners fail (cards exhausted) -> unreached gold card must automatically flip open with unreached=true!
  p0.role = ROLES.MINER;
  p1.role = ROLES.MINER;
  p2.role = ROLES.SABOTEADOR;

  const goldTileBefore = Object.values(room.board).find((t) => t.isGoal && t.goalType === 'gold');
  const stoneTilesBefore = Object.values(room.board).filter((t) => t.isGoal && t.goalType === 'stone');
  assert.ok(goldTileBefore);
  assert.equal(goldTileBefore.revealed, false);

  room.deck = [];
  room.players.forEach((p) => (p.hand = []));
  room.currentPlayerIndex = 0;
  p0.hand = [{ id: 'last_fail', kind: 'action', actionType: 'map' }];
  const failEvents = room.discardCard(p0.id, { cardId: 'last_fail' });

  assert.equal(room.phase, 'round_end');
  assert.equal(room.roundSummary.winnerTeam, 'saboteadores');
  assert.deepEqual(room.roundSummary.winningPath, []);
  assert.deepEqual(room.roundSummary.unreachedGoldGoal, {
    x: goldTileBefore.x,
    y: goldTileBefore.y,
    goalIndex: goldTileBefore.goalIndex,
  });

  const roundEndEv = failEvents.find((e) => e.type === 'round_ended');
  assert.deepEqual(roundEndEv.unreachedGoldGoal, room.roundSummary.unreachedGoldGoal);

  // Sanitized state for any player shows the unreached gold card revealed with unreached=true,
  // while unrevealed stone cards remain hidden!
  const stateAfterFail = room.getStateForPlayer(p1.id);
  const revealedGoldInState = stateAfterFail.board[coordKey(goldTileBefore.x, goldTileBefore.y)];
  assert.equal(revealedGoldInState.revealed, true);
  assert.equal(revealedGoldInState.goalType, 'gold');
  assert.equal(revealedGoldInState.unreached, true);

  for (const st of stoneTilesBefore) {
    assert.equal(stateAfterFail.board[coordKey(st.x, st.y)].revealed, false);
  }

  // SVG artwork for unreached gold & golden minecart runner are valid and cleanly styled
  const { renderPathCardSvg, renderGoldenMinecartSvg } = await import('../../public/js/svg.js');
  const unreachedSvg = renderPathCardSvg(revealedGoldInState);
  assert.ok(unreachedSvg.startsWith('<svg') && unreachedSvg.endsWith('</svg>'));
  assert.match(unreachedSvg, /#b91c1c/);
  assert.doesNotMatch(unreachedSvg, /¡TESORO!/);
  const cartSvg = renderGoldenMinecartSvg();
  assert.ok(cartSvg.startsWith('<svg') && cartSvg.endsWith('</svg>'));

  room.clearAllTimers();
});

test('Fixed 15s server-authoritative Gold Draft timer: works even with unlimited turns, auto-assigns random card, logs & advances', async () => {
  let goldTimeoutCalls = 0;
  let lastGoldEvents = null;

  const rm = new RoomManager({
    onGoldDraftTimeout: (_room, events) => {
      goldTimeoutCalls++;
      lastGoldEvents = events;
    },
  });

  const { room, player: host } = rm.createRoom('Ana', 's0');
  rm.joinRoom(room.code, 'Luis', 's1');
  rm.joinRoom(room.code, 'Sofi', 's2');

  // Set normal turn timer to "Sin límite" (0) — gold draft timer MUST STILL be mandatory 15s!
  room.updateOptions(host.id, { turnDurationSec: 0 });
  room.startGame(host.id);
  const [p0, p1, p2] = room.players;

  assert.equal(room.options.turnDurationSec, 0);
  assert.equal(room.turnEndsAt, null);
  assert.equal(room._turnTimer, null);

  // Deterministic roles: 2 miners (p0, p2) + 1 saboteador (p1)
  p0.role = ROLES.MINER;
  p1.role = ROLES.SABOTEADOR;
  p2.role = ROLES.MINER;

  // Connect treasure by p0 -> 3 gold cards to distribute between p0 and p2 (counter-clockwise: p0 -> p2 -> p0)
  room.board[coordKey(8, 0)].goalType = 'gold';
  room.board[coordKey(8, 0)].openings = { N: true, E: true, S: true, W: true };
  room.board[coordKey(8, 0)].revealed = false;
  for (let x = 1; x <= 6; x++) {
    room.board[coordKey(x, 0)] = {
      id: `gd_bridge_${x}`,
      kind: 'path',
      openings: { N: false, E: true, S: false, W: true },
      connected: true,
      rotation: 0,
      revealed: true,
      x,
      y: 0,
    };
  }
  room.currentPlayerIndex = 0;
  p0.hand[0] = { id: 'gd_win', kind: 'path', openings: { N: false, E: true, S: false, W: true }, connected: true };
  room.playPathCard(p0.id, { cardId: 'gd_win', x: 7, y: 0, rotation: 0 });

  assert.equal(room.phase, 'gold_draft');
  // Normal turn timer MUST remain completely untouched/null
  assert.equal(room.turnEndsAt, null);
  assert.equal(room._turnTimer, null);

  // Fixed 15-second gold draft timer MUST be active even though turnDurationSec === 0!
  assert.equal(GOLD_DRAFT_PICK_DURATION_SEC, 15);
  assert.equal(room.goldDraft.pickDurationSec, 15);
  assert.ok(typeof room.goldDraft.pickStartsAt === 'number');
  assert.ok(typeof room.goldDraft.pickEndsAt === 'number');
  assert.equal(room.goldDraft.pickEndsAt - room.goldDraft.pickStartsAt, 15000);
  assert.ok(room._goldDraftTimer !== null);

  // State sanitization check: picker sees cards + timer, non-picker sees timer but NO card values
  const pickerState = room.getStateForPlayer(p0.id);
  const otherState = room.getStateForPlayer(p2.id);
  assert.equal(pickerState.goldDraft.pickDurationSec, 15);
  assert.equal(otherState.goldDraft.pickDurationSec, 15);
  assert.equal(pickerState.goldDraft.availableCards.length, 3);
  assert.equal(otherState.goldDraft.availableCards, null);

  // Test real server timeout on pick #1 (p0 times out)
  const initialCardIds = new Set(room.goldDraft.availableCards.map((c) => c.id));
  room._startGoldDraftTimer(45);
  await new Promise((resolve) => setTimeout(resolve, 110));

  assert.equal(goldTimeoutCalls, 1);
  assert.equal(lastGoldEvents[0].type, 'gold_pick_timeout');
  assert.equal(lastGoldEvents[0].actorId, p0.id);
  assert.equal(lastGoldEvents[0].remainingCount, 2);
  assert.equal(lastGoldEvents[0].value, undefined, 'Gold card value must never leak in public timeout event');

  // p0 received 1 valid card from the drawn pool, and draft advanced counter-clockwise to p2 with fresh 15s timer
  assert.equal(p0.goldCards.length, 1);
  assert.ok(initialCardIds.has(p0.goldCards[0].id));
  assert.equal(room.goldDraft.currentPickerId, p2.id);
  assert.equal(room.goldDraft.availableCards.length, 2);
  assert.equal(room.goldDraft.pickDurationSec, 15);
  assert.equal(room.goldDraft.pickEndsAt - room.goldDraft.pickStartsAt, 15000);

  // Verify exact Log entry
  const goldTimeoutLog = room.actionLog.find((l) => l.type === 'gold_timeout');
  assert.ok(goldTimeoutLog);
  assert.equal(goldTimeoutLog.icon, 'timeout');
  assert.equal(goldTimeoutLog.text, `Tiempo agotado: ${p0.name} recibió una carta de oro al azar.`);

  // Complete remaining 2 picks via timeout -> finishes gold_draft cleanly and clears timer!
  room._startGoldDraftTimer(40);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(goldTimeoutCalls, 2);
  assert.equal(p2.goldCards.length, 1);
  assert.equal(room.goldDraft.currentPickerId, p0.id);
  assert.equal(room.goldDraft.availableCards.length, 1);

  room._startGoldDraftTimer(40);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(goldTimeoutCalls, 3);
  assert.equal(room.phase, 'round_end');
  assert.equal(room.goldDraft, null);
  assert.equal(room._goldDraftTimer, null);
  assert.equal(p0.goldCards.length, 2);
  assert.equal(p2.goldCards.length, 1);
  assert.equal(p1.goldCards.length, 0);
  assert.ok(lastGoldEvents.some((e) => e.type === 'round_ended' && e.fromGoldDraft === true));

  room.clearAllTimers();
});

test('Strict Gold Draft UI differentiation & 2D mine rock theme integrity', async () => {
  const fs = await import('node:fs');
  const modalsSrc = fs.readFileSync(new URL('../../public/js/modals.js', import.meta.url), 'utf8');
  const stylesCss = fs.readFileSync(new URL('../../public/css/styles.css', import.meta.url), 'utf8');
  const animCss = fs.readFileSync(new URL('../../public/css/animations.css', import.meta.url), 'utf8');

  // Strict 2D theme preserved across all stylesheets (zero rotateX)
  assert.doesNotMatch(stylesCss, /rotateX\s*\(/i);
  assert.doesNotMatch(animCss, /rotateX\s*\(/i);

  // Active picker markup shows explicit "Tiempo restante:" + seconds element + progress bar
  const selfBlockMatch = modalsSrc.match(/if \(isMyPick\) \{([\s\S]*?)\} else \{/);
  assert.ok(selfBlockMatch, 'Expected isMyPick branch in modals.js');
  assert.match(selfBlockMatch[1], /Tiempo restante:/);
  assert.match(selfBlockMatch[1], /id="gold-draft-timer-seconds"/);
  assert.match(selfBlockMatch[1], /id="gold-draft-timer-bar"/);

  // Non-picker markup shows ONLY the progress bar next to picker name — NO seconds text or numbers!
  const otherBlockMatch = modalsSrc.match(/\} else \{([\s\S]*?)const unusedRoleInfo/);
  assert.ok(otherBlockMatch, 'Expected non-picker branch in modals.js');
  assert.match(otherBlockMatch[1], /id="gold-draft-timer-bar"/);
  assert.match(otherBlockMatch[1], /data-picker-mode="other"/);
  assert.doesNotMatch(otherBlockMatch[1], /gold-draft-timer-seconds/);
  assert.doesNotMatch(otherBlockMatch[1], /Tiempo restante/i);
  assert.doesNotMatch(otherBlockMatch[1], /initialSec/);
});

