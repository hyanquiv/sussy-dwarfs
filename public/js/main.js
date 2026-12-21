import { sound } from './audio.js';
import { BoardController } from './board.js';
import { getValidActionTargets, getValidPlacementsClient } from './boardRules.js';
import { describeCard, GOAL_NAMES, ROLE_INFO, TOOL_NAMES, TOOLS } from './constants.js';
import {
  showToast,
  spawnDefeatDustFall,
  spawnDustBurstAt,
  spawnFlyingTool,
  spawnGoldExplosion,
  spawnGoldPathSparkle,
  spawnMapEyeAt,
  spawnRockfallAt,
  spawnTreasureArrivalBurst,
  spawnUnreachedCrimsonDust,
} from './effects.js';
import {
  closeDialog,
  closeRulesModal,
  hideRoundModal,
  openRulesModal,
  renderRoundOrGameOverModal,
  resetRoundFlipTracker,
  restoreRoundOverlay,
  showConfirmDialog,
  showMapPeekModal,
  showToolChoiceDialog,
} from './modals.js';
import {
  renderCardSvg,
  renderIconSvg,
  renderRoleCardSvg,
  renderToolSvg,
} from './svg.js';

// ---------------------------------------------------------------------------
// Resilient session storage for reconnects over tunnels & page reloads
// ---------------------------------------------------------------------------
const SESSION_KEY = 'sussy_dwarfs_session_v1';

function saveSession(session) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {}
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {}
}

// ---------------------------------------------------------------------------
// Relative Socket.IO connection (NO hardcoded host/port — Tunnel/Proxy ready!)
// ---------------------------------------------------------------------------
const socket = io({
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 800,
  reconnectionDelayMax: 4000,
});

// ---------------------------------------------------------------------------
// Application State
// ---------------------------------------------------------------------------
let gameState = null;
let selectedCardId = null;
let selectedRotation = 0; // 0 or 180
let identityLockedVisible = false;
let identityHoldActive = false;
let lastSeenLogId = 0;
let lastTurnPlayerId = null;
let lastRoundNum = 0;

// Turn timer & mechanical tick-tock state (calibrated to server's turnEndsAt)
let localTurnEndsAt = null;
let turnTotalDurationMs = 0;
let lastServerTurnEndsAt = null;
let turnTimerInterval = null;
let lastClockTickKey = null;
let suppressClockUntilState = false;

// Fixed 15s Gold Draft timer state (independent of turn timer)
let localGoldPickEndsAt = null;
let goldPickTotalDurationMs = 15000;
let lastServerGoldPickEndsAt = null;
let goldDraftTimerInterval = null;
let lastGoldClockTickKey = null;
let suppressGoldClockUntilState = false;

// Round-end board closing animation sequence state (~2.7s before opening modal)
let roundEndSequenceActive = false;
let lastAnimatedRoundEndNum = 0;

// DOM Refs
const viewWelcome = document.getElementById('view-welcome');
const viewLobby = document.getElementById('view-lobby');
const viewGame = document.getElementById('view-game');
const tooltipEl = document.getElementById('card-tooltip');
const logDrawerEl = document.getElementById('log-drawer');

// Initialize static crest & button icons
document.getElementById('welcome-crest').innerHTML = renderToolSvg('pickaxe', { size: 40, tone: 'amber' });
document.getElementById('hud-deck-icon').innerHTML = renderIconSvg('deck', 20);
document.getElementById('log-icon-slot').innerHTML = renderIconSvg('log', 18);
document.getElementById('hold-eye-icon').innerHTML = renderIconSvg('eye', 22);
const turnClockIconEl = document.getElementById('turn-panel-clock-icon');
if (turnClockIconEl) turnClockIconEl.innerHTML = renderIconSvg('clock', 16);
syncAudioControls();
syncIdentityLockIcon();
syncLogToggleButton();

// Check ?room=XXXX invite parameter in URL
const urlParams = new URLSearchParams(window.location.search);
const inviteRoomCode = urlParams.get('room');
if (inviteRoomCode) {
  document.getElementById('input-room-code').value = inviteRoomCode.toUpperCase().slice(0, 6);
}

// ---------------------------------------------------------------------------
// Board Controller
// ---------------------------------------------------------------------------
const boardController = new BoardController(
  document.getElementById('board-viewport'),
  document.getElementById('board-world'),
  document.getElementById('board-grid'),
  document.getElementById('board-rotate-hint'),
  {
    onPlacePath: (x, y) => handlePlacePath(x, y),
    onRockfallTile: (x, y) => handleRockfallClick(x, y),
    onMapGoal: (goalIndex) => handleMapGoalClick(goalIndex),
    onRotateRequest: () => rotateSelectedCard(),
  }
);

document.getElementById('btn-zoom-in').addEventListener('click', () => boardController.zoomBy(1.18));
document.getElementById('btn-zoom-out').addEventListener('click', () => boardController.zoomBy(0.84));
document.getElementById('btn-zoom-reset').addEventListener('click', () => {
  if (gameState?.board) boardController.centerBoard(gameState.board);
});

// ---------------------------------------------------------------------------
// Socket Connection & Resilient Auto-Reconnect
// ---------------------------------------------------------------------------
function updateConnectionIndicator(status, label) {
  const welcomeStatus = document.getElementById('welcome-conn-status');
  const hudDot = document.getElementById('hud-conn-dot');
  const dotClass = status === 'ok' ? 'dot-ok' : status === 'warn' ? 'dot-warn' : 'dot-err';
  welcomeStatus.innerHTML = `<span class="dot ${dotClass}"></span> ${label}`;
  hudDot.innerHTML = `<span class="dot ${dotClass}"></span>`;
  hudDot.title = label;
}

socket.on('connect', () => {
  updateConnectionIndicator('ok', 'Conectado');
  const saved = loadSession();
  if (saved?.roomCode && saved?.token) {
    socket.emit('room:reconnect', { roomCode: saved.roomCode, token: saved.token }, (res) => {
      if (res?.ok) {
        saveSession({ roomCode: res.roomCode, playerId: res.playerId, token: res.token });
      } else {
        clearSession();
        showView('welcome');
      }
    });
  }
});

socket.on('disconnect', () => {
  stopTurnTimerLoop();
  stopGoldDraftTimerLoop();
  updateConnectionIndicator('warn', 'Reconectando al túnel...');
});

socket.on('connect_error', () => {
  updateConnectionIndicator('err', 'Sin conexión — reintentando...');
});

socket.on('room:kicked', ({ reason }) => {
  stopTurnTimerLoop();
  stopGoldDraftTimerLoop();
  roundEndSequenceActive = false;
  lastAnimatedRoundEndNum = 0;
  boardController.clearRoundEndEffects();
  clearSession();
  gameState = null;
  selectedCardId = null;
  hideRoundModal();
  showView('welcome');
  showToast(reason || 'Has salido de la sala.', 'error', 4500);
});

socket.on('game:state', (state) => {
  const prevPhase = gameState?.phase;
  const prevRound = gameState?.round || 0;
  gameState = state;

  // Reset board view, round-end visual FX & flip trackers on fresh round start
  if (state.round !== prevRound && state.phase === 'playing') {
    resetRoundFlipTracker();
    roundEndSequenceActive = false;
    boardController.clearRoundEndEffects();
    boardController.hasCenteredOnce = false;
    selectedCardId = null;
    selectedRotation = 0;
  } else if (state.phase === 'playing' && prevPhase && prevPhase !== 'playing') {
    roundEndSequenceActive = false;
    boardController.clearRoundEndEffects();
  }

  // Clear selected card if no longer in hand or no longer our turn
  if (selectedCardId) {
    const stillHave = state.me?.hand?.some((c) => c.id === selectedCardId);
    const isMyTurn = state.phase === 'playing' && state.currentPlayerId === state.me?.id;
    if (!stillHave || !isMyTurn) {
      selectedCardId = null;
      selectedRotation = 0;
    }
  }

  // Notify player gently when it becomes their turn
  if (
    state.phase === 'playing' &&
    state.currentPlayerId === state.me?.id &&
    (lastTurnPlayerId !== state.me?.id || lastRoundNum !== state.round)
  ) {
    sound.yourTurn();
  }
  lastTurnPlayerId = state.currentPlayerId;
  lastRoundNum = state.round;

  // Update views
  if (state.phase === 'lobby') {
    stopTurnTimerLoop();
    stopGoldDraftTimerLoop();
    roundEndSequenceActive = false;
    lastAnimatedRoundEndNum = 0;
    boardController.clearRoundEndEffects();
    localTurnEndsAt = null;
    lastServerTurnEndsAt = null;
    lastClockTickKey = null;
    hideRoundModal();
    showView('lobby');
    renderLobby(state);
    return;
  }

  showView('game');

  const isRoundEndPhase = state.phase === 'gold_draft' || state.phase === 'round_end';
  const isLiveRoundTransition =
    prevPhase === 'playing' && isRoundEndPhase && lastAnimatedRoundEndNum !== state.round;

  if (isLiveRoundTransition) {
    lastAnimatedRoundEndNum = state.round;
    roundEndSequenceActive = true;
    closeDialog();
    hideRoundModal();
    renderGame(state);
    syncTurnTimerFromState(state);
    syncGoldDraftTimerFromState(state);
    startRoundEndBoardSequence(state);
    return;
  }

  // If someone already picked gold while an animation was still running, open modal promptly
  if (
    roundEndSequenceActive &&
    (state.phase === 'game_over' ||
      (state.phase === 'gold_draft' && (state.goldDraft?.pickedCount || 0) > 0))
  ) {
    roundEndSequenceActive = false;
    boardController.applyStaticRoundEndState(state);
  }

  // If joining/reconnecting directly into an already-ended round, show persistent board end state immediately
  if (!prevPhase && isRoundEndPhase) {
    lastAnimatedRoundEndNum = state.round;
    boardController.applyStaticRoundEndState(state);
  }

  renderGame(state);
  syncTurnTimerFromState(state);
  syncGoldDraftTimerFromState(state);
  if (prevPhase === 'lobby') {
    requestAnimationFrame(() => boardController.centerBoard(state.board));
  }
});

