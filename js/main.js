import { parseList, filterResults } from './parser.js';
import { renderSummary, renderResults, renderInsights, renderReferenceTables } from './ui.js';
import { downloadCsv, buildShareUrl, readSharedTextFromHash } from './export.js';
import { downloadPdf } from './pdf-export.js';
import { formatPdfStatusBanner } from './pdf-import.js';
import { createIcon } from './icons.js';
import {
  validateBatch,
  validateFileMeta,
  parseFileContent,
  extractColumnEntries,
  mergeWithEntryLimit
} from './upload.js';
import {
  AUTO_CHECK_DELAY_TYPING,
  AUTO_CHECK_DELAY_INSTANT,
  shouldAutoCheck,
  formatCounterText,
  getPresetById,
  getEffectiveViewMode,
  getStaleResultsState,
  applySuggestionToText,
  applyAllSafeFixes,
  countSafeFixes,
  removeDuplicatesFromText,
  sortResults,
  matchesInsightFilter,
  getLinesTextByStatus,
  shouldShowCheckLoader,
  formatFileSize
} from './ui-helpers.js';
import {
  prefersReducedMotion,
  revealHeadingWords,
  staggerRows,
  animateCount,
  attachSlidingIndicator,
  animateProportionBar,
  toggleDisclosure,
  animatePopover,
  animateViewSwap,
  pulseRow,
  blendTheme,
  flashCopySuccess,
  attachSpotlight,
  attachScrollProgress,
  cancelRowAnimations
} from './motion.js';

const PAGE_SIZE = 200;

const state = {
  allResults: [],
  lastCheckedText: '',
  filter: 'all',
  search: '',
  insightFilter: null, // { kind: 'state' | 'type' | 'decade', value }
  sortKey: 'line',
  sortDir: 'asc',
  visibleCount: PAGE_SIZE,
  expandedKeys: new Set(),
  guideOpen: false,
  refOpen: false,
  viewMode: 'auto', // 'auto' | 'table' | 'cards'
  undoFix: null
};

const composerCard = document.getElementById('composer-card');
const dropOverlay = document.getElementById('drop-overlay');
const inputEl = document.getElementById('input-text');
const liveCounter = document.getElementById('live-counter');
const pasteBtn = document.getElementById('paste-btn');
const sampleChipsWrap = document.getElementById('sample-chips');
const chipBtns = Array.from(document.querySelectorAll('.chip-btn[data-preset]'));
const checkBtn = document.getElementById('check-btn');
const clearBtn = document.getElementById('clear-btn');
const autoCheckNote = document.getElementById('auto-check-note');
const workLoader = document.getElementById('work-loader');
const workLoaderText = document.getElementById('work-loader-text');
const statusToast = document.getElementById('status-toast');
const feedbackBar = document.getElementById('feedback-bar');
const feedbackText = document.getElementById('feedback-text');
const feedbackUndoBtn = document.getElementById('feedback-undo-btn');
const backToTopBtn = document.getElementById('back-to-top-btn');
const scrollProgressBar = document.getElementById('scroll-progress');
const homeHeroTitle = document.querySelector('.home-hero-title');
const filterPillsWrap = document.querySelector('.filter-pills');
const viewToggleWrap = document.querySelector('.view-toggle');
const summaryWrap = document.getElementById('summary-wrap');
const summaryGrid = document.getElementById('summary-grid');
const proportionBar = document.getElementById('proportion-bar');
const toolbar = document.getElementById('toolbar');
const viewTableBtn = document.getElementById('view-table-btn');
const viewCardsBtn = document.getElementById('view-cards-btn');
const resultsMetaRow = document.getElementById('results-meta-row');
const resultsMeta = document.getElementById('results-meta');
const undoBar = document.getElementById('undo-bar');
const undoText = document.getElementById('undo-text');
const undoBtn = document.getElementById('undo-btn');
const homeHero = document.getElementById('home-hero');
const homeGuideBtn = document.getElementById('home-guide-btn');
const homeRefBtn = document.getElementById('home-ref-btn');
const guideToggleBtn = document.getElementById('guide-toggle-btn');
const refToggleBtn = document.getElementById('ref-toggle-btn');
const guideCloseBtn = document.getElementById('guide-close-btn');
const refCloseBtn = document.getElementById('ref-close-btn');
const guideSection = document.getElementById('guide-section');
const referenceSection = document.getElementById('reference-section');
const referenceDetails = document.getElementById('reference-details');
const resultsContainer = document.getElementById('results-container');
const showMoreWrap = document.getElementById('show-more-wrap');
const showMoreBtn = document.getElementById('show-more-btn');
const searchInput = document.getElementById('search-input');
const mobileActionsBtn = document.getElementById('mobile-actions-btn');
const toolbarActionsPanel = document.getElementById('toolbar-actions-panel');
const copyValidBtn = document.getElementById('copy-valid-btn');
const copyInvalidBtn = document.getElementById('copy-invalid-btn');
const exportCsvBtn = document.getElementById('export-csv-btn');
const exportPdfBtn = document.getElementById('export-pdf-btn');
const shareLinkBtn = document.getElementById('share-link-btn');
const bulkActionsRow = document.getElementById('bulk-actions-row');
const applyAllFixesBtn = document.getElementById('apply-all-fixes-btn');
const removeDupsBtn = document.getElementById('remove-dups-btn');
const insightFilterChip = document.getElementById('insight-filter-chip');
const insightsPanel = document.getElementById('insights-panel');
const insightsContent = document.getElementById('insights-content');
const refSearchInput = document.getElementById('ref-search-input');
const themeBtn = document.getElementById('theme-btn');
const themePanel = document.getElementById('theme-panel');
const themeDeviceBtn = document.getElementById('theme-device-btn');
const tabLight = document.getElementById('tab-light');
const tabDark = document.getElementById('tab-dark');
const panelLight = document.getElementById('panel-light');
const panelDark = document.getElementById('panel-dark');
const themeOptionBtns = Array.from(document.querySelectorAll('.theme-option[data-theme-option]'));
const uploadBtn = document.getElementById('upload-btn');
const fileInput = document.getElementById('file-input');
const uploadPanel = document.getElementById('upload-panel');
const uploadConflictBar = document.getElementById('upload-conflict-bar');
const uploadConflictText = document.getElementById('upload-conflict-text');
const uploadReplaceBtn = document.getElementById('upload-replace-btn');
const uploadAppendBtn = document.getElementById('upload-append-btn');
const uploadCancelBtn = document.getElementById('upload-cancel-btn');
const uploadStatusList = document.getElementById('upload-status-list');
const refContent = document.getElementById('reference-content');
const filterPills = Array.from(document.querySelectorAll('.pill[data-filter]'));

