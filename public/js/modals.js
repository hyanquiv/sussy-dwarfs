import { GOAL_NAMES, ROLE_INFO, TOOL_NAMES } from './constants.js';
import {
  renderActionCardSvg,
  renderCardSvg,
  renderGoldCardSvg,
  renderGoalBackSvg,
  renderPathCardSvg,
  renderRoleCardSvg,
  renderToolSvg,
} from './svg.js';

const backdropEl = () => document.getElementById('modal-backdrop');
const dialogEl = () => document.getElementById('dialog-modal');
const roundModalEl = () => document.getElementById('round-modal');
const rulesModalEl = () => document.getElementById('rules-modal');

let lastFlippedRound = 0;
let roundOverlayMinimized = false;

function syncBackdrop() {
  const anyVisible =
    !dialogEl().classList.contains('hidden') ||
    !roundModalEl().classList.contains('hidden') ||
    !rulesModalEl().classList.contains('hidden');
  backdropEl().classList.toggle('hidden', !anyVisible);
}

export function closeDialog() {
  dialogEl().classList.add('hidden');
  dialogEl().innerHTML = '';
  syncBackdrop();
}

export function closeRulesModal() {
  rulesModalEl().classList.add('hidden');
  syncBackdrop();
}

export function hideRoundModal() {
  roundModalEl().classList.add('hidden');
  roundModalEl().innerHTML = '';
  roundOverlayMinimized = false;
  syncBackdrop();
}

export function resetRoundFlipTracker() {
  lastFlippedRound = 0;
  roundOverlayMinimized = false;
}

// ---------------------------------------------------------------------------
// 1. Safe Confirmation Dialog (Discard / Pass, Rockfall, etc.)
// ---------------------------------------------------------------------------
export function showConfirmDialog({
  title,
  message,
  card = null,
  confirmLabel = 'Confirmar',
  confirmClass = 'btn-danger',
  onConfirm,
}) {
  const modal = dialogEl();
  const cardPreview = card
    ? `<div style="width:92px;height:129px;margin:12px auto 6px;">${renderCardSvg(card)}</div>`
    : '';

  modal.innerHTML = `
    <div class="modal-header">
      <h3>${title}</h3>
      <button class="icon-btn-sm" data-close-dialog title="Cerrar">✕</button>
    </div>
    <div class="modal-body center-text">
      ${cardPreview}
      <p>${message}</p>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-close-dialog>Cancelar</button>
      <button class="btn ${confirmClass}" id="btn-confirm-ok">${confirmLabel}</button>
    </div>
  `;

  modal.querySelectorAll('[data-close-dialog]').forEach((b) =>
    b.addEventListener('click', closeDialog)
  );
  modal.querySelector('#btn-confirm-ok').addEventListener('click', () => {
    closeDialog();
    onConfirm();
  });

  modal.classList.remove('hidden');
  syncBackdrop();
}

// ---------------------------------------------------------------------------
// 2. Double Repair Tool Choice Dialog
// ---------------------------------------------------------------------------
export function showToolChoiceDialog({ targetName, tools, onChoose }) {
  const modal = dialogEl();
  modal.innerHTML = `
    <div class="modal-header">
      <h3>Elige qué herramienta reparar</h3>
      <button class="icon-btn-sm" data-close-dialog title="Cerrar">✕</button>
    </div>
    <div class="modal-body center-text">
      <p><strong>${escapeHtml(targetName)}</strong> tiene ambas herramientas rotas. Una reparación doble solo repara <strong>una</strong> a tu elección:</p>
      <div class="tool-choice-row">
        ${tools
          .map(
            (t) => `
          <button class="tool-choice-btn" data-tool="${t}">
            ${renderToolSvg(t, { broken: false, size: 36 })}
            <span>${TOOL_NAMES[t]}</span>
          </button>`
          )
          .join('')}
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-close-dialog>Cancelar</button>
    </div>
  `;

  modal.querySelectorAll('[data-close-dialog]').forEach((b) =>
    b.addEventListener('click', closeDialog)
  );
  modal.querySelectorAll('[data-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      const chosen = b.dataset.tool;
      closeDialog();
      onChoose(chosen);
    });
  });

  modal.classList.remove('hidden');
  syncBackdrop();
}