socket.on('game:events', (events) => {
  if (!Array.isArray(events)) return;
  for (const ev of events) {
    handleGameEventFx(ev);
  }
});

// ---------------------------------------------------------------------------
// Welcome & Lobby UI Handlers
// ---------------------------------------------------------------------------
function showView(name) {
  viewWelcome.classList.toggle('hidden', name !== 'welcome');
  viewLobby.classList.toggle('hidden', name !== 'lobby');
  viewGame.classList.toggle('hidden', name !== 'game');
}

function setWelcomeError(msg) {
  const el = document.getElementById('welcome-error');
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

document.getElementById('btn-create-room').addEventListener('click', () => {
  const name = document.getElementById('input-player-name').value.trim();
  if (!name) {
    setWelcomeError('Escribe tu nombre de enano antes de crear la sala.');
    sound.error();
    return;
  }
  setWelcomeError('');
  sound.click();
  socket.emit('room:create', { name }, (res) => {
    if (!res?.ok) {
      setWelcomeError(res?.error || 'No se pudo crear la sala.');
      sound.error();
      return;
    }
    saveSession({ roomCode: res.roomCode, playerId: res.playerId, token: res.token });
    updateUrlRoomParam(res.roomCode);
  });
});

document.getElementById('btn-join-room').addEventListener('click', () => {
  const name = document.getElementById('input-player-name').value.trim();
  const roomCode = document.getElementById('input-room-code').value.trim().toUpperCase();
  if (!name) {
    setWelcomeError('Escribe tu nombre de enano.');
    sound.error();
    return;
  }
  if (!roomCode) {
    setWelcomeError('Escribe el código de la sala.');
    sound.error();
    return;
  }
  setWelcomeError('');
  sound.click();
  socket.emit('room:join', { roomCode, name }, (res) => {
    if (!res?.ok) {
      setWelcomeError(res?.error || 'No se pudo entrar a la sala.');
      sound.error();
      return;
    }
    saveSession({ roomCode: res.roomCode, playerId: res.playerId, token: res.token });
    updateUrlRoomParam(res.roomCode);
  });
});

document.getElementById('input-room-code').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-join-room').click();
});

document.getElementById('btn-welcome-rules').addEventListener('click', () => openRulesModal('objetivo'));
document.getElementById('btn-lobby-rules').addEventListener('click', () => openRulesModal('objetivo'));
document.getElementById('btn-rules-open').addEventListener('click', () => openRulesModal('turno'));

document.getElementById('btn-copy-invite').addEventListener('click', copyInviteLink);
document.getElementById('btn-hud-copy').addEventListener('click', copyInviteLink);