let toastTimer = null;
let feedbackTimer = null;
const prevSummaryCounts = { total: 0, valid: 0, warning: 0, invalid: 0 };
let suppressRowStagger = false;
let animateNextStagger = false;

function showToast(msg, { toast = true, withUndo = false } = {}) {
  statusToast.textContent = msg;
  clearTimeout(toastTimer);
  clearTimeout(feedbackTimer);
  if (msg) {
    toastTimer = setTimeout(() => { statusToast.textContent = ''; }, 3200);
    if (toast) {
      feedbackText.textContent = msg;
      feedbackUndoBtn.hidden = !withUndo;
      feedbackBar.hidden = false;
      document.body.classList.add('has-feedback-toast');
      feedbackTimer = setTimeout(() => {
        if (!feedbackUndoBtn.hidden && state.undoFix) return;
        feedbackBar.hidden = true;
        document.body.classList.remove('has-feedback-toast');
      }, withUndo ? 6000 : 3200);
    }
  } else {
    feedbackBar.hidden = true;
    document.body.classList.remove('has-feedback-toast');
  }
}

function setLoader(active, label = 'Checking…') {
  workLoader.hidden = !active;
  workLoaderText.textContent = label;
}

const filterIndicator = attachSlidingIndicator(filterPillsWrap, '.pill.is-active');
const viewIndicator = attachSlidingIndicator(viewToggleWrap, '.view-btn[aria-pressed="true"]');
attachSpotlight(summaryGrid, '.stat-card');
attachScrollProgress(scrollProgressBar);

// Keep --header-h and --toolbar-h accurate for duplicate-jump sticky clearance
const siteHeader = document.querySelector('.site-header');
let lastHeaderH = -1;
let lastToolbarH = -1;
function syncStickyOffsets() {
  if (siteHeader) {
    const nextHeaderH = Math.round(siteHeader.getBoundingClientRect().height);
    if (nextHeaderH !== lastHeaderH) {
      lastHeaderH = nextHeaderH;
      document.documentElement.style.setProperty('--header-h', `${nextHeaderH}px`);
    }
  }
  const toolbarSticky = toolbar && !toolbar.hidden && getComputedStyle(toolbar).position === 'sticky';
  const nextToolbarH = toolbarSticky ? Math.round(toolbar.getBoundingClientRect().height) : 0;
  if (nextToolbarH !== lastToolbarH) {
    lastToolbarH = nextToolbarH;
    document.documentElement.style.setProperty('--toolbar-h', `${nextToolbarH}px`);
  }
}
if (typeof ResizeObserver !== 'undefined') {
  const stickyRo = new ResizeObserver(syncStickyOffsets);
  if (siteHeader) stickyRo.observe(siteHeader);
  if (toolbar) stickyRo.observe(toolbar);
}
syncStickyOffsets();

let autoCheckTimer = null;
let isComposing = false;

function cancelAutoCheck() {
  clearTimeout(autoCheckTimer);
  autoCheckTimer = null;
}

function syncActionButtons(filtered = getFilteredResults()) {
  const hasResults = state.allResults.length > 0;
  const stale = getStaleResultsState(inputEl.value, state.lastCheckedText, hasResults);
  if (pendingUpload || !stale.note) {
    autoCheckNote.hidden = true;
    autoCheckNote.textContent = '';
  } else {
    autoCheckNote.hidden = false;
    autoCheckNote.textContent = stale.note;
  }
  const filteredCount = filtered.length;
  const disableExports = !hasResults || stale.isStale || filteredCount === 0;
  copyValidBtn.disabled = !hasResults || stale.isStale || !filtered.some((r) => r.status === 'valid');
  copyInvalidBtn.disabled = !hasResults || stale.isStale || !filtered.some((r) => r.status === 'invalid');
  exportCsvBtn.disabled = disableExports;
  exportPdfBtn.disabled = disableExports;
  shareLinkBtn.disabled = !hasResults || stale.isStale;

  const safeFixCount = hasResults && !stale.isStale ? countSafeFixes(inputEl.value, state.allResults) : 0;
  const dupCount = hasResults && !stale.isStale ? state.allResults.filter((r) => Boolean(r.duplicateOf)).length : 0;
  const hasInsightChip = Boolean(state.insightFilter);

  applyAllFixesBtn.hidden = safeFixCount === 0;
  applyAllFixesBtn.textContent = `Apply all safe fixes (${safeFixCount.toLocaleString('en-IN')})`;
  applyAllFixesBtn.disabled = stale.isStale;

  removeDupsBtn.hidden = dupCount === 0;
  removeDupsBtn.textContent = `Remove duplicates (${dupCount.toLocaleString('en-IN')})`;
  removeDupsBtn.disabled = stale.isStale;

  insightFilterChip.hidden = !hasInsightChip;
  if (hasInsightChip) {
    insightFilterChip.textContent = `${state.insightFilter.kind}: ${state.insightFilter.value} ×`;
    insightFilterChip.setAttribute('aria-label', `Remove ${state.insightFilter.kind} filter ${state.insightFilter.value}`);
  }

  bulkActionsRow.hidden = applyAllFixesBtn.hidden && removeDupsBtn.hidden;
}

function updateComposerMeta() {
  const text = inputEl.value;
  liveCounter.textContent = formatCounterText(text);
  sampleChipsWrap.hidden = text.trim().length > 0;
  syncActionButtons();
}

function syncUploadPanelVisibility() {
  const hasConflict = !uploadConflictBar.hidden;
  const hasStatuses = !uploadStatusList.hidden && uploadStatuses.length > 0;
  uploadPanel.hidden = !hasConflict && !hasStatuses;
}

function getFilteredResults() {
  const base = filterResults(state.allResults, state.filter, state.search)
    .filter((r) => matchesInsightFilter(r, state.insightFilter));
  return sortResults(base, state.sortKey, state.sortDir);
}

function resetFilters() {
  state.filter = 'all';
  state.search = '';
  state.insightFilter = null;
  searchInput.value = '';
  state.visibleCount = PAGE_SIZE;
  updateUI();
}

let jumpHighlightTimer = null;

function clearUndoFix() {
  state.undoFix = null;
  undoBar.hidden = true;
  undoText.textContent = '';
  feedbackUndoBtn.hidden = true;
}

