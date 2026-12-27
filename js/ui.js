import { getSegments } from './parser.js';
import { STATES, UNCONFIRMED_STATES, TYPES } from './rules.js';
import {
  computeSummaryCounts,
  canApplySuggestion,
  computeInsights,
  buildSegmentSteps,
  formatResultJson
} from './ui-helpers.js';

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

function makeStepsList(result) {
  const steps = buildSegmentSteps(result);
  if (!steps.length) return null;
  const issues = steps.filter((s) => s.state !== 'pass');
  if (!issues.length) {
    return el('p', { className: 'all-pass-line', text: 'All segments pass.' });
  }
  const symbol = { warning: '!', error: '×' };
  const word = { warning: 'Warning', error: 'Error' };
  return el('ul', { className: 'steps-list', 'aria-label': 'Segment check issues' }, issues.map((step) =>
    el('li', { className: `step-item is-${step.state}` }, [
      el('span', { className: 'step-badge', 'aria-hidden': 'true', text: symbol[step.state] }),
      el('div', { className: 'step-copy' }, [
        el('strong', { text: `${word[step.state]} · ${step.label} (${step.pos}): ` }),
        `${step.text} — ${step.detail}`
      ])
    ])
  ));
}

function makeJsonCodeBlock(result, onCopyJson) {
  const jsonText = formatResultJson(result);
  return el('details', { className: 'json-details' }, [
    el('summary', { text: 'Decoded JSON' }),
    el('div', { className: 'code-block-wrap' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm code-block-copy',
        onClick: (e) => {
          e.stopPropagation();
          if (onCopyJson) onCopyJson(jsonText, e.currentTarget);
        },
        text: 'Copy'
      }),
      el('pre', { className: 'code-block' }, [el('code', { text: jsonText })])
    ])
  ]);
}

function makeDetailBlock(result, { inputText, onApplyFix, onJumpToDuplicate, onCopyJson }) {
  const children = [];

  const metaLine = el('div', { className: 'detail-meta drawer-type-row' }, [
    el('span', {}, [el('strong', { text: 'Type: ' }), result.type || '—'])
  ]);
  children.push(metaLine);

  const strip = makeDecoderStrip(result);
  if (strip) children.push(strip);

  const steps = makeStepsList(result);
  if (steps) children.push(steps);

  const issues = makeIssuesList(result);
  if (issues) children.push(el('div', { className: 'detail-issues' }, [issues]));

  children.push(makeJsonCodeBlock(result, onCopyJson));

  if (result.suggestion && canApplySuggestion(inputText, result.line, result.raw, result.suggestion)) {
    children.push(
      el('div', { className: 'fix-row' }, [
        el('span', { className: 'fix-hint' }, [
          'Suggested fix: ',
          el('code', { text: result.suggestion })
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm apply-fix-btn',
          onClick: (e) => {
            e.stopPropagation();
            onApplyFix(result);
          },
          text: 'Apply fix'
        })
      ])
    );
  }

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
      el('p', { className: 'raw-line' }, [
        el('button', {
          type: 'button',
          className: 'dup-link-inline',
          onClick: (e) => {
            e.stopPropagation();
            onJumpToDuplicate(result);
          },
          text: `Duplicate of line ${result.duplicateOf}`
        }),
        '.'
      ])
    );
  }
  return el('div', { className: 'detail-block' }, children);
}

