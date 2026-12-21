import crypto from 'crypto';
import {
  AVATAR_COLORS,
  GOAL_COORDS,
  GOAL_LABELS,
  ROLE_DISTRIBUTION,
  ROLE_LABELS,
  ROLES,
  TOOL_LABELS,
  TOOLS,
  createGoalCards,
  createGoldDeck,
  createPlayableDeck,
  createRoleDeck,
  createStartCard,
  getInitialHandSize,
  getSaboteadorPayout,
  shuffle,
} from './cards.js';
import {
  canPlacePathCard,
  chooseGoalRevealRotation,
  computeBoardConnectivity,
  coordKey,
  findShortestPathToGold,
} from './board.js';

export const MAX_PLAYERS = 10;
export const MIN_PLAYERS = 3;
export const MAX_ROUNDS = 3;
export const DEFAULT_TURN_DURATION_SEC = 45;
export const ALLOWED_TURN_DURATIONS = [30, 45, 60, 0]; // 0 = Sin límite
export const GOLD_DRAFT_PICK_DURATION_SEC = 15;
export const GOLD_DRAFT_INTRO_DELAY_MS = 2700;

function makeId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Picks gold cards from goldDeck summing to targetValue (preferring fewest cards).
 * Mutates goldDeck by removing selected cards.
 */
function takeGoldCardsForValue(goldDeck, targetValue) {
  if (targetValue <= 0) return [];

  const byVal = { 3: [], 2: [], 1: [] };
  goldDeck.forEach((card, idx) => {
    if (byVal[card.value]) byVal[card.value].push(idx);
  });

  // Search combinations preferring fewest total cards (c3, c2, c1)
  let bestCombo = null;
  let bestCount = Infinity;

  const max3 = Math.min(byVal[3].length, Math.floor(targetValue / 3));
  for (let c3 = max3; c3 >= 0; c3--) {
    const rem3 = targetValue - c3 * 3;
    const max2 = Math.min(byVal[2].length, Math.floor(rem3 / 2));
    for (let c2 = max2; c2 >= 0; c2--) {
      const rem2 = rem3 - c2 * 2;
      if (rem2 <= byVal[1].length) {
        const totalCards = c3 + c2 + rem2;
        if (totalCards < bestCount) {
          bestCount = totalCards;
          bestCombo = { 3: c3, 2: c2, 1: rem2 };
        }
      }
    }
  }

  const chosenIndices = [];
  if (bestCombo) {
    for (const val of [3, 2, 1]) {
      for (let i = 0; i < bestCombo[val]; i++) {
        chosenIndices.push(byVal[val][i]);
      }
    }
  } else {
    // Graceful fallback if exact subset unavailable: greedily pick without exceeding target
    let remaining = targetValue;
    for (const val of [3, 2, 1]) {
      for (const idx of byVal[val]) {
        if (remaining >= val) {
          chosenIndices.push(idx);
          remaining -= val;
        }
      }
    }
  }

  chosenIndices.sort((a, b) => b - a);
  const taken = [];
  for (const idx of chosenIndices) {
    taken.push(goldDeck.splice(idx, 1)[0]);
  }

  // Ensure full targetValue is always honored even in extreme deck exhaustion
  let sum = taken.reduce((acc, c) => acc + c.value, 0);
  while (sum < targetValue) {
    const chunk = Math.min(3, targetValue - sum);
    taken.push({ id: makeId('gold_extra'), value: chunk });
    sum += chunk;
  }

  return taken;
}

export class GameRoom {
  constructor(
    code,
    {
      onTurnTimeout = null,
      onGoldDraftTimeout = null,
      goldDraftIntroDelayMs = GOLD_DRAFT_INTRO_DELAY_MS,
    } = {}
  ) {
    this.code = code;
    this.createdAt = Date.now();
    this.phase = 'lobby'; // 'lobby' | 'playing' | 'gold_draft' | 'round_end' | 'game_over'
    this.options = {
      brokenNoGold: false,
      selfishDwarf: false,
      turnDurationSec: DEFAULT_TURN_DURATION_SEC,
    };
    this.players = [];
    this.round = 0;
    this.maxRounds = MAX_ROUNDS;
    this.startPlayerIndex = 0;
    this.currentPlayerIndex = 0;
    this.lastActionPlayerIndex = 0;

    this.turnEndsAt = null;
    this._turnTimer = null;
    this.onTurnTimeout = onTurnTimeout;

    this._goldDraftTimer = null;
    this.onGoldDraftTimeout = onGoldDraftTimeout;
    this.goldDraftIntroDelayMs = Math.max(0, Number(goldDraftIntroDelayMs) || 0);

    this.board = {};
    this.deck = [];
    this.discardCount = 0;
    this.goldDeck = [];
    this.unusedRole = null;

    this.goldDraft = null;
    this.roundSummary = null;
    this.endRoundVotes = new Set();
    this.actionLog = [];
    this.logSeq = 1;
  }

  clearTurnTimer() {
    if (this._turnTimer) {
      clearTimeout(this._turnTimer);
      this._turnTimer = null;
    }
    this.turnEndsAt = null;
  }

  clearGoldDraftTimer() {
    if (this._goldDraftTimer) {
      clearTimeout(this._goldDraftTimer);
      this._goldDraftTimer = null;
    }
    if (this.goldDraft) {
      this.goldDraft.pickStartsAt = null;
      this.goldDraft.pickEndsAt = null;
    }
  }

  clearAllTimers() {
    this.clearTurnTimer();
    this.clearGoldDraftTimer();
  }

  /**
   * Starts the fixed, mandatory 15-second server-authoritative timer for the current gold picker.
   * Completely independent of options.turnDurationSec (always active even if turns are "Sin límite").
   */
  _startGoldDraftTimer(durationMsOverride = null, { introDelayMs = 0 } = {}) {
    this.clearGoldDraftTimer();
    if (this.phase !== 'gold_draft' || !this.goldDraft) return;

    const hasOverride = typeof durationMsOverride === 'number' && durationMsOverride > 0;
    const durationMs = hasOverride
      ? durationMsOverride
      : GOLD_DRAFT_PICK_DURATION_SEC * 1000;
    const delayMs = hasOverride ? 0 : Math.max(0, Number(introDelayMs) || 0);

    const now = Date.now();
    const pickStartsAt = now + delayMs;
    const pickEndsAt = pickStartsAt + durationMs;

    this.goldDraft.pickDurationSec = GOLD_DRAFT_PICK_DURATION_SEC;
    this.goldDraft.pickStartsAt = pickStartsAt;
    this.goldDraft.pickEndsAt = pickEndsAt;

    this._goldDraftTimer = setTimeout(() => {
      this._handleGoldDraftTimeout();
    }, delayMs + durationMs);
    if (typeof this._goldDraftTimer.unref === 'function') {
      this._goldDraftTimer.unref();
    }
  }

