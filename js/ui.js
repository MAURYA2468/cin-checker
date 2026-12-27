import { getSegments } from './parser.js';
import { STATES, UNCONFIRMED_STATES, TYPES } from './rules.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const STATUS_META = {
  valid: { label: 'Valid format', cls: 'badge-valid', path: 'M20 6 9 17l-5-5' },
  warning: { label: 'Warning', cls: 'badge-warning', path: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z' },
  invalid: { label: 'Invalid', cls: 'badge-invalid', path: 'M18 6 6 18M6 6l12 12' }
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key === 'className') node.className = val;
    else if (key === 'text') node.textContent = val;
    else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val !== null && val !== undefined && val !== false) {
      node.setAttribute(key, val === true ? '' : String(val));
    }
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function makeStatusIcon(pathData) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'badge-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

function makeBadge(status) {
  const meta = STATUS_META[status] || STATUS_META.invalid;
  return el('span', { className: `badge ${meta.cls}` }, [
    makeStatusIcon(meta.path),
    meta.label
  ]);
}

function makeIssuesList(result) {
  const items = [];
  for (const err of result.errors) {
    items.push(el('li', { className: 'issue-error', text: err }));
  }
  for (const warn of result.warnings) {
    items.push(el('li', { className: 'issue-warning', text: warn }));
  }
  if (!items.length) return null;
  return el('ul', { className: 'issue-list' }, items);
}

function makeDecoderStrip(result) {
  const segments = getSegments(result);
  if (!segments.length) return null;

  const strip = el('div', { className: 'decoder-strip', 'aria-label': `Decoded segments for ${result.value}` });
  for (const seg of segments) {
    const stateCls =
      seg.state === 'error' ? 'is-error'
        : seg.state === 'warning' ? 'is-warning'
          : seg.state === 'shifted' ? 'is-shifted'
            : '';
    strip.appendChild(
      el('div', { className: `seg seg-${seg.key} ${stateCls}`.trim() }, [
        el('span', { className: 'seg-pos', text: seg.pos }),
        el('span', { className: 'seg-text', text: seg.text }),
        el('span', { className: 'seg-label', text: seg.label }),
        el('span', { className: 'seg-meaning', text: seg.meaning })
      ])
    );
  }
  return strip;
}

function getDisplayField(result, field, compact = false) {
  if (result.kind === 'LLP') return compact ? 'N/A' : 'Not applicable (LLPIN)';
  const val = result[field];
  return val != null && val !== '' ? String(val) : '—';
}

function makeDetailBlock(result) {
  const children = [];

  const metaLine = el('div', { className: 'detail-meta' }, [
    el('span', {}, [el('strong', { text: 'Kind: ' }), result.kind]),
    el('span', {}, [el('strong', { text: 'Listing: ' }), getDisplayField(result, 'listing')]),
    el('span', {}, [el('strong', { text: 'Line: ' }), String(result.line)])
  ]);
  children.push(metaLine);

  const strip = makeDecoderStrip(result);
  if (strip) children.push(strip);

  const issues = makeIssuesList(result);
  if (issues) children.push(el('div', { className: 'detail-issues' }, [issues]));

  if (result.raw !== result.value) {
    children.push(
      el('p', { className: 'raw-line' }, [
        'Cleaned from line ',
        String(result.line),
        ': ',
        el('code', { text: result.raw })
      ])
    );
  }
  if (result.duplicateOf) {
    children.push(
      el('p', { className: 'raw-line', text: `Duplicate of line ${result.duplicateOf}.` })
    );
  }
  return el('div', { className: 'detail-block' }, children);
}

export function renderSummary(container, wrap, allResults, onSelectFilter) {
  if (!allResults.length) {
    wrap.hidden = true;
    container.replaceChildren();
    return;
  }

  const total = allResults.length;
  const valid = allResults.filter((r) => r.status === 'valid').length;
  const warning = allResults.filter((r) => r.status === 'warning').length;
  const invalid = allResults.filter((r) => r.status === 'invalid').length;

  const cards = [
    { key: 'all', label: 'Total checked', value: total, note: 'Show all rows', cls: '' },
    { key: 'valid', label: 'Valid', value: valid, note: valid === total ? 'All lines passed' : 'Well formed', cls: 'is-valid' },
    { key: 'warning', label: 'Warnings', value: warning, note: warning ? 'Review flagged' : 'None found', cls: 'is-warning' },
    { key: 'invalid', label: 'Invalid', value: invalid, note: invalid ? 'Inspect errors' : 'None found', cls: 'is-invalid' }
  ];

  wrap.hidden = false;
  container.replaceChildren(
    ...cards.map((c) =>
      el('button', {
        type: 'button',
        className: `stat-card ${c.cls}`.trim(),
        onClick: () => onSelectFilter(c.key)
      }, [
        el('span', { className: 'stat-label', text: c.label }),
        el('span', { className: 'stat-value', text: c.value.toLocaleString('en-IN') }),
        el('span', { className: 'stat-note', text: c.note })
      ])
    )
  );
}