// ---------------------------------------------------------------------------
// 3. Private Map Reveal Modal (3D Lift & Flip — Private to Acting Player)
// ---------------------------------------------------------------------------
export function showMapPeekModal({ goalIndex, goalType, variant }) {
  const modal = dialogEl();
  const isGold = goalType === 'gold';
  const goalName = GOAL_NAMES[goalIndex] || 'Meta';

  const revealedTileMock = {
    isGoal: true,
    revealed: true,
    goalType,
    variant,
    connected: true,
    openings:
      isGold
        ? { N: true, E: true, S: true, W: true }
        : variant === 'goal_stone_ne'
        ? { N: true, E: true, S: false, W: false }
        : { N: true, E: false, S: false, W: true },
  };

  modal.innerHTML = `
    <div class="modal-header">
      <h3>🗺️ Mapa Secreto — ${goalName}</h3>
      <button class="icon-btn-sm" data-close-dialog title="Cerrar">✕</button>
    </div>
    <div class="modal-body center-text">
      <p class="muted-small">Solo tú puedes ver este resultado. Los demás jugadores solo vieron que espiaste la ${goalName.toLowerCase()}.</p>
      <div class="map-peek-stage">
        <div class="map-peek-card">
          <div class="map-peek-inner" id="map-peek-flipper">
            <div class="map-peek-face">
              ${renderGoalBackSvg(goalIndex, null)}
            </div>
            <div class="map-peek-face map-peek-back">
              ${renderPathCardSvg(revealedTileMock)}
            </div>
          </div>
        </div>
        <strong style="font-size:1.1rem;color:${isGold ? '#fde68a' : '#cbd5e1'}">
          ${isGold ? '✨ ¡AQUÍ ESTÁ EL TESORO DE ORO!' : '🪨 Es solo piedra (sin oro)'}
        </strong>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-primary" data-close-dialog>Entendido (guardar en secreto)</button>
    </div>
  `;

  modal.querySelectorAll('[data-close-dialog]').forEach((b) =>
    b.addEventListener('click', closeDialog)
  );
  modal.classList.remove('hidden');
  syncBackdrop();

  requestAnimationFrame(() => {
    setTimeout(() => {
      const flipper = modal.querySelector('#map-peek-flipper');
      if (flipper) flipper.classList.add('is-flipped');
    }, 180);
  });
}