export function renderSummary(container, wrap, barEl, allResults, activeFilter, onSelectFilter) {
  if (!allResults.length) {
    wrap.hidden = true;
    container.replaceChildren();
    barEl.replaceChildren();
    return;
  }

  const { total, valid, warning, invalid } = computeSummaryCounts(allResults);
  const cards = [
    { key: 'all', label: 'Total', value: total, cls: '' },
    { key: 'valid', label: 'Valid', value: valid, cls: 'is-valid' },
    { key: 'warning', label: 'Warning', value: warning, cls: 'is-warning' },
    { key: 'invalid', label: 'Invalid', value: invalid, cls: 'is-invalid' }
  ];

  wrap.hidden = false;
  container.replaceChildren(
    ...cards.map((c) =>
      el('button', {
        type: 'button',
        className: `stat-card ${c.cls} ${activeFilter === c.key ? 'is-selected' : ''}`.trim(),
        'aria-pressed': String(activeFilter === c.key),
        onClick: () => onSelectFilter(c.key)
      }, [
        el('span', { className: 'stat-label', text: c.label }),
        el('span', { className: 'stat-value', text: c.value.toLocaleString('en-IN') })
      ])
    )
  );

  const pct = (n) => `${((n / total) * 100).toFixed(2)}%`;
  const barSegs = [];
  if (valid > 0) barSegs.push(el('span', { className: 'prop-seg prop-valid', style: `width:${pct(valid)}` }));
  if (warning > 0) barSegs.push(el('span', { className: 'prop-seg prop-warning', style: `width:${pct(warning)}` }));
  if (invalid > 0) barSegs.push(el('span', { className: 'prop-seg prop-invalid', style: `width:${pct(invalid)}` }));
  barEl.setAttribute('aria-label', `${valid} valid, ${warning} warning, ${invalid} invalid out of ${total}`);
  barEl.replaceChildren(...barSegs);
}

