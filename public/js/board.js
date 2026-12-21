import { renderGoldenMinecartSvg, renderPathCardSvg } from './svg.js';
import {
  computeBoardReachabilityClient,
  findShortestPathToGoldClient,
  getValidPlacementsClient,
} from './boardRules.js';

const GAP = 4;

export class BoardController {
  constructor(viewportEl, worldEl, gridEl, rotateHintEl, callbacks) {
    this.viewportEl = viewportEl;
    this.worldEl = worldEl;
    this.gridEl = gridEl;
    this.rotateHintEl = rotateHintEl;
    this.fxWorldEl = document.getElementById('board-fx-world');
    this.endBannerEl = document.getElementById('board-end-banner');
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

    // Round-end closing visual state
    this.winningPath = [];
    this.litWinPathKeys = new Set();
    this.goalArrivedKey = null;
    this.defeatStage = null; // null | 'flicker' | 'extinguished'
    this.deferUnreachedGoalKey = null;
    this._endAnimRaf = null;
    this._endAnimTimeouts = [];
    this._endAnimToken = 0;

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

  _scheduleEndTimeout(fn, delayMs, token) {
    const id = setTimeout(() => {
      this._endAnimTimeouts = this._endAnimTimeouts.filter((t) => t !== id);
      if (token !== this._endAnimToken) return;
      fn();
    }, delayMs);
    this._endAnimTimeouts.push(id);
    return id;
  }

  clearRoundEndEffects() {
    this._endAnimToken++;
    if (this._endAnimRaf) {
      cancelAnimationFrame(this._endAnimRaf);
      this._endAnimRaf = null;
    }
    for (const id of this._endAnimTimeouts) {
      clearTimeout(id);
    }
    this._endAnimTimeouts = [];

    this.winningPath = [];
    this.litWinPathKeys.clear();
    this.goalArrivedKey = null;
    this.defeatStage = null;
    this.deferUnreachedGoalKey = null;

    this.viewportEl.classList.remove(
      'board-victory-glow',
      'board-defeat-flicker',
      'board-defeat-extinguished',
      'anim-defeat-shake'
    );
    if (this.fxWorldEl) {
      this.fxWorldEl.innerHTML = '';
    }
    if (this.endBannerEl) {
      this.endBannerEl.classList.add('hidden');
      this.endBannerEl.classList.remove('is-defeat', 'is-victory');
      this.endBannerEl.textContent = '';
    }
  }

  _showEndBanner(text, variant = 'victory') {
    if (!this.endBannerEl) return;
    this.endBannerEl.textContent = text;
    this.endBannerEl.classList.remove('hidden', 'is-defeat', 'is-victory');
    this.endBannerEl.classList.add(variant === 'defeat' ? 'is-defeat' : 'is-victory');
  }

  _hideEndBanner() {
    if (!this.endBannerEl) return;
    this.endBannerEl.classList.add('hidden');
  }

  /**
   * Builds an exact world-space SVG path following the rail geometry along `path`
   * (straight centerlines + rounded 90-degree rail bends matching the SVG path cards).
   */
  _buildWinningPathSvgData(path) {
    const { stepX, stepY, w, h } = this._getCardMetrics();
    const pts = path.map((p) => ({
      x: p.x * stepX + w / 2,
      y: p.y * stepY + h / 2,
      gx: p.x,
      gy: p.y,
      key: `${p.x},${p.y}`,
    }));

    const cornerR = Math.min(w, h) * 0.26;
    let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;

    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1];
      const dx1 = Math.sign(curr.x - prev.x);
      const dy1 = Math.sign(curr.y - prev.y);
      const dx2 = Math.sign(next.x - curr.x);
      const dy2 = Math.sign(next.y - curr.y);

      if (dx1 === dx2 && dy1 === dy2) {
        d += ` L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`;
      } else {
        const bx = curr.x - dx1 * cornerR;
        const by = curr.y - dy1 * cornerR;
        const ax = curr.x + dx2 * cornerR;
        const ay = curr.y + dy2 * cornerR;
        d += ` L ${bx.toFixed(2)} ${by.toFixed(2)} Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${ax.toFixed(2)} ${ay.toFixed(2)}`;
      }
    }

    const last = pts[pts.length - 1];
    d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    const pad = 80;
    const vbX = minX - pad;
    const vbY = minY - pad;
    const vbW = Math.max(120, maxX - minX + pad * 2);
    const vbH = Math.max(120, maxY - minY + pad * 2);