function showUndoFix(from, to) {
  const msg = `Applied fix: ${from} → ${to}`;
  undoText.textContent = msg;
  undoBar.hidden = false;
  showToast(msg, { withUndo: true });
}

function handleApplyFix(result) {
  if (!result || !result.suggestion) return;
  const previousText = inputEl.value;
  const applied = applySuggestionToText(previousText, result.line, result.raw, result.suggestion);
  if (!applied.ok) {
    showToast('Could not apply fix safely — edit that line directly.');
    return;
  }
  state.undoFix = { previousText, from: result.raw, to: result.suggestion };
  inputEl.value = applied.nextText;
  runCheck({ quiet: true });
  showUndoFix(result.raw, result.suggestion);
}

function handleUndoFix() {
  if (!state.undoFix) return;
  inputEl.value = state.undoFix.previousText;
  clearUndoFix();
  runCheck({ quiet: true });
  showToast('Fix undone.');
}

function handleApplyAllSafeFixes() {
  const previousText = inputEl.value;
  const res = applyAllSafeFixes(previousText, state.allResults);
  if (!res.ok) return;
  state.undoFix = { previousText };
  inputEl.value = res.nextText;
  runCheck({ quiet: true });
  const msg = `Applied ${res.count.toLocaleString('en-IN')} safe fix${res.count === 1 ? '' : 'es'}.`;
  undoText.textContent = msg;
  undoBar.hidden = false;
  showToast(msg, { withUndo: true });
}

function handleRemoveDuplicates() {
  const previousText = inputEl.value;
  const res = removeDuplicatesFromText(previousText, state.allResults);
  if (!res.ok) return;
  state.undoFix = { previousText };
  inputEl.value = res.nextText;
  runCheck({ quiet: true });
  const msg = `Removed ${res.count.toLocaleString('en-IN')} duplicate${res.count === 1 ? '' : 's'}.`;
  undoText.textContent = msg;
  undoBar.hidden = false;
  showToast(msg, { withUndo: true });
}

function handleSort(key) {
  if (state.sortKey === key) {
    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    state.sortKey = key;
    state.sortDir = 'asc';
  }
  updateUI();
}

function handleJumpToDuplicate(result) {
  if (!result || !result.duplicateOf) return;
  const targetIdx = state.allResults.findIndex((r) => r.value === result.value && r.line === result.duplicateOf);
  if (targetIdx === -1) return;
  const target = state.allResults[targetIdx];
  const key = `${targetIdx}:${target.line}:${target.value}`;

  let filtered = getFilteredResults();
  let filteredIdx = filtered.indexOf(target);
  if (filteredIdx === -1) {
    state.filter = 'all';
    state.search = '';
    state.insightFilter = null;
    searchInput.value = '';
    filtered = getFilteredResults();
    filteredIdx = filtered.indexOf(target);
  }
  if (filteredIdx >= state.visibleCount) {
    state.visibleCount = Math.ceil((filteredIdx + 1) / PAGE_SIZE) * PAGE_SIZE;
  }

  updateUI();

  const rowEl = resultsContainer.querySelector(`[data-row-key="${CSS.escape(key)}"]`);
  if (!rowEl) return;

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  rowEl.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });

  const focusBtn = resultsContainer.querySelector(`[data-expand-key="${CSS.escape(key)}"]`);
  if (focusBtn) {
    try { focusBtn.focus({ preventScroll: true }); } catch { focusBtn.focus(); }
  }

  resultsContainer.querySelectorAll('.is-jump-highlight').forEach((n) => n.classList.remove('is-jump-highlight'));
  pulseRow(rowEl, 700);
  clearTimeout(jumpHighlightTimer);
  jumpHighlightTimer = setTimeout(() => {
    rowEl.classList.remove('is-jump-highlight');
  }, 1800);
}