function copyInviteLink() {
  if (!gameState?.roomCode) return;
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${gameState.roomCode}`;
  navigator.clipboard
    ?.writeText(inviteUrl)
    .then(() => {
      sound.click();
      showToast(`Enlace copiado (${gameState.roomCode}) — compártelo con tus amigos`, 'success');
    })
    .catch(() => {
      showToast(`Código de sala: ${gameState.roomCode}`, 'info');
    });
}

function updateUrlRoomParam(code) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    window.history.replaceState({}, '', url.toString());
  } catch {}
}

document.getElementById('btn-leave-room').addEventListener('click', () => {
  stopTurnTimerLoop();
  stopGoldDraftTimerLoop();
  roundEndSequenceActive = false;
  lastAnimatedRoundEndNum = 0;
  boardController.clearRoundEndEffects();
  socket.emit('room:leave', {}, () => {
    clearSession();
    gameState = null;
    showView('welcome');
  });
});

document.getElementById('opt-turn-time-group').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-turn-sec]');
  if (!btn || btn.disabled) return;
  const turnDurationSec = Number(btn.dataset.turnSec);
  sound.click();
  socket.emit('lobby:updateOptions', { turnDurationSec }, (res) => {
    if (!res?.ok) {
      sound.error();
      showToast(res?.error || 'Error al actualizar el tiempo por turno', 'error');
    }
  });
});

document.getElementById('opt-broken-no-gold').addEventListener('change', (e) => {
  socket.emit('lobby:updateOptions', { brokenNoGold: e.target.checked }, (res) => {
    if (!res?.ok) showToast(res?.error || 'Error al actualizar regla', 'error');
  });
});

document.getElementById('opt-selfish-dwarf').addEventListener('change', (e) => {
  socket.emit('lobby:updateOptions', { selfishDwarf: e.target.checked }, (res) => {
    if (!res?.ok) showToast(res?.error || 'Error al actualizar regla', 'error');
  });
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  sound.click();
  socket.emit('lobby:startGame', {}, (res) => {
    if (!res?.ok) {
      sound.error();
      showToast(res?.error || 'No se pudo iniciar la partida.', 'error');
    }
  });
});

function renderLobby(state) {
  document.getElementById('lobby-room-code').textContent = state.roomCode;
  document.getElementById('lobby-player-count').textContent = `${state.players.length} / 10`;

  const isHost = Boolean(state.me?.isHost);
  const optBroken = document.getElementById('opt-broken-no-gold');
  const optSelfish = document.getElementById('opt-selfish-dwarf');
  optBroken.checked = Boolean(state.options.brokenNoGold);
  optSelfish.checked = Boolean(state.options.selfishDwarf);
  optBroken.disabled = !isHost;
  optSelfish.disabled = !isHost;

  const selectedTurnSec = Number(state.options?.turnDurationSec ?? 45);
  document.querySelectorAll('#opt-turn-time-group [data-turn-sec]').forEach((btn) => {
    const val = Number(btn.dataset.turnSec);
    const active = val === selectedTurnSec;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.disabled = !isHost;
  });

  document.getElementById('lobby-host-hint').textContent = isHost
    ? 'Tú eres el anfitrión'
    : 'Solo el anfitrión configura';

  const listEl = document.getElementById('lobby-player-list');
  listEl.innerHTML = state.players
    .map((p) => {
      const kickBtn =
        isHost && !p.isHost
          ? `<button class="btn btn-danger-ghost btn-sm" data-kick="${p.id}">Quitar</button>`
          : '';
      const hostBadge = p.isHost
        ? `<span style="color:#fbbf24;font-size:0.75rem;font-weight:800;">👑 Anfitrión</span>`
        : '';
      const connDot = `<span class="dot ${p.connected ? 'dot-ok' : 'dot-err'}" title="${
        p.connected ? 'Conectado' : 'Desconectado'
      }"></span>`;
      return `
        <li class="lobby-player-item">
          <div class="lobby-player-left">
            <span class="avatar-circle" style="background:${p.avatarColor}">${escapeHtml(p.name.slice(0, 1).toUpperCase())}</span>
            <strong>${escapeHtml(p.name)}</strong>
            ${p.id === state.me?.id ? '<span class="seat-me-tag">TÚ</span>' : ''}
            ${hostBadge}
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${connDot}
            ${kickBtn}
          </div>
        </li>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-kick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      socket.emit('room:kick', { targetPlayerId: btn.dataset.kick });
    });
  });

  // Role distribution preview
  const count = state.players.length;
  const dist = state.roleDistributionPreview;
  const previewEl = document.getElementById('lobby-role-preview');
  if (count < 3) {
    previewEl.innerHTML = `Faltan <strong>${3 - count}</strong> jugador${3 - count > 1 ? 'es' : ''} para empezar (mínimo 3, máximo 10).`;
  } else {
    const miners = state.options.selfishDwarf ? dist.miners - 1 : dist.miners;
    const selfishText = state.options.selfishDwarf ? ' • 1 Enano Egoísta' : '';
    previewEl.innerHTML = `<strong>Roles para ${count} jugadores:</strong> ${dist.saboteadores} Saboteador${dist.saboteadores > 1 ? 'es' : ''} • ${miners} Mineros${selfishText} <span class="muted-xs">(siempre sobra 1 carta boca abajo)</span>`;
  }

  const startBtn = document.getElementById('btn-start-game');
  const waitMsg = document.getElementById('lobby-wait-msg');
  if (isHost) {
    startBtn.classList.remove('hidden');
    waitMsg.classList.add('hidden');
    startBtn.disabled = count < 3;
    startBtn.textContent =
      count < 3
        ? `⛏️ Faltan ${3 - count} jugador${3 - count > 1 ? 'es' : ''} (mín. 3)`
        : `⛏️ Iniciar Expedición (${count} jugadores)`;
  } else {
    startBtn.classList.add('hidden');
    waitMsg.classList.remove('hidden');
  }
}

// ---------------------------------------------------------------------------
// Main Game Table Renderer
// ---------------------------------------------------------------------------
function getRoundModalCallbacks() {
  return {
    onPickGold: (goldCardId) => {
      sound.click();
      suppressGoldClockUntilState = true;
      socket.emit('game:pickGold', { goldCardId }, (res) => {
        if (!res?.ok) {
          suppressGoldClockUntilState = false;
          sound.error();
          showToast(res?.error || 'No se pudo elegir esa carta de oro.', 'error');
        }
      });
    },
    onNextRound: () => {
      sound.click();
      socket.emit('game:nextRound', {}, (res) => {
        if (!res?.ok) showToast(res?.error || 'Error al continuar.', 'error');
      });
    },
    onReturnToLobby: () => {
      sound.click();
      socket.emit('game:returnToLobby', {}, (res) => {
        if (!res?.ok) showToast(res?.error || 'Error al volver al lobby.', 'error');
      });
    },
    onMinimizeRoundOverlay: () => {
      renderTurnBanner(gameState);
    },
    onOverlayRestored: () => {
      updateGoldDraftTimerDisplay();
    },
  };
}

function startRoundEndBoardSequence(state) {
  const summary = state.roundSummary || {};
  const winnerTeam = summary.winnerTeam;
  const isTreasureWin = winnerTeam === 'miners' || winnerTeam === 'selfish';

  const finishSequence = () => {
    roundEndSequenceActive = false;
    if (gameState && ['gold_draft', 'round_end', 'game_over'].includes(gameState.phase)) {
      renderTurnBanner(gameState);
      renderRoundOrGameOverModal(gameState, getRoundModalCallbacks());
      updateGoldDraftTimerDisplay();
    }
  };

  if (isTreasureWin) {
    boardController.playVictoryPathSequence(state.board, summary.winningPath, {
      winnerTeam,
      onStep: (idx, total, _node, screenPt) => {
        sound.railStep(idx, total);
        if (idx > 0) {
          spawnGoldPathSparkle(screenPt.x, screenPt.y);
        }
      },
      onArrival: (_goalNode, screenPt) => {
        sound.revealGold();
        spawnTreasureArrivalBurst(screenPt.x, screenPt.y);
      },
      onComplete: finishSequence,
    });
  } else {
    boardController.playDefeatSequence(state.board, summary.unreachedGoldGoal || null, {
      winnerTeam,
      onStart: (viewportEl) => {
        sound.mineBlackout();
        spawnDefeatDustFall(viewportEl, 28);
      },
      onDustWave: (viewportEl) => {
        spawnDefeatDustFall(viewportEl, 18);
      },
      onRevealUnreachedGold: (_goal, pt) => {
        sound.unreachedGoldReveal();
        spawnUnreachedCrimsonDust(pt.x, pt.y);
      },
      onRequestRerender: () => {
        if (gameState) {
          boardController.render(gameState, null);
        }
      },
      onComplete: finishSequence,
    });
  }
}
function getSelectedCard() {
  if (!selectedCardId || !gameState?.me?.hand) return null;
  return gameState.me.hand.find((c) => c.id === selectedCardId) || null;
}

function renderGame(state) {
  // Top HUD
  document.getElementById('hud-round').textContent = `Ronda ${state.round} / ${state.maxRounds}`;
  renderDeckCounter(state);
  document.getElementById('hud-discard-count').textContent = String(state.discardCount);
  document.getElementById('hud-room-code').textContent = state.roomCode;

  renderTurnBanner(state);
  renderTurnPanel(state);
  renderEndRoundVote(state);
  renderPlayersStrip(state);
  renderPrivateIdentity(state);
  renderHand(state);
  renderActionLog(state);

  const selCard = getSelectedCard();
  boardController.render(state, selCard ? { card: selCard, rotation: selectedRotation } : null);

  // Round End / Gold Draft / Game Over overlays (deferred until ~2.7s board closing animation ends)
  if (!roundEndSequenceActive) {
    renderRoundOrGameOverModal(state, getRoundModalCallbacks());
  }
}

function renderDeckCounter(state) {
  const deckEl = document.getElementById('hud-deck');
  const countEl = document.getElementById('hud-deck-count');
  const emptyTagEl = document.getElementById('hud-deck-empty-tag');
  const count = Number(state.deckCount ?? 0);

  countEl.textContent = String(count);

  const isEmpty = count === 0;
  const isLow = count > 0 && count <= 10;

  deckEl.classList.toggle('deck-empty', isEmpty);
  deckEl.classList.toggle('deck-low', isLow);
  emptyTagEl.classList.toggle('hidden', !isEmpty);

  if (isEmpty) {
    deckEl.title = 'Mazo vacío (últimos turnos de la ronda)';
  } else if (isLow) {
    deckEl.title = `¡Quedan pocas cartas en la reserva! (${count} restantes)`;
  } else {
    deckEl.title = `Cartas restantes en la reserva: ${count}`;
  }
}

function renderTurnBanner(state) {
  const banner = document.getElementById('turn-banner');
  const titleEl = document.getElementById('turn-banner-title');
  const subEl = document.getElementById('turn-banner-sub');
  const skipBtn = document.getElementById('btn-host-skip');

  const isHost = Boolean(state.me?.isHost);
  const myId = state.me?.id;

  // Check if active player or gold picker is disconnected (show Host safety button)
  let activeDisconnected = false;
  if (state.phase === 'playing') {
    const activeP = state.players.find((p) => p.id === state.currentPlayerId);
    activeDisconnected = Boolean(activeP && !activeP.connected);
  } else if (state.phase === 'gold_draft' && state.goldDraft) {
    const picker = state.players.find((p) => p.id === state.goldDraft.currentPickerId);
    activeDisconnected = Boolean(picker && !picker.connected);
  }
  skipBtn.classList.toggle('hidden', !(isHost && activeDisconnected));

  // If round ended / gold draft is active and modal minimized, let user re-open it from banner!
  banner.onclick = null;
  banner.style.cursor = 'default';

  if (state.phase === 'gold_draft' || state.phase === 'round_end') {
    banner.classList.add('is-my-turn');
    if (roundEndSequenceActive) {
      const winnerTeam = state.roundSummary?.winnerTeam;
      const isTreasureWin = winnerTeam === 'miners' || winnerTeam === 'selfish';
      titleEl.textContent = isTreasureWin
        ? '✨ ¡Tesoro conectado! Recorriendo el túnel al oro...'
        : '🌑 ¡Fin de ronda! La mina se apaga...';
      subEl.textContent = 'Mostrando el cierre de la ronda sobre el tablero...';
      return;
    }
    titleEl.textContent =
      state.phase === 'gold_draft'
        ? '🪙 Reparto de oro en curso — Haz clic aquí para volver al resumen'
        : `🏁 Fin de Ronda ${state.round} — Haz clic aquí para ver resultados`;
    subEl.textContent = 'Puedes explorar el tablero mientras tanto.';
    banner.style.cursor = 'pointer';
    banner.onclick = () => restoreRoundOverlay(gameState, getRoundModalCallbacks());
    return;
  }

  if (state.phase === 'game_over') {
    banner.classList.add('is-my-turn');
    titleEl.textContent = '🏆 ¡Partida finalizada!';
    subEl.textContent = '';
    return;
  }

  const isMyTurn = state.currentPlayerId === myId;
  banner.classList.toggle('is-my-turn', isMyTurn);

  if (isMyTurn) {
    const selCard = getSelectedCard();
    if (!selCard) {
      titleEl.textContent = '⛏️ Tu turno: Juega una carta o descarta para pasar';
      subEl.textContent =
        state.me.brokenTools.length > 0
          ? `Tienes herramienta rota (${state.me.brokenTools.map((t) => TOOL_NAMES[t]).join(', ')}): solo puedes usar Acciones o Descartar.`
          : 'Haz clic en una carta de tu mano para ver sus objetivos válidos.';
    } else if (selCard.kind === 'path') {
      if (state.me.brokenTools.length > 0) {
        titleEl.textContent = '🔒 Camino bloqueado por herramienta rota';
        subEl.textContent = 'Solo puedes descartar esta carta para pasar o elegir una carta de Acción.';
      } else {
        titleEl.textContent = '🟢 Haz clic en una casilla verde para colocar el túnel';
        subEl.textContent = `Rotación actual: ${selectedRotation}° • Pulsa R o clic derecho para girar 180°.`;
      }
    } else if (selCard.actionType === 'sabotage') {
      titleEl.textContent = `🔴 Elige un jugador iluminado para romper su ${TOOL_NAMES[selCard.tool]}`;
      subEl.textContent = 'O pulsa "Descartar y Pasar" si prefieres pasar turno.';
    } else if (selCard.actionType === 'repair') {
      titleEl.textContent = '🟢 Elige un jugador iluminado en verde para reparar su herramienta';
      subEl.textContent =
        selCard.tools.length === 2
          ? 'Las reparaciones dobles solo arreglan 1 herramienta a tu elección.'
          : 'Puedes repararte a ti mismo o a otro jugador.';
    } else if (selCard.actionType === 'rockfall') {
      titleEl.textContent = '💥 Haz clic en una carta de camino resaltada en rojo para derrumbarla';
      subEl.textContent = 'No se pueden destruir ni la escalera de Inicio ni las 3 Metas.';
    } else if (selCard.actionType === 'map') {
      titleEl.textContent = '🗺️ Haz clic en una carta de fin boca abajo (en azul) para espiarla';
      subEl.textContent = 'Solo tú verás si contiene el tesoro de oro o una piedra.';
    }
  } else {
    const active = state.players.find((p) => p.id === state.currentPlayerId);
    titleEl.textContent = `Turno de ${active?.name || '...'}`;
    subEl.textContent = active && !active.connected
      ? 'Jugador desconectado — esperando reconexión...'
      : 'Observa el tablero y planifica tu próxima jugada.';
  }
}

// ---------------------------------------------------------------------------
// Left Prominent Turn Panel + Authoritative Countdown & Active-Player Clock
// ---------------------------------------------------------------------------
function formatTurnClock(sec) {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function stopTurnTimerLoop() {
  if (turnTimerInterval) {
    clearInterval(turnTimerInterval);
    turnTimerInterval = null;
  }
}

function startTurnTimerLoop() {
  if (turnTimerInterval) return;
  turnTimerInterval = setInterval(updateTurnTimerDisplay, 50);
}

function syncTurnTimerFromState(state) {
  suppressClockUntilState = false;
  const isPlaying = state?.phase === 'playing';
  const sec = Number(state?.turnDurationSec ?? state?.options?.turnDurationSec ?? 0);
  turnTotalDurationMs = sec > 0 ? sec * 1000 : 0;

  if (!isPlaying || !state.turnEndsAt || turnTotalDurationMs <= 0) {
    stopTurnTimerLoop();
    localTurnEndsAt = null;
    lastServerTurnEndsAt = null;
    lastClockTickKey = null;
    renderTurnPanel(state);
    return;
  }

  const isNewTurn = state.turnEndsAt !== lastServerTurnEndsAt;
  const serverNow = typeof state.serverNow === 'number' ? state.serverNow : Date.now();
  const remainingAtServer = Math.max(0, state.turnEndsAt - serverNow);
  localTurnEndsAt = Date.now() + remainingAtServer;

  if (isNewTurn) {
    lastServerTurnEndsAt = state.turnEndsAt;
    // Anchor initial tick step so the first mechanical tick sounds 1s after the turn chime
    if (remainingAtServer > 5000) {
      lastClockTickKey = `S:${Math.ceil(remainingAtServer / 1000)}`;
    } else if (remainingAtServer > 0) {
      lastClockTickKey = `H:${Math.ceil(remainingAtServer / 500)}`;
    } else {
      lastClockTickKey = null;
    }
  }

  renderTurnPanel(state);
  updateTurnTimerDisplay();
  startTurnTimerLoop();
}

function renderTurnPanel(state) {
  if (!state) return;
  const panelEl = document.getElementById('turn-panel');
  const cardEl = document.getElementById('turn-panel-card');
  const eyebrowEl = document.getElementById('turn-panel-eyebrow');
  const avatarEl = document.getElementById('turn-panel-avatar');
  const nameEl = document.getElementById('turn-panel-name');
  const metaEl = document.getElementById('turn-panel-meta');
  const timerBlockEl = document.getElementById('turn-timer-block');
  const timerValueEl = document.getElementById('turn-timer-value');
  const timerCaptionEl = document.getElementById('turn-timer-caption');
  const timerBarEl = document.getElementById('turn-timer-bar');
  if (!panelEl || !cardEl) return;

  const myId = state.me?.id;
  const turnSec = Number(state.turnDurationSec ?? state.options?.turnDurationSec ?? 0);

  // Reset state classes
  panelEl.classList.remove('is-my-turn', 'is-other-turn', 'is-paused');
  cardEl.classList.remove('is-my-turn', 'is-other-turn', 'is-paused');
  timerBlockEl.classList.remove('is-paused', 'is-unlimited');

  if (state.phase !== 'playing') {
    panelEl.classList.add('is-paused');
    cardEl.classList.add('is-paused');
    timerBlockEl.classList.add('is-paused');
    timerBlockEl.classList.remove('timer-warn', 'timer-urgent');
    avatarEl.classList.add('hidden');

    if (state.phase === 'gold_draft') {
      const picker = state.players.find((p) => p.id === state.goldDraft?.currentPickerId);
      eyebrowEl.textContent = 'Reparto de oro';
      eyebrowEl.classList.remove('hidden');
      nameEl.textContent = picker ? picker.name : 'Mineros';
      metaEl.textContent =
        picker && picker.id === myId ? 'Elige tu carta de oro' : 'Eligiendo oro en secreto...';
      metaEl.classList.remove('hidden');
      timerValueEl.textContent = 'PAUSA';
      timerCaptionEl.textContent = 'Reloj pausado';
      timerCaptionEl.classList.remove('hidden');
      timerBarEl.style.width = '100%';
    } else if (state.phase === 'round_end') {
      eyebrowEl.textContent = 'Transición';
      eyebrowEl.classList.remove('hidden');
      nameEl.textContent = `Fin Ronda ${state.round}`;
      metaEl.textContent = 'Esperando siguiente ronda...';
      metaEl.classList.remove('hidden');
      timerValueEl.textContent = 'PAUSA';
      timerCaptionEl.textContent = 'Reloj pausado';
      timerCaptionEl.classList.remove('hidden');
      timerBarEl.style.width = '100%';
    } else {
      eyebrowEl.textContent = 'Expedición';
      eyebrowEl.classList.remove('hidden');
      nameEl.textContent = 'Finalizada';
      metaEl.textContent = '3 rondas completadas';
      metaEl.classList.remove('hidden');
      timerValueEl.textContent = 'FIN';
      timerCaptionEl.textContent = '';
      timerCaptionEl.classList.add('hidden');
      timerBarEl.style.width = '0%';
    }
    return;
  }

  const isMyTurn = state.currentPlayerId === myId;
  const activePlayer = state.players.find((p) => p.id === state.currentPlayerId);

  if (isMyTurn) {
    panelEl.classList.add('is-my-turn');
    cardEl.classList.add('is-my-turn');
    eyebrowEl.classList.add('hidden');
    avatarEl.classList.add('hidden');
    nameEl.textContent = '¡ES TU TURNO!';

    if ((state.me?.brokenTools?.length || 0) > 0) {
      metaEl.textContent = 'Herramienta rota: usa Acción o Descarta';
      metaEl.classList.remove('hidden');
    } else {
      metaEl.textContent = 'Juega una carta o pasa';
      metaEl.classList.remove('hidden');
    }
  } else {
    panelEl.classList.add('is-other-turn');
    cardEl.classList.add('is-other-turn');
    eyebrowEl.textContent = 'Turno de';
    eyebrowEl.classList.remove('hidden');

    if (activePlayer) {
      avatarEl.textContent = activePlayer.name.slice(0, 1).toUpperCase();
      avatarEl.style.background = activePlayer.avatarColor;
      avatarEl.classList.remove('hidden');
      nameEl.textContent = activePlayer.name;
      if (!activePlayer.connected) {
        metaEl.textContent = 'Desconectado...';
        metaEl.classList.remove('hidden');
      } else {
        metaEl.textContent = '';
        metaEl.classList.add('hidden');
      }
    } else {
      avatarEl.classList.add('hidden');
      nameEl.textContent = '---';
      metaEl.classList.add('hidden');
    }
  }

  if (turnSec <= 0) {
    timerBlockEl.classList.add('is-unlimited');
    timerBlockEl.classList.remove('timer-warn', 'timer-urgent');
    timerValueEl.textContent = '∞';
    timerCaptionEl.textContent = 'Sin límite de tiempo';
    timerCaptionEl.classList.remove('hidden');
    timerBarEl.style.width = '100%';
  } else {
    timerCaptionEl.textContent = '';
    timerCaptionEl.classList.add('hidden');
  }
}

function updateTurnTimerDisplay() {
  if (!gameState || gameState.phase !== 'playing') return;
  if (turnTotalDurationMs <= 0 || localTurnEndsAt === null) return;

  const blockEl = document.getElementById('turn-timer-block');
  const valueEl = document.getElementById('turn-timer-value');
  const barEl = document.getElementById('turn-timer-bar');
  if (!blockEl || !valueEl || !barEl) return;

  const remainingMs = Math.max(0, localTurnEndsAt - Date.now());
  const displaySec = Math.ceil(remainingMs / 1000);
  const pct = Math.max(0, Math.min(100, (remainingMs / turnTotalDurationMs) * 100));

  valueEl.textContent = formatTurnClock(displaySec);
  barEl.style.width = `${pct.toFixed(2)}%`;

  const isUrgent = displaySec <= 10;
  const isWarn = !isUrgent && displaySec <= 15;
  blockEl.classList.toggle('timer-urgent', isUrgent);
  blockEl.classList.toggle('timer-warn', isWarn);

  // STRICT RULE: Mechanical clock tick-tock ONLY plays for the player whose turn is active!
  const isMyTurn =
    gameState.phase === 'playing' &&
    gameState.currentPlayerId === gameState.me?.id;

  if (!isMyTurn || suppressClockUntilState || remainingMs <= 0) {
    return;
  }

  if (remainingMs > 5000) {
    const step = Math.ceil(remainingMs / 1000);
    const key = `S:${step}`;
    if (key !== lastClockTickKey) {
      lastClockTickKey = key;
      sound.clockTick({
        isTock: step % 2 === 0,
        urgent: step <= 10,
      });
    }
  } else {
    // Final 5 seconds: crisp urgent tick-tock every half second
    const halfStep = Math.ceil(remainingMs / 500);
    const key = `H:${halfStep}`;
    if (key !== lastClockTickKey) {
      lastClockTickKey = key;
      sound.clockTick({
        isTock: halfStep % 2 === 1,
        urgent: true,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Fixed 15-Second Authoritative Gold Draft Timer Loop (Strict UI Differentiation)
// ---------------------------------------------------------------------------
function stopGoldDraftTimerLoop() {
  if (goldDraftTimerInterval) {
    clearInterval(goldDraftTimerInterval);
    goldDraftTimerInterval = null;
  }
}

function startGoldDraftTimerLoop() {
  if (goldDraftTimerInterval) return;
  goldDraftTimerInterval = setInterval(updateGoldDraftTimerDisplay, 50);
}

function syncGoldDraftTimerFromState(state) {
  const draft = state?.goldDraft;
  if (state?.phase !== 'gold_draft' || !draft || typeof draft.pickEndsAt !== 'number') {
    stopGoldDraftTimerLoop();
    localGoldPickEndsAt = null;
    lastServerGoldPickEndsAt = null;
    lastGoldClockTickKey = null;
    suppressGoldClockUntilState = false;
    return;
  }

  const sec = Number(draft.pickDurationSec) || 15;
  goldPickTotalDurationMs = sec * 1000;

  const serverNow = typeof state.serverNow === 'number' ? state.serverNow : Date.now();
  const remainingAtServer = Math.max(0, draft.pickEndsAt - serverNow);
  localGoldPickEndsAt = Date.now() + remainingAtServer;

  if (draft.pickEndsAt !== lastServerGoldPickEndsAt) {
    lastServerGoldPickEndsAt = draft.pickEndsAt;
    lastGoldClockTickKey = null;
    suppressGoldClockUntilState = false;
  }

  updateGoldDraftTimerDisplay();
  startGoldDraftTimerLoop();
}

function updateGoldDraftTimerDisplay() {
  if (!gameState || gameState.phase !== 'gold_draft' || !gameState.goldDraft) return;
  if (localGoldPickEndsAt === null || goldPickTotalDurationMs <= 0) return;

  const timerEl = document.getElementById('gold-draft-timer');
  const barEl = document.getElementById('gold-draft-timer-bar');
  if (!timerEl || !barEl) return;

  const rawRemainingMs = Math.max(0, localGoldPickEndsAt - Date.now());
  const remainingMs = Math.min(goldPickTotalDurationMs, rawRemainingMs);
  const pct = Math.max(0, Math.min(100, (remainingMs / goldPickTotalDurationMs) * 100));

  barEl.style.width = `${pct.toFixed(2)}%`;

  const isMyPick = gameState.goldDraft.currentPickerId === gameState.me?.id;
  if (!isMyPick) {
    // STRICT UI RULE: non-picking players see ONLY the smooth shrinking progress bar (NO seconds/numbers)
    return;
  }

  const displaySec = Math.ceil(remainingMs / 1000);
  const secEl = document.getElementById('gold-draft-timer-seconds');
  if (secEl) {
    secEl.textContent = `${displaySec}s`;
  }

  const isUrgent = displaySec <= 5;
  timerEl.classList.toggle('is-urgent', isUrgent);

  // Gentle urgent clock tick during the final 5 seconds for the active picker only
  if (
    isUrgent &&
    remainingMs > 0 &&
    !suppressGoldClockUntilState &&
    !roundEndSequenceActive
  ) {
    const tickKey = `G:${displaySec}`;
    if (tickKey !== lastGoldClockTickKey) {
      lastGoldClockTickKey = tickKey;
      sound.clockTick({ isTock: displaySec % 2 === 0, urgent: true });
    }
  }
}

document.getElementById('btn-host-skip').addEventListener('click', () => {
  showConfirmDialog({
    title: 'Saltar jugador desconectado',
    message:
      'El jugador activo está desconectado. ¿Deseas descartar automáticamente 1 carta (o elegir su oro) para continuar la partida?',
    confirmLabel: 'Continuar partida',
    onConfirm: () => {
      socket.emit('game:forceAdvanceDisconnected', {}, (res) => {
        if (!res?.ok) showToast(res?.error || 'No se pudo avanzar.', 'error');
      });
    },
  });
});

// ---------------------------------------------------------------------------
// Unanimous End-Round Vote (Only visible when deckCount === 0 and round active)
// ---------------------------------------------------------------------------
const endRoundVoteBtn = document.getElementById('btn-end-round-vote');
if (endRoundVoteBtn) {
  endRoundVoteBtn.addEventListener('click', () => {
    if (!gameState || gameState.phase !== 'playing' || Number(gameState.deckCount ?? 1) !== 0) {
      return;
    }
    sound.click();
    socket.emit('game:toggleEndRoundVote', {}, (res) => {
      if (!res?.ok) {
        sound.error();
        showToast(res?.error || 'No se pudo actualizar tu voto.', 'error');
      }
    });
  });
}

function renderEndRoundVote(state) {
  const boxEl = document.getElementById('end-round-vote-box');
  const btnEl = document.getElementById('btn-end-round-vote');
  const labelEl = document.getElementById('end-round-vote-label');
  const hintEl = document.getElementById('end-round-vote-hint');
  if (!boxEl || !btnEl || !labelEl) return;

  const deckCount = Number(state?.deckCount ?? 1);
  const isVisible = state?.phase === 'playing' && deckCount === 0;
  boxEl.classList.toggle('hidden', !isVisible);
  if (!isVisible) return;

  const vote = state.endRoundVote || {};
  const voteCount = Number(vote.voteCount ?? 0);
  const totalPlayers = Number(vote.totalPlayers ?? state.players?.length ?? 0);
  const myVote = Boolean(vote.myVote);

  labelEl.textContent = `🏳️ Acordar fin de ronda (${voteCount}/${totalPlayers})`;
  btnEl.classList.toggle('is-voted', myVote);
  btnEl.setAttribute('aria-pressed', String(myVote));
  btnEl.title = 'Si todos aceptan, se descartan las manos restantes y ganan los saboteadores';

  if (hintEl) {
    if (myVote) {
      hintEl.textContent = `Has votado (${voteCount}/${totalPlayers}) · clic para cancelar`;
    } else if (voteCount > 0) {
      hintEl.textContent = `${voteCount} de ${totalPlayers} a favor · falta acuerdo unánime`;
    } else {
      hintEl.textContent = 'Mazo vacío · requiere acuerdo unánime';
    }
  }
}

// ---------------------------------------------------------------------------
// Color-coded Tool Status Slots (Green = Intact, Red = Broken, no X overlay)
// ---------------------------------------------------------------------------
const TOOL_BROKEN_ADJECTIVE = {
  pickaxe: 'Roto',
  lantern: 'Rota',
  cart: 'Rota',
};

function getToolTooltip(tool, isBroken, isMe) {
  const name = TOOL_NAMES[tool] || tool;
  if (!isBroken) return `${name}: Disponible`;
  const adj = TOOL_BROKEN_ADJECTIVE[tool] || 'Roto';
  return isMe
    ? `${name}: ${adj} — No puedes colocar caminos`
    : `${name}: ${adj} — No puede colocar caminos`;
}

function renderToolSlotsHtml(brokenTools = [], { size = 20, isMe = false } = {}) {
  const brokenSet = new Set(brokenTools);
  return TOOLS.map((tool) => {
    const isBroken = brokenSet.has(tool);
    const tip = getToolTooltip(tool, isBroken, isMe);
    return `<span class="tool-slot ${isBroken ? 'is-broken' : 'is-ok'}" title="${escapeHtml(
      tip
    )}" aria-label="${escapeHtml(tip)}">${renderToolSvg(tool, { broken: isBroken, size })}</span>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Players Strip (with Sabotage / Repair valid target affordances)