// ---------------------------------------------------------------------------
// 4. Round End, Interactive Gold Draft & Final Podium Overlay
// ---------------------------------------------------------------------------
export function renderRoundOrGameOverModal(state, callbacks) {
  const modal = roundModalEl();
  if (!state || !['gold_draft', 'round_end', 'game_over'].includes(state.phase)) {
    hideRoundModal();
    return;
  }

  // If user minimized the round overlay to inspect the board, show a small restore button
  if (roundOverlayMinimized && state.phase !== 'game_over') {
    modal.classList.add('hidden');
    syncBackdrop();
    return;
  }

  if (state.phase === 'game_over') {
    renderFinalPodium(modal, state, callbacks);
    modal.classList.remove('hidden');
    syncBackdrop();
    return;
  }

  const summary = state.roundSummary;
  const draft = state.goldDraft;
  const isHost = Boolean(state.me?.isHost);
  const myId = state.me?.id;

  const shouldAnimateFlip = lastFlippedRound !== state.round;
  lastFlippedRound = state.round;

  const roleGridHtml = (summary?.roleReveals || [])
    .map((r) => {
      const award = summary?.goldAwardedThisRound?.[r.playerId];
      let awardBadge = '';
      if (draft) {
        const pickedSoFar = draft.awardedCounts?.[r.playerId] || 0;
        if (draft.currentPickerId === r.playerId) {
          awardBadge = `<span class="role-reveal-award">⏳ Eligiendo oro...</span>`;
        } else if (pickedSoFar > 0) {
          awardBadge = `<span class="role-reveal-award">🪙 +${pickedSoFar} carta${pickedSoFar > 1 ? 's' : ''}</span>`;
        } else if (draft.excludedBrokenIds?.includes(r.playerId)) {
          awardBadge = `<span class="muted-xs" style="color:#fca5a5;">Herramienta rota</span>`;
        } else if (draft.excludedSelfishIds?.includes(r.playerId)) {
          awardBadge = `<span class="muted-xs" style="color:#fdba74;">Sin reparto</span>`;
        }
      } else if (award) {
        awardBadge =
          award.knownValue !== null && award.knownValue !== undefined
            ? `<span class="role-reveal-award">🪙 +${award.knownValue} pepitas</span>`
            : `<span class="role-reveal-award">🪙 +${award.count} carta${award.count > 1 ? 's' : ''} (secreto)</span>`;
      }

      const connectorTag =
        summary?.connectorId === r.playerId
          ? `<span class="muted-xs" style="color:#fde68a;">⛏️ Conectó</span>`
          : '';

      return `
        <div class="role-flip-card">
          <div class="role-flip-inner ${shouldAnimateFlip ? '' : 'is-flipped'}" data-role-flip>
            <div class="role-flip-face">${renderRoleCardSvg(null)}</div>
            <div class="role-flip-face role-flip-back">${renderRoleCardSvg(r.role)}</div>
          </div>
          <span class="role-reveal-name">${escapeHtml(r.name)}</span>
          ${connectorTag}
          ${awardBadge}
        </div>
      `;
    })
    .join('');

  // Draft area (if phase === 'gold_draft')
  let draftSectionHtml = '';
  if (state.phase === 'gold_draft' && draft) {
    const picker = state.players.find((p) => p.id === draft.currentPickerId);
    const isMyPick = draft.currentPickerId === myId && Array.isArray(draft.availableCards);

    const pickDurationMs = (Number(draft.pickDurationSec) || 15) * 1000;
    const serverNow = typeof state.serverNow === 'number' ? state.serverNow : Date.now();
    const rawRemMs =
      typeof draft.pickEndsAt === 'number'
        ? Math.max(0, draft.pickEndsAt - serverNow)
        : pickDurationMs;
    const clampedRemMs = Math.min(pickDurationMs, rawRemMs);
    const initialPct = Math.max(0, Math.min(100, (clampedRemMs / pickDurationMs) * 100));
    const initialSec = Math.ceil(clampedRemMs / 1000);
    const initialUrgent = initialSec <= 5;

    if (isMyPick) {
      draftSectionHtml = `
        <div class="gold-draft-box is-my-pick-box">
          <strong style="font-size:1.02rem;color:#fef08a;">🪙 ¡Tu turno de elegir oro! (Privado)</strong>
          <p class="muted-small">Haz clic en 1 carta de pepitas para quedártela en secreto. El resto pasará en sentido antihorario al siguiente minero.</p>
          <div id="gold-draft-timer" class="gold-draft-timer is-my-pick ${initialUrgent ? 'is-urgent' : ''}" data-picker-mode="self">
            <div class="gold-draft-timer-row">
              <span class="gold-draft-timer-label">⏱️ Tiempo restante:</span>
              <strong id="gold-draft-timer-seconds" class="gold-draft-timer-seconds">${initialSec}s</strong>
            </div>
            <div class="gold-draft-timer-track" aria-hidden="true">
              <div id="gold-draft-timer-bar" class="gold-draft-timer-bar" style="width: ${initialPct.toFixed(2)}%"></div>
            </div>
          </div>
          <div class="gold-cards-row">
            ${draft.availableCards
              .map(
                (gc) => `
              <button class="gold-pick-btn" data-pick-gold="${gc.id}" title="Tomar ${gc.value} pepita(s)">
                ${renderGoldCardSvg(gc.value)}
              </button>`
              )
              .join('')}
          </div>
        </div>
      `;
    } else {
      const pickerName = picker?.name || 'Minero';
      const pickerColor = picker?.avatarColor || '#f59e0b';
      draftSectionHtml = `
        <div class="gold-draft-box is-other-pick-box">
          <strong style="color:#fde68a;">🪙 Reparto secreto de oro en curso (sentido antihorario)</strong>
          <div class="gold-draft-other-row">
            <div class="gold-draft-picker-ident">
              <span class="gold-draft-picker-avatar" style="background:${pickerColor}">${escapeHtml(pickerName.slice(0, 1).toUpperCase())}</span>
              <span class="gold-draft-picker-name"><strong>${escapeHtml(pickerName)}</strong> está eligiendo</span>
            </div>
            <div id="gold-draft-timer" class="gold-draft-timer is-other-pick" data-picker-mode="other">
              <div class="gold-draft-timer-track" aria-hidden="true">
                <div id="gold-draft-timer-bar" class="gold-draft-timer-bar" style="width: ${initialPct.toFixed(2)}%"></div>
              </div>
            </div>
          </div>
          <p class="muted-small">
            Quedan <strong>${draft.availableCount}</strong> de ${draft.totalToDistribute} cartas por repartir.
          </p>
        </div>
      `;
    }
  }

  const unusedRoleInfo = summary?.unusedRole ? ROLE_INFO[summary.unusedRole] : null;
  const unusedRoleNote = unusedRoleInfo
    ? `<p class="muted-small center-text">Carta de enano sobrante (no repartida esta ronda): <strong>${unusedRoleInfo.name}</strong></p>`
    : '';

  let footerHtml = '';
  if (state.phase === 'round_end') {
    const isLastRound = state.round >= state.maxRounds;
    footerHtml = isHost
      ? `<button class="btn btn-primary btn-lg" id="btn-next-round">
           ${isLastRound ? '🏆 Revelar Oro y Ver Ganador Final' : `⛏️ Comenzar Ronda ${state.round + 1} de ${state.maxRounds}`}
         </button>`
      : `<span class="muted-small">Esperando a que el anfitrión inicie ${
          isLastRound ? 'el recuento final...' : `la Ronda ${state.round + 1}...`
        }</span>`;
  }

  modal.innerHTML = `
    <div class="modal-header">
      <div>
        <span class="eyebrow">FIN DE RONDA ${state.round} / ${state.maxRounds}</span>
        <h3>${escapeHtml(summary?.title || 'Fin de ronda')}</h3>
      </div>
      <button class="btn btn-ghost btn-sm" id="btn-peek-board">Ver tablero</button>
    </div>
    <div class="modal-body">
      <p style="margin-top:0;">${escapeHtml(summary?.subtitle || '')}</p>
      <div class="role-reveal-grid">${roleGridHtml}</div>
      ${unusedRoleNote}
      ${draftSectionHtml}
    </div>
    <div class="modal-footer">
      <span class="muted-xs" style="margin-right:auto;">Tu oro acumulado actual: <strong style="color:#fde68a;">${state.me?.totalGold || 0} pepitas</strong> (secreto hasta Ronda 3)</span>
      ${footerHtml}
    </div>
  `;

  modal.querySelector('#btn-peek-board')?.addEventListener('click', () => {
    roundOverlayMinimized = true;
    modal.classList.add('hidden');
    syncBackdrop();
    if (callbacks.onMinimizeRoundOverlay) callbacks.onMinimizeRoundOverlay();
  });

  modal.querySelectorAll('[data-pick-gold]').forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onPickGold(btn.dataset.pickGold);
    });
  });

  modal.querySelector('#btn-next-round')?.addEventListener('click', () => {
    callbacks.onNextRound();
  });

  modal.classList.remove('hidden');
  syncBackdrop();

  if (shouldAnimateFlip) {
    requestAnimationFrame(() => {
      setTimeout(() => {
        modal.querySelectorAll('[data-role-flip]').forEach((el) => el.classList.add('is-flipped'));
      }, 220);
    });
  }
}