function updateUI() {
  const hasResults = state.allResults.length > 0;
  const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const effectiveView = getEffectiveViewMode(state.viewMode, (window.innerWidth * 16) / rootFontPx);

  composerCard.classList.toggle('is-compact', hasResults);
  toolbar.hidden = !hasResults;
  resultsMetaRow.hidden = !hasResults;
  homeHero.hidden = hasResults;
  guideSection.hidden = !state.guideOpen;
  if (referenceSection) referenceSection.hidden = !state.refOpen;
  guideToggleBtn.setAttribute('aria-expanded', String(state.guideOpen));
  guideToggleBtn.textContent = state.guideOpen ? 'Hide guide' : 'How to read a CIN';
  if (refToggleBtn) {
    refToggleBtn.setAttribute('aria-expanded', String(state.refOpen));
    refToggleBtn.textContent = state.refOpen ? 'Hide codes' : 'Code reference';
  }
  homeGuideBtn.setAttribute('aria-expanded', String(state.guideOpen));
  homeRefBtn.setAttribute('aria-expanded', String(state.refOpen && referenceDetails.open));

  viewTableBtn.setAttribute('aria-pressed', String(effectiveView === 'table'));
  viewCardsBtn.setAttribute('aria-pressed', String(effectiveView === 'cards'));

  for (const pill of filterPills) {
    pill.classList.toggle('is-active', pill.dataset.filter === state.filter);
  }

  const skipStagger = suppressRowStagger;
  suppressRowStagger = false;
  const shouldStagger = hasResults && (animateNextStagger || !skipStagger);
  animateNextStagger = false;

  if (!hasResults) {
    prevSummaryCounts.total = 0;
    prevSummaryCounts.valid = 0;
    prevSummaryCounts.warning = 0;
    prevSummaryCounts.invalid = 0;
  }

  renderSummary(summaryGrid, summaryWrap, proportionBar, state.allResults, state.filter, (filter) => {
    state.filter = filter;
    state.visibleCount = PAGE_SIZE;
    animateNextStagger = true;
    updateUI();
  });

  if (hasResults && !skipStagger) {
    const statCards = Array.from(summaryGrid.querySelectorAll('.stat-card'));
    const nextCounts = {
      total: state.allResults.length,
      valid: state.allResults.filter((r) => r.status === 'valid').length,
      warning: state.allResults.filter((r) => r.status === 'warning').length,
      invalid: state.allResults.filter((r) => r.status === 'invalid').length
    };
    const keys = ['total', 'valid', 'warning', 'invalid'];
    statCards.forEach((card, i) => {
      const valEl = card.querySelector('.stat-value');
      if (valEl) animateCount(valEl, prevSummaryCounts[keys[i]], nextCounts[keys[i]], 280);
    });
    Object.assign(prevSummaryCounts, nextCounts);
    animateProportionBar(proportionBar, 300);
  }

  const filtered = getFilteredResults();

  renderInsights(insightsPanel, insightsContent, state.allResults, state.insightFilter, (nextFilter) => {
    state.insightFilter = nextFilter;
    state.visibleCount = PAGE_SIZE;
    updateUI();
  });

  if (hasResults) {
    const shown = Math.min(state.visibleCount, filtered.length);
    const totalMatches = filtered.length;
    resultsMeta.textContent = totalMatches
      ? `Showing ${shown.toLocaleString('en-IN')} of ${totalMatches.toLocaleString('en-IN')} matching rows.`
      : '0 matching rows.';
    syncActionButtons(filtered);
  }

  renderResults(resultsContainer, {
    allResults: state.allResults,
    filtered,
    visibleCount: state.visibleCount,
    expandedKeys: state.expandedKeys,
    viewMode: effectiveView,
    inputText: inputEl.value,
    sortKey: state.sortKey,
    sortDir: state.sortDir,
    onSort: handleSort,
    onToggleExpand: (key) => {
      const opening = !state.expandedKeys.has(key);
      if (opening) state.expandedKeys.add(key);
      else state.expandedKeys.delete(key);
      updateUI();
      if (opening) {
        const rowEl = resultsContainer.querySelector(`[data-row-key="${CSS.escape(key)}"]`);
        const detail = rowEl
          ? (rowEl.nextElementSibling && rowEl.nextElementSibling.classList.contains('detail-row')
              ? rowEl.nextElementSibling
              : rowEl.querySelector('.detail-block'))
          : null;
        if (detail) toggleDisclosure(detail, 280);
      }
      const btn = resultsContainer.querySelector(`[data-expand-key="${CSS.escape(key)}"]`);
      if (btn) btn.focus();
    },
    onResetFilters: resetFilters,
    onApplyFix: handleApplyFix,
    onJumpToDuplicate: handleJumpToDuplicate,
    onCopyJson: async (jsonText, btnEl) => {
      try {
        await navigator.clipboard.writeText(jsonText);
        if (btnEl) flashCopySuccess(btnEl, 'Copy');
        showToast('Copied decoded JSON to clipboard.');
      } catch {
        showToast('Could not copy JSON automatically.');
      }
    }
  });

  if (hasResults && shouldStagger) {
    const rows = resultsContainer.querySelectorAll('.data-row, .result-card');
    staggerRows(rows, { stagger: 10, limit: 12, distance: 8, duration: 240 });
  } else {
    cancelRowAnimations();
  }

  if (hasResults) {
    requestAnimationFrame(() => {
      filterIndicator.update(false);
      viewIndicator.update(false);
    });
  }

  const remaining = filtered.length - state.visibleCount;
  if (hasResults && remaining > 0) {
    showMoreWrap.hidden = false;
    const nextBatch = Math.min(PAGE_SIZE, remaining);
    showMoreBtn.textContent = `Show ${nextBatch} more (${remaining.toLocaleString('en-IN')} remaining)`;
  } else {
    showMoreWrap.hidden = true;
  }

  updateComposerMeta();
}

