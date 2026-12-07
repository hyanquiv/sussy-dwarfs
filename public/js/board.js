import { renderPathCardSvg } from './svg.js';
import { computeBoardReachabilityClient, getValidPlacementsClient } from './boardRules.js';

const GAP = 4;

export class BoardController {
  constructor(viewportEl, worldEl, gridEl, rotateHintEl, callbacks) {
    this.viewportEl = viewportEl;
    this.worldEl = worldEl;
    this.gridEl = gridEl;
    this.rotateHintEl = rotateHintEl;
    this.callbacks = callbacks;

    this.scale = 0.92;
    this.minScale = 0.38;
    this.maxScale = 1.75;
    this.tx = 0;
    this.ty = 0;

    this.isPanning = false;
    this.didDrag = false;
    this.panStartX = 0;
    this.panStartY = 0;
    this.panOriginTx = 0;
    this.panOriginTy = 0;

    this.hasCenteredOnce = false;
    this.lastBounds = { minX: -1, maxX: 9, minY: -3, maxY: 3 };
    this.lastBoard = null;
    this._lastViewportSize = { w: 0, h: 0 };
    this.recentlyPlacedKey = null;
    this.recentlyRevealedKeys = new Set();

    this._bindInteractions();
  }

  _getCardMetrics() {
    const cs = getComputedStyle(document.documentElement);
    const w = parseFloat(cs.getPropertyValue('--card-w')) || 84;
    const h = parseFloat(cs.getPropertyValue('--card-h')) || 118;
    return { w, h, stepX: w + GAP, stepY: h + GAP };
  }

