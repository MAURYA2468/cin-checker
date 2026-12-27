// Inline SVG icon builder (zero dependencies, createElementNS only).

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_MARKUP = {
  sun: [
    ['circle', { cx: '12', cy: '12', r: '4' }],
    ['path', { d: 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19' }]
  ],
  moon: [
    ['path', { d: 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z' }]
  ],
  upload: [
    ['path', { d: 'M12 16V4m-5 5 5-5 5 5M4 20h16' }]
  ],
  download: [
    ['path', { d: 'M12 4v12m-5-5 5 5 5-5M4 20h16' }]
  ],
  importPdf: [
    ['path', { d: 'M6 3h9l4 4v14H6zM15 3v4h4M12 18v-6m-3 3 3-3 3 3' }]
  ],
  check: [
    ['path', { d: 'm5 12 4 4L19 6' }]
  ],
  sample: [
    ['path', { d: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z' }]
  ],
  clear: [
    ['path', { d: 'M6 6l12 12M18 6 6 18' }]
  ],
  copy: [
    ['path', { d: 'M9 9h11v11H9zM5 15H4V4h11v1' }]
  ],
  share: [
    ['path', { d: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1' }]
  ],
  search: [
    ['circle', { cx: '11', cy: '11', r: '7' }],
    ['path', { d: 'm20 20-4-4' }]
  ],
  valid: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'm8 12 3 3 5-6' }]
  ],
  warning: [
    ['path', { d: 'M12 3 2 21h20zM12 10v5M12 18h.01' }]
  ],
  error: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'm9 9 6 6m0-6-6 6' }]
  ],
  info: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'M12 11v6M12 7h.01' }]
  ],
  chevron: [
    ['path', { d: 'm6 9 6 6 6-6' }]
  ]
};

export function createIcon(name, { size = 18, className = 'icon-svg' } = {}) {
  const shapes = ICON_MARKUP[name] || ICON_MARKUP.info;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);

  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    svg.appendChild(node);
  }
  return svg;
}