function executeCheck(text, { scroll = false, quiet = false, isTyping = false } = {}) {
  const nextResults = parseList(text);

  if (quiet) {
    state.allResults = nextResults;
    state.lastCheckedText = text;
    const validKeys = new Set(nextResults.map((r, idx) => `${idx}:${r.line}:${r.value}`));
    for (const key of Array.from(state.expandedKeys)) {
      if (!validKeys.has(key)) state.expandedKeys.delete(key);
    }
    suppressRowStagger = isTyping && nextResults.length > 0;
    animateNextStagger = !isTyping;
    updateUI();
    return;
  }

  state.allResults = nextResults;
  state.lastCheckedText = text;
  state.visibleCount = PAGE_SIZE;
  state.expandedKeys.clear();
  state.filter = 'all';
  state.search = '';
  state.insightFilter = null;
  state.sortKey = 'line';
  state.sortDir = 'asc';
  searchInput.value = '';
  state.guideOpen = false;
  state.refOpen = false;
  animateNextStagger = true;

  if (!state.allResults.length) {
    showToast('No identifiers found in the pasted text.', { toast: true });
  } else {
    showToast(`Checked ${state.allResults.length.toLocaleString('en-IN')} line${state.allResults.length === 1 ? '' : 's'}.`, { toast: false });
  }
  updateUI();

  if (scroll && state.allResults.length > 0 && window.innerWidth < 900 && !summaryWrap.hidden) {
    const reduce = prefersReducedMotion();
    summaryWrap.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
}

function runCheck({ scroll = false, quiet = false, isTyping = false } = {}) {
  cancelAutoCheck();
  const text = inputEl.value;
  if (!quiet && shouldShowCheckLoader(text)) {
    setLoader(true, 'Checking large list…');
    requestAnimationFrame(() => {
      executeCheck(text, { scroll, quiet, isTyping });
      setLoader(false);
    });
    return;
  }
  executeCheck(text, { scroll, quiet, isTyping });
}

function scheduleAutoCheck(delay, { isTyping = false } = {}) {
  cancelAutoCheck();
  updateComposerMeta();
  const text = inputEl.value;

  if (!text.trim()) {
    state.allResults = [];
    state.lastCheckedText = '';
    state.expandedKeys.clear();
    updateUI();
    return;
  }

  if (!shouldAutoCheck(text, Boolean(pendingUpload), isComposing)) {
    return;
  }

  autoCheckTimer = setTimeout(() => {
    autoCheckTimer = null;
    if (shouldAutoCheck(inputEl.value, Boolean(pendingUpload), isComposing)) {
      runCheck({ quiet: true, isTyping });
    }
  }, delay);
}

let uploadGeneration = 0;
let uploadStatuses = [];
let pendingUpload = null;

function renderUploadStatuses() {
  if (!uploadStatuses.length) {
    uploadStatusList.hidden = true;
    uploadStatusList.replaceChildren();
    syncUploadPanelVisibility();
    return;
  }
  uploadStatusList.hidden = false;
  uploadStatusList.replaceChildren(
    ...uploadStatuses.map((item) => {
      const li = document.createElement('li');
      li.className = `upload-status-item is-${item.tone}`;

      const msg = document.createElement('span');
      msg.textContent = item.message;
      li.appendChild(msg);

      if (item.columns && item.onChooseColumn) {
        const row = document.createElement('div');
        row.className = 'upload-col-row';

        const select = document.createElement('select');
        select.className = 'upload-col-select';
        select.setAttribute('aria-label', `Select column for ${item.name}`);

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Choose a column…';
        select.appendChild(placeholder);

        for (const col of item.columns) {
          const opt = document.createElement('option');
          opt.value = String(col.index);
          opt.textContent = col.label;
          select.appendChild(opt);
        }

        select.addEventListener('change', () => {
          if (select.value === '') return;
          item.onChooseColumn(Number(select.value));
        });

        row.appendChild(select);
        li.appendChild(row);
      }

      return li;
    })
  );
  syncUploadPanelVisibility();
}

function updatePendingStatuses(stateLabel, toneOverride) {
  if (!pendingUpload) return;
  for (const ref of pendingUpload.statusRefs) {
    if (ref.pdfMeta && stateLabel === 'cancelled') {
      ref.message = `${ref.name} — ${formatPdfStatusBanner(ref.pdfMeta, 'cancelled')}`;
    } else {
      ref.message = `${ref.name} — ${ref.baseText.replace(/\bready\b/, stateLabel)}`;
    }
    if (toneOverride) ref.tone = toneOverride;
  }
  renderUploadStatuses();
}

function hideConflictBar({ markCancelled = false } = {}) {
  if (markCancelled && pendingUpload) {
    updatePendingStatuses('cancelled', 'error');
    fileInput.value = '';
  }
  pendingUpload = null;
  uploadConflictBar.hidden = true;
  uploadConflictText.textContent = '';
  syncUploadPanelVisibility();
  updateComposerMeta();
}

function refreshConflictText() {
  if (!pendingUpload) return;
  const count = pendingUpload.entries.length;
  const fileCount = pendingUpload.statusRefs.length;
  const label = fileCount === 1 ? pendingUpload.statusRefs[0].name : `${fileCount} files`;
  uploadConflictText.textContent = `Ready to load ${count.toLocaleString('en-IN')} entries from ${label}. Replace or append to the existing list?`;
}

function applyEntries(entries, mode, label, statusRefs = []) {
  const merged = mergeWithEntryLimit(inputEl.value, entries, mode);
  if (!merged.ok) {
    showToast(merged.reason);
    uploadStatuses.push({
      name: label,
      tone: 'error',
      message: `${label}: ${merged.reason}`
    });
    renderUploadStatuses();
    return false;
  }
  clearUndoFix();
  inputEl.value = merged.nextText;
  hideConflictBar();
  runCheck();
  for (const ref of statusRefs) {
    if (ref.pdfMeta) {
      const stage = mode === 'append' ? 'appended' : 'replaced';
      ref.message = `${ref.name} — ${formatPdfStatusBanner(ref.pdfMeta, stage)}`;
    } else {
      ref.message = `${ref.name} — ${ref.baseText.replace(/\bready\b/, 'loaded')} · Line numbers refer to the loaded list, not the original file.`;
    }
  }
  renderUploadStatuses();
  return true;
}

function queueEntriesForLoad(entries, statusRefs, { appendToPending = false } = {}) {
  if (!entries.length) return;
  if (appendToPending && pendingUpload) {
    pendingUpload.entries.push(...entries);
    pendingUpload.statusRefs.push(...statusRefs);
    refreshConflictText();
    uploadConflictBar.hidden = false;
    syncUploadPanelVisibility();
    updateComposerMeta();
    return;
  }
  if (inputEl.value.trim()) {
    pendingUpload = { entries: [...entries], statusRefs: [...statusRefs] };
    refreshConflictText();
    uploadConflictBar.hidden = false;
    syncUploadPanelVisibility();
    updateComposerMeta();
    return;
  }
  const label = statusRefs.length === 1 ? statusRefs[0].name : `${statusRefs.length} files`;
  applyEntries(entries, 'replace', label, statusRefs);
}

function buildReadyStatus(parsed, word = 'loaded') {
  if (parsed.pdfMeta) {
    const stage = word === 'ready' ? 'staged' : 'replaced';
    const banner = formatPdfStatusBanner(parsed.pdfMeta, stage);
    return {
      name: parsed.name,
      tone: parsed.source === 'external' ? 'warning' : 'ok',
      pdfMeta: parsed.pdfMeta,
      baseText: banner,
      message: `${parsed.name} — ${banner}`
    };
  }
  const parts = [`${parsed.entries.length.toLocaleString('en-IN')} ${word}`];
  if (parsed.skippedEmpty > 0) {
    parts.push(`${parsed.skippedEmpty.toLocaleString('en-IN')} empty skipped`);
  }
  let tone = 'ok';
  if (parsed.delimiterWarningCount > 0) {
    tone = 'warning';
    parts.push(`warning: ${parsed.delimiterWarningCount} cell${parsed.delimiterWarningCount === 1 ? '' : 's'} contain , ; or tab which the parser splits`);
  }
  const baseText = parts.join(' · ');
  return {
    name: parsed.name,
    tone,
    baseText,
    message: `${parsed.name} — ${baseText}`
  };
}

function readFileAsBytes(file) {
  return file.arrayBuffer().then((buf) => new Uint8Array(buf));
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  hideConflictBar({ markCancelled: true });

  const batchCheck = validateBatch(files);
  if (!batchCheck.ok) {
    uploadStatuses.push({ name: 'Upload', tone: 'error', message: batchCheck.reason });
    renderUploadStatuses();
    fileInput.value = '';
    return;
  }

  const myGen = uploadGeneration;
  const nextStatuses = [];
  const readyEntries = [];
  const readyRefs = [];

  for (const file of files) {
    const metaCheck = validateFileMeta(file);
    if (!metaCheck.ok) {
      nextStatuses.push({ name: file.name, tone: 'error', message: `${file.name} — ${metaCheck.reason}` });
      continue;
    }

    let bytes;
    const isPdf = /\.pdf$/i.test(file.name);
    if (isPdf) setLoader(true, `Reading ${file.name}…`);
    try {
      bytes = await readFileAsBytes(file);
    } catch {
      if (isPdf) setLoader(false);
      if (myGen !== uploadGeneration) return;
      nextStatuses.push({ name: file.name, tone: 'error', message: `${file.name} (${formatFileSize(file.size)}) — Could not read file.` });
      continue;
    }

    if (myGen !== uploadGeneration) {
      if (isPdf) setLoader(false);
      return;
    }

    const parsed = parseFileContent(file.name, bytes);
    if (isPdf) setLoader(false);
    if (!parsed.ok) {
      nextStatuses.push({ name: file.name, tone: 'error', message: `${file.name} (${formatFileSize(file.size)}) — ${parsed.reason}` });
      continue;
    }

    if (parsed.needsColumn) {
      const statusEntry = {
        name: file.name,
        tone: 'pending',
        message: `${file.name} — ${parsed.reason}`,
        columns: parsed.columns,
        onChooseColumn: (colIndex) => {
          if (myGen !== uploadGeneration) return;
          const extracted = extractColumnEntries(parsed.rows, colIndex);
          if (!extracted.entries.length) {
            statusEntry.tone = 'error';
            statusEntry.message = `${file.name} — Selected column has no non-empty values.`;
            statusEntry.columns = null;
            statusEntry.onChooseColumn = null;
            renderUploadStatuses();
            return;
          }
          const updated = buildReadyStatus({
            name: file.name,
            entries: extracted.entries,
            skippedEmpty: extracted.skippedEmpty,
            delimiterWarningCount: extracted.delimiterWarningCount
          }, 'ready');
          statusEntry.tone = updated.tone;
          statusEntry.baseText = updated.baseText;
          statusEntry.message = updated.message;
          statusEntry.columns = null;
          statusEntry.onChooseColumn = null;
          renderUploadStatuses();
          queueEntriesForLoad(extracted.entries, [statusEntry], { appendToPending: true });
        }
      };
      nextStatuses.push(statusEntry);
      continue;
    }

    const readyRef = buildReadyStatus(parsed, 'ready');
    const sizeLabel = formatFileSize(file.size);
    readyRef.message = `${readyRef.name} (${sizeLabel}) — ${readyRef.baseText}`;
    nextStatuses.push(readyRef);
    readyEntries.push(...parsed.entries);
    readyRefs.push(readyRef);
  }

  if (myGen !== uploadGeneration) return;

  uploadStatuses = nextStatuses;
  renderUploadStatuses();
  fileInput.value = '';

  if (readyEntries.length > 0) {
    queueEntriesForLoad(readyEntries, readyRefs, { appendToPending: false });
  }
}

function isFileDrag(e) {
  return Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
}

function clearAll() {
  cancelAutoCheck();
  clearUndoFix();
  uploadGeneration++;
  hideConflictBar();
  uploadStatuses = [];
  renderUploadStatuses();
  fileInput.value = '';
  inputEl.value = '';
  searchInput.value = '';
  state.allResults = [];
  state.lastCheckedText = '';
  state.filter = 'all';
  state.search = '';
  state.insightFilter = null;
  state.sortKey = 'line';
  state.sortDir = 'asc';
  state.visibleCount = PAGE_SIZE;
  state.expandedKeys.clear();
  state.guideOpen = false;
  state.refOpen = false;
  if (window.location.hash.startsWith('#list=')) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
  showToast('Cleared.');
  updateUI();
  inputEl.focus();
}

// Theme system (Match device default: ivory / charcoal; unknown saved values fall back to Match device)
const THEME_STORAGE_KEY = 'cin-checker-theme-state';
const LIGHT_THEMES = new Set(['ivory', 'paper']);
const DARK_THEMES = new Set(['charcoal', 'espresso']);
const THEME_META_COLORS = {
  ivory: '#FAF9F5',
  paper: '#FFFFFF',
  charcoal: '#262624',
  espresso: '#1F1B18'
};
const deviceDarkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const themeBtnIcon = document.getElementById('theme-btn-icon');
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

const themeState = {
  mode: 'device',
  lastLight: 'ivory',
  lastDark: 'charcoal'
};

try {
  const savedRaw = localStorage.getItem(THEME_STORAGE_KEY);
  if (savedRaw) {
    const parsed = JSON.parse(savedRaw);
    if (parsed && typeof parsed === 'object') {
      const validLight = LIGHT_THEMES.has(parsed.lastLight);
      const validDark = DARK_THEMES.has(parsed.lastDark);
      if (validLight) themeState.lastLight = parsed.lastLight;
      if (validDark) themeState.lastDark = parsed.lastDark;
      if (parsed.mode === 'light' && validLight) {
        themeState.mode = 'light';
      } else if (parsed.mode === 'dark' && validDark) {
        themeState.mode = 'dark';
      } else {
        themeState.mode = 'device';
      }
    }
  }
} catch {}

function saveThemeState() {
  try { localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(themeState)); } catch {}
}