export function restoreRoundOverlay(state, callbacks) {
  roundOverlayMinimized = false;
  renderRoundOrGameOverModal(state, callbacks);
  if (callbacks?.onOverlayRestored) callbacks.onOverlayRestored();
}

function renderFinalPodium(modal, state, callbacks) {
  const standings = state.finalStandings || [];
  const winners = standings.filter((s) => s.isWinner);
  const winnerNames = winners.map((w) => w.name).join(' y ');
  const isHost = Boolean(state.me?.isHost);

  modal.innerHTML = `
    <div class="modal-header">
      <div>
        <span class="eyebrow">FIN DE LA EXPEDICIÓN (3 RONDAS)</span>
        <h3>🏆 ${winners.length > 1 ? `¡Empate ganador: ${escapeHtml(winnerNames)}!` : `¡${escapeHtml(winnerNames)} gana la partida!`}</h3>
      </div>
    </div>
    <div class="modal-body">
      <p style="margin-top:0;">Se revelan todas las pepitas de oro acumuladas durante las 3 rondas:</p>
      <div class="podium-list">
        ${standings
          .map(
            (row, idx) => `
          <div class="podium-row ${row.isWinner ? 'is-winner' : ''}">
            <div class="podium-left">
              <span class="podium-rank">${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}</span>
              <span class="avatar-circle" style="background:${row.avatarColor}">${escapeHtml(row.name.slice(0, 1).toUpperCase())}</span>
              <div>
                <strong>${escapeHtml(row.name)}</strong>
                <div class="muted-xs">Cartas de oro: ${row.goldCards.length > 0 ? row.goldCards.map((v) => `[${v}]`).join(' ') : 'ninguna'}</div>
              </div>
            </div>
            <div class="podium-nuggets">🪙 ${row.totalGold}</div>
          </div>`
          )
          .join('')}
      </div>
    </div>
    <div class="modal-footer">
      ${
        isHost
          ? '<button class="btn btn-primary btn-lg" id="btn-return-lobby">🔄 Nueva Partida (Volver al Lobby)</button>'
          : '<span class="muted-small">Esperando a que el anfitrión inicie una nueva partida...</span>'
      }
    </div>
  `;

  modal.querySelector('#btn-return-lobby')?.addEventListener('click', () => {
    callbacks.onReturnToLobby();
  });
}

