// Zero-dependency motion helpers (CSS + Web Animations API).
// Inspired by ibelick/motion-primitives (MIT). Respects prefers-reduced-motion.

const numberFrames = new WeakMap();

export function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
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

  const wordDur = Math.max(220, Math.round(totalDuration * 0.55));
  const step = spans.length > 1 ? Math.max(20, Math.round((totalDuration - wordDur) / (spans.length - 1))) : 0;

  spans.forEach((span, idx) => {
    span.animate(
      [
        { opacity: 0, transform: 'translate3d(0, 10px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ],
      {
        duration: wordDur,
        delay: idx * step,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards'
      }
    );
  });
}

export function animateGroup(elements, { stagger = 40, limit = 15, distance = 16, duration = 340 } = {}) {
  if (!elements || !elements.length || prefersReducedMotion()) return;
  const count = Math.min(elements.length, limit);
  for (let i = 0; i < count; i++) {
    const node = elements[i];
    if (!node || typeof node.animate !== 'function') continue;
    node.animate(
      [
        { opacity: 0, transform: `translate3d(0, ${distance}px, 0)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ],
      {
        duration,
        delay: i * stagger,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards'
      }
    );
  }
}

export function animateNumber(el, from, to, duration = 500) {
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

export function attachSlidingIndicator(container, activeSelector) {
  if (!container) return { update: () => {} };
  const indicator = document.createElement('span');
  indicator.className = 'sliding-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  container.classList.add('has-sliding-indicator');
  container.prepend(indicator);

  const update = (instant = false) => {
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
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => update(true));
    ro.observe(container);
  }
  window.addEventListener('resize', () => update(true));

  return { update };
}

export function animateProportionBar(barEl, duration = 600) {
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
        delay: idx * 60,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards'
      }
    );
  });
}

export function animateDisclosureOpen(el, duration = 220) {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [
      { opacity: 0, transform: 'translate3d(0, -6px, 0)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' }
    ],
    { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );
}

export function animatePopover(panel, open) {
  if (!panel) return;
  if (open) {
    panel.hidden = false;
    if (prefersReducedMotion() || typeof panel.animate !== 'function') return;
    panel.animate(
      [
        { opacity: 0, transform: 'scale(0.94) translate3d(0, -6px, 0)' },
        { opacity: 1, transform: 'scale(1) translate3d(0, 0, 0)' }
      ],
      { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    return;
  }

  if (prefersReducedMotion() || typeof panel.animate !== 'function' || panel.hidden) {
    panel.hidden = true;
    return;
  }
  const anim = panel.animate(
    [
      { opacity: 1, transform: 'scale(1) translate3d(0, 0, 0)' },
      { opacity: 0, transform: 'scale(0.95) translate3d(0, -4px, 0)' }
    ],
    { duration: 130, easing: 'ease-in' }
  );
  anim.onfinish = () => {
    panel.hidden = true;
  };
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
