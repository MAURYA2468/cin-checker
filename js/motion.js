// Zero-dependency motion helpers (CSS + Web Animations API).
// Inspired by ibelick/motion-primitives (MIT). Respects prefers-reduced-motion.

const MOTION_FAST = 170;
const MOTION_REVEAL = 300;
const MOTION_THEME = 180;
const EASE_SMOOTH = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_SETTLE = 'cubic-bezier(0.2, 0, 0, 1)';

const numberFrames = new WeakMap();
const activeRowAnims = new Set();
const popoverAnims = new WeakMap();
let themeTimer = null;

export function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

export function cancelRowAnimations() {
  for (const anim of activeRowAnims) {
    try { anim.cancel(); } catch {}
  }
  activeRowAnims.clear();
}

export function staggerRows(elements, { stagger = 10, limit = 12, distance = 8, duration = 240 } = {}) {
  cancelRowAnimations();
  if (!elements || !elements.length || prefersReducedMotion()) return;

  const count = Math.min(elements.length, limit);
  const clampedDur = Math.min(duration, 240);
  const clampedStep = count > 1 ? Math.min(stagger, Math.floor(Math.max(0, 350 - clampedDur) / (count - 1))) : 0;

  for (let i = 0; i < count; i++) {
    const node = elements[i];
    if (!node || typeof node.animate !== 'function') continue;
    const delay = i * clampedStep;
    node.style.willChange = 'transform, opacity';
    const anim = node.animate(
      [
        { opacity: 0, transform: `translate3d(0, ${distance}px, 0)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ],
      {
        duration: clampedDur,
        delay,
        easing: EASE_SMOOTH,
        fill: 'backwards'
      }
    );
    activeRowAnims.add(anim);
    const cleanup = () => {
      activeRowAnims.delete(anim);
      node.style.willChange = '';
      node.style.opacity = '';
      node.style.transform = '';
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }
}

// Backward-compatible alias for existing callers
export function animateGroup(elements, opts = {}) {
  staggerRows(elements, opts);
}

export function animateCount(el, from, to, duration = 280) {
  if (!el) return;
  const prev = numberFrames.get(el);
  if (prev) cancelAnimationFrame(prev);

  const startVal = Number.isFinite(from) ? from : to;
  if (prefersReducedMotion() || startVal === to || duration <= 0) {
    el.textContent = to.toLocaleString('en-IN');
    return;
  }

  const startTime = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = Math.round(startVal + (to - startVal) * eased);
    el.textContent = current.toLocaleString('en-IN');
    if (t < 1) {
      numberFrames.set(el, requestAnimationFrame(tick));
    } else {
      numberFrames.delete(el);
    }
  };
  numberFrames.set(el, requestAnimationFrame(tick));
}

export function animateNumber(el, from, to, duration = 280) {
  animateCount(el, from, to, duration);
}

export function moveActivePill(container, indicator, activeSelector, instant = false) {
  if (!container || !indicator) return;
  const active = container.querySelector(activeSelector);
  if (!active || active.offsetWidth === 0) {
    indicator.style.opacity = '0';
    return;
  }
  const x = active.offsetLeft;
  const y = active.offsetTop;
  const w = active.offsetWidth;
  const h = active.offsetHeight;

  if (instant || prefersReducedMotion()) {
    indicator.style.transition = 'none';
  } else {
    indicator.style.transition = '';
  }
  indicator.style.width = `${w}px`;
  indicator.style.height = `${h}px`;
  indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  indicator.style.opacity = '1';

  if (instant || prefersReducedMotion()) {
    void indicator.offsetWidth;
    indicator.style.transition = '';
  }
}

export function attachSlidingIndicator(container, activeSelector) {
  if (!container) return { update: () => {} };
  const indicator = document.createElement('span');
  indicator.className = 'sliding-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  container.classList.add('has-sliding-indicator');
  container.prepend(indicator);

  const update = (instant = false) => moveActivePill(container, indicator, activeSelector, instant);

  let rafId = 0;
  const scheduleInstant = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      update(true);
    });
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleInstant);
    ro.observe(container);
  }
  window.addEventListener('resize', scheduleInstant, { passive: true });

  return { update };
}

export function toggleDisclosure(el, duration = 280) {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [
      { opacity: 0, transform: 'translate3d(0, -6px, 0)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' }
    ],
    { duration, easing: EASE_SMOOTH }
  );
}

export function animateDisclosureOpen(el, duration = 280) {
  toggleDisclosure(el, duration);
}

export function pulseRow(rowEl, duration = 700) {
  if (!rowEl) return;
  rowEl.classList.remove('is-jump-highlight');
  void rowEl.offsetWidth;
  rowEl.classList.add('is-jump-highlight');
  if (prefersReducedMotion()) return;
  if (typeof rowEl.animate === 'function') {
    rowEl.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0.92, transform: 'scale(1.003)' },
        { opacity: 1, transform: 'scale(1)' }
      ],
      { duration, easing: EASE_SETTLE }
    );
  }
}

export function blendTheme(root = document.documentElement) {
  if (!root || prefersReducedMotion()) return;
  root.classList.add('theme-transitioning');
  clearTimeout(themeTimer);
  themeTimer = setTimeout(() => {
    root.classList.remove('theme-transitioning');
  }, MOTION_THEME + 40);
}

export function revealHeadingWords(el, totalDuration = 600) {
  if (!el || el.dataset.revealed === '1') return;
  el.dataset.revealed = '1';
  if (prefersReducedMotion() || typeof el.animate !== 'function') return;

  const text = (el.textContent || '').trim();
  if (!text) return;
  const words = text.split(/\s+/);
  el.textContent = '';

  const spans = words.map((word, idx) => {
    const span = document.createElement('span');
    span.className = 'word-reveal';
    span.textContent = word;
    el.appendChild(span);
    if (idx < words.length - 1) el.appendChild(document.createTextNode(' '));
    return span;
  });

  const wordDur = Math.max(200, Math.round(totalDuration * 0.52));
  const step = spans.length > 1 ? Math.max(18, Math.round((totalDuration - wordDur) / (spans.length - 1))) : 0;

  spans.forEach((span, idx) => {
    span.animate(
      [
        { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ],
      {
        duration: wordDur,
        delay: idx * step,
        easing: EASE_SMOOTH,
        fill: 'backwards'
      }
    );
  });
}

export function animateProportionBar(barEl, duration = MOTION_REVEAL) {
  if (!barEl || prefersReducedMotion()) return;
  const segs = barEl.querySelectorAll('.prop-seg');
  segs.forEach((seg, idx) => {
    if (typeof seg.animate !== 'function') return;
    seg.animate(
      [
        { transform: 'scaleX(0)' },
        { transform: 'scaleX(1)' }
      ],
      {
        duration,
        delay: idx * 30,
        easing: EASE_SMOOTH,
        fill: 'backwards'
      }
    );
  });
}

export function animatePopover(panel, open) {
  if (!panel) return;
  const prev = popoverAnims.get(panel);
  if (prev) {
    prev.onfinish = null;
    try { prev.cancel(); } catch {}
    popoverAnims.delete(panel);
  }

  if (open) {
    panel.hidden = false;
    if (prefersReducedMotion() || typeof panel.animate !== 'function') return;
    const anim = panel.animate(
      [
        { opacity: 0, transform: 'scale(0.97) translate3d(0, -4px, 0)' },
        { opacity: 1, transform: 'scale(1) translate3d(0, 0, 0)' }
      ],
      { duration: 260, easing: EASE_SMOOTH }
    );
    popoverAnims.set(panel, anim);
    anim.onfinish = () => {
      if (popoverAnims.get(panel) === anim) popoverAnims.delete(panel);
    };
    return;
  }

  if (prefersReducedMotion() || typeof panel.animate !== 'function' || panel.hidden) {
    panel.hidden = true;
    return;
  }
  const anim = panel.animate(
    [
      { opacity: 1, transform: 'scale(1) translate3d(0, 0, 0)' },
      { opacity: 0, transform: 'scale(0.97) translate3d(0, -4px, 0)' }
    ],
    { duration: 150, easing: EASE_SETTLE }
  );
  popoverAnims.set(panel, anim);
  anim.onfinish = () => {
    if (popoverAnims.get(panel) === anim) {
      popoverAnims.delete(panel);
      panel.hidden = true;
    }
  };
}

export function animateViewSwap(el, duration = 220) {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [
      { opacity: 0, transform: 'translate3d(0, 6px, 0)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' }
    ],
    { duration, easing: EASE_SMOOTH }
  );
}

export function flashCopySuccess(btn, revertLabel = null) {
  if (!btn) return;
  const original = revertLabel ?? btn.dataset.origLabel ?? btn.textContent;
  btn.dataset.origLabel = original;
  clearTimeout(btn._copyTimer);
  btn.textContent = '✓ Copied';
  btn.classList.add('is-copied');
  if (!prefersReducedMotion() && typeof btn.animate === 'function') {
    btn.animate(
      [
        { opacity: 0.7, transform: 'scale(0.88)' },
        { opacity: 1, transform: 'scale(1)' }
      ],
      { duration: MOTION_FAST, easing: EASE_SMOOTH }
    );
  }
  btn._copyTimer = setTimeout(() => {
    btn.textContent = original;
    btn.classList.remove('is-copied');
  }, 1600);
}

export function attachSpotlight(container, itemSelector) {
  if (!container) return;
  try {
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
  } catch {
    return;
  }

  container.addEventListener('pointermove', (e) => {
    const card = e.target.closest(itemSelector);
    if (!card || !container.contains(card)) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    card.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  });
}

export function attachScrollProgress(barEl) {
  if (!barEl) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    const doc = document.documentElement;
    const scrollable = doc.scrollHeight - window.innerHeight;
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    barEl.style.transform = `scaleX(${ratio})`;
  };
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}