// ---------------------------------------------------------------------------
// 5. Quick Visual Rules Modal ("¿Cómo jugar?")
// ---------------------------------------------------------------------------
let currentRulesTab = 'objetivo';

export function openRulesModal(tab = currentRulesTab) {
  currentRulesTab = tab;
  const modal = rulesModalEl();

  const tabs = [
    { id: 'objetivo', label: '🎯 Objetivo y Roles' },
    { id: 'turno', label: '⛏️ Tu Turno' },
    { id: 'acciones', label: '⚡ Cartas de Acción' },
    { id: 'oro', label: '🪙 Reparto de Oro' },
  ];

  modal.innerHTML = `
    <div class="modal-header">
      <h3>📖 Guía Rápida de Sussy Dwarfs</h3>
      <button class="icon-btn-sm" data-close-rules title="Cerrar">✕</button>
    </div>
    <div class="rules-tabs">
      ${tabs
        .map(
          (t) => `
        <button class="rules-tab ${t.id === currentRulesTab ? 'active' : ''}" data-rules-tab="${t.id}">
          ${t.label}
        </button>`
        )
        .join('')}
    </div>
    <div class="modal-body" id="rules-tab-content">
      ${renderRulesTabContent(currentRulesTab)}
    </div>
    <div class="modal-footer">
      <button class="btn btn-primary" data-close-rules>¡Listo para excavar!</button>
    </div>
  `;

  modal.querySelectorAll('[data-close-rules]').forEach((b) =>
    b.addEventListener('click', closeRulesModal)
  );
  modal.querySelectorAll('[data-rules-tab]').forEach((b) => {
    b.addEventListener('click', () => openRulesModal(b.dataset.rulesTab));
  });

  modal.classList.remove('hidden');
  syncBackdrop();
}