// ---------------------------------------------------------------------------
function renderPlayersStrip(state) {
  const strip = document.getElementById('players-strip');
  const isMyTurn = state.phase === 'playing' && state.currentPlayerId === state.me?.id;
  const selCard = isMyTurn ? getSelectedCard() : null;

  let targetMode = null; // 'sabotage' | 'repair' | null
  let validTargetIds = new Set();

  if (selCard?.kind === 'action' && (selCard.actionType === 'sabotage' || selCard.actionType === 'repair')) {
    targetMode = selCard.actionType;
    validTargetIds = new Set(getValidActionTargets(state, selCard).playerIds);
  }

  const votedSet = new Set(
    state.phase === 'playing' && Number(state.deckCount ?? 1) === 0
      ? state.endRoundVote?.votedPlayerIds || []
      : []
  );

  strip.innerHTML = '';

  for (const p of state.players) {
    const isMe = p.id === state.me?.id;
    const isActive = state.phase === 'playing' && p.id === state.currentPlayerId;
    const isValidTarget = targetMode && validTargetIds.has(p.id);
    const hasVotedEnd = votedSet.has(p.id);

    const el = document.createElement('div');
    el.className = 'player-seat';
    el.dataset.playerId = p.id;
    if (isActive) el.classList.add('is-active');
    if (isMe) el.classList.add('is-me');
    if (!p.connected) el.classList.add('is-disconnected');

    if (targetMode) {
      if (isValidTarget) {
        el.classList.add(targetMode === 'sabotage' ? 'target-sabotage' : 'target-repair');
      } else {
        el.classList.add('target-dimmed');
      }
    }

    const toolsHtml = renderToolSlotsHtml(p.brokenTools, { size: 20, isMe });

    const targetBadge = isValidTarget
      ? `<span class="seat-target-label ${targetMode === 'sabotage' ? 'sab' : 'rep'}">${
          targetMode === 'sabotage' ? 'Sabotear' : 'Reparar'
        }</span>`
      : '';

    el.innerHTML = `
      ${targetBadge}
      <div class="seat-top">
        <span class="seat-avatar" style="background:${p.avatarColor}">${escapeHtml(p.name.slice(0, 1).toUpperCase())}</span>
        <span class="seat-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
        ${hasVotedEnd ? '<span class="seat-vote-flag" title="Aceptó acordar el fin de ronda">🏳️</span>' : ''}
        ${isMe ? '<span class="seat-me-tag">TÚ</span>' : ''}
        ${!p.connected ? '<span class="dot dot-err" title="Desconectado"></span>' : ''}
      </div>
      <div class="seat-bottom">
        <div class="seat-stats">
          <span class="seat-stat" title="Cartas en mano">${renderIconSvg('cards', 13)} ${p.handCount}</span>
          <span class="seat-stat" title="Cartas de oro (valor secreto)">${renderIconSvg('nugget', 13)} ${p.goldCardCount}</span>
        </div>
        <div class="seat-tools">${toolsHtml}</div>
      </div>
    `;

    if (isValidTarget) {
      el.addEventListener('click', () => handlePlayerTargetClick(p, selCard));
    }

    strip.appendChild(el);
  }
}