export function renderResults(container, { allResults, filtered, visibleCount, expandedKeys, onToggleExpand }) {
  if (!allResults.length) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }

  container.hidden = false;

  if (!filtered.length) {
    container.replaceChildren(
      el('div', { className: 'empty-state' }, [
        el('h3', { text: 'No matching rows' }),
        el('p', { text: 'Try switching the status filter or clearing your search box.' })
      ])
    );
    return;
  }

  const slice = filtered.slice(0, visibleCount);
  const indexMap = new Map(allResults.map((item, idx) => [item, idx]));

  // 6-column table: Identifier, Status, Listing, State, Year, Type
  const tbody = el('tbody');
  slice.forEach((r) => {
    const key = `${indexMap.get(r)}:${r.line}:${r.value}`;
    const isExpanded = expandedKeys.has(key);
    const hasFirstError = r.status === 'invalid' && r.errors.length > 0;

    const toggleBtn = el('button', {
      type: 'button',
      className: 'row-toggle',
      'data-expand-key': key,
      'aria-expanded': isExpanded ? 'true' : 'false',
      onClick: (e) => {
        e.stopPropagation();
        onToggleExpand(key);
      }
    }, [
      el('span', { className: 'id-cell', text: r.value }),
      r.duplicateOf ? el('span', { className: 'dup-tag', text: `dup L${r.duplicateOf}` }) : null,
      el('span', { className: 'row-hint', text: isExpanded ? 'Hide details' : 'Details' })
    ]);

    const tr = el('tr', {
      className: `data-row ${isExpanded ? 'is-expanded' : ''} ${hasFirstError ? 'has-error-preview' : ''}`.trim(),
      onClick: () => onToggleExpand(key)
    }, [
      el('td', { className: 'col-id' }, [toggleBtn]),
      el('td', { className: 'col-status' }, [makeBadge(r.status)]),
      el('td', { className: 'col-listing', text: getDisplayField(r, 'listing', true) }),
      el('td', { className: 'col-state', text: getDisplayField(r, 'state', true) }),
      el('td', { className: 'col-year mono', text: getDisplayField(r, 'year', true) }),
      el('td', { className: 'col-type', text: r.type || '—' })
    ]);
    tbody.appendChild(tr);

    if (hasFirstError) {
      tbody.appendChild(
        el('tr', { className: `error-preview-row ${isExpanded ? 'is-expanded' : ''}`.trim(), onClick: () => onToggleExpand(key) }, [
          el('td', { colspan: '6' }, [
            el('p', { className: 'error-preview-text', text: r.errors[0] })
          ])
        ])
      );
    }

    if (isExpanded) {
      tbody.appendChild(
        el('tr', { className: 'detail-row' }, [
          el('td', { colspan: '6' }, [makeDetailBlock(r)])
        ])
      );
    }
  });

  const tableWrap = el('div', { className: 'table-wrap' }, [
    el('table', { className: 'results-table' }, [
      el('thead', {}, [
        el('tr', {}, [
          el('th', { text: 'Identifier' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Listing' }),
          el('th', { text: 'State' }),
          el('th', { text: 'Year' }),
          el('th', { text: 'Type' })
        ])
      ]),
      tbody
    ])
  ]);

  // Cards (mobile & narrow right panel)
  const cardsWrap = el('div', { className: 'cards-list' });
  slice.forEach((r) => {
    const key = `${indexMap.get(r)}:${r.line}:${r.value}`;
    const isExpanded = expandedKeys.has(key);
    const hasFirstError = r.status === 'invalid' && r.errors.length > 0;

    const card = el('article', { className: 'result-card' }, [
      el('div', { className: 'card-top' }, [
        el('div', { className: 'card-id-group' }, [
          el('div', { className: 'card-id', text: r.value }),
          el('div', { className: 'card-sub muted', text: `Line ${r.line} · ${r.kind}${r.duplicateOf ? ` · Duplicate of line ${r.duplicateOf}` : ''}` })
        ]),
        makeBadge(r.status)
      ]),
      el('div', { className: 'card-meta' }, [
        el('div', {}, [el('span', { className: 'meta-label', text: 'Listing' }), getDisplayField(r, 'listing')]),
        el('div', {}, [el('span', { className: 'meta-label', text: 'State' }), getDisplayField(r, 'state')]),
        el('div', {}, [el('span', { className: 'meta-label', text: 'Year' }), getDisplayField(r, 'year')]),
        el('div', {}, [el('span', { className: 'meta-label', text: 'Type' }), r.type || '—'])
      ])
    ]);

    if (hasFirstError && !isExpanded) {
      card.appendChild(el('p', { className: 'error-preview-text', text: r.errors[0] }));
    }

    card.appendChild(
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm card-toggle-btn',
        'data-expand-key': key,
        'aria-expanded': isExpanded ? 'true' : 'false',
        onClick: () => onToggleExpand(key),
        text: isExpanded ? 'Hide details' : 'Show details & breakdown'
      })
    );

    if (isExpanded) {
      card.appendChild(makeDetailBlock(r));
    }

    cardsWrap.appendChild(card);
  });

  container.replaceChildren(tableWrap, cardsWrap);
}

export function renderReferenceTables(container) {
  const makeTable = (obj) => {
    const tbody = el('tbody');
    for (const [code, name] of Object.entries(obj)) {
      tbody.appendChild(el('tr', {}, [el('td', { text: code }), el('td', { text: name })]));
    }
    return el('table', { className: 'ref-table' }, [tbody]);
  };

  container.replaceChildren(
    el('div', { className: 'ref-group' }, [
      el('h3', { text: 'State / ROC codes' }),
      el('p', { className: 'muted ref-note', text: 'Not verified against official MCA records.' }),
      makeTable(STATES)
    ]),
    el('div', { className: 'ref-group' }, [
      el('h3', { text: 'Company type codes' }),
      el('p', { className: 'muted ref-note', text: 'Not verified against official MCA records.' }),
      makeTable(TYPES),
      el('h3', { className: 'ref-subhead', text: 'Newer or alternate state / ROC codes (shown with warning)' }),
      makeTable(UNCONFIRMED_STATES)
    ])
  );
}