  _handleGoldDraftTimeout() {
    this._goldDraftTimer = null;
    if (this.phase !== 'gold_draft' || !this.goldDraft) return;
    const events = this.autoPickGoldOnTimeout();
    if (events && typeof this.onGoldDraftTimeout === 'function') {
      this.onGoldDraftTimeout(this, events);
    }
  }

  /**
   * Server-authoritative gold draft timeout action: automatically assigns 1 random
   * available gold card to the active picker, logs it, and advances the draft.
   */
  autoPickGoldOnTimeout() {
    if (this.phase !== 'gold_draft' || !this.goldDraft) return null;
    if (this.goldDraft.availableCards.length === 0) {
      this.clearGoldDraftTimer();
      return null;
    }

    const pickerId = this.goldDraft.currentPickerId;
    const randIdx = crypto.randomInt(0, this.goldDraft.availableCards.length);
    const chosen = this.goldDraft.availableCards[randIdx];
    return this._applyGoldPick(pickerId, chosen.id, { timedOut: true });
  }

  _startTurnTimer(durationMsOverride = null) {
    this.clearTurnTimer();
    if (this.phase !== 'playing') return;

    const sec = this.options.turnDurationSec;
    const durationMs =
      typeof durationMsOverride === 'number' && durationMsOverride > 0
        ? durationMsOverride
        : sec > 0
        ? sec * 1000
        : 0;
    if (durationMs <= 0) return;

    this.turnEndsAt = Date.now() + durationMs;
    this._turnTimer = setTimeout(() => {
      this._handleTurnTimeout();
    }, durationMs);
    if (typeof this._turnTimer.unref === 'function') {
      this._turnTimer.unref();
    }
  }

  _handleTurnTimeout() {
    this._turnTimer = null;
    if (this.phase !== 'playing') {
      this.turnEndsAt = null;
      return;
    }
    const events = this.autoPassOnTimeout();
    if (events && typeof this.onTurnTimeout === 'function') {
      this.onTurnTimeout(this, events);
    }
  }

  /**
   * Server-authoritative timeout action: auto-pass by discarding 1 random card face-down
   * (or passing without discarding if hand is empty), drawing if deck remains, and advancing turn.
   */
  autoPassOnTimeout() {
    if (this.phase !== 'playing') return null;
    const player = this.getCurrentPlayer();
    if (!player) {
      this.clearTurnTimer();
      return null;
    }

    this.clearTurnTimer();
    this.lastActionPlayerIndex = this.currentPlayerIndex;

    let discarded = false;
    if (player.hand.length > 0) {
      const randIdx = crypto.randomInt(0, player.hand.length);
      player.hand.splice(randIdx, 1);
      this.discardCount++;
      discarded = true;
    }

    this.addLog(
      'timeout',
      `Tiempo agotado: ${player.name} pasó turno automáticamente.`,
      'timeout',
      { actorId: player.id, discarded }
    );

    const events = [
      {
        type: 'turn_timeout',
        actorId: player.id,
        actorName: player.name,
        discarded,
      },
    ];

    const endEvent = this._endTurnAndDraw(player);
    if (endEvent) events.push(endEvent);
    return events;
  }

  addLog(type, text, icon, meta = {}) {
    this.actionLog.push({
      id: this.logSeq++,
      timestamp: Date.now(),
      type,
      text,
      icon,
      ...meta,
    });
    if (this.actionLog.length > 120) {
      this.actionLog.shift();
    }
  }

  getPlayerById(playerId) {
    return this.players.find((p) => p.id === playerId) || null;
  }

  getPlayerByToken(token) {
    if (!token) return null;
    return this.players.find((p) => p.token === token) || null;
  }

  getPlayerBySocketId(socketId) {
    return this.players.find((p) => p.socketId === socketId) || null;
  }

  getCurrentPlayer() {
    return this.players[this.currentPlayerIndex] || null;
  }

  addPlayer(name, socketId) {
    if (this.phase !== 'lobby') {
      throw new Error('La partida ya comenzó. No puedes unirte como jugador nuevo.');
    }
    if (this.players.length >= MAX_PLAYERS) {
      throw new Error(`La sala está llena (máximo ${MAX_PLAYERS} jugadores).`);
    }

    const cleanName = String(name || '').trim().slice(0, 20);
    if (!cleanName) {
      throw new Error('Debes escribir un nombre válido.');
    }

    const duplicate = this.players.some(
      (p) => p.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      throw new Error('Ya existe un jugador con ese nombre en la sala.');
    }

    const usedColors = new Set(this.players.map((p) => p.avatarColor));
    const avatarColor =
      AVATAR_COLORS.find((c) => !usedColors.has(c)) ||
      AVATAR_COLORS[this.players.length % AVATAR_COLORS.length];

    const player = {
      id: makeId('p'),
      token: crypto.randomBytes(16).toString('hex'),
      name: cleanName,
      avatarColor,
      socketId,
      connected: true,
      isHost: this.players.length === 0,
      role: null,
      hand: [],
      brokenTools: [],
      goldCards: [],
      peekedGoals: {},
    };

    this.players.push(player);
    this.addLog('system', `${player.name} entró a la mina.`, 'door');
    return player;
  }

  reconnectPlayer(token, socketId) {
    const player = this.getPlayerByToken(token);
    if (!player) return null;
    player.socketId = socketId;
    const wasDisconnected = !player.connected;
    player.connected = true;
    if (wasDisconnected) {
      this.addLog('system', `${player.name} se reconectó.`, 'wifi');
    }
    return player;
  }

  markDisconnected(socketId) {
    const player = this.getPlayerBySocketId(socketId);
    if (!player) return null;
    player.connected = false;
    player.socketId = null;
    this.addLog('system', `${player.name} perdió conexión (esperando reconexión)...`, 'wifi_off');
    return player;
  }

  removePlayer(playerId) {
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return null;
    const [removed] = this.players.splice(idx, 1);

    if (removed.isHost && this.players.length > 0) {
      const nextHost = this.players.find((p) => p.connected) || this.players[0];
      nextHost.isHost = true;
      this.addLog('system', `${nextHost.name} es ahora el anfitrión.`, 'crown');
    }

    this.addLog('system', `${removed.name} salió de la sala.`, 'door');
    return removed;
  }

