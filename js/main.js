import { parseList, filterResults } from './parser.js';
import { renderSummary, renderResults, renderReferenceTables } from './ui.js';
import { downloadCsv, getInvalidLinesText, buildShareUrl, readSharedTextFromHash } from './export.js';
import { downloadPdf } from './pdf-export.js';
import { formatPdfStatusBanner } from './pdf-import.js';
import {
  validateBatch,
  validateFileMeta,
  parseFileContent,
  extractColumnEntries,
  mergeWithEntryLimit
} from './upload.js';

const PAGE_SIZE = 200;

const SAMPLE_DATA = [
  'L17110MH1973PLC019786',
  '  u72200ka2015ptc123456  ',
  '1. L28920MH1945PLC004520,',
  'AAA-1234',
  'AAA1234',
  'U72200KA2015OPC123456',
  'L72200KA2015OPC123456',
  'L72200KA2015PTC123456',
  'U72200KA2O15PTC123456',
  'X1711AMH1973PLC019786',
  'L17110MH1973PLC01978',
  'U72200ZZ2015PTC123456',
  'U72200DC2026PTC123456',
  'AAA-1234'
].join('\n');

const state = {
  allResults: [],
  filter: 'all',
  search: '',
  visibleCount: PAGE_SIZE,
  expandedKeys: new Set(),
  guideOpen: false
};

const inputEl = document.getElementById('input-text');
const checkBtn = document.getElementById('check-btn');
const sampleBtn = document.getElementById('sample-btn');
const clearBtn = document.getElementById('clear-btn');
const statusToast = document.getElementById('status-toast');
const summaryWrap = document.getElementById('summary-wrap');
const summaryGrid = document.getElementById('summary-grid');
const toolbar = document.getElementById('toolbar');
const resultsMetaRow = document.getElementById('results-meta-row');
const resultsMeta = document.getElementById('results-meta');
const guideToggleBtn = document.getElementById('guide-toggle-btn');
const guideSection = document.getElementById('guide-section');
const resultsContainer = document.getElementById('results-container');
const showMoreWrap = document.getElementById('show-more-wrap');
const showMoreBtn = document.getElementById('show-more-btn');
const searchInput = document.getElementById('search-input');
const copyInvalidBtn = document.getElementById('copy-invalid-btn');
const exportCsvBtn = document.getElementById('export-csv-btn');
const exportPdfBtn = document.getElementById('export-pdf-btn');
const shareLinkBtn = document.getElementById('share-link-btn');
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
const uploadConflictBar = document.getElementById('upload-conflict-bar');
const uploadConflictText = document.getElementById('upload-conflict-text');
const uploadReplaceBtn = document.getElementById('upload-replace-btn');
const uploadAppendBtn = document.getElementById('upload-append-btn');
const uploadCancelBtn = document.getElementById('upload-cancel-btn');
const uploadStatusList = document.getElementById('upload-status-list');
const refContent = document.getElementById('reference-content');
const filterPills = Array.from(document.querySelectorAll('.pill[data-filter]'));

let toastTimer = null;
function showToast(msg) {
  statusToast.textContent = msg;
  clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => { statusToast.textContent = ''; }, 3200);
  }
}

function getFilteredResults() {
  return filterResults(state.allResults, state.filter, state.search);
}

function updateUI() {
  const hasResults = state.allResults.length > 0;

  toolbar.hidden = !hasResults;
  resultsMetaRow.hidden = !hasResults;
  guideSection.hidden = hasResults ? !state.guideOpen : false;
  guideToggleBtn.setAttribute('aria-expanded', String(state.guideOpen));
  guideToggleBtn.textContent = state.guideOpen ? 'Hide guide' : 'How to read a CIN';

  for (const pill of filterPills) {
    pill.classList.toggle('is-active', pill.dataset.filter === state.filter);
  }

  renderSummary(summaryGrid, summaryWrap, state.allResults, (filter) => {
    state.filter = filter;
    state.visibleCount = PAGE_SIZE;
    updateUI();
  });

  const filtered = getFilteredResults();

  if (hasResults) {
    const shown = Math.min(state.visibleCount, filtered.length);
    const totalMatches = filtered.length;
    resultsMeta.textContent = totalMatches
      ? `Showing ${shown.toLocaleString('en-IN')} of ${totalMatches.toLocaleString('en-IN')} matching rows.`
      : '0 matching rows.';
    copyInvalidBtn.disabled = !state.allResults.some((r) => r.status === 'invalid');
    exportCsvBtn.disabled = totalMatches === 0;
    exportPdfBtn.disabled = totalMatches === 0;
  }

  renderResults(resultsContainer, {
    allResults: state.allResults,
    filtered,
    visibleCount: state.visibleCount,
    expandedKeys: state.expandedKeys,
    onToggleExpand: (key) => {
      if (state.expandedKeys.has(key)) state.expandedKeys.delete(key);
      else state.expandedKeys.add(key);
      updateUI();
      const buttons = Array.from(resultsContainer.querySelectorAll('[data-expand-key]'))
        .filter((btn) => btn.dataset.expandKey === key);
      const visibleBtn = buttons.find((btn) => btn.getClientRects().length > 0);
      if (visibleBtn) visibleBtn.focus();
    }
  });

  const remaining = filtered.length - state.visibleCount;
  if (hasResults && remaining > 0) {
    showMoreWrap.hidden = false;
    const nextBatch = Math.min(PAGE_SIZE, remaining);
    showMoreBtn.textContent = `Show ${nextBatch} more (${remaining.toLocaleString('en-IN')} remaining)`;
  } else {
    showMoreWrap.hidden = true;
  }
}

