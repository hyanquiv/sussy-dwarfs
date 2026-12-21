import { renderToolSvg } from './svg.js';

const fxLayer = () => document.getElementById('fx-layer');
const toastContainer = () => document.getElementById('toast-container');

export function showToast(message, type = 'info', durationMs = 3200) {
  const container = toastContainer();
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  container.appendChild(el);

  setTimeout(() => {
    el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateX(20px)';
    setTimeout(() => el.remove(), 260);
  }, durationMs);
}

function spawnParticlesAt(x, y, className, count, spread = 60, durationMs = 700) {
  const layer = fxLayer();
  if (!layer) return;

  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = `fx-particle ${className}`;
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const dist = spread * (0.45 + Math.random() * 0.75);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.setProperty('--dx', `${dx.toFixed(1)}px`);
    p.style.setProperty('--dy', `${dy.toFixed(1)}px`);
    p.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 420)}deg`);
    layer.appendChild(p);
    setTimeout(() => p.remove(), durationMs + 100);
  }
}

export function spawnDustBurstAt(x, y) {
  spawnParticlesAt(x, y, 'fx-dust', 12, 52, 680);
}

export function spawnRockfallAt(x, y, boardViewportEl) {
  if (boardViewportEl) {
    boardViewportEl.classList.remove('anim-board-shake');
    void boardViewportEl.offsetWidth;
    boardViewportEl.classList.add('anim-board-shake');
    setTimeout(() => boardViewportEl.classList.remove('anim-board-shake'), 520);
  }
  spawnParticlesAt(x, y, 'fx-rock', 16, 78, 820);
  spawnParticlesAt(x, y, 'fx-dust', 10, 56, 700);
}

export function spawnMapEyeAt(x, y) {
  const layer = fxLayer();
  if (!layer) return;
  const eye = document.createElement('div');
  eye.className = 'fx-map-eye';
  eye.textContent = '👁️';
  eye.style.left = `${x}px`;
  eye.style.top = `${y}px`;
  layer.appendChild(eye);
  setTimeout(() => eye.remove(), 1450);
}

export function spawnFlyingTool(fromEl, toEl, tool, isRepair) {
  const layer = fxLayer();
  if (!layer || !toEl) return;

  const toRect = toEl.getBoundingClientRect();
  const toX = toRect.left + toRect.width / 2;
  const toY = toRect.top + toRect.height / 2;

  let fromX = window.innerWidth / 2;
  let fromY = window.innerHeight - 100;
  if (fromEl) {
    const fromRect = fromEl.getBoundingClientRect();
    fromX = fromRect.left + fromRect.width / 2;
    fromY = fromRect.top + fromRect.height / 2;
  }

  const proj = document.createElement('div');
  proj.className = `fx-projectile ${isRepair ? 'is-repair' : 'is-sabotage'}`;
  proj.innerHTML = renderToolSvg(tool, { broken: !isRepair, size: 26 });
  proj.style.left = `${fromX}px`;
  proj.style.top = `${fromY}px`;
  proj.style.transform = 'translate(0, 0) scale(0.7)';
  layer.appendChild(proj);

  requestAnimationFrame(() => {
    const dx = toX - fromX;
    const dy = toY - fromY;
    proj.style.transform = `translate(${dx}px, ${dy}px) scale(1.15)`;
  });

  setTimeout(() => {
    proj.style.opacity = '0';
    spawnParticlesAt(toX, toY, isRepair ? 'fx-spark-green' : 'fx-spark-red', 14, 62, 700);
    const flashClass = isRepair ? 'anim-seat-hit-green' : 'anim-seat-hit-red';
    toEl.classList.remove(flashClass);
    void toEl.offsetWidth;
    toEl.classList.add(flashClass);
    setTimeout(() => {
      proj.remove();
      toEl.classList.remove(flashClass);
    }, 650);
  }, 520);
}

export function spawnGoldExplosion(originX = window.innerWidth / 2, originY = window.innerHeight / 2) {
  const layer = fxLayer();
  if (!layer) return;

  for (let i = 0; i < 42; i++) {
    const p = document.createElement('div');
    p.className = 'fx-particle fx-gold-confetti';
    const angle = Math.random() * Math.PI * 2;
    const dist = 80 + Math.random() * 260;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 90;
    p.style.left = `${originX}px`;
    p.style.top = `${originY}px`;
    p.style.setProperty('--dx', `${dx.toFixed(1)}px`);
    p.style.setProperty('--dy', `${dy.toFixed(1)}px`);
    p.style.animationDelay = `${(Math.random() * 0.25).toFixed(2)}s`;
    layer.appendChild(p);
    setTimeout(() => p.remove(), 1950);
  }
}

export function spawnGoldPathSparkle(x, y) {
  spawnParticlesAt(x, y, 'fx-gold-spark', 6, 34, 520);
}

/**
 * Celebratory treasure arrival burst: bright flash ring + golden sparks + confetti explosion.
 */
export function spawnTreasureArrivalBurst(originX, originY) {
  const layer = fxLayer();
  if (!layer) return;

  const flash = document.createElement('div');
  flash.className = 'fx-treasure-flash';
  flash.style.left = `${originX}px`;
  flash.style.top = `${originY}px`;
  layer.appendChild(flash);
  setTimeout(() => flash.remove(), 950);

  spawnParticlesAt(originX, originY, 'fx-gold-spark', 22, 105, 820);
  spawnGoldExplosion(originX, originY);
}

/**
 * Subtle falling cavern dust & fine debris drifting downward over the darkened mine board.
 */
export function spawnDefeatDustFall(viewportEl, count = 26) {
  const layer = fxLayer();
  if (!layer) return;

  const rect = viewportEl
    ? viewportEl.getBoundingClientRect()
    : { left: 0, top: 60, width: window.innerWidth, height: window.innerHeight - 160 };

  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    const isDebris = i % 4 === 0;
    p.className = `fx-particle ${isDebris ? 'fx-defeat-debris' : 'fx-defeat-dust'}`;
    const startX = rect.left + Math.random() * rect.width;
    const startY = rect.top + Math.random() * (rect.height * 0.42);
    const driftX = (Math.random() - 0.5) * 44;
    const fallY = 95 + Math.random() * Math.min(240, rect.height * 0.55);
    const delay = Math.random() * 0.55;
    const duration = 1.15 + Math.random() * 0.75;

    p.style.left = `${startX.toFixed(1)}px`;
    p.style.top = `${startY.toFixed(1)}px`;
    p.style.setProperty('--dx', `${driftX.toFixed(1)}px`);
    p.style.setProperty('--dy', `${fallY.toFixed(1)}px`);
    p.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 320)}deg`);
    p.style.animationDelay = `${delay.toFixed(2)}s`;
    p.style.animationDuration = `${duration.toFixed(2)}s`;
    layer.appendChild(p);
    setTimeout(() => p.remove(), Math.round((delay + duration) * 1000) + 120);
  }
}

export function spawnUnreachedCrimsonDust(x, y) {
  spawnParticlesAt(x, y, 'fx-crimson-dust', 14, 58, 760);
}