  _bindInteractions() {
    // Pointer drag pan (supports both mouse and single-finger touch)
    this.viewportEl.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return; // right click reserved for rotate
      if (e.target.closest('.board-controls') || e.target.closest('.board-rotate-btn')) return;
      this.isPanning = true;
      this.didDrag = false;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.panOriginTx = this.tx;
      this.panOriginTy = this.ty;
      this.viewportEl.classList.add('is-panning');
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isPanning) return;
      const dx = e.clientX - this.panStartX;
      const dy = e.clientY - this.panStartY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
        this.didDrag = true;
      }
      this.tx = this.panOriginTx + dx;
      this.ty = this.panOriginTy + dy;
      this._applyTransform();
    });

    window.addEventListener('pointerup', () => {
      if (!this.isPanning) return;
      this.isPanning = false;
      this.viewportEl.classList.remove('is-panning');
      setTimeout(() => {
        this.didDrag = false;
      }, 30);
    });

    // Wheel zoom centered at mouse cursor
    this.viewportEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.viewportEl.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.11 : 0.9;
        this.zoomAt(this.scale * factor, mx, my);
      },
      { passive: false }
    );

    // Right-click on board rotates selected path card 180°
    this.viewportEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.callbacks.onRotateRequest) {
        this.callbacks.onRotateRequest();
      }
    });

    this.rotateHintEl.addEventListener('click', (e) => {
      if (!e.target.closest('.board-rotate-btn')) return;
      e.stopPropagation();
      if (this.callbacks.onRotateRequest) {
        this.callbacks.onRotateRequest();
      }
    });

    // Keep board cleanly fitted when log drawer toggles or window resizes
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 10 || rect.height < 10) return;
        const dw = Math.abs(rect.width - this._lastViewportSize.w);
        const dh = Math.abs(rect.height - this._lastViewportSize.h);
        if (dw < 2 && dh < 2) return;
        this._lastViewportSize = { w: rect.width, h: rect.height };
        if (this.lastBoard) {
          this.centerBoard(this.lastBoard);
        }
      });
      this._resizeObserver.observe(this.viewportEl);
    }
  }

  zoomAt(newScale, anchorX, anchorY) {
    const clamped = Math.max(this.minScale, Math.min(this.maxScale, newScale));
    const ratio = clamped / this.scale;
    this.tx = anchorX - (anchorX - this.tx) * ratio;
    this.ty = anchorY - (anchorY - this.ty) * ratio;
    this.scale = clamped;
    this._applyTransform();
  }

  zoomBy(factor) {
    const rect = this.viewportEl.getBoundingClientRect();
    this.zoomAt(this.scale * factor, rect.width / 2, rect.height / 2);
  }

  centerBoard(board) {
    const rect = this.viewportEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const { stepX, stepY, w, h } = this._getCardMetrics();
    let minX = 0;
    let maxX = 8;
    let minY = -2;
    let maxY = 2;

    if (board) {
      for (const tile of Object.values(board)) {
        if (tile.x < minX) minX = tile.x;
        if (tile.x > maxX) maxX = tile.x;
        if (tile.y < minY) minY = tile.y;
        if (tile.y > maxY) maxY = tile.y;
      }
    }

    const contentW = (maxX - minX + 1) * stepX + w * 0.6;
    const contentH = (maxY - minY + 1) * stepY + h * 0.6;

    const fitScale = Math.min(
      (rect.width - 48) / contentW,
      (rect.height - 64) / contentH,
      1.05
    );
    this.scale = Math.max(this.minScale, Math.min(this.maxScale, fitScale));

    const centerWorldX = ((minX + maxX) / 2) * stepX + w / 2;
    const centerWorldY = ((minY + maxY) / 2) * stepY + h / 2;

    this.tx = rect.width / 2 - centerWorldX * this.scale;
    this.ty = rect.height / 2 - centerWorldY * this.scale + 10;
    this._applyTransform();
    this._lastViewportSize = { w: rect.width, h: rect.height };
    this.hasCenteredOnce = true;
  }

  _applyTransform() {
    this.worldEl.style.transform = `translate3d(${this.tx}px, ${this.ty}px, 0) scale(${this.scale})`;
  }

  /**
   * Returns viewport client coordinates { x, y } for a board tile coordinate (gx, gy).
   */
  getScreenCenterForCoord(gx, gy) {
    const rect = this.viewportEl.getBoundingClientRect();
    const { stepX, stepY, w, h } = this._getCardMetrics();
    const worldX = gx * stepX + w / 2;
    const worldY = gy * stepY + h / 2;
    return {
      x: rect.left + this.tx + worldX * this.scale,
      y: rect.top + this.ty + worldY * this.scale,
    };
  }

  markRecentlyPlaced(x, y) {
    this.recentlyPlacedKey = `${x},${y}`;
    setTimeout(() => {
      if (this.recentlyPlacedKey === `${x},${y}`) {
        this.recentlyPlacedKey = null;
      }
    }, 600);
  }

  markRecentlyRevealed(x, y) {
    const key = `${x},${y}`;
    this.recentlyRevealedKeys.add(key);
    setTimeout(() => {
      this.recentlyRevealedKeys.delete(key);
    }, 1000);
  }

  render(state, selection) {
    if (!state || !state.board) return;
    const board = state.board;
    this.lastBoard = board;
    const { stepX, stepY } = this._getCardMetrics();

    if (!this.hasCenteredOnce) {
      this.centerBoard(board);
    }

    const isMyTurn = state.phase === 'playing' && state.currentPlayerId === state.me?.id;
    const selectedCard = selection?.card || null;
    const rotation = selection?.rotation || 0;
    const hasBrokenTools = (state.me?.brokenTools?.length || 0) > 0;

    // Determine active board interactions
    let validPlacements = [];
    let validFlippedCount = 0;
    let isRockfallMode = false;
    let isMapMode = false;

    if (isMyTurn && selectedCard) {
      if (selectedCard.kind === 'path' && !hasBrokenTools) {
        validPlacements = getValidPlacementsClient(board, selectedCard, rotation);
        const flippedRot = rotation === 0 ? 180 : 0;
        validFlippedCount = getValidPlacementsClient(board, selectedCard, flippedRot).length;
      } else if (selectedCard.kind === 'action' && selectedCard.actionType === 'rockfall') {
        isRockfallMode = true;
      } else if (selectedCard.kind === 'action' && selectedCard.actionType === 'map') {
        isMapMode = true;
      }
    }

    // Floating semi-transparent rotate banner over the board whenever a path card is selected
    if (isMyTurn && selectedCard?.kind === 'path' && !hasBrokenTools) {
      if (validPlacements.length === 0 && validFlippedCount > 0) {
        this.rotateHintEl.classList.remove('hidden', 'is-blocked');
        this.rotateHintEl.classList.add('is-warn');
        this.rotateHintEl.innerHTML = `
          <span class="rotate-hint-text">
            <span class="rotate-hint-icon" aria-hidden="true">⟳</span>
            <span>Sin hueco en ${rotation}° (${validFlippedCount} al girar) — presiona <kbd class="kbd-key">R</kbd> o <strong>Clic Derecho</strong></span>
          </span>
          <button type="button" class="board-rotate-btn" title="Rotar carta 180°">
            ⟳ Rotar 180°
          </button>
        `;
      } else if (validPlacements.length === 0 && validFlippedCount === 0) {
        this.rotateHintEl.classList.remove('hidden', 'is-warn');
        this.rotateHintEl.classList.add('is-blocked');
        this.rotateHintEl.innerHTML = `
          <span class="rotate-hint-text">
            <span>Sin casillas válidas en 0° ni 180° — Puedes descartar esta carta para pasar</span>
          </span>
        `;
      } else {
        this.rotateHintEl.classList.remove('hidden', 'is-warn', 'is-blocked');
        this.rotateHintEl.innerHTML = `
          <span class="rotate-hint-text">
            <span class="rotate-hint-icon" aria-hidden="true">⟳</span>
            <span>Rotar 180°: presiona <kbd class="kbd-key">R</kbd> o <strong>Clic Derecho</strong></span>
          </span>
          <button type="button" class="board-rotate-btn" title="Rotar carta 180°">
            ⟳ Rotar (${rotation}°)
          </button>
        `;
      }
    } else {
      this.rotateHintEl.classList.add('hidden');
      this.rotateHintEl.classList.remove('is-warn', 'is-blocked');
    }

    // Compute dynamic grid bounds (minimum 5x9 area x:0..8 y:-2..2 plus margin around all tiles & valid spots)
    let minX = 0;
    let maxX = 8;
    let minY = -2;
    let maxY = 2;

    for (const tile of Object.values(board)) {
      if (tile.x - 1 < minX) minX = tile.x - 1;
      if (tile.x + 1 > maxX) maxX = tile.x + 1;
      if (tile.y - 1 < minY) minY = tile.y - 1;
      if (tile.y + 1 > maxY) maxY = tile.y + 1;
    }
    for (const pos of validPlacements) {
      if (pos.x < minX) minX = pos.x;
      if (pos.x > maxX) maxX = pos.x;
      if (pos.y < minY) minY = pos.y;
      if (pos.y > maxY) maxY = pos.y;
    }

    this.lastBounds = { minX, maxX, minY, maxY };
    const validSet = new Set(validPlacements.map((p) => `${p.x},${p.y}`));

    const frag = document.createDocumentFragment();

    // 1. Render subtle empty grid slots inside the active bounds + emerald green valid spots
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const key = `${x},${y}`;
        if (board[key]) continue;

        const isValid = validSet.has(key);
        // Only draw empty dotted slots inside the classic 5x9 core OR right next to placed tiles, or if valid
        const insideCore = x >= 0 && x <= 8 && y >= -2 && y <= 2;
        if (!insideCore && !isValid) continue;

        const cell = document.createElement('div');
        cell.className = isValid ? 'board-cell board-cell-valid' : 'board-cell board-cell-slot';
        cell.style.left = `${x * stepX}px`;
        cell.style.top = `${y * stepY}px`;

        if (isValid && selectedCard) {
          cell.title = `Colocar aquí (${x}, ${y}) — Pulsa R para rotar`;
          const ghost = document.createElement('div');
          ghost.className = 'ghost-preview';
          ghost.style.transform = `rotate(${rotation}deg)`;
          ghost.innerHTML = renderPathCardSvg(selectedCard);
          cell.appendChild(ghost);

          cell.addEventListener('click', (e) => {
            if (this.didDrag) return;
            e.stopPropagation();
            this.callbacks.onPlacePath(x, y);
          });
        } else {
          const coordLabel = document.createElement('span');
          coordLabel.className = 'board-cell-coord';
          coordLabel.textContent = `${x},${y}`;
          cell.appendChild(coordLabel);
        }

        frag.appendChild(cell);
      }
    }

    // 2. Render all placed tiles (Start, Paths, Goals) with torchlight connectivity illumination
    const { reachableConnected, reachableAll } = computeBoardReachabilityClient(board);

    for (const tile of Object.values(board)) {
      const key = `${tile.x},${tile.y}`;
      const el = document.createElement('div');
      el.className = 'board-tile';
      el.dataset.coord = key;
      el.style.left = `${tile.x * stepX}px`;
      el.style.top = `${tile.y * stepY}px`;

      const isHiddenGoal = Boolean(tile.isGoal && !tile.revealed);
      if (tile.isStart) {
        el.classList.add('tile-lit', 'tile-start');
      } else if (isHiddenGoal) {
        el.classList.add('tile-goal-hidden');
      } else if (reachableConnected.has(key)) {
        el.classList.add('tile-lit');
        if (tile.isGoal && tile.goalType === 'gold') {
          el.classList.add('tile-gold');
        }
      } else if (reachableAll.has(key)) {
        // Dead-end directly attached to an active lit tunnel
        el.classList.add('tile-dead-attached');
      } else {
        // Disconnected from Start (e.g. severed by Rockfall or isolated)
        el.classList.add('tile-disconnected');
        if (!isRockfallMode && !isMapMode) {
          el.title = 'Túnel desconectado del inicio';
        }
      }

      if (this.recentlyPlacedKey === key) {
        el.classList.add('anim-tile-placed');
      }
      if (this.recentlyRevealedKeys.has(key)) {
        el.classList.add('anim-goal-reveal');
      }

      // Target highlights & dimming for Rockfall and Map
      if (isRockfallMode) {
        if (!tile.isStart && !tile.isGoal) {
          el.classList.add('tile-target-rockfall');
          el.title = `Derrumbar camino en (${tile.x}, ${tile.y})`;
          el.addEventListener('click', (e) => {
            if (this.didDrag) return;
            e.stopPropagation();
            this.callbacks.onRockfallTile(tile.x, tile.y);
          });
        } else {
          el.classList.add('tile-dimmed');
        }
      } else if (isMapMode) {
        if (tile.isGoal && !tile.revealed) {
          el.classList.add('tile-target-map');
          el.title = 'Usar Mapa para ver esta carta en privado';
          el.addEventListener('click', (e) => {
            if (this.didDrag) return;
            e.stopPropagation();
            this.callbacks.onMapGoal(tile.goalIndex);
          });
        } else {
          el.classList.add('tile-dimmed');
        }
      }

      const art = document.createElement('div');
      art.className = 'board-tile-art';
      const tileRot = tile.isGoal && !tile.revealed ? 0 : tile.rotation || 0;
      art.style.transform = `rotate(${tileRot}deg)`;
      art.innerHTML = renderPathCardSvg(tile);
      el.appendChild(art);

      frag.appendChild(el);
    }

    this.gridEl.innerHTML = '';
    this.gridEl.appendChild(frag);
  }
}