function runCheck({ scroll = false } = {}) {
  const text = inputEl.value;
  state.allResults = parseList(text);
  state.visibleCount = PAGE_SIZE;
  state.expandedKeys.clear();
  state.filter = 'all';
  state.search = '';
  searchInput.value = '';
  state.guideOpen = false;

  if (!state.allResults.length) {
    showToast('No identifiers found in the pasted text.');
  } else {
    showToast(`Checked ${state.allResults.length.toLocaleString('en-IN')} line${state.allResults.length === 1 ? '' : 's'}.`);
  }
  updateUI();

  if (scroll && state.allResults.length > 0 && window.innerWidth < 900 && !summaryWrap.hidden) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    summaryWrap.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
}

function loadSample() {
  inputEl.value = SAMPLE_DATA;
  runCheck();
}

let uploadGeneration = 0;
let uploadStatuses = [];
let pendingUpload = null;

function renderUploadStatuses() {
  if (!uploadStatuses.length) {
    uploadStatusList.hidden = true;
    uploadStatusList.replaceChildren();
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
  for (const ref of statusRefs) {
    if (ref.pdfMeta) {
      const stage = mode === 'append' ? 'appended' : 'replaced';
      ref.message = `${ref.name} — ${formatPdfStatusBanner(ref.pdfMeta, stage)}`;
    } else {
      ref.message = `${ref.name} — ${ref.baseText.replace(/\bready\b/, 'loaded')} · Line numbers refer to the loaded list, not the original file.`;
    }
  }
  renderUploadStatuses();
  inputEl.value = merged.nextText;
  hideConflictBar();
  runCheck();
  return true;
}

function queueEntriesForLoad(entries, statusRefs, { appendToPending = false } = {}) {
  if (!entries.length) return;
  if (appendToPending && pendingUpload) {
    pendingUpload.entries.push(...entries);
    pendingUpload.statusRefs.push(...statusRefs);
    refreshConflictText();
    uploadConflictBar.hidden = false;
    return;
  }
  if (inputEl.value.trim()) {
    pendingUpload = { entries: [...entries], statusRefs: [...statusRefs] };
    refreshConflictText();
    uploadConflictBar.hidden = false;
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

  // A new file upload replaces an older pending upload and marks it cancelled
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
    try {
      bytes = await readFileAsBytes(file);
    } catch {
      if (myGen !== uploadGeneration) return;
      nextStatuses.push({ name: file.name, tone: 'error', message: `${file.name} — Could not read file.` });
      continue;
    }

    if (myGen !== uploadGeneration) return;

    const parsed = parseFileContent(file.name, bytes);
    if (!parsed.ok) {
      nextStatuses.push({ name: file.name, tone: 'error', message: `${file.name} — ${parsed.reason}` });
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
  uploadGeneration++;
  hideConflictBar();
  uploadStatuses = [];
  renderUploadStatuses();
  fileInput.value = '';
  inputEl.value = '';
  searchInput.value = '';
  state.allResults = [];
  state.filter = 'all';
  state.search = '';
  state.visibleCount = PAGE_SIZE;
  state.expandedKeys.clear();
  state.guideOpen = false;
  if (window.location.hash.startsWith('#list=')) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
  showToast('Cleared.');
  updateUI();
  inputEl.focus();
}

// Theme system (Match device default; remembers last Light & last Dark separately)
const THEME_STORAGE_KEY = 'cin-checker-theme-state';
const LIGHT_THEMES = new Set(['white', 'cream', 'mint', 'mist']);
const DARK_THEMES = new Set(['midnight', 'dim', 'brown']);
const deviceDarkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

const themeState = {
  mode: 'device', // 'device' | 'light' | 'dark'
  lastLight: 'white',
  lastDark: 'midnight'
};

try {
  const savedRaw = localStorage.getItem(THEME_STORAGE_KEY);
  if (savedRaw) {
    const parsed = JSON.parse(savedRaw);
    if (parsed && typeof parsed === 'object') {
      if (LIGHT_THEMES.has(parsed.lastLight)) themeState.lastLight = parsed.lastLight;
      if (DARK_THEMES.has(parsed.lastDark)) themeState.lastDark = parsed.lastDark;
      if (parsed.mode === 'device' || parsed.mode === 'light' || parsed.mode === 'dark') {
        themeState.mode = parsed.mode;
      }
    }
  }
} catch {}

function saveThemeState() {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(themeState));
  } catch {}
}

function getActiveTheme() {
  if (themeState.mode === 'light') return themeState.lastLight;
  if (themeState.mode === 'dark') return themeState.lastDark;
  return deviceDarkMq && deviceDarkMq.matches ? 'midnight' : 'white';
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
  document.documentElement.dataset.theme = active;
  themeDeviceBtn.setAttribute('aria-pressed', String(themeState.mode === 'device'));
  for (const btn of themeOptionBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeOption === active));
  }
  const activePolarity = DARK_THEMES.has(active) ? 'dark' : 'light';
  showPolarityTab(activePolarity);
}