// ---------------------------------------------------------------------------
// Private Identity Card (Hold-to-Reveal + Optional Eye Lock)
// ---------------------------------------------------------------------------
function renderPrivateIdentity(state) {
  const me = state.me;
  if (!me) return;

  const isVisible = identityLockedVisible || identityHoldActive;
  document.getElementById('identity-cover').classList.toggle('hidden', isVisible);
  document.getElementById('identity-revealed').classList.toggle('hidden', !isVisible);

  if (me.role) {
    const info = ROLE_INFO[me.role];
    document.getElementById('identity-role-art').innerHTML = renderRoleCardSvg(me.role);
    document.getElementById('identity-role-name').textContent = `${info.name} (${info.badge})`;
    document.getElementById('identity-role-name').style.color = info.color;
    document.getElementById('identity-role-goal').textContent = info.goal;
  }

  document.getElementById('identity-gold-total').textContent = `🪙 ${me.totalGold} pepita${me.totalGold === 1 ? '' : 's'}`;

  const peekEntries = Object.values(me.peekedGoals || {});
  const peeksEl = document.getElementById('identity-peeks');
  if (peekEntries.length > 0) {
    peeksEl.textContent = peekEntries
      .map((pk) => `${GOAL_NAMES[pk.goalIndex]}: ${pk.goalType === 'gold' ? '★ORO' : 'Piedra'}`)
      .join(' • ');
  } else {
    peeksEl.textContent = '';
  }

  // Always-visible color-coded tool indicators in current player's panel
  const myToolsEl = document.getElementById('my-tools-slots');
  if (myToolsEl) {
    const myBroken = me.brokenTools || [];
    myToolsEl.innerHTML = renderToolSlotsHtml(myBroken, { size: 23, isMe: true });
    const barEl = myToolsEl.closest('.my-tools-bar');
    if (barEl) barEl.classList.toggle('has-broken', myBroken.length > 0);
  }
}