function getActiveTheme() {
  if (themeState.mode === 'light' && LIGHT_THEMES.has(themeState.lastLight)) return themeState.lastLight;
  if (themeState.mode === 'dark' && DARK_THEMES.has(themeState.lastDark)) return themeState.lastDark;
  return deviceDarkMq && deviceDarkMq.matches ? 'charcoal' : 'ivory';
}

function showPolarityTab(polarity) {
  const isDark = polarity === 'dark';
  tabLight.setAttribute('aria-pressed', String(!isDark));
  tabDark.setAttribute('aria-pressed', String(isDark));
  panelLight.hidden = isDark;
  panelDark.hidden = !isDark;
}

function applyThemeState() {
  const active = getActiveTheme();
  const isDark = DARK_THEMES.has(active);
  document.documentElement.dataset.theme = active;
  if (themeColorMeta && THEME_META_COLORS[active]) {
    themeColorMeta.setAttribute('content', THEME_META_COLORS[active]);
  }
  if (themeBtnIcon) {
    themeBtnIcon.replaceChildren(createIcon(isDark ? 'moon' : 'sun', { size: 18 }));
  }
  themeDeviceBtn.setAttribute('aria-pressed', String(themeState.mode === 'device'));
  for (const btn of themeOptionBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeOption === active));
  }
  showPolarityTab(isDark ? 'dark' : 'light');
}