export function renderResults(container, {
  allResults,
  filtered,
  visibleCount,
  expandedKeys,
  viewMode,
  inputText = '',
  sortKey = 'line',
  sortDir = 'asc',
  onSort,
  onToggleExpand,
  onResetFilters,
  onApplyFix,
  onJumpToDuplicate,
  onCopyJson
}) {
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
        el('p', { text: 'No entries match your active filter or search.' }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: onResetFilters,
          text: 'Reset filters'
        })
      ])
    );
    return;
  }

  const slice = filtered.slice(0, visibleCount);
  const indexMap = new Map(allResults.map((item, idx) => [item, idx]));

  if (viewMode === 'table') {
    const tbody = el('tbody');
    slice.forEach((r, i) => {
      const parity = i % 2 === 0 ? 'odd' : 'even';
      const key = `${indexMap.get(r)}:${r.line}:${r.value}`;
      const isExpanded = expandedKeys.has(key);
      const hasFirstError = r.status === 'invalid' && r.errors.length > 0;

      const expandBtn = el('button', {
        type: 'button',
        className: 'expand-btn',
        'data-expand-key': key,
        'aria-expanded': isExpanded ? 'true' : 'false',
        onClick: (e) => {
          e.stopPropagation();
          onToggleExpand(key);
        },
        text: isExpanded ? 'Hide' : 'Details'
      });

      const idCellContent = [
        el('span', { className: 'id-cell', text: r.value }),
        r.duplicateOf
          ? el('button', {
              type: 'button',
              className: 'dup-tag dup-link',
              style: 'margin-inline-start:6px',
              'aria-label': `Duplicate of line ${r.duplicateOf} — jump to first row`,
              onClick: (e) => {
                e.stopPropagation();
                onJumpToDuplicate(r);
              },
              text: `dup L${r.duplicateOf}`
            })
          : null
      ];

      const tr = el('tr', {
        className: `data-row ${isExpanded ? 'is-expanded' : ''} ${hasFirstError ? 'has-error-preview' : ''}`.trim(),
        'data-row-key': key,
        'data-parity': parity,
        'data-status': r.status,
        onClick: () => onToggleExpand(key)
      }, [
        el('td', { className: 'col-line mono muted', text: String(r.line) }),
        el('td', { className: 'col-id' }, idCellContent),
        el('td', { className: 'col-kind', 'data-label': 'Kind', text: r.kind }),
        el('td', { className: 'col-status' }, [makeBadge(r.status)]),
        el('td', { className: 'col-listing', 'data-label': 'Listing', text: getDisplayField(r, 'listing', true) }),
        el('td', { className: 'col-state', 'data-label': 'State', text: getDisplayField(r, 'state', true) }),
        el('td', { className: 'col-type', 'data-label': 'Type', text: r.type || '—' }),
        el('td', { className: 'col-year mono', 'data-label': 'Year', text: getDisplayField(r, 'year', true) }),
        el('td', { className: 'col-expand' }, [expandBtn])
      ]);
      tbody.appendChild(tr);

      if (hasFirstError) {
        tbody.appendChild(
          el('tr', {
            className: `error-preview-row ${isExpanded ? 'is-expanded' : ''}`.trim(),
            'data-parity': parity,
            'data-status': r.status,
            onClick: () => onToggleExpand(key)
          }, [
            el('td', { colspan: '9' }, [
              el('p', { className: 'error-preview-text', text: r.errors[0] })
            ])
          ])
        );
      }

      if (isExpanded) {
        tbody.appendChild(
          el('tr', {
            className: 'detail-row',
            'data-parity': parity,
            'data-status': r.status
          }, [
            el('td', { colspan: '9' }, [
              el('div', { className: 'detail-drawer-pin' }, [
                makeDetailBlock(r, { inputText, onApplyFix, onJumpToDuplicate, onCopyJson })
              ])
            ])
          ])
        );
      }
    });

    const makeSortTh = (label, key, cls = '') => {
      const isSorted = sortKey === key;
      const ariaSort = isSorted ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none';
      const arrow = isSorted ? (sortDir === 'desc' ? '▼' : '▲') : '';
      return el('th', { className: cls, 'aria-sort': ariaSort }, [
        el('button', {
          type: 'button',
          className: 'sort-btn',
          onClick: () => onSort(key)
        }, [
          label,
          arrow ? el('span', { className: 'sort-indicator', 'aria-hidden': 'true', text: arrow }) : null
        ])
      ]);
    };

    const tableWrap = el('div', { className: 'table-wrap' }, [
      el('table', { className: 'results-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            makeSortTh('Line', 'line'),
            makeSortTh('Identifier', 'value'),
            el('th', { text: 'Kind' }),
            makeSortTh('Status', 'status'),
            el('th', { text: 'Listing' }),
            makeSortTh('State / ROC', 'state'),
            el('th', { className: 'col-type', text: 'Type' }),
            makeSortTh('Year', 'year'),
            el('th', { text: 'Details' })
          ])
        ]),
        tbody
      ])
    ]);

    container.replaceChildren(tableWrap);
    return;
  }

  // Cards view
  const cardsWrap = el('div', { className: 'cards-list' });
  slice.forEach((r, i) => {
    const parity = i % 2 === 0 ? 'odd' : 'even';
    const key = `${indexMap.get(r)}:${r.line}:${r.value}`;
    const isExpanded = expandedKeys.has(key);
    const hasFirstError = r.status === 'invalid' && r.errors.length > 0;

    const cardSubChildren = [`Line ${r.line} · ${r.kind}`];
    if (r.duplicateOf) {
      cardSubChildren.push(' · ');
      cardSubChildren.push(
        el('button', {
          type: 'button',
          className: 'dup-link-inline',
          onClick: () => onJumpToDuplicate(r),
          text: `Duplicate of line ${r.duplicateOf}`
        })
      );
    }

    const card = el('article', {
      className: `result-card ${isExpanded ? 'is-expanded' : ''}`.trim(),
      'data-row-key': key,
      'data-parity': parity,
      'data-status': r.status
    }, [
      el('div', { className: 'card-top' }, [
        el('div', { className: 'card-id-group' }, [
          el('div', { className: 'card-id', text: r.value }),
          el('div', { className: 'card-sub muted' }, cardSubChildren)
        ]),
        makeBadge(r.status)
      ]),
      el('div', { className: 'card-meta' }, [
        el('div', {}, [el('span', { className: 'meta-label', text: 'Listing' }), getDisplayField(r, 'listing')]),
        el('div', {}, [el('span', { className: 'meta-label', text: 'State / ROC' }), getDisplayField(r, 'state')]),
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
      card.appendChild(makeDetailBlock(r, { inputText, onApplyFix, onJumpToDuplicate, onCopyJson }));
    }

    cardsWrap.appendChild(card);
  });

  container.replaceChildren(cardsWrap);
}

export function renderInsights(panel, container, allResults, insightFilter, onSelectInsight) {
  if (!allResults.length) {
    panel.hidden = true;
    panel.open = false;
    container.replaceChildren();
    return;
  }

  const { states, types, decades } = computeInsights(allResults);
  if (!states.length && !types.length && !decades.length) {
    panel.hidden = true;
    container.replaceChildren();
    return;
  }

  panel.hidden = false;

  const makeGroup = (title, kind, items) => {
    if (!items.length) return null;
    return el('div', { className: 'insight-group' }, [
      el('h3', { text: title }),
      el('div', { className: 'insight-list' }, items.map((item) => {
        const isActive = Boolean(insightFilter && insightFilter.kind === kind && insightFilter.value === item.label);
        return el('button', {
          type: 'button',
          className: `insight-item ${isActive ? 'is-active' : ''}`.trim(),
          'aria-pressed': String(isActive),
          onClick: () => onSelectInsight(isActive ? null : { kind, value: item.label })
        }, [
          el('span', { className: 'insight-item-label', text: item.label }),
          el('span', { className: 'insight-item-count', text: item.count.toLocaleString('en-IN') })
        ]);
      }))
    ]);
  };

  container.replaceChildren(
    ...[
      makeGroup('By State / ROC', 'state', states),
      makeGroup('By Company Type', 'type', types),
      makeGroup('By Incorporation Decade', 'decade', decades)
    ].filter(Boolean)
  );
}

export function renderReferenceTables(container, query = '') {
  const q = String(query ?? '').trim().toLowerCase();
  const filterEntries = (obj) =>
    Object.entries(obj).filter(([code, name]) => !q || code.toLowerCase().includes(q) || name.toLowerCase().includes(q));

  const makeTable = (entries) => {
    const tbody = el('tbody');
    for (const [code, name] of entries) {
      tbody.appendChild(el('tr', {}, [el('td', { text: code }), el('td', { text: name })]));
    }
    return el('table', { className: 'ref-table' }, [tbody]);
  };

  const stateEntries = filterEntries(STATES);
  const typeEntries = filterEntries(TYPES);
  const altEntries = filterEntries(UNCONFIRMED_STATES);

  if (!stateEntries.length && !typeEntries.length && !altEntries.length) {
    container.replaceChildren(el('p', { className: 'muted ref-note', text: 'No matching codes.' }));
    return;
  }

  const groups = [];
  if (stateEntries.length) {
    groups.push(el('div', { className: 'ref-group' }, [
      el('h3', { text: 'State / ROC codes' }),
      el('p', { className: 'muted ref-note', text: 'Not verified against official MCA records.' }),
      makeTable(stateEntries)
    ]));
  }
  if (typeEntries.length || altEntries.length) {
    const children = [];
    if (typeEntries.length) {
      children.push(
        el('h3', { text: 'Company type codes' }),
        el('p', { className: 'muted ref-note', text: 'Not verified against official MCA records.' }),
        makeTable(typeEntries)
      );
    }
    if (altEntries.length) {
      children.push(
        el('h3', { className: typeEntries.length ? 'ref-subhead' : '', text: 'Newer or alternate state / ROC codes (shown with warning)' }),
        makeTable(altEntries)
      );
    }
    groups.push(el('div', { className: 'ref-group' }, children));
  }

  container.replaceChildren(...groups);
}