  updateOptions(actorId, newOptions) {
    const actor = this.getPlayerById(actorId);
    if (!actor || !actor.isHost) {
      throw new Error('Solo el anfitrión puede cambiar las reglas opcionales.');
    }
    if (this.phase !== 'lobby') {
      throw new Error('Las reglas opcionales solo pueden cambiarse en el lobby.');
    }
    if (typeof newOptions.brokenNoGold === 'boolean') {
      this.options.brokenNoGold = newOptions.brokenNoGold;
    }
    if (typeof newOptions.selfishDwarf === 'boolean') {
      this.options.selfishDwarf = newOptions.selfishDwarf;
    }
    if ('turnDurationSec' in newOptions) {
      const raw = newOptions.turnDurationSec;
      const normalized = raw === null || raw === 'unlimited' ? 0 : Number(raw);
      if (!ALLOWED_TURN_DURATIONS.includes(normalized)) {
        throw new Error('Duración de turno inválida. Elige 30s, 45s, 60s o Sin límite.');
      }
      this.options.turnDurationSec = normalized;
    }
  }

  startGame(actorId) {
    const actor = this.getPlayerById(actorId);
    if (!actor || !actor.isHost) {
      throw new Error('Solo el anfitrión puede iniciar la partida.');
    }
    if (this.phase !== 'lobby') {
      throw new Error('La partida ya está en curso.');
    }
    if (this.players.length < MIN_PLAYERS) {
      throw new Error(`Se necesitan al menos ${MIN_PLAYERS} jugadores para empezar.`);
    }

    // Shuffle player seats with Fisher-Yates (crypto.randomInt) before dealing Round 1
    this.players = shuffle(this.players);

    // Reset full match stats
    this.goldDeck = createGoldDeck();
    this.round = 0;
    this.startPlayerIndex = 0;
    for (const p of this.players) {
      p.goldCards = [];
    }
    this.actionLog = [];
    this.addLog('system', '¡Comienza la expedición! Partida de 3 rondas.', 'pickaxe');
    this.addLog(
      'round',
      `Orden de turnos: ${this.players.map((p) => p.name).join(' → ')}`,
      'dice',
      { turnOrder: this.players.map((p) => p.id) }
    );

    this.setupRound(1, 0);
  }

  setupRound(roundNumber, startingPlayerIndex) {
    this.clearGoldDraftTimer();
    this.round = roundNumber;
    this.phase = 'playing';
    this.goldDraft = null;
    this.roundSummary = null;
    this.endRoundVotes.clear();
    this.discardCount = 0;

    // 1. Setup board: Start at (0,0) and 3 hidden Goal cards at (8,-2), (8,0), (8,2)
    this.board = {};
    const startCard = createStartCard();
    this.board[coordKey(0, 0)] = { ...startCard, x: 0, y: 0 };

    const goals = createGoalCards();
    GOAL_COORDS.forEach(({ x, y, goalIndex }, i) => {
      this.board[coordKey(x, y)] = {
        ...goals[i],
        x,
        y,
        goalIndex,
      };
    });

    // 2. Shuffle & deal roles (always 1 role left unused face-down)
    const roleDeck = createRoleDeck(this.players.length, this.options);
    this.unusedRole = roleDeck.pop();

    // 3. Shuffle playable deck & deal initial hands
    this.deck = createPlayableDeck();
    const handSize = getInitialHandSize(this.players.length);

    this.players.forEach((p, idx) => {
      p.role = roleDeck[idx];
      p.brokenTools = [];
      p.peekedGoals = {};
      p.hand = this.deck.splice(0, handSize);
    });

    this.startPlayerIndex = startingPlayerIndex % this.players.length;
    this.currentPlayerIndex = this.startPlayerIndex;
    this.lastActionPlayerIndex = this.startPlayerIndex;

    const starter = this.players[this.currentPlayerIndex];
    this.addLog(
      'round',
      `Ronda ${this.round} de ${this.maxRounds} iniciada. Empieza ${starter.name}.`,
      'flag'
    );
    this._startTurnTimer();
  }