function mountStaticIcons() {
  const prependIcon = (node, name, size = 18) => {
    if (!node) return;
    node.prepend(createIcon(name, { size, className: 'icon-svg btn-icon' }));
  };
  const noticeSlot = document.getElementById('notice-icon');
  if (noticeSlot) noticeSlot.replaceChildren(createIcon('info', { size: 18, className: 'icon-svg notice-icon' }));
  const dropSlot = document.getElementById('drop-overlay-icon');
  if (dropSlot) dropSlot.replaceChildren(createIcon('importPdf', { size: 18 }));
  const searchSlot = document.getElementById('search-icon');
  if (searchSlot) searchSlot.replaceChildren(createIcon('search', { size: 18, className: 'icon-svg search-icon' }));
  const topSlot = document.getElementById('back-to-top-icon');
  if (topSlot) topSlot.replaceChildren(createIcon('chevron', { size: 18 }));
  if (guideCloseBtn) guideCloseBtn.replaceChildren(createIcon('clear', { size: 18 }));
  if (refCloseBtn) refCloseBtn.replaceChildren(createIcon('clear', { size: 18 }));
  document.querySelectorAll('.theme-tick-slot').forEach((slot) => {
    slot.replaceChildren(createIcon('check', { size: 16, className: 'icon-svg theme-tick' }));
  });

  prependIcon(pasteBtn, 'copy');
  prependIcon(uploadBtn, 'upload');
  prependIcon(checkBtn, 'check');
  prependIcon(clearBtn, 'clear');
  chipBtns.forEach((btn) => prependIcon(btn, 'sample', 16));
  prependIcon(copyValidBtn, 'copy', 16);
  prependIcon(copyInvalidBtn, 'copy', 16);
  prependIcon(exportCsvBtn, 'download', 16);
  prependIcon(exportPdfBtn, 'download', 16);
  prependIcon(shareLinkBtn, 'share', 16);
}

mountStaticIcons();

function setThemeMenuOpen(open) {
  animatePopover(themePanel, open);
  themeBtn.setAttribute('aria-expanded', String(open));
}

applyThemeState();

themeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  setThemeMenuOpen(themePanel.hidden);
});

themeDeviceBtn.addEventListener('click', () => {
  blendTheme();
  themeState.mode = 'device';
  saveThemeState();
  applyThemeState();
});

tabLight.addEventListener('click', () => {
  blendTheme();
  themeState.mode = 'light';
  if (!LIGHT_THEMES.has(themeState.lastLight)) themeState.lastLight = 'ivory';
  saveThemeState();
  applyThemeState();
});

tabDark.addEventListener('click', () => {
  blendTheme();
  themeState.mode = 'dark';
  if (!DARK_THEMES.has(themeState.lastDark)) themeState.lastDark = 'charcoal';
  saveThemeState();
  applyThemeState();
});

themeOptionBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const chosen = btn.dataset.themeOption;
    const polarity = btn.dataset.polarity;
    blendTheme();
    if (polarity === 'dark' && DARK_THEMES.has(chosen)) {
      themeState.mode = 'dark';
      themeState.lastDark = chosen;
    } else if (polarity === 'light' && LIGHT_THEMES.has(chosen)) {
      themeState.mode = 'light';
      themeState.lastLight = chosen;
    }
    saveThemeState();
    applyThemeState();
  });
});

document.addEventListener('click', (e) => {
  if (!themePanel.hidden && !themePanel.contains(e.target) && !themeBtn.contains(e.target)) {
    setThemeMenuOpen(false);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !themePanel.hidden) {
    setThemeMenuOpen(false);
    themeBtn.focus();
  }
});

if (deviceDarkMq) {
  const onDeviceSchemeChange = () => {
    if (themeState.mode === 'device') applyThemeState();
  };
  if (deviceDarkMq.addEventListener) deviceDarkMq.addEventListener('change', onDeviceSchemeChange);
  else if (deviceDarkMq.addListener) deviceDarkMq.addListener(onDeviceSchemeChange);
}

// Composer events
checkBtn.addEventListener('click', () => runCheck({ scroll: true }));
clearBtn.addEventListener('click', clearAll);

pasteBtn.addEventListener('click', async () => {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    showToast('Clipboard paste is unavailable here — press Ctrl/⌘+V inside the box.');
    inputEl.focus();
    return;
  }
  try {
    const text = await navigator.clipboard.readText();
    if (!text) {
      showToast('Clipboard is empty.');
      return;
    }
    inputEl.value = text;
    scheduleAutoCheck(AUTO_CHECK_DELAY_INSTANT);
  } catch {
    showToast('Clipboard access was blocked — press Ctrl/⌘+V inside the box.');
    inputEl.focus();
  }
});

chipBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = getPresetById(btn.dataset.preset);
    if (!preset) return;
    clearUndoFix();
    inputEl.value = preset.text;
    scheduleAutoCheck(AUTO_CHECK_DELAY_INSTANT);
  });
});

inputEl.addEventListener('compositionstart', () => {
  isComposing = true;
  cancelAutoCheck();
});

inputEl.addEventListener('compositionend', () => {
  isComposing = false;
  clearUndoFix();
  scheduleAutoCheck(AUTO_CHECK_DELAY_TYPING, { isTyping: true });
});

inputEl.addEventListener('input', () => {
  clearUndoFix();
  scheduleAutoCheck(AUTO_CHECK_DELAY_TYPING, { isTyping: true });
});

inputEl.addEventListener('paste', () => {
  clearUndoFix();
  setTimeout(() => scheduleAutoCheck(AUTO_CHECK_DELAY_INSTANT), 0);
});

inputEl.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    runCheck({ scroll: true });
  }
});

// Upload events
uploadBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  if (fileInput.files && fileInput.files.length) {
    handleFiles(fileInput.files);
  }
});

uploadReplaceBtn.addEventListener('click', () => {
  if (!pendingUpload) return;
  const label = pendingUpload.statusRefs.length === 1
    ? pendingUpload.statusRefs[0].name
    : `${pendingUpload.statusRefs.length} files`;
  applyEntries(pendingUpload.entries, 'replace', label, pendingUpload.statusRefs);
});

uploadAppendBtn.addEventListener('click', () => {
  if (!pendingUpload) return;
  const label = pendingUpload.statusRefs.length === 1
    ? pendingUpload.statusRefs[0].name
    : `${pendingUpload.statusRefs.length} files`;
  applyEntries(pendingUpload.entries, 'append', label, pendingUpload.statusRefs);
});

uploadCancelBtn.addEventListener('click', () => {
  hideConflictBar({ markCancelled: true });
  showToast('Upload cancelled.');
});

// File-only drag overlay over the entire composer card (enter/leave counter; single drop handler)
let dragDepth = 0;

composerCard.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});

composerCard.addEventListener('dragover', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
});

composerCard.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});

composerCard.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  e.stopPropagation();
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
    handleFiles(e.dataTransfer.files);
  }
});

// Prevent stray file drops outside the composer card from opening in the browser
window.addEventListener('dragover', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});

window.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
});

// View toggle (manual choice wins; does not re-parse or lose state)
viewTableBtn.addEventListener('click', () => {
  if (state.viewMode === 'table') return;
  cancelRowAnimations();
  state.viewMode = 'table';
  animateNextStagger = true;
  updateUI();
  animateViewSwap(resultsContainer, 220);
});