function setThemeMenuOpen(open) {
  themePanel.hidden = !open;
  themeBtn.setAttribute('aria-expanded', String(open));
}

applyThemeState();

themeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const willOpen = themePanel.hidden;
  setThemeMenuOpen(willOpen);
});

themeDeviceBtn.addEventListener('click', () => {
  themeState.mode = 'device';
  saveThemeState();
  applyThemeState();
});

tabLight.addEventListener('click', () => {
  showPolarityTab('light');
});

tabDark.addEventListener('click', () => {
  showPolarityTab('dark');
});

themeOptionBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const chosen = btn.dataset.themeOption;
    const polarity = btn.dataset.polarity;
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

// Events
checkBtn.addEventListener('click', () => runCheck({ scroll: true }));
sampleBtn.addEventListener('click', loadSample);
clearBtn.addEventListener('click', clearAll);

uploadBtn.addEventListener('click', () => {
  fileInput.click();
});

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

// Drag & drop on textarea (file drags only; normal text dragging unaffected)
inputEl.addEventListener('dragover', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  inputEl.classList.add('is-drag-over');
});

inputEl.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  if (e.target === inputEl) inputEl.classList.remove('is-drag-over');
});

inputEl.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  e.stopPropagation();
  inputEl.classList.remove('is-drag-over');
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
    handleFiles(e.dataTransfer.files);
  }
});

// Prevent stray file drops elsewhere on the page from opening in the browser
window.addEventListener('dragover', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});

window.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  inputEl.classList.remove('is-drag-over');
});

guideToggleBtn.addEventListener('click', () => {
  state.guideOpen = !state.guideOpen;
  updateUI();
});

inputEl.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    runCheck({ scroll: true });
  }
});

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    state.filter = pill.dataset.filter;
    state.visibleCount = PAGE_SIZE;
    updateUI();
  });
});

let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.search = searchInput.value;
    state.visibleCount = PAGE_SIZE;
    updateUI();
  }, 150);
});

showMoreBtn.addEventListener('click', () => {
  state.visibleCount += PAGE_SIZE;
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
  const isFiltered = state.filter !== 'all' || searchQuery.length > 0;
  const filterLabel = FILTER_LABELS[state.filter] || state.filter;
  const filename = downloadPdf(state.allResults, filtered, {
    isFiltered,
    filterLabel,
    searchQuery
  });
  showToast(`Exported ${filtered.length.toLocaleString('en-IN')} rows to ${filename}.`);
});

copyInvalidBtn.addEventListener('click', async () => {
  const text = getInvalidLinesText(state.allResults);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied invalid lines to clipboard.');
  } catch {
    showToast('Could not copy automatically. Please select and copy from the list.');
  }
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
    showToast('Share link copied to clipboard.');
  } catch {
    showToast('Share link ready in the address bar.');
  }
});

// Initialize
renderReferenceTables(refContent);

const shared = readSharedTextFromHash();
if (shared) {
  inputEl.value = shared;
  runCheck();
} else {
  updateUI();
}

window.addEventListener('hashchange', () => {
  const nextShared = readSharedTextFromHash();
  if (nextShared) {
    inputEl.value = nextShared;
    runCheck();
  }
});