function syncIdentityLockIcon() {
  const btn = document.getElementById('btn-identity-lock');
  btn.innerHTML = renderIconSvg(identityLockedVisible ? 'eye' : 'eye_off', 14);
  btn.title = identityLockedVisible
    ? 'Ocultar identidad (volver a modo mantener pulsado)'
    : 'Fijar identidad visible';
}

document.getElementById('btn-identity-lock').addEventListener('click', () => {
  identityLockedVisible = !identityLockedVisible;
  syncIdentityLockIcon();
  if (gameState) renderPrivateIdentity(gameState);
});

const holdBtn = document.getElementById('btn-hold-reveal');
const startHoldReveal = (e) => {
  e.preventDefault();
  identityHoldActive = true;
  if (gameState) renderPrivateIdentity(gameState);
};
const endHoldReveal = () => {
  if (!identityHoldActive) return;
  identityHoldActive = false;
  if (gameState) renderPrivateIdentity(gameState);
};
holdBtn.addEventListener('pointerdown', startHoldReveal);
window.addEventListener('pointerup', endHoldReveal);
window.addEventListener('pointercancel', endHoldReveal);

// ---------------------------------------------------------------------------
// Player Hand + Tooltips + Selection Toolbar
// ---------------------------------------------------------------------------
function getCardCategoryClass(card) {
  if (!card || card.kind === 'path') return 'card-cat-path';
  if (card.actionType === 'sabotage') return 'card-cat-sabotage';
  if (card.actionType === 'repair') return 'card-cat-repair';
  if (card.actionType === 'map') return 'card-cat-map';
  if (card.actionType === 'rockfall') return 'card-cat-rockfall';
  return 'card-cat-path';
}

function renderHand(state) {
  const handEl = document.getElementById('player-hand');
  const toolbarEl = document.getElementById('selection-toolbar');
  const me = state.me;
  if (!me) return;

  const isMyTurn = state.phase === 'playing' && state.currentPlayerId === me.id;
  const brokenTools = me.brokenTools || [];
  const hasBroken = brokenTools.length > 0;
  const brokenText = brokenTools.map((t) => TOOL_NAMES[t]).join(', ');
  const selCard = getSelectedCard();

  // Selection toolbar above hand
  if (isMyTurn && selCard) {
    const info = describeCard(selCard);
    document.getElementById('selection-info').textContent = info.title;
    const rotBtn = document.getElementById('btn-rotate-card');
    rotBtn.classList.toggle('hidden', !(selCard.kind === 'path' && !hasBroken));
    toolbarEl.classList.remove('hidden');
  } else {
    toolbarEl.classList.add('hidden');
  }

  handEl.innerHTML = '';

  if (me.hand.length === 0) {
    handEl.innerHTML = `<div class="muted-small" style="align-self:center;">Sin cartas en mano (esperando fin de ronda...)</div>`;
    return;
  }

  const totalCards = me.hand.length;
  const centerIdx = (totalCards - 1) / 2;

  me.hand.forEach((card, idx) => {
    const isSelected = card.id === selectedCardId;
    const isPathLocked = card.kind === 'path' && hasBroken;

    // Check if an action card has 0 valid targets on the table right now
    let hasNoValidTargets = false;
    if (card.kind === 'action') {
      const targets = getValidActionTargets(state, card);
      hasNoValidTargets =
        targets.playerIds.length === 0 &&
        targets.boardCoords.length === 0 &&
        targets.goalIndices.length === 0;
    }

    const offset = idx - centerIdx;
    const fanDeg = offset * 2.5;
    const fanY = Math.round(offset * offset * 2.3);

    const btn = document.createElement('button');
    btn.className = `hand-card ${getCardCategoryClass(card)}`;
    btn.dataset.cardId = card.id;
    btn.style.setProperty('--fan-rot', `${fanDeg.toFixed(2)}deg`);
    btn.style.setProperty('--fan-y', `${fanY}px`);
    btn.style.setProperty('--fan-z', String(idx + 1));
    if (isSelected) btn.classList.add('is-selected');
    if (isPathLocked) btn.classList.add('is-locked');
    if (hasNoValidTargets) btn.classList.add('is-no-target');

    const rotDeg = isSelected && card.kind === 'path' ? selectedRotation : 0;

    btn.innerHTML = `
      <div class="hand-card-art" style="transform: rotate(${rotDeg}deg)">
        ${renderCardSvg(card)}
      </div>
      ${
        isPathLocked
          ? `<div class="card-lock-overlay">${renderIconSvg('lock', 22)}<span>BLOQUEADA</span></div>`
          : ''
      }
      ${isSelected && card.kind === 'path' && selectedRotation === 180 ? '<span class="card-rot-badge">180°</span>' : ''}
    `;

    btn.addEventListener('click', () => {
      if (!isMyTurn) {
        showToast('Espera a tu turno para jugar esta carta.', 'info', 2000);
        return;
      }
      sound.click();
      if (selectedCardId === card.id) {
        selectedCardId = null;
        selectedRotation = 0;
      } else {
        selectedCardId = card.id;
        selectedRotation = 0;
        // Smart UX: if 0° has 0 valid spots on board but 180° has valid spots, notify gently
        if (card.kind === 'path' && !hasBroken) {
          const v0 = getValidPlacementsClient(state.board, card, 0);
          const v180 = getValidPlacementsClient(state.board, card, 180);
          if (v0.length === 0 && v180.length > 0) {
            selectedRotation = 180;
            showToast('Carta rotada automáticamente 180° para encajar.', 'info', 1800);
          }
        }
      }
      hideCardTooltip();
      renderGame(gameState);
    });

    // Right-click on selected path card rotates 180°
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!isMyTurn || card.kind !== 'path' || hasBroken) return;
      if (selectedCardId !== card.id) {
        selectedCardId = card.id;
        selectedRotation = 0;
        renderGame(gameState);
      }
      rotateSelectedCard();
    });

    // Descriptive Hover / Long-Press Tooltip
    const warnMsg = isPathLocked
      ? `No puedes colocar caminos: tienes ${brokenText} rota.`
      : hasNoValidTargets
      ? 'No hay objetivos válidos en mesa ahora mismo (puedes descartarla para pasar).'
      : null;

    btn.addEventListener('mouseenter', (e) => showCardTooltip(card, warnMsg, e.currentTarget));
    btn.addEventListener('mouseleave', hideCardTooltip);

    let touchTimer = null;
    btn.addEventListener(
      'touchstart',
      () => {
        touchTimer = setTimeout(() => showCardTooltip(card, warnMsg, btn), 420);
      },
      { passive: true }
    );
    btn.addEventListener('touchend', () => {
      clearTimeout(touchTimer);
      setTimeout(hideCardTooltip, 1500);
    });

    handEl.appendChild(btn);
  });
}

function showCardTooltip(card, warnMsg, anchorEl) {
  const info = describeCard(card);
  tooltipEl.innerHTML = `
    <h5>${escapeHtml(info.title)}</h5>
    <p>${escapeHtml(info.desc)}</p>
    ${warnMsg ? `<div class="tooltip-warn">⚠️ ${escapeHtml(warnMsg)}</div>` : ''}
    ${info.hint && !warnMsg ? `<div class="tooltip-hint">${escapeHtml(info.hint)}</div>` : ''}
  `;
  tooltipEl.classList.remove('hidden');

  const rect = anchorEl.getBoundingClientRect();
  const tw = 255;
  const th = tooltipEl.offsetHeight || 110;
  let left = rect.left + rect.width / 2 - tw / 2;
  left = Math.max(10, Math.min(window.innerWidth - tw - 10, left));
  let top = rect.top - th - 14;
  if (top < 10) top = rect.bottom + 10;

  tooltipEl.style.left = `${left}px`;
  tooltipEl.style.top = `${top}px`;
}

function hideCardTooltip() {
  tooltipEl.classList.add('hidden');
}