viewCardsBtn.addEventListener('click', () => {
  if (state.viewMode === 'cards') return;
  cancelRowAnimations();
  state.viewMode = 'cards';
  animateNextStagger = true;
  updateUI();
  animateViewSwap(resultsContainer, 220);
});

let resizeTimer = null;
let lastWindowWidth = window.innerWidth;
window.addEventListener('resize', () => {
  const nextWidth = window.innerWidth;
  if (nextWidth === lastWindowWidth) return;
  lastWindowWidth = nextWidth;
  if (state.viewMode !== 'auto' || !state.allResults.length) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    suppressRowStagger = true;
    updateUI();
  }, 100);
});

guideToggleBtn.addEventListener('click', () => {
  state.guideOpen = !state.guideOpen;
  updateUI();
});

if (guideCloseBtn) {
  guideCloseBtn.addEventListener('click', () => {
    state.guideOpen = false;
    updateUI();
  });
}

if (refCloseBtn) {
  refCloseBtn.addEventListener('click', () => {
    state.refOpen = false;
    updateUI();
  });
}

if (refToggleBtn) {
  refToggleBtn.addEventListener('click', () => {
    state.refOpen = !state.refOpen;
    if (state.refOpen) referenceDetails.open = true;
    updateUI();
    if (state.refOpen && referenceSection) {
      toggleDisclosure(referenceSection, 280);
    }
  });
}

undoBtn.addEventListener('click', handleUndoFix);
feedbackUndoBtn.addEventListener('click', handleUndoFix);

window.addEventListener('scroll', () => {
  const showTop = window.scrollY > 360;
  backToTopBtn.hidden = !showTop;
}, { passive: true });

backToTopBtn.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
});

homeGuideBtn.addEventListener('click', () => {
  state.guideOpen = !state.guideOpen;
  updateUI();
  if (state.guideOpen) {
    toggleDisclosure(guideSection, 280);
    guideSection.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }
});

homeRefBtn.addEventListener('click', () => {
  const willOpen = !state.refOpen;
  state.refOpen = willOpen;
  if (willOpen) referenceDetails.open = true;
  updateUI();
  if (willOpen) {
    toggleDisclosure(referenceSection || referenceDetails, 280);
    referenceDetails.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }
});

referenceDetails.addEventListener('toggle', () => {
  homeRefBtn.setAttribute('aria-expanded', String(state.refOpen && referenceDetails.open));
  if (referenceDetails.open) toggleDisclosure(refContent, 280);
});

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    state.filter = pill.dataset.filter;
    state.visibleCount = PAGE_SIZE;
    animateNextStagger = true;
    updateUI();
  });
});

let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.search = searchInput.value;
    if (state.search.trim()) {
      state.guideOpen = false;
      state.refOpen = false;
    }
    state.visibleCount = PAGE_SIZE;
    updateUI();
  }, 150);
});

showMoreBtn.addEventListener('click', () => {
  state.visibleCount += PAGE_SIZE;
  animateNextStagger = true;
  updateUI();
});

exportCsvBtn.addEventListener('click', () => {
  const filtered = getFilteredResults();
  if (!filtered.length) return;
  downloadCsv(filtered);
  showToast(`Exported ${filtered.length.toLocaleString('en-IN')} rows to CSV.`);
});

const FILTER_LABELS = {
  all: 'All rows',
  valid: 'Valid format only',
  warning: 'Warnings only',
  invalid: 'Invalid only',
  company: 'Companies only',
  llp: 'LLPs only'
};

exportPdfBtn.addEventListener('click', () => {
  const filtered = getFilteredResults();
  if (!filtered.length) return;
  const searchQuery = state.search.trim();
  const isFiltered = state.filter !== 'all' || searchQuery.length > 0 || Boolean(state.insightFilter);
  const filterLabel = FILTER_LABELS[state.filter] || state.filter;
  const filename = downloadPdf(state.allResults, filtered, {
    isFiltered,
    filterLabel: state.insightFilter ? `${filterLabel} (${state.insightFilter.kind}: ${state.insightFilter.value})` : filterLabel,
    searchQuery
  });
  showToast(`Exported ${filtered.length.toLocaleString('en-IN')} rows to ${filename}.`);
});

copyValidBtn.addEventListener('click', async () => {
  const text = getLinesTextByStatus(getFilteredResults(), 'valid');
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    flashCopySuccess(copyValidBtn);
    showToast('Copied valid lines to clipboard.');
  } catch {
    showToast('Could not copy automatically. Please select and copy from the list.');
  }
});

copyInvalidBtn.addEventListener('click', async () => {
  const text = getLinesTextByStatus(getFilteredResults(), 'invalid');
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    flashCopySuccess(copyInvalidBtn);
    showToast('Copied invalid lines to clipboard.');
  } catch {
    showToast('Could not copy automatically. Please select and copy from the list.');
  }
});

mobileActionsBtn.addEventListener('click', () => {
  const open = mobileActionsBtn.getAttribute('aria-expanded') !== 'true';
  mobileActionsBtn.setAttribute('aria-expanded', String(open));
  toolbarActionsPanel.classList.toggle('is-open', open);
});

applyAllFixesBtn.addEventListener('click', handleApplyAllSafeFixes);
removeDupsBtn.addEventListener('click', handleRemoveDuplicates);
insightFilterChip.addEventListener('click', () => {
  state.insightFilter = null;
  state.visibleCount = PAGE_SIZE;
  updateUI();
});

refSearchInput.addEventListener('input', () => {
  renderReferenceTables(refContent, refSearchInput.value);
});

shareLinkBtn.addEventListener('click', async () => {
  const res = buildShareUrl(inputEl.value);
  if (!res.ok) {
    showToast(res.reason);
    return;
  }
  history.replaceState(null, '', res.url);
  try {
    await navigator.clipboard.writeText(res.url);
    flashCopySuccess(shareLinkBtn);
    showToast('Share link copied to clipboard.');
  } catch {
    showToast('Share link ready in the address bar.');
  }
});

// Initialize (empty state and starter chips stay immediately visible at opacity: 1)
renderReferenceTables(refContent);

const shared = readSharedTextFromHash();
if (shared) {
  inputEl.value = shared;
  runCheck();
} else {
  updateUI();
  revealHeadingWords(homeHeroTitle, 600);
}

window.addEventListener('hashchange', () => {
  const nextShared = readSharedTextFromHash();
  if (nextShared) {
    inputEl.value = nextShared;
    runCheck();
  }
});