  /**
   * Validates active player turn and returns { player, card, cardIdx }.
   */
  _assertTurnAndCard(playerId, cardId) {
    if (this.phase !== 'playing') {
      throw new Error('No se pueden jugar cartas en esta fase.');
    }
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId) {
      throw new Error('No es tu turno.');
    }
    const cardIdx = current.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) {
      throw new Error('Esa carta no está en tu mano.');
    }
    return { player: current, card: current.hand[cardIdx], cardIdx };
  }

  playPathCard(playerId, { cardId, x, y, rotation = 0 }) {
    const { player, card, cardIdx } = this._assertTurnAndCard(playerId, cardId);

    if (card.kind !== 'path') {
      throw new Error('La carta seleccionada no es una carta de camino.');
    }
    if (player.brokenTools.length > 0) {
      const brokenNames = player.brokenTools.map((t) => TOOL_LABELS[t]).join(', ');
      throw new Error(`No puedes colocar caminos: tienes ${brokenNames} rota.`);
    }
    if (rotation !== 0 && rotation !== 180) {
      throw new Error('Solo se permite rotar 0° o 180°.');
    }
    if (!canPlacePathCard(this.board, card, x, y, rotation)) {
      throw new Error('Posición inválida: debe conectar al camino desde el inicio y encajar en todos los lados.');
    }

    // Remove card from hand and place on board
    player.hand.splice(cardIdx, 1);
    const placedTile = {
      ...card,
      x,
      y,
      rotation,
      isStart: false,
      isGoal: false,
      revealed: true,
      placedBy: player.id,
    };
    this.board[coordKey(x, y)] = placedTile;
    this.lastActionPlayerIndex = this.currentPlayerIndex;

    this.addLog(
      'path',
      `${player.name} colocó un ${card.connected ? 'túnel' : 'callejón sin salida'} en (${x}, ${y}).`,
      'tunnel',
      { actorId: player.id, x, y }
    );

    // Check if uninterrupted path from Start reaches any face-down Goal cards (supports chain reveals)
    const revealedGoals = [];
    let goldFound = false;

    let keepChecking = true;
    while (keepChecking) {
      keepChecking = false;
      const { reachedHiddenGoals } = computeBoardConnectivity(this.board);
      if (reachedHiddenGoals.length > 0) {
        for (const reached of reachedHiddenGoals) {
          const goalTile = this.board[reached.key];
          if (!goalTile || goalTile.revealed) continue;

          const rot = chooseGoalRevealRotation(
            this.board,
            goalTile,
            reached.x,
            reached.y,
            reached.entryDirs
          );
          goalTile.rotation = rot;
          goalTile.revealed = true;
          keepChecking = true;

          revealedGoals.push({
            x: goalTile.x,
            y: goalTile.y,
            goalIndex: goalTile.goalIndex,
            goalType: goalTile.goalType,
            rotation: goalTile.rotation,
            variant: goalTile.variant,
          });

          const goalLabel = GOAL_LABELS[goalTile.goalIndex] || 'meta';
          if (goalTile.goalType === 'gold') {
            goldFound = true;
            this.addLog(
              'gold_found',
              `¡${player.name} descubrió el TESORO DE ORO en la ${goalLabel}!`,
              'treasure',
              { actorId: player.id, x: goalTile.x, y: goalTile.y }
            );
          } else {
            this.addLog(
              'stone_found',
              `Se reveló la ${goalLabel}: ¡es solo piedra! La búsqueda continúa.`,
              'stone',
              { actorId: player.id, x: goalTile.x, y: goalTile.y }
            );
          }
        }
      }
    }

    const events = [
      {
        type: 'path_placed',
        actorId: player.id,
        actorName: player.name,
        x,
        y,
        rotation,
        connected: card.connected,
      },
    ];

    for (const rg of revealedGoals) {
      events.push({
        type: 'goal_revealed',
        actorId: player.id,
        actorName: player.name,
        ...rg,
      });
    }

    if (goldFound) {
      const endEvent = this._finishRoundWithTreasure(player);
      events.push(endEvent);
      return events;
    }

    const endEvent = this._endTurnAndDraw(player);
    if (endEvent) events.push(endEvent);
    return events;
  }

  playActionCard(playerId, { cardId, targetPlayerId, targetTool, x, y, goalIndex }) {
    const { player, card, cardIdx } = this._assertTurnAndCard(playerId, cardId);

    if (card.kind !== 'action') {
      throw new Error('La carta seleccionada no es una carta de acción.');
    }

    let actionEvent = null;

    if (card.actionType === 'sabotage') {
      const target = this.getPlayerById(targetPlayerId);
      if (!target) {
        throw new Error('Debes elegir un jugador objetivo válido.');
      }
      if (target.brokenTools.includes(card.tool)) {
        throw new Error(`${target.name} ya tiene ${TOOL_LABELS[card.tool]} rota.`);
      }
      if (target.brokenTools.length >= 3) {
        throw new Error(`${target.name} ya tiene las 3 herramientas rotas.`);
      }

      player.hand.splice(cardIdx, 1);
      this.discardCount++;
      target.brokenTools.push(card.tool);
      this.lastActionPlayerIndex = this.currentPlayerIndex;

      const label = TOOL_LABELS[card.tool].toLowerCase();
      const logMsg =
        target.id === player.id
          ? `${player.name} se rompió su propia herramienta (${label}).`
          : `${player.name} rompió la herramienta (${label}) de ${target.name}.`;

      this.addLog('sabotage', logMsg, `broken_${card.tool}`, {
        actorId: player.id,
        targetId: target.id,
        tool: card.tool,
      });

      actionEvent = {
        type: 'sabotage',
        actorId: player.id,
        actorName: player.name,
        targetId: target.id,
        targetName: target.name,
        tool: card.tool,
      };
    } else if (card.actionType === 'repair') {
      const target = this.getPlayerById(targetPlayerId);
      if (!target) {
        throw new Error('Debes elegir un jugador objetivo válido.');
      }
      const matchingBroken = card.tools.filter((t) => target.brokenTools.includes(t));
      if (matchingBroken.length === 0) {
        throw new Error(`${target.name} no tiene ninguna herramienta rota compatible con esta carta.`);
      }

      let toolToFix = targetTool;
      if (!toolToFix) {
        if (matchingBroken.length === 1) {
          toolToFix = matchingBroken[0];
        } else {
          throw new Error('Debes elegir cuál de las herramientas rotas quieres reparar.');
        }
      }
      if (!card.tools.includes(toolToFix) || !target.brokenTools.includes(toolToFix)) {
        throw new Error('La herramienta seleccionada no puede repararse con esta carta.');
      }

      player.hand.splice(cardIdx, 1);
      this.discardCount++;
      target.brokenTools = target.brokenTools.filter((t) => t !== toolToFix);
      this.lastActionPlayerIndex = this.currentPlayerIndex;

      const label = TOOL_LABELS[toolToFix].toLowerCase();
      const logMsg =
        target.id === player.id
          ? `${player.name} reparó su propia herramienta (${label}).`
          : `${player.name} reparó la herramienta (${label}) de ${target.name}.`;

      this.addLog('repair', logMsg, `repair_${toolToFix}`, {
        actorId: player.id,
        targetId: target.id,
        tool: toolToFix,
      });

      actionEvent = {
        type: 'repair',
        actorId: player.id,
        actorName: player.name,
        targetId: target.id,
        targetName: target.name,
        tool: toolToFix,
      };
    } else if (card.actionType === 'rockfall') {
      if (!Number.isInteger(x) || !Number.isInteger(y)) {
        throw new Error('Coordenadas inválidas para Derrumbamiento.');
      }
      const k = coordKey(x, y);
      const tile = this.board[k];
      if (!tile) {
        throw new Error('No hay ninguna carta de camino en esa casilla.');
      }
      if (tile.isStart || tile.isGoal) {
        throw new Error('No puedes destruir la carta de inicio ni las cartas de fin.');
      }

      player.hand.splice(cardIdx, 1);
      this.discardCount += 2; // rockfall card + destroyed path card
      delete this.board[k];
      this.lastActionPlayerIndex = this.currentPlayerIndex;

      this.addLog(
        'rockfall',
        `${player.name} provocó un derrumbamiento en (${x}, ${y}).`,
        'rockfall',
        { actorId: player.id, x, y }
      );

      actionEvent = {
        type: 'rockfall',
        actorId: player.id,
        actorName: player.name,
        x,
        y,
      };
    } else if (card.actionType === 'map') {
      const goalSpec = GOAL_COORDS.find((g) => g.goalIndex === goalIndex);
      if (!goalSpec) {
        throw new Error('Debes elegir una de las 3 cartas de fin.');
      }
      const goalTile = this.board[coordKey(goalSpec.x, goalSpec.y)];
      if (!goalTile || !goalTile.isGoal) {
        throw new Error('Carta de fin no encontrada.');
      }
      if (goalTile.revealed) {
        throw new Error('Esa carta de fin ya está revelada.');
      }

      player.hand.splice(cardIdx, 1);
      this.discardCount++;
      this.lastActionPlayerIndex = this.currentPlayerIndex;

      // Persist private peek knowledge for this player only (survives reconnect!)
      player.peekedGoals[goalIndex] = {
        goalIndex,
        goalType: goalTile.goalType,
        variant: goalTile.variant,
      };

      const goalLabel = GOAL_LABELS[goalIndex];
      this.addLog('map', `${player.name} usó un Mapa en la ${goalLabel}.`, 'map', {
        actorId: player.id,
        goalIndex,
      });

      actionEvent = {
        type: 'map_used',
        actorId: player.id,
        actorName: player.name,
        goalIndex,
        x: goalSpec.x,
        y: goalSpec.y,
        // Private payload stripped by server before sending to other players!
        privatePayload: {
          recipientId: player.id,
          goalIndex,
          goalType: goalTile.goalType,
          variant: goalTile.variant,
        },
      };
    } else {
      throw new Error('Tipo de acción desconocido.');
    }

    const events = [actionEvent];
    const endEvent = this._endTurnAndDraw(player);
    if (endEvent) events.push(endEvent);
    return events;
  }

  discardCard(playerId, { cardId }) {
    const { player, cardIdx } = this._assertTurnAndCard(playerId, cardId);

    // Discard face-down: nobody sees what card was discarded!
    player.hand.splice(cardIdx, 1);
    this.discardCount++;
    this.lastActionPlayerIndex = this.currentPlayerIndex;

    this.addLog('discard', `${player.name} descartó una carta boca abajo y pasó.`, 'discard', {
      actorId: player.id,
    });

    const events = [
      {
        type: 'discarded',
        actorId: player.id,
        actorName: player.name,
      },
    ];
    const endEvent = this._endTurnAndDraw(player);
    if (endEvent) events.push(endEvent);
    return events;
  }

  _endTurnAndDraw(actor) {
    // Draw 1 card from deck if any remain
    if (this.deck.length > 0) {
      actor.hand.push(this.deck.pop());
    }

    // Check if deck is empty AND all players have 0 cards -> Saboteadores win!
    const anyCardsLeft = this.players.some((p) => p.hand.length > 0);
    if (this.deck.length === 0 && !anyCardsLeft) {
      return this._finishRoundWithoutTreasure();
    }

    // Advance clockwise to next player who still has cards
    const n = this.players.length;
    for (let step = 1; step <= n; step++) {
      const nextIdx = (this.currentPlayerIndex + step) % n;
      if (this.players[nextIdx].hand.length > 0) {
        this.currentPlayerIndex = nextIdx;
        break;
      }
    }

    this._startTurnTimer();
    return null;
  }

  _buildRoleReveals() {
    return this.players.map((p) => ({
      playerId: p.id,
      name: p.name,
      avatarColor: p.avatarColor,
      role: p.role,
      roleLabel: ROLE_LABELS[p.role],
      brokenTools: [...p.brokenTools],
    }));
  }

  _finishRoundWithTreasure(connector) {
    this.clearTurnTimer();
    this.clearGoldDraftTimer();
    this.endRoundVotes.clear();

    const winningPath = findShortestPathToGold(this.board);

    // Optional Rule 2: Selfish Dwarf wins alone if THEY made the final connection!
    if (this.options.selfishDwarf && connector.role === ROLES.SELFISH) {
      const awarded = takeGoldCardsForValue(this.goldDeck, 4);
      connector.goldCards.push(...awarded);

      const awardedMap = {};
      awardedMap[connector.id] = { count: awarded.length, knownValue: 4 };

      this.phase = 'round_end';
      this.roundSummary = {
        round: this.round,
        winnerTeam: 'selfish',
        title: `¡${connector.name} (Enano Egoísta) se queda con el tesoro!`,
        subtitle: `${connector.name} conectó el tesoro y reclama 4 pepitas de oro en solitario. Nadie más recibe oro.`,
        connectorId: connector.id,
        connectorName: connector.name,
        unusedRole: this.unusedRole,
        roleReveals: this._buildRoleReveals(),
        goldAwardedThisRound: awardedMap,
        winningPath,
        unreachedGoldGoal: null,
      };

      this.addLog(
        'round_end',
        `Ronda ${this.round}: ¡${connector.name} (Enano Egoísta) gana 4 pepitas en solitario!`,
        'crown'
      );

      return {
        type: 'round_ended',
        winnerTeam: 'selfish',
        round: this.round,
        winningPath,
      };
    }

    // Standard Miner Victory!
    const n = this.players.length;
    const connectorIdx = this.players.findIndex((p) => p.id === connector.id);

    // Build counter-clockwise (antihorario) order of eligible Miners starting from connector
    const eligiblePlayerIds = [];
    const excludedBrokenIds = [];
    const excludedSelfishIds = [];

    for (let offset = 0; offset < n; offset++) {
      const idx = (connectorIdx - offset + n) % n;
      const p = this.players[idx];
      if (p.role === ROLES.SELFISH) {
        excludedSelfishIds.push(p.id);
        continue;
      }
      if (p.role !== ROLES.MINER) continue;
      if (this.options.brokenNoGold && p.brokenTools.length > 0) {
        excludedBrokenIds.push(p.id);
        continue;
      }
      eligiblePlayerIds.push(p.id);
    }

    const cardsToDraw = n === 10 ? 9 : n;
    const drawnGold = this.goldDeck.splice(0, Math.min(cardsToDraw, this.goldDeck.length));

    // Edge case: no eligible miners (e.g., brokenNoGold ON and all miners were broken when a saboteador connected)
    if (eligiblePlayerIds.length === 0 || drawnGold.length === 0) {
      this.goldDeck.push(...drawnGold);
      this.goldDeck = shuffle(this.goldDeck);
      this.phase = 'round_end';
      this.roundSummary = {
        round: this.round,
        winnerTeam: 'miners',
        title: '¡Los Mineros alcanzaron el tesoro!',
        subtitle: 'Sin embargo, ningún minero cumplió las condiciones para recibir oro esta ronda.',
        connectorId: connector.id,
        connectorName: connector.name,
        unusedRole: this.unusedRole,
        roleReveals: this._buildRoleReveals(),
        goldAwardedThisRound: {},
        winningPath,
        unreachedGoldGoal: null,
      };
      this.addLog(
        'round_end',
        `Ronda ${this.round}: Tesoro alcanzado, pero ningún minero era elegible para el oro.`,
        'treasure'
      );
      return {
        type: 'round_ended',
        winnerTeam: 'miners',
        round: this.round,
        winningPath,
      };
    }

    // Start interactive private Gold Draft in counter-clockwise order with fixed 15s timer!
    this.phase = 'gold_draft';
    this.goldDraft = {
      winnerTeam: 'miners',
      connectorId: connector.id,
      connectorName: connector.name,
      eligiblePlayerIds,
      excludedBrokenIds,
      excludedSelfishIds,
      currentEligibleIdx: 0,
      currentPickerId: eligiblePlayerIds[0],
      availableCards: drawnGold,
      totalToDistribute: drawnGold.length,
      pickedCount: 0,
      awardedCounts: Object.fromEntries(eligiblePlayerIds.map((id) => [id, 0])),
      pickDurationSec: GOLD_DRAFT_PICK_DURATION_SEC,
      pickStartsAt: null,
      pickEndsAt: null,
    };

    this._startGoldDraftTimer(null, { introDelayMs: this.goldDraftIntroDelayMs });

    this.roundSummary = {
      round: this.round,
      winnerTeam: 'miners',
      title: '¡Victoria de los Mineros!',
      subtitle: `${connector.name} conectó el tesoro. Reparto de ${drawnGold.length} cartas de oro en sentido antihorario.`,
      connectorId: connector.id,
      connectorName: connector.name,
      unusedRole: this.unusedRole,
      roleReveals: this._buildRoleReveals(),
      goldAwardedThisRound: {},
      winningPath,
      unreachedGoldGoal: null,
    };

    this.addLog(
      'round_end',
      `Ronda ${this.round}: ¡Ganan los Mineros! Comienza el reparto secreto de ${drawnGold.length} cartas de oro.`,
      'treasure'
    );

    return {
      type: 'gold_draft_started',
      winnerTeam: 'miners',
      round: this.round,
      currentPickerId: this.goldDraft.currentPickerId,
      winningPath,
    };
  }

  pickGoldCard(playerId, { goldCardId }) {
    if (this.phase !== 'gold_draft' || !this.goldDraft) {
      throw new Error('No hay un reparto de oro activo en este momento.');
    }
    if (this.goldDraft.currentPickerId !== playerId) {
      throw new Error('No es tu turno para elegir carta de oro.');
    }

    const cardIdx = this.goldDraft.availableCards.findIndex((c) => c.id === goldCardId);
    if (cardIdx === -1) {
      throw new Error('Carta de oro no válida.');
    }

    return this._applyGoldPick(playerId, goldCardId, { timedOut: false });
  }

  _applyGoldPick(playerId, goldCardId, { timedOut = false } = {}) {
    if (this.phase !== 'gold_draft' || !this.goldDraft) {
      throw new Error('No hay un reparto de oro activo en este momento.');
    }
    const cardIdx = this.goldDraft.availableCards.findIndex((c) => c.id === goldCardId);
    if (cardIdx === -1) {
      throw new Error('Carta de oro no válida.');
    }

    this.clearGoldDraftTimer();

    const picker = this.getPlayerById(playerId);
    const [chosen] = this.goldDraft.availableCards.splice(cardIdx, 1);
    picker.goldCards.push(chosen);
    this.goldDraft.pickedCount++;
    this.goldDraft.awardedCounts[playerId] = (this.goldDraft.awardedCounts[playerId] || 0) + 1;

    if (timedOut) {
      this.addLog(
        'gold_timeout',
        `Tiempo agotado: ${picker.name} recibió una carta de oro al azar.`,
        'timeout',
        { actorId: picker.id, autoRandom: true }
      );
    } else {
      this.addLog(
        'gold_pick',
        `${picker.name} tomó una carta de oro en secreto.`,
        'gold',
        { actorId: picker.id }
      );
    }

    const events = [
      {
        type: timedOut ? 'gold_pick_timeout' : 'gold_picked',
        actorId: picker.id,
        actorName: picker.name,
        remainingCount: this.goldDraft.availableCards.length,
      },
    ];

    if (this.goldDraft.availableCards.length === 0) {
      // Distribution complete!
      const awardedMap = {};
      for (const [pid, count] of Object.entries(this.goldDraft.awardedCounts)) {
        awardedMap[pid] = { count, knownValue: null }; // Values remain secret!
      }
      this.roundSummary.goldAwardedThisRound = awardedMap;
      this.goldDraft = null;
      this.phase = 'round_end';

      events.push({
        type: 'round_ended',
        winnerTeam: 'miners',
        round: this.round,
        fromGoldDraft: true,
      });
    } else {
      this.goldDraft.currentEligibleIdx =
        (this.goldDraft.currentEligibleIdx + 1) % this.goldDraft.eligiblePlayerIds.length;
      this.goldDraft.currentPickerId =
        this.goldDraft.eligiblePlayerIds[this.goldDraft.currentEligibleIdx];
      this._startGoldDraftTimer();
    }

    return events;
  }

  /**
   * Unanimous agreement to end the current round early ONLY when the reserve deck is empty (0 cards).
   * Any player can toggle (cast or cancel) their vote at any time while deck.length === 0.
   * When ALL players in the room agree, remaining hands are discarded and Saboteadores win normally.
   */
  toggleEndRoundVote(playerId) {
    if (this.phase !== 'playing') {
      throw new Error('Solo se puede acordar el fin de ronda durante una ronda activa.');
    }
    if (this.deck.length > 0) {
      throw new Error('Solo se puede acordar el fin de ronda cuando el mazo está vacío.');
    }
    const player = this.getPlayerById(playerId);
    if (!player) {
      throw new Error('Jugador no encontrado en la sala.');
    }

    if (this.endRoundVotes.has(playerId)) {
      this.endRoundVotes.delete(playerId);
      return [
        {
          type: 'end_round_vote_updated',
          actorId: player.id,
          actorName: player.name,
          voted: false,
          voteCount: this.endRoundVotes.size,
          totalPlayers: this.players.length,
        },
      ];
    }

    this.endRoundVotes.add(playerId);

    const allVoted =
      this.players.length > 0 &&
      this.players.every((p) => this.endRoundVotes.has(p.id));

    if (!allVoted) {
      return [
        {
          type: 'end_round_vote_updated',
          actorId: player.id,
          actorName: player.name,
          voted: true,
          voteCount: this.endRoundVotes.size,
          totalPlayers: this.players.length,
        },
      ];
    }

    // Unanimous agreement reached: discard all remaining hands & close round for Saboteadores
    let discardedCards = 0;
    for (const p of this.players) {
      discardedCards += p.hand.length;
      p.hand = [];
    }
    this.discardCount += discardedCards;
    this.endRoundVotes.clear();

    this.addLog(
      'end_round_agreed',
      'Todos acordaron terminar la ronda (sin ruta posible)',
      'white_flag',
      { discardedCards }
    );

    const endEvent = this._finishRoundWithoutTreasure({ agreedEnd: true });
    return [
      {
        type: 'end_round_agreed',
        round: this.round,
        discardedCards,
      },
      endEvent,
    ];
  }

  _finishRoundWithoutTreasure({ agreedEnd = false } = {}) {
    this.clearTurnTimer();
    this.clearGoldDraftTimer();
    this.endRoundVotes.clear();

    // Automatically reveal the goal card containing the unreached treasure so everyone sees where it was
    let unreachedGoldGoal = null;
    const goldGoalTile = Object.values(this.board).find(
      (tile) => tile && tile.isGoal && tile.goalType === 'gold'
    );
    if (goldGoalTile) {
      if (!goldGoalTile.revealed) {
        goldGoalTile.revealed = true;
        goldGoalTile.rotation = 0;
        goldGoalTile.unreached = true;
      }
      unreachedGoldGoal = {
        x: goldGoalTile.x,
        y: goldGoalTile.y,
        goalIndex: goldGoalTile.goalIndex,
      };
    }

    const saboteadores = this.players.filter((p) => p.role === ROLES.SABOTEADOR);
    const payout = getSaboteadorPayout(saboteadores.length);
    const awardedMap = {};

    for (const sab of saboteadores) {
      const cards = takeGoldCardsForValue(this.goldDeck, payout);
      sab.goldCards.push(...cards);
      awardedMap[sab.id] = { count: cards.length, knownValue: payout };
    }

    this.phase = 'round_end';
    if (saboteadores.length === 0) {
      this.roundSummary = {
        round: this.round,
        winnerTeam: 'none',
        title: agreedEnd
          ? 'Fin de ronda acordado — ¡Sin saboteadores en juego!'
          : 'Se agotaron las cartas — ¡Sin saboteadores en juego!',
        subtitle: agreedEnd
          ? 'Todos acordaron terminar la ronda, pero la carta de Saboteador quedó fuera esta ronda. Nadie recibe oro.'
          : 'No se alcanzó el tesoro, pero la carta de Saboteador quedó fuera esta ronda. Nadie recibe oro.',
        connectorId: null,
        connectorName: null,
        unusedRole: this.unusedRole,
        roleReveals: this._buildRoleReveals(),
        goldAwardedThisRound: {},
        winningPath: [],
        unreachedGoldGoal,
      };
      this.addLog(
        'round_end',
        `Ronda ${this.round}: Sin cartas y sin saboteadores en mesa. Nadie recibe oro.`,
        'stone'
      );
    } else {
      const names = saboteadores.map((s) => s.name).join(', ');
      this.roundSummary = {
        round: this.round,
        winnerTeam: 'saboteadores',
        title: '¡Victoria de los Saboteadores!',
        subtitle: agreedEnd
          ? `Todos acordaron terminar la ronda y se descartaron las manos restantes. ${names} reciben ${payout} pepitas de oro cada uno.`
          : `Se agotaron todas las cartas. ${names} reciben ${payout} pepitas de oro cada uno.`,
        connectorId: null,
        connectorName: null,
        unusedRole: this.unusedRole,
        roleReveals: this._buildRoleReveals(),
        goldAwardedThisRound: awardedMap,
        winningPath: [],
        unreachedGoldGoal,
      };
      this.addLog(
        'round_end',
        `Ronda ${this.round}: ¡Ganan los Saboteadores (${names})! +${payout} pepitas c/u.`,
        'saboteador'
      );
    }

    return {
      type: 'round_ended',
      winnerTeam: saboteadores.length > 0 ? 'saboteadores' : 'none',
      round: this.round,
      unreachedGoldGoal,
    };
  }

  /**
   * Host advances from round_end to next round (or final podium after round 3).
   */
  advanceAfterRound(actorId) {
    const actor = this.getPlayerById(actorId);
    if (!actor || !actor.isHost) {
      throw new Error('Solo el anfitrión puede continuar.');
    }
    if (this.phase !== 'round_end') {
      throw new Error('La ronda aún no ha terminado.');
    }

    if (this.round >= this.maxRounds) {
      this.clearAllTimers();
      this.phase = 'game_over';
      this.addLog('game_over', '¡Fin de la partida! Se revelan las pepitas de oro acumuladas.', 'trophy');
      return [{ type: 'game_over' }];
    }

    // Next round starts with the player to the left (next clockwise) of who played the last card
    const nextStarterIndex = (this.lastActionPlayerIndex + 1) % this.players.length;
    this.setupRound(this.round + 1, nextStarterIndex);
    return [{ type: 'round_started', round: this.round }];
  }

  /**
   * Host safety action: if the active player or gold picker is disconnected,
   * auto-pass their turn (discard 1 random card) or auto-pick a random gold card so the room never stalls.
   */
  forceAdvanceDisconnected(actorId) {
    const actor = this.getPlayerById(actorId);
    if (!actor || !actor.isHost) {
      throw new Error('Solo el anfitrión puede usar esta acción.');
    }

    if (this.phase === 'playing') {
      const current = this.getCurrentPlayer();
      if (!current || current.connected) {
        throw new Error('El jugador activo está conectado.');
      }
      if (current.hand.length === 0) {
        throw new Error('El jugador no tiene cartas.');
      }
      const randomCard = current.hand[0];
      return this.discardCard(current.id, { cardId: randomCard.id });
    }

    if (this.phase === 'gold_draft' && this.goldDraft) {
      const picker = this.getPlayerById(this.goldDraft.currentPickerId);
      if (!picker || picker.connected) {
        throw new Error('El jugador que elige oro está conectado.');
      }
      // Auto-pick highest available card for the disconnected teammate
      const best = [...this.goldDraft.availableCards].sort((a, b) => b.value - a.value)[0];
      return this.pickGoldCard(picker.id, { goldCardId: best.id });
    }

    throw new Error('No hay ningún turno bloqueado por desconexión.');
  }

  returnToLobby(actorId) {
    const actor = this.getPlayerById(actorId);
    if (!actor || !actor.isHost) {
      throw new Error('Solo el anfitrión puede reiniciar la partida.');
    }
    this.clearAllTimers();
    this.phase = 'lobby';
    this.round = 0;
    this.board = {};
    this.deck = [];
    this.discardCount = 0;
    this.goldDeck = [];
    this.goldDraft = null;
    this.roundSummary = null;
    this.endRoundVotes.clear();
    this.unusedRole = null;
    for (const p of this.players) {
      p.role = null;
      p.hand = [];
      p.brokenTools = [];
      p.goldCards = [];
      p.peekedGoals = {};
    }
    this.addLog('system', 'La sala regresó al lobby para una nueva partida.', 'flag');
  }

  getFinalStandings() {
    if (this.phase !== 'game_over') return null;
    const rows = this.players.map((p) => {
      const totalGold = p.goldCards.reduce((sum, c) => sum + c.value, 0);
      return {
        id: p.id,
        name: p.name,
        avatarColor: p.avatarColor,
        totalGold,
        goldCards: p.goldCards.map((c) => c.value).sort((a, b) => b - a),
        lastRole: p.role,
      };
    });
    rows.sort((a, b) => b.totalGold - a.totalGold || b.goldCards.length - a.goldCards.length);
    const maxGold = rows.length > 0 ? rows[0].totalGold : 0;
    return rows.map((r) => ({
      ...r,
      isWinner: r.totalGold === maxGold,
    }));
  }

  /**
   * Builds a strictly sanitized, anti-cheat state snapshot for a specific player.
   * Never leaks hidden roles, other hands, secret gold totals, or unrevealed goal identities.
   */
  getStateForPlayer(playerId) {
    const viewer = this.getPlayerById(playerId);
    const revealRolesNow =
      this.phase === 'gold_draft' || this.phase === 'round_end' || this.phase === 'game_over';
    const revealGoldTotalsNow = this.phase === 'game_over';

    // Sanitize board tiles
    const sanitizedBoard = {};
    for (const [k, tile] of Object.entries(this.board)) {
      if (tile.isGoal && !tile.revealed) {
        const peekInfo = viewer?.peekedGoals?.[tile.goalIndex] || null;
        sanitizedBoard[k] = {
          id: tile.id,
          x: tile.x,
          y: tile.y,
          kind: 'path',
          isStart: false,
          isGoal: true,
          goalIndex: tile.goalIndex,
          revealed: false,
          peekedByMe: Boolean(peekInfo),
          peekedGoalType: peekInfo ? peekInfo.goalType : null,
          peekedVariant: peekInfo ? peekInfo.variant : null,
        };
      } else {
        sanitizedBoard[k] = {
          id: tile.id,
          x: tile.x,
          y: tile.y,
          kind: tile.kind,
          variant: tile.variant,
          openings: tile.openings,
          connected: tile.connected,
          rotation: tile.rotation || 0,
          isStart: Boolean(tile.isStart),
          isGoal: Boolean(tile.isGoal),
          goalIndex: tile.goalIndex ?? null,
          goalType: tile.isGoal ? tile.goalType : null,
          revealed: true,
          unreached: Boolean(tile.unreached),
        };
      }
    }

    const sanitizedPlayers = this.players.map((p, idx) => ({
      id: p.id,
      name: p.name,
      seatIndex: idx,
      avatarColor: p.avatarColor,
      connected: p.connected,
      isHost: p.isHost,
      handCount: p.hand.length,
      brokenTools: [...p.brokenTools],
      goldCardCount: p.goldCards.length,
      role: revealRolesNow ? p.role : null,
      totalGold: revealGoldTotalsNow
        ? p.goldCards.reduce((sum, c) => sum + c.value, 0)
        : null,
      goldCards: revealGoldTotalsNow ? p.goldCards.map((c) => c.value) : null,
    }));

    let sanitizedDraft = null;
    if (this.goldDraft) {
      const isMyPick = this.goldDraft.currentPickerId === playerId;
      sanitizedDraft = {
        winnerTeam: this.goldDraft.winnerTeam,
        connectorId: this.goldDraft.connectorId,
        connectorName: this.goldDraft.connectorName,
        eligiblePlayerIds: this.goldDraft.eligiblePlayerIds,
        excludedBrokenIds: this.goldDraft.excludedBrokenIds,
        excludedSelfishIds: this.goldDraft.excludedSelfishIds,
        currentPickerId: this.goldDraft.currentPickerId,
        availableCount: this.goldDraft.availableCards.length,
        totalToDistribute: this.goldDraft.totalToDistribute,
        pickedCount: this.goldDraft.pickedCount,
        awardedCounts: this.goldDraft.awardedCounts,
        pickDurationSec: this.goldDraft.pickDurationSec,
        pickStartsAt: this.goldDraft.pickStartsAt,
        pickEndsAt: this.goldDraft.pickEndsAt,
        // ONLY the active picking miner sees the gold card values!
        availableCards: isMyPick ? this.goldDraft.availableCards : null,
      };
    }

    const currentPlayer = this.getCurrentPlayer();

    return {
      roomCode: this.code,
      phase: this.phase,
      options: { ...this.options },
      round: this.round,
      maxRounds: this.maxRounds,
      deckCount: this.deck.length,
      discardCount: this.discardCount,
      currentPlayerId: this.phase === 'playing' && currentPlayer ? currentPlayer.id : null,
      currentPlayerIndex: this.currentPlayerIndex,
      serverNow: Date.now(),
      turnEndsAt: this.phase === 'playing' ? this.turnEndsAt : null,
      turnDurationSec: this.options.turnDurationSec,
      endRoundVote: {
        active: this.phase === 'playing' && this.deck.length === 0,
        votedPlayerIds: Array.from(this.endRoundVotes),
        voteCount: this.endRoundVotes.size,
        totalPlayers: this.players.length,
        myVote: viewer ? this.endRoundVotes.has(viewer.id) : false,
      },
      roleDistributionPreview: ROLE_DISTRIBUTION[Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, this.players.length))],
      players: sanitizedPlayers,
      board: sanitizedBoard,
      goldDraft: sanitizedDraft,
      roundSummary: this.roundSummary,
      finalStandings: this.getFinalStandings(),
      actionLog: this.actionLog,
      me: viewer
        ? {
            id: viewer.id,
            name: viewer.name,
            isHost: viewer.isHost,
            avatarColor: viewer.avatarColor,
            role: viewer.role,
            hand: viewer.hand,
            brokenTools: [...viewer.brokenTools],
            goldCards: viewer.goldCards,
            totalGold: viewer.goldCards.reduce((sum, c) => sum + c.value, 0),
            peekedGoals: viewer.peekedGoals,
          }
        : null,
    };
  }
}