// Toolbar buttons
document.getElementById('btn-rotate-card').addEventListener('click', rotateSelectedCard);
document.getElementById('btn-cancel-selection').addEventListener('click', cancelSelection);
document.getElementById('btn-discard-card').addEventListener('click', () => {
  const card = getSelectedCard();
  if (!card) return;
  showConfirmDialog({
    title: '¿Descartar carta y pasar turno?',
    message:
      'Esta carta se descartará <strong>boca abajo</strong> (nadie sabrá qué carta era) y robarás 1 carta nueva si quedan en la reserva.',
    card,
    confirmLabel: 'Descartar y Pasar',
    confirmClass: 'btn-danger',
    onConfirm: () => {
      suppressClockUntilState = true;
      socket.emit('game:discard', { cardId: card.id }, (res) => {
        if (!res?.ok) {
          suppressClockUntilState = false;
          sound.error();
          showToast(res?.error || 'No se pudo descartar.', 'error');
        } else {
          selectedCardId = null;
          selectedRotation = 0;
        }
      });
    },
  });
});

function rotateSelectedCard() {
  const card = getSelectedCard();
  if (!card || card.kind !== 'path') return;
  if ((gameState?.me?.brokenTools?.length || 0) > 0) return;
  selectedRotation = selectedRotation === 0 ? 180 : 0;
  sound.rotate();

  // Animate hand card rotation smoothly in place without tearing down its DOM node
  const cardBtn = document.querySelector(`.hand-card[data-card-id="${card.id}"]`);
  if (cardBtn) {
    const art = cardBtn.querySelector('.hand-card-art');
    if (art) art.style.transform = `rotate(${selectedRotation}deg)`;
    let badge = cardBtn.querySelector('.card-rot-badge');
    if (selectedRotation === 180) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'card-rot-badge';
        badge.textContent = '180°';
        cardBtn.appendChild(badge);
      }
    } else if (badge) {
      badge.remove();
    }
  }

  renderTurnBanner(gameState);
  boardController.render(gameState, { card, rotation: selectedRotation });
}

function cancelSelection() {
  if (!selectedCardId) return;
  selectedCardId = null;
  selectedRotation = 0;
  sound.click();
  if (gameState) renderGame(gameState);
}

// ---------------------------------------------------------------------------
// Game Actions (Path, Sabotage, Repair, Rockfall, Map)
// ---------------------------------------------------------------------------
function handlePlacePath(x, y) {
  const card = getSelectedCard();
  if (!card || card.kind !== 'path') return;
  suppressClockUntilState = true;
  socket.emit(
    'game:playPath',
    { cardId: card.id, x, y, rotation: selectedRotation },
    (res) => {
      if (!res?.ok) {
        suppressClockUntilState = false;
        sound.error();
        showToast(res?.error || 'Jugada inválida.', 'error');
      } else {
        selectedCardId = null;
        selectedRotation = 0;
        document.getElementById('board-rotate-hint')?.classList.add('hidden');
      }
    }
  );
}

function handlePlayerTargetClick(targetPlayer, card) {
  if (!card || card.kind !== 'action') return;

  if (card.actionType === 'sabotage') {
    const executeSabotage = () => {
      suppressClockUntilState = true;
      socket.emit(
        'game:playAction',
        { cardId: card.id, targetPlayerId: targetPlayer.id },
        (res) => {
          if (!res?.ok) {
            suppressClockUntilState = false;
            sound.error();
            showToast(res?.error || 'No se pudo sabotear.', 'error');
          } else {
            selectedCardId = null;
          }
        }
      );
    };

    // Guard against accidental self-sabotage with a quick confirmation
    if (targetPlayer.id === gameState?.me?.id) {
      showConfirmDialog({
        title: '¿Sabotearte a ti mismo?',
        message: `Estás a punto de romper tu propio ${TOOL_NAMES[card.tool].toLowerCase()}. ¿Seguro?`,
        card,
        confirmLabel: 'Sí, sabotearme',
        onConfirm: executeSabotage,
      });
    } else {
      executeSabotage();
    }
    return;
  }

  if (card.actionType === 'repair') {
    const matching = card.tools.filter((t) => targetPlayer.brokenTools.includes(t));
    if (matching.length === 0) return;

    if (matching.length === 1) {
      suppressClockUntilState = true;
      socket.emit(
        'game:playAction',
        { cardId: card.id, targetPlayerId: targetPlayer.id, targetTool: matching[0] },
        (res) => {
          if (!res?.ok) {
            suppressClockUntilState = false;
            sound.error();
            showToast(res?.error || 'No se pudo reparar.', 'error');
          } else {
            selectedCardId = null;
          }
        }
      );
    } else {
      showToolChoiceDialog({
        targetName: targetPlayer.name,
        tools: matching,
        onChoose: (chosenTool) => {
          suppressClockUntilState = true;
          socket.emit(
            'game:playAction',
            { cardId: card.id, targetPlayerId: targetPlayer.id, targetTool: chosenTool },
            (res) => {
              if (!res?.ok) {
                suppressClockUntilState = false;
                sound.error();
                showToast(res?.error || 'No se pudo reparar.', 'error');
              } else {
                selectedCardId = null;
              }
            }
          );
        },
      });
    }
  }
}

function handleRockfallClick(x, y) {
  const card = getSelectedCard();
  if (!card || card.actionType !== 'rockfall') return;

  showConfirmDialog({
    title: '¿Confirmar Derrumbamiento?',
    message: `Destruirás permanentemente la carta de camino ubicada en <strong>(${x}, ${y})</strong>.`,
    card,
    confirmLabel: '💥 Derrumbar camino',
    confirmClass: 'btn-danger',
    onConfirm: () => {
      suppressClockUntilState = true;
      socket.emit('game:playAction', { cardId: card.id, x, y }, (res) => {
        if (!res?.ok) {
          suppressClockUntilState = false;
          sound.error();
          showToast(res?.error || 'No se pudo usar Derrumbamiento.', 'error');
        } else {
          selectedCardId = null;
        }
      });
    },
  });
}

function handleMapGoalClick(goalIndex) {
  const card = getSelectedCard();
  if (!card || card.actionType !== 'map') return;

  suppressClockUntilState = true;
  socket.emit('game:playAction', { cardId: card.id, goalIndex }, (res) => {
    if (!res?.ok) {
      suppressClockUntilState = false;
      sound.error();
      showToast(res?.error || 'No se pudo usar el Mapa.', 'error');
    } else {
      selectedCardId = null;
    }
  });
}

// ---------------------------------------------------------------------------
// Action Log Drawer
// ---------------------------------------------------------------------------
const LOG_ICONS = {
  tunnel: '⛏️',
  broken_pickaxe: '🔨',
  broken_lantern: '🚨',
  broken_cart: '💥',
  repair_pickaxe: '🔧',
  repair_lantern: '💡',
  repair_cart: '🛠️',
  rockfall: '🪨',
  map: '🗺️',
  discard: '🃏',
  timeout: '⏱️',
  treasure: '🏆',
  stone: '🪨',
  gold: '🪙',
  saboteador: '🕵️',
  crown: '👑',
  flag: '🚩',
  white_flag: '🏳️',
  dice: '🎲',
  door: '🚪',
  wifi: '📶',
  wifi_off: '📡',
  trophy: '🏆',
  pickaxe: '⛏️',
};

function renderActionLog(state) {
  const list = document.getElementById('action-log-list');
  const logs = state.actionLog || [];
  const newestId = logs.length > 0 ? logs[logs.length - 1].id : 0;

  if (newestId > lastSeenLogId && logDrawerEl.classList.contains('collapsed')) {
    document.getElementById('log-unread-dot').classList.remove('hidden');
  }
  if (!logDrawerEl.classList.contains('collapsed')) {
    lastSeenLogId = newestId;
    document.getElementById('log-unread-dot').classList.add('hidden');
  }

  list.innerHTML = logs
    .slice()
    .reverse()
    .map(
      (entry) => `
      <li class="log-item type-${entry.type}">
        <span class="log-icon">${LOG_ICONS[entry.icon] || '•'}</span>
        <span>${escapeHtml(entry.text)}</span>
      </li>`
    )
    .join('');
}

function syncLogToggleButton() {
  const isOpen = !logDrawerEl.classList.contains('collapsed');
  const btn = document.getElementById('btn-log-toggle');
  if (!btn) return;
  btn.classList.toggle('is-active', isOpen);
  btn.setAttribute('aria-expanded', String(isOpen));
  btn.title = isOpen ? 'Ocultar historial de acciones' : 'Mostrar historial de acciones';
}

document.getElementById('btn-log-toggle').addEventListener('click', () => {
  logDrawerEl.classList.toggle('collapsed');
  syncLogToggleButton();
  if (!logDrawerEl.classList.contains('collapsed')) {
    const logs = gameState?.actionLog || [];
    lastSeenLogId = logs.length > 0 ? logs[logs.length - 1].id : lastSeenLogId;
    document.getElementById('log-unread-dot').classList.add('hidden');
  }
});

document.getElementById('btn-log-close').addEventListener('click', () => {
  logDrawerEl.classList.add('collapsed');
  syncLogToggleButton();
});