function renderRulesTabContent(tab) {
  if (tab === 'objetivo') {
    return `
      <p>La partida dura <strong>3 rondas</strong>. Al inicio de cada ronda se reparten roles en secreto (siempre sobra 1 carta boca abajo). Gana quien acumule <strong>más pepitas de oro</strong> al final de la Ronda 3.</p>
      <div class="rules-cards-grid">
        <div class="rules-card-showcase">
          <div class="mini-art">${renderRoleCardSvg('miner')}</div>
          <strong>Mineros</strong>
          <span>Construyen un túnel continuo desde el Inicio hasta el Tesoro de Oro.</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderRoleCardSvg('saboteador')}</div>
          <strong>Saboteadores</strong>
          <span>Bloquean o desvían la excavación hasta que se agote el mazo y las manos.</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderRoleCardSvg('selfish')}</div>
          <strong>Enano Egoísta (opcional)</strong>
          <span>Chaqueta roja: solo gana 4 pepitas si ÉL conecta el tesoro; si otro lo hace, no cobra.</span>
        </div>
      </div>
      <table class="rules-table">
        <thead>
          <tr><th>Jugadores</th><th>3</th><th>4</th><th>5</th><th>6</th><th>7</th><th>8</th><th>9</th><th>10</th></tr>
        </thead>
        <tbody>
          <tr><td>Saboteadores</td><td>1</td><td>1</td><td>2</td><td>2</td><td>3</td><td>3</td><td>3</td><td>4</td></tr>
          <tr><td>Mineros</td><td>3</td><td>4</td><td>4</td><td>5</td><td>5</td><td>6</td><td>7</td><td>7</td></tr>
          <tr><td>Mano inicial</td><td>6</td><td>6</td><td>6</td><td>5</td><td>5</td><td>4</td><td>4</td><td>4</td></tr>
        </tbody>
      </table>
    `;
  }

  if (tab === 'turno') {
    const sampleOpen = {
      kind: 'path',
      openings: { N: true, E: true, S: false, W: true },
      connected: true,
    };
    const sampleDead = {
      kind: 'path',
      openings: { N: true, E: true, S: false, W: true },
      connected: false,
    };
    return `
      <p>En tu turno debes realizar <strong>1 de estas 3 jugadas</strong> y luego robas automáticamente 1 carta de la reserva (si quedan):</p>
      <ol>
        <li><strong>Colocar 1 carta de Camino:</strong> Conéctala a un túnel que llegue sin cortes desde la escalera de Inicio. Todos los lados adyacentes deben encajar (túnel con túnel, roca con roca). Solo puedes rotar <strong>0° o 180°</strong> (tecla <code>R</code> o clic derecho). <em>Bloqueado si tienes alguna herramienta rota.</em></li>
        <li><strong>Jugar 1 carta de Acción:</strong> Sabotaje, Reparación, Derrumbamiento o Mapa.</li>
        <li><strong>Pasar:</strong> Descarta 1 carta de tu mano boca abajo (nadie verá qué descartaste).</li>
      </ol>
      <div class="rules-cards-grid">
        <div class="rules-card-showcase">
          <div class="mini-art">${renderPathCardSvg(sampleOpen)}</div>
          <strong>Túnel Abierto</strong>
          <span>Continúa la excavación. Las casillas válidas se iluminan en verde.</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderPathCardSvg(sampleDead)}</div>
          <strong>Callejón sin Salida</strong>
          <span>Raíles cortados con topes de madera y escombros en el centro. No deja pasar el túnel.</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderGoalBackSvg(0)}</div>
          <strong>3 Cartas de Fin</strong>
          <span>1 Tesoro de Oro y 2 Piedras. Al conectarlas con túnel continuo se voltean.</span>
        </div>
      </div>
    `;
  }

  if (tab === 'acciones') {
    const sab = { kind: 'action', actionType: 'sabotage', tool: 'lantern' };
    const rep1 = { kind: 'action', actionType: 'repair', tools: ['pickaxe'] };
    const rep2 = { kind: 'action', actionType: 'repair', tools: ['pickaxe', 'cart'] };
    const rock = { kind: 'action', actionType: 'rockfall' };
    const map = { kind: 'action', actionType: 'map' };

    return `
      <div class="rules-cards-grid">
        <div class="rules-card-showcase">
          <div class="mini-art">${renderActionCardSvg(sab)}</div>
          <strong>Sabotaje</strong>
          <span>Rompe pico, linterna o vagoneta de un jugador (máx. 1 de cada tipo). Impide colocar caminos.</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderActionCardSvg(rep1)}</div>
          <strong>Reparación Simple</strong>
          <span>Quita una herramienta rota coincidente (tuya o de otro jugador).</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderActionCardSvg(rep2)}</div>
          <strong>Reparación Doble</strong>
          <span>Repara SOLO 1 de las dos herramientas mostradas a elección.</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderActionCardSvg(rock)}</div>
          <strong>Derrumbamiento</strong>
          <span>Elimina cualquier carta de camino del tablero (excepto Inicio y Metas).</span>
        </div>
        <div class="rules-card-showcase">
          <div class="mini-art">${renderActionCardSvg(map)}</div>
          <strong>Mapa</strong>
          <span>Te deja espiar en secreto 1 de las 3 cartas de fin boca abajo.</span>
        </div>
      </div>
    `;
  }

  return `
    <p>El oro acumulado de cada jugador es <strong>secreto hasta el final de la Ronda 3</strong>.</p>
    <ul>
      <li><strong>Si ganan los Mineros:</strong> Se roban tantas cartas de oro como jugadores (9 si son 10 jugadores). Quien conectó el tesoro elige 1 en privado y pasa el resto en <strong>sentido antihorario</strong> al siguiente minero (saltando saboteadores) hasta repartirlas todas.</li>
      <li><strong>Si ganan los Saboteadores:</strong>
        <ul>
          <li>1 saboteador: <strong>4 pepitas</strong></li>
          <li>2 o 3 saboteadores: <strong>3 pepitas</strong> cada uno</li>
          <li>4 saboteadores: <strong>2 pepitas</strong> cada uno</li>
          <li>(En 3–4 jugadores, si la carta de saboteador quedó fuera, nadie cobra).</li>
        </ul>
      </li>
      <li><strong>Siguiente ronda:</strong> Empieza el jugador a la izquierda del que jugó la última carta.</li>
    </ul>
    <div class="gold-cards-row" style="margin-top:12px;">
      <div style="width:74px;height:104px;">${renderGoldCardSvg(1)}</div>
      <div style="width:74px;height:104px;">${renderGoldCardSvg(2)}</div>
      <div style="width:74px;height:104px;">${renderGoldCardSvg(3)}</div>
    </div>
  `;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