    return { d, pts, vbX, vbY, vbW, vbH };
  }

  _createWinningOverlayElements(path, { revealFully = false } = {}) {
    if (!this.fxWorldEl || !Array.isArray(path) || path.length < 2) return null;
    const { d, pts, vbX, vbY, vbW, vbH } = this._buildWinningPathSvgData(path);
    const filterId = `winGoldGlow_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    this.fxWorldEl.innerHTML = `
      <svg
        class="board-winning-svg ${revealFully ? 'is-complete' : ''}"
        style="left:${vbX.toFixed(1)}px;top:${vbY.toFixed(1)}px;width:${vbW.toFixed(1)}px;height:${vbH.toFixed(1)}px;"
        viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}"
        overflow="visible"
        aria-hidden="true"
      >
        <defs>
          <filter id="${filterId}" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="4.5" result="blur"/>
            <feMerge>
              <feMergeNode in="blur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>
        <path class="win-rail-aura" d="${d}" filter="url(#${filterId})"/>
        <path class="win-rail-beam" d="${d}"/>
        <path class="win-rail-core" d="${d}"/>
      </svg>
    `;

    const svgEl = this.fxWorldEl.querySelector('.board-winning-svg');
    const auraPath = svgEl?.querySelector('.win-rail-aura');
    const beamPath = svgEl?.querySelector('.win-rail-beam');
    const corePath = svgEl?.querySelector('.win-rail-core');
    if (!beamPath) return null;

    const totalLen = beamPath.getTotalLength();
    for (const p of [auraPath, beamPath, corePath]) {
      if (!p) continue;
      p.style.strokeDasharray = `${totalLen}`;
      p.style.strokeDashoffset = revealFully ? '0' : `${totalLen}`;
    }

    return { svgEl, auraPath, beamPath, corePath, totalLen, pts };
  }

  /**
   * Immediately applies persistent round-end visual styling (used on reconnect/reload
   * directly into gold_draft or round_end without replaying the 2.7s intro animation).
   */
  applyStaticRoundEndState(state) {
    if (!state || !state.board) return;
    this.clearRoundEndEffects();

    const summary = state.roundSummary;
    const isVictory = summary && (summary.winnerTeam === 'miners' || summary.winnerTeam === 'selfish');
    const isDefeat = summary && (summary.winnerTeam === 'saboteadores' || summary.winnerTeam === 'none');

    if (isVictory) {
      const path =
        Array.isArray(summary.winningPath) && summary.winningPath.length >= 2
          ? summary.winningPath
          : findShortestPathToGoldClient(state.board);
      if (path.length >= 2) {
        this.winningPath = path;
        for (const p of path) {
          this.litWinPathKeys.add(`${p.x},${p.y}`);
        }
        const last = path[path.length - 1];
        this.goalArrivedKey = `${last.x},${last.y}`;
        this.viewportEl.classList.add('board-victory-glow');
        this._createWinningOverlayElements(path, { revealFully: true });
      }
    } else if (isDefeat) {
      this.defeatStage = 'extinguished';
      this.viewportEl.classList.add('board-defeat-extinguished');
    }
  }

  /**
   * Plays the ~2.7s sequential golden rail & illuminated SVG minecart traversal
   * from Start (0,0) to the connected Gold Treasure card before opening the round modal.
   */
  playVictoryPathSequence(
    board,
    serverPath,
    { winnerTeam = 'miners', onStep = null, onArrival = null, onComplete = null } = {}
  ) {
    this.clearRoundEndEffects();
    const token = this._endAnimToken;

    const path =
      Array.isArray(serverPath) && serverPath.length >= 2
        ? serverPath
        : findShortestPathToGoldClient(board);

    this.centerBoard(board);
    this.viewportEl.classList.add('board-victory-glow');

    const bannerMsg =
      winnerTeam === 'selfish'
        ? '👑 ¡El Enano Egoísta alcanzó el tesoro! Recorriendo la ruta...'
        : '✨ ¡Tesoro alcanzado! Recorriendo la ruta ganadora al oro...';
    this._showEndBanner(bannerMsg, 'victory');

    if (!path || path.length < 2) {
      this._scheduleEndTimeout(() => {
        this._hideEndBanner();
        onComplete?.();
      }, 2400, token);
      return;
    }

    this.winningPath = path;
    const overlay = this._createWinningOverlayElements(path, { revealFully: false });
    if (!overlay) {
      this._scheduleEndTimeout(() => {
        this._hideEndBanner();
        onComplete?.();
      }, 2400, token);
      return;
    }

    const { svgEl, auraPath, beamPath, corePath, totalLen, pts } = overlay;

    // Create illuminated SVG Minecart runner in world coordinates
    const runner = document.createElement('div');
    runner.className = 'board-gold-runner';
    runner.innerHTML = `
      <div class="gold-runner-headlamp"></div>
      <div class="gold-runner-cart">${renderGoldenMinecartSvg()}</div>
    `;
    runner.style.left = `${pts[0].x.toFixed(2)}px`;
    runner.style.top = `${pts[0].y.toFixed(2)}px`;
    this.fxWorldEl.appendChild(runner);

    const headlampEl = runner.querySelector('.gold-runner-headlamp');
    const cartEl = runner.querySelector('.gold-runner-cart');

    const illuminateTileAt = (idx) => {
      const node = path[idx];
      if (!node) return;
      const key = `${node.x},${node.y}`;
      this.litWinPathKeys.add(key);
      const tileEl = this.gridEl.querySelector(`.board-tile[data-coord="${key}"]`);
      if (tileEl) {
        tileEl.classList.add('tile-win-path');
        tileEl.classList.remove('tile-win-pulse');
        void tileEl.offsetWidth;
        tileEl.classList.add('tile-win-pulse');
      }
      const screenPt = this.getScreenCenterForCoord(node.x, node.y);
      onStep?.(idx, path.length, node, screenPt);
    };

    // Light Start tile immediately
    illuminateTileAt(0);

    const travelDurationMs = Math.min(1850, Math.max(1520, (path.length - 1) * 165));
    let lastLitIdx = 0;

    this._scheduleEndTimeout(() => {
      const startTime = performance.now();

      const tick = (now) => {
        if (token !== this._endAnimToken) return;
        const rawT = Math.min(1, (now - startTime) / travelDurationMs);
        // Gentle S-curve easing for tactile acceleration out of Start and sprint into Gold
        const eased = rawT < 0.5
          ? 2 * rawT * rawT
          : 1 - Math.pow(-2 * rawT + 2, 2) / 2;

        const dist = eased * totalLen;
        const offset = Math.max(0, totalLen - dist);
        if (auraPath) auraPath.style.strokeDashoffset = `${offset.toFixed(2)}`;
        if (beamPath) beamPath.style.strokeDashoffset = `${offset.toFixed(2)}`;
        if (corePath) corePath.style.strokeDashoffset = `${offset.toFixed(2)}`;

        const pt = beamPath.getPointAtLength(dist);
        const sampleA =
          dist < totalLen - 3.5 ? pt : beamPath.getPointAtLength(Math.max(0, totalLen - 3.5));
        const sampleB =
          dist < totalLen - 3.5 ? beamPath.getPointAtLength(dist + 3.5) : pt;
        const angleRad = Math.atan2(sampleB.y - sampleA.y, sampleB.x - sampleA.x);
        const angleDeg = (angleRad * 180) / Math.PI;

        runner.style.left = `${pt.x.toFixed(2)}px`;
        runner.style.top = `${pt.y.toFixed(2)}px`;
        if (headlampEl) {
          headlampEl.style.transform = `rotate(${angleDeg.toFixed(1)}deg)`;
        }
        if (cartEl) {
          // Keep minecart upright; flip horizontally if traveling West, subtle pitch if N/S
          const facingLeft = Math.cos(angleRad) < -0.25;
          const pitchDeg = Math.sin(angleRad) * 10;
          cartEl.style.transform = `${facingLeft ? 'scaleX(-1)' : ''} rotate(${pitchDeg.toFixed(1)}deg)`;
        }

        // Sequentially illuminate tiles as the minecart reaches them
        const targetStep = Math.min(
          path.length - 1,
          Math.floor(eased * (path.length - 1) + 0.15)
        );
        while (lastLitIdx < targetStep) {
          lastLitIdx++;
          illuminateTileAt(lastLitIdx);
        }

        if (rawT < 1) {
          this._endAnimRaf = requestAnimationFrame(tick);
          return;
        }

        // Arrival at the Gold Treasure!
        this._endAnimRaf = null;
        while (lastLitIdx < path.length - 1) {
          lastLitIdx++;
          illuminateTileAt(lastLitIdx);
        }

        const goalNode = path[path.length - 1];
        const goalKey = `${goalNode.x},${goalNode.y}`;
        this.goalArrivedKey = goalKey;
        svgEl?.classList.add('is-complete');
        runner.classList.add('is-arrived');

        const goalTileEl = this.gridEl.querySelector(`.board-tile[data-coord="${goalKey}"]`);
        if (goalTileEl) {
          goalTileEl.classList.add('tile-win-goal-burst');
        }

        // Expanding golden shockwave ring right over the treasure in world coordinates
        const goalWorldPt = pts[pts.length - 1];
        const ring = document.createElement('div');
        ring.className = 'board-goal-shockwave';
        ring.style.left = `${goalWorldPt.x.toFixed(1)}px`;
        ring.style.top = `${goalWorldPt.y.toFixed(1)}px`;
        this.fxWorldEl.appendChild(ring);

        const goalScreenPt = this.getScreenCenterForCoord(goalNode.x, goalNode.y);
        onArrival?.(goalNode, goalScreenPt);

        this._scheduleEndTimeout(() => {
          runner.remove();
          ring.remove();
        }, 780, token);

        this._scheduleEndTimeout(() => {
          this._hideEndBanner();
          onComplete?.();
        }, 880, token);
      };

      this._endAnimRaf = requestAnimationFrame(tick);
    }, 220, token);
  }

  /**
   * Plays the ~2.75s defeat closing sequence on the board when Miners fail (Saboteador victory):
   * 1) Torchlight flicker + light screen shake + falling cavern dust
   * 2) Progressive blackout with cold shadowy tint
   * 3) Dramatic reveal of the unreached Gold Treasure card with muted red frame & "Sin alcanzar" badge
   */
  playDefeatSequence(
    board,
    unreachedGoldGoal,
    {
      winnerTeam = 'saboteadores',
      onStart = null,
      onDustWave = null,
      onRevealUnreachedGold = null,
      onRequestRerender = null,
      onComplete = null,
    } = {}
  ) {
    this.clearRoundEndEffects();
    const token = this._endAnimToken;

    this.centerBoard(board);

    if (unreachedGoldGoal) {
      this.deferUnreachedGoalKey = `${unreachedGoldGoal.x},${unreachedGoldGoal.y}`;
      onRequestRerender?.();
    }

    const bannerMsg =
      winnerTeam === 'saboteadores'
        ? '🌑 Las antorchas se apagan... ¡Victoria de los Saboteadores!'
        : '🌑 Sin cartas restantes — El tesoro quedó sin alcanzar';
    this._showEndBanner(bannerMsg, 'defeat');

    // Stage 1 (0ms): Warm tunnel torches flicker + light rumble shake + falling dust/debris
    this.defeatStage = 'flicker';
    this.viewportEl.classList.add('board-defeat-flicker');
    this.viewportEl.classList.remove('anim-defeat-shake');
    void this.viewportEl.offsetWidth;
    this.viewportEl.classList.add('anim-defeat-shake');
    onStart?.(this.viewportEl);

    // Stage 2 (680ms): Torches extinguish progressively into cold shadowed darkness
    this._scheduleEndTimeout(() => {
      this.defeatStage = 'extinguished';
      this.viewportEl.classList.remove('board-defeat-flicker', 'anim-defeat-shake');
      this.viewportEl.classList.add('board-defeat-extinguished');
      onDustWave?.(this.viewportEl);
    }, 680, token);

    // Stage 3 (1260ms): Automatically flip open the hidden Gold Treasure card ("Sin alcanzar")
    this._scheduleEndTimeout(() => {
      if (unreachedGoldGoal) {
        this.deferUnreachedGoalKey = null;
        this.markRecentlyRevealed(unreachedGoldGoal.x, unreachedGoldGoal.y);
        onRequestRerender?.();
        const pt = this.getScreenCenterForCoord(unreachedGoldGoal.x, unreachedGoldGoal.y);
        onRevealUnreachedGold?.(unreachedGoldGoal, pt);
      }
    }, 1260, token);

    // Stage 4 (2750ms): Open Round Summary modal while darkened board stays behind
    this._scheduleEndTimeout(() => {
      this._hideEndBanner();
      onComplete?.();
    }, 2750, token);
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

      const isDeferredUnreached = Boolean(
        this.deferUnreachedGoalKey && this.deferUnreachedGoalKey === key && tile.unreached
      );
      const isHiddenGoal = Boolean((tile.isGoal && !tile.revealed) || isDeferredUnreached);
      const isUnreachedGold = Boolean(
        tile.isGoal && tile.goalType === 'gold' && tile.unreached && !isDeferredUnreached
      );

      if (tile.isStart) {
        el.classList.add('tile-lit', 'tile-start');
      } else if (isHiddenGoal) {
        el.classList.add('tile-goal-hidden');
      } else if (isUnreachedGold) {
        el.classList.add('tile-gold-unreached');
        el.title = 'Tesoro de oro sin alcanzar en esta ronda';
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

      if (this.litWinPathKeys.has(key)) {
        el.classList.add('tile-win-path');
      }
      if (this.goalArrivedKey === key) {
        el.classList.add('tile-win-goal-burst');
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
      const tileRot = isHiddenGoal ? 0 : tile.rotation || 0;
      art.style.transform = `rotate(${tileRot}deg)`;
      const tileForSvg = isDeferredUnreached ? { ...tile, revealed: false } : tile;
      art.innerHTML = renderPathCardSvg(tileForSvg);
      el.appendChild(art);

      if (isUnreachedGold) {
        const badge = document.createElement('div');
        badge.className = 'tile-unreached-badge';
        badge.innerHTML = `<span class="unreached-icon" aria-hidden="true">✕</span><span>Sin alcanzar</span>`;
        el.appendChild(badge);
      }

      frag.appendChild(el);
    }

    this.gridEl.innerHTML = '';
    this.gridEl.appendChild(frag);
  }
}