// ---------------------------------------------------------------------------
// Visual & Sound Event FX Dispatcher
// ---------------------------------------------------------------------------
function handleGameEventFx(ev) {
  if (!ev) return;

  if (ev.type === 'path_placed') {
    sound.placePath();
    boardController.markRecentlyPlaced(ev.x, ev.y);
    const pt = boardController.getScreenCenterForCoord(ev.x, ev.y);
    spawnDustBurstAt(pt.x, pt.y);
  } else if (ev.type === 'goal_revealed') {
    boardController.markRecentlyRevealed(ev.x, ev.y);
    const pt = boardController.getScreenCenterForCoord(ev.x, ev.y);
    if (ev.goalType === 'gold') {
      // Brief discovery sparkle on flip; full gold burst + fanfare fire when the rail runner arrives!
      sound.map();
      spawnGoldPathSparkle(pt.x, pt.y);
      showToast(`🏆 ¡${ev.actorName} encontró el TESORO DE ORO!`, 'success', 4500);
    } else {
      sound.revealStone();
      spawnDustBurstAt(pt.x, pt.y);
      showToast(`🪨 ${GOAL_NAMES[ev.goalIndex]} revelada: ¡es piedra!`, 'info', 3000);
    }
  } else if (ev.type === 'sabotage') {
    sound.sabotage();
    const fromEl = document.querySelector(`.player-seat[data-player-id="${ev.actorId}"]`);
    const toEl = document.querySelector(`.player-seat[data-player-id="${ev.targetId}"]`);
    spawnFlyingTool(fromEl, toEl, ev.tool, false);
    showToast(`${ev.actorName} rompió ${TOOL_NAMES[ev.tool].toLowerCase()} de ${ev.targetName}`, 'error', 2800);
  } else if (ev.type === 'repair') {
    sound.repair();
    const fromEl = document.querySelector(`.player-seat[data-player-id="${ev.actorId}"]`);
    const toEl = document.querySelector(`.player-seat[data-player-id="${ev.targetId}"]`);
    spawnFlyingTool(fromEl, toEl, ev.tool, true);
    showToast(`${ev.actorName} reparó ${TOOL_NAMES[ev.tool].toLowerCase()} de ${ev.targetName}`, 'success', 2800);
  } else if (ev.type === 'rockfall') {
    sound.rockfall();
    const pt = boardController.getScreenCenterForCoord(ev.x, ev.y);
    spawnRockfallAt(pt.x, pt.y, document.getElementById('board-viewport'));
    showToast(`💥 ¡${ev.actorName} derrumbó el camino en (${ev.x}, ${ev.y})!`, 'info', 2800);
  } else if (ev.type === 'map_used') {
    sound.map();
    const pt = boardController.getScreenCenterForCoord(ev.x, ev.y);
    spawnMapEyeAt(pt.x, pt.y);
    if (ev.privateResult) {
      showMapPeekModal(ev.privateResult);
    } else {
      showToast(`🗺️ ${ev.actorName} usó un Mapa en ${GOAL_NAMES[ev.goalIndex]}`, 'info', 2800);
    }
  } else if (ev.type === 'discarded') {
    sound.discard();
  } else if (ev.type === 'end_round_vote_updated') {
    if (ev.actorId !== gameState?.me?.id) {
      sound.click();
      showToast(
        ev.voted
          ? `🏳️ ${ev.actorName} propone acordar fin de ronda (${ev.voteCount}/${ev.totalPlayers})`
          : `🏳️ ${ev.actorName} canceló su voto de fin de ronda (${ev.voteCount}/${ev.totalPlayers})`,
        'info',
        2600
      );
    }
  } else if (ev.type === 'end_round_agreed') {
    showToast('🏳️ Todos acordaron terminar la ronda (sin ruta posible).', 'info', 4000);
  } else if (ev.type === 'turn_timeout') {
    sound.turnTimeout();
    if (ev.actorId === gameState?.me?.id) {
      closeDialog();
      selectedCardId = null;
      selectedRotation = 0;
    }
    showToast(`⏱️ Tiempo agotado: ${ev.actorName} pasó turno automáticamente`, 'error', 3600);
  } else if (ev.type === 'gold_pick_timeout') {
    sound.turnTimeout();
    showToast(
      `⏱️ Tiempo agotado: ${ev.actorName} recibió una carta de oro al azar`,
      'error',
      3800
    );
  } else if (ev.type === 'game_over') {
    sound.revealGold();
    spawnGoldExplosion(window.innerWidth / 2, window.innerHeight * 0.35);
  }
}

// ---------------------------------------------------------------------------
// Independent Audio Controls (BGM & SFX/Clock) & Global Keyboard Shortcuts
// ---------------------------------------------------------------------------
function syncAudioControls() {
  const bgmOn = !sound.bgmMuted;
  const sfxOn = !sound.sfxMuted;
  const bgmPct = Math.round(sound.effectiveBgmVolume * 100);
  const sfxPct = Math.round(sound.effectiveSfxVolume * 100);

  document.querySelectorAll('[data-audio-control="bgm"]').forEach((wrap) => {
    wrap.classList.toggle('is-muted', !bgmOn);
  });

  document.querySelectorAll('[data-audio-control="sfx"]').forEach((wrap) => {
    wrap.classList.toggle('is-muted', !sfxOn);
  });

  document.querySelectorAll('[data-audio-toggle="bgm"]').forEach((btn) => {
    btn.classList.toggle('is-active', bgmOn);
    btn.classList.toggle('is-muted', !bgmOn);
    btn.setAttribute('aria-pressed', String(bgmOn));
    const iconSlot = btn.querySelector('[data-bgm-icon]');
    if (iconSlot) {
      iconSlot.innerHTML = renderIconSvg(bgmOn ? 'music_on' : 'music_off', 16);
    }
    if (sound.bgmAvailable === false) {
      btn.title = bgmOn
        ? `BGM activada (${bgmPct}%) — coloca public/audio/bgm.mp3 para escuchar música`
        : 'BGM silenciada (coloca public/audio/bgm.mp3 para añadir música)';
    } else {
      btn.title = bgmOn
        ? `Silenciar música de fondo (BGM ${bgmPct}%)`
        : 'Activar música de fondo (BGM)';
    }
  });

  document.querySelectorAll('[data-audio-slider="bgm"]').forEach((slider) => {
    if (Number(slider.value) !== bgmPct) slider.value = String(bgmPct);
    slider.style.setProperty('--vol-pct', `${bgmPct}%`);
    slider.setAttribute('aria-valuetext', `${bgmPct}%`);
  });

  document.querySelectorAll('[data-audio-value="bgm"]').forEach((label) => {
    label.textContent = `${bgmPct}%`;
  });

  document.querySelectorAll('[data-audio-toggle="sfx"]').forEach((btn) => {
    btn.classList.toggle('is-active', sfxOn);
    btn.classList.toggle('is-muted', !sfxOn);
    btn.setAttribute('aria-pressed', String(sfxOn));
    const iconSlot = btn.querySelector('[data-sfx-icon]');
    if (iconSlot) {
      iconSlot.innerHTML = renderIconSvg(sfxOn ? 'sound_on' : 'sound_off', 16);
    }
    btn.title = sfxOn
      ? `Silenciar efectos y reloj (SFX ${sfxPct}%)`
      : 'Activar efectos y reloj (SFX)';
  });

  document.querySelectorAll('[data-audio-slider="sfx"]').forEach((slider) => {
    if (Number(slider.value) !== sfxPct) slider.value = String(sfxPct);
    slider.style.setProperty('--vol-pct', `${sfxPct}%`);
    slider.setAttribute('aria-valuetext', `${sfxPct}%`);
  });

  document.querySelectorAll('[data-audio-value="sfx"]').forEach((label) => {
    label.textContent = `${sfxPct}%`;
  });
}

sound.onChange(syncAudioControls);

document.querySelectorAll('[data-audio-toggle="bgm"]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.toggleBgmMute();
  });
});

document.querySelectorAll('[data-audio-toggle="sfx"]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.toggleSfxMute();
  });
});

let activeAudioDrag = null;

function clearAudioDrag() {
  if (!activeAudioDrag) return;
  const { item, slider } = activeAudioDrag;
  activeAudioDrag = null;
  item?.classList.remove('is-dragging');
  if (document.activeElement === slider) {
    slider.blur();
  }
}

window.addEventListener('pointerup', clearAudioDrag);
window.addEventListener('pointercancel', clearAudioDrag);

document.querySelectorAll('[data-audio-slider="bgm"]').forEach((slider) => {
  slider.addEventListener('pointerdown', () => {
    const item = slider.closest('.audio-control-item');
    item?.classList.add('is-dragging');
    activeAudioDrag = { item, slider };
  });
  slider.addEventListener('input', (e) => {
    sound.setBgmVolume(Number(e.target.value) / 100);
  });
});

document.querySelectorAll('[data-audio-slider="sfx"]').forEach((slider) => {
  slider.addEventListener('pointerdown', () => {
    const item = slider.closest('.audio-control-item');
    item?.classList.add('is-dragging');
    activeAudioDrag = { item, slider };
  });
  slider.addEventListener('input', (e) => {
    sound.setSfxVolume(Number(e.target.value) / 100);
  });
  slider.addEventListener('change', () => {
    if (!sound.sfxMuted) sound.click();
  });
});

window.addEventListener('keydown', (e) => {
  const activeEl = document.activeElement;
  const tag = activeEl?.tagName;
  const isTextInput =
    tag === 'TEXTAREA' ||
    (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(activeEl.type));
  if (isTextInput) return;

  if (e.key === 'r' || e.key === 'R') {
    rotateSelectedCard();
  } else if (e.key === 'Escape') {
    closeDialog();
    closeRulesModal();
    cancelSelection();
  } else if (e.code === 'Space' && !e.repeat && gameState && gameState.phase !== 'lobby') {
    e.preventDefault();
    identityHoldActive = true;
    renderPrivateIdentity(gameState);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && identityHoldActive) {
    identityHoldActive = false;
    if (gameState) renderPrivateIdentity(gameState);
  }
});

// Clicking modal backdrop closes dialog/rules (never accidentally closes mandatory gold draft)
document.getElementById('modal-backdrop').addEventListener('click', () => {
  if (!document.getElementById('dialog-modal').classList.contains('hidden')) {
    closeDialog();
  } else if (!document.getElementById('rules-modal').classList.contains('hidden')) {
    closeRulesModal();
  }
});

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
