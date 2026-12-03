import { buildFilters, combineAlternatives, composeGoogleSearch, composeSearch, DEFAULT_DRAFT } from './search.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#search-form');
const fields = form.elements;
const fieldset = $('#search-fields');
const storage = chrome.storage.local;
const searchStatus = $('#search-status');
const filterStatus = $('#filter-status');
const valueOptions = $('#value-options');
const panelHeader = $('#panel-header');
const panelContent = $('#panel-content');
const presetField = $('#search-preset');
const clearIntent = $('#clear-intent');
const intentField = fields.namedItem('intent');
const embedded = Boolean(window.parent && window.parent !== window);
const params = new URLSearchParams(window.location.search);
const originParam = params.get('origin');
const parentOrigin = embedded && chrome.runtime.getManifest().web_accessible_resources.some(
  ({ matches }) => matches?.includes(originParam + '/*'),
) ? originParam : '';
let sourceTabId = Number(params.get('tab'));
const draft = { ...DEFAULT_DRAFT };
const extraValues = { alternative: '', rangeStart: '', rangeEnd: '' };
const googleTimeOptions = new Map([1, 7, 30, 365].flatMap((days) => [
  [days, $('#google-last-' + days)],
  [-days, $('#google-before-' + days)],
]));
const savedConditions = ['since', 'until', 'reposts', 'author', 'exclude'];
const engineConditions = {
  x: ['alternative', 'exclude', 'simplified', 'since', 'until', 'reposts', 'author'],
  google: ['alternative', 'exclude', 'range'],
};
const conditionKeys = [...new Set(Object.values(engineConditions).flat())];
const selections = { x: new Set(['simplified']), google: new Set() };
let onXPage = parentOrigin === 'https://x.com';
let ready = false;
let searching = false;
let search = null;
let googleDays = 0;
let popupBounds;
let lastSize;
let resizeVersion = 0;
let resizeQueue = Promise.resolve();

if (embedded) document.documentElement.classList.add('embedded');

function closePanel() {
  if (parentOrigin) window.parent.postMessage('x-search-copilot-close', parentOrigin);
  else if (!embedded) window.close();
}

function syncPanelSize(animate = true) {
  if (!embedded && !popupBounds) return;
  const totalHeight = panelHeader.offsetHeight + panelContent.offsetHeight + 2;

  if (embedded) {
    if (!parentOrigin || lastSize?.height === totalHeight) return;
    lastSize = { type: 'x-search-copilot-size', height: totalHeight };
    window.parent.postMessage(lastSize, parentOrigin);
    return;
  }

  const { availLeft, availTop, availWidth, availHeight } = window.screen;
  const width = Math.min(availWidth, 760);
  const height = Math.min(availHeight, totalHeight + popupBounds.frameHeight);
  const left = Math.round(availLeft + (availWidth - width) / 2);
  const top = Math.round(availTop + (availHeight - height) / 2);
  const target = { left, top, width, height };
  const keys = Object.keys(target);
  if (keys.every((key) => target[key] === lastSize?.[key])) return;
  lastSize = target;

  const version = ++resizeVersion;
  resizeQueue = resizeQueue.then(async () => {
    if (version !== resizeVersion) return;
    const { id } = popupBounds;
    const current = await chrome.windows.get(id);
    if (keys.every((key) => current[key] === target[key])) return;
    const duration = animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 220 : 0;
    const started = performance.now();
    let previous = current;
    while (version === resizeVersion) {
      const progress = duration ? Math.min(1, (performance.now() - started) / duration) : 1;
      const eased = 1 - (1 - progress) ** 3;
      const next = Object.fromEntries(keys.map((key) => [key, Math.round(current[key] + (target[key] - current[key]) * eased)]));
      if (keys.some((key) => previous[key] !== next[key])) {
        await chrome.windows.update(id, next);
        previous = next;
      }
      if (progress === 1) break;
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
    }
  }).catch(() => {});
  return resizeQueue;
}

function status(element, message = '', kind = '') {
  element.textContent = message;
  element.dataset.kind = kind;
  element.hidden = !message;
}

function refreshConditions() {
  const available = engineConditions[draft.engine];
  const selected = selections[draft.engine];
  for (const key of conditionKeys) {
    const visible = available.includes(key);
    $('#condition-' + key).hidden = !visible;
    $('#include-' + key).checked = visible && selected.has(key);
    if (key !== 'simplified') $('#input-' + key).hidden = !visible || !selected.has(key);
  }
}

function daysAgo(days) {
  const today = new Date();
  return new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - days)).toISOString().slice(0, 10);
}

function refreshQuery() {
  const google = draft.engine === 'google';
  const selected = selections[draft.engine];
  const queryDraft = { ...draft };
  for (const key of savedConditions) {
    if (!selected.has(key)) queryDraft[key] = '';
  }
  if (selected.has('alternative')) queryDraft.intent = combineAlternatives(draft.intent, extraValues.alternative);
  let error = '';
  try {
    search = google ? composeGoogleSearch(queryDraft, {
      after: googleDays > 0 ? daysAgo(googleDays) : '',
      before: googleDays < 0 ? daysAgo(-googleDays) : '',
      rangeStart: selected.has('range') ? extraValues.rangeStart : '',
      rangeEnd: selected.has('range') ? extraValues.rangeEnd : '',
    }) : composeSearch(
      queryDraft.intent, buildFilters(queryDraft, selected.has('simplified')), queryDraft.sort,
    );
  } catch (problem) {
    search = null;
    error = problem.message;
  }
  status(filterStatus, error, 'error');
  presetField.value = draft.intent;
  clearIntent.hidden = !draft.intent;
  if (presetField.selectedIndex < 0) presetField.selectedIndex = 0;
  $('#x-filters').hidden = google;
  $('#google-quick-conditions').hidden = !google;
  for (const [days, button] of googleTimeOptions) button.setAttribute('aria-pressed', String(days === googleDays));
  $('#custom-likes').hidden = google || draft.likes !== 'custom';
  refreshConditions();
}

const canSearch = () => ready && sourceTabId > 0 && Boolean(search?.url) && !searching;

function saveDraft() {
  const searchSelections = Object.fromEntries(Object.entries(selections).map(([engine, keys]) => [engine, [...keys]]));
  void storage.set({ searchDraft: { ...draft }, searchSelections }).catch(() => {
    status(searchStatus, 'Chrome 無法儲存搜尋輸入。', 'error');
  });
}

function updateDraft(name, value) {
  draft[name] = value;
  status(searchStatus);
  refreshQuery();
  saveDraft();
}

const keptDraftKeys = new Set(['intent', 'engine', 'mode']);

// Resets every advanced condition on both engines; sort has no "none" option, so it stays at its default.
function resetConditions(useDefaults) {
  if (!ready) return;
  for (const [key, initial] of Object.entries(DEFAULT_DRAFT)) {
    if (keptDraftKeys.has(key)) continue;
    draft[key] = useDefaults || key === 'sort' ? initial : '';
    const field = fields.namedItem(key);
    if (field) field.value = draft[key];
  }
  for (const key of Object.keys(extraValues)) {
    extraValues[key] = '';
    const field = fields.namedItem(key);
    if (field) field.value = '';
  }
  googleDays = 0;
  selections.x = new Set(useDefaults ? ['simplified'] : []);
  selections.google = new Set();
  status(searchStatus);
  refreshQuery();
  saveDraft();
}

form.addEventListener('input', ({ target }) => {
  if (!ready) return;
  if (Object.hasOwn(draft, target.name)) updateDraft(target.name, target.value);
  else if (Object.hasOwn(extraValues, target.name)) {
    extraValues[target.name] = target.value;
    status(searchStatus);
    refreshQuery();
  }
});

presetField.addEventListener('change', () => {
  if (!ready || !presetField.value) return;
  intentField.value = presetField.value;
  updateDraft('intent', intentField.value);
  // The picker restores focus to its select as it closes.
  setTimeout(() => intentField.focus(), 0);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!canSearch()) return;
  searching = true;
  status(searchStatus);
  let target;
  try {
    target = await chrome.tabs.update(sourceTabId, { url: search.url, active: true });
  } catch {
    searching = false;
    refreshQuery();
    status(searchStatus, '無法在目前分頁開啟搜尋，請重試。', 'error');
    return;
  }
  if (!embedded && target?.windowId != null) {
    await chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
  }
  closePanel();
});

valueOptions.addEventListener('change', ({ target }) => {
  if (!ready || !engineConditions[draft.engine].includes(target.value)) return;
  const selected = selections[draft.engine];
  if (target.checked) selected.add(target.value);
  else selected.delete(target.value);
  status(searchStatus);
  refreshQuery();
  saveDraft();
});

for (const [days, button] of googleTimeOptions) {
  button.addEventListener('click', () => {
    googleDays = googleDays === days ? 0 : days;
    status(searchStatus);
    refreshQuery();
  });
}

document.addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape' && CSS.supports('appearance', 'base-select') && form.querySelector('select:open')) return;
  if (event.key === 'Escape' || ((embedded || onXPage) && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
    && (event.code === 'KeyX' || event.key.toLowerCase() === 'x'))) {
    event.preventDefault();
    if (!event.repeat) closePanel();
    return;
  }
  if (!ready || event.key !== 'Enter' || event.altKey || event.metaKey || event.shiftKey) return;
  if (!event.ctrlKey && event.target !== intentField && event.target?.tagName !== 'INPUT') return;
  event.preventDefault();
  if (!event.repeat && canSearch()) form.requestSubmit();
});

$('#reset-default').addEventListener('click', () => resetConditions(true));
$('#reset-none').addEventListener('click', () => resetConditions(false));

clearIntent.addEventListener('click', () => {
  if (!ready) return;
  intentField.value = '';
  updateDraft('intent', '');
  intentField.focus();
});

$('#close-panel').addEventListener('click', closePanel);

// Applies the saved ticks; returns false for drafts saved before ticks were stored.
function restoreSelections(stored) {
  const saved = Object.entries(engineConditions).map(([engine, keys]) => [engine, stored?.[engine], keys]);
  if (!saved.every(([, value]) => Array.isArray(value))) return false;
  for (const [engine, value, keys] of saved) {
    selections[engine] = new Set(value.filter((key) => keys.includes(key)));
  }
  return true;
}

async function restore() {
  try {
    const { searchDraft, searchSelections } = await storage.get(['searchDraft', 'searchSelections']);
    for (const [key, initial] of Object.entries(DEFAULT_DRAFT)) {
      if (key === 'engine') continue;
      const stored = searchDraft?.[key];
      const value = typeof stored === 'string' ? stored : initial;
      const field = fields.namedItem(key);
      if (!field) {
        draft[key] = value;
        continue;
      }
      field.value = value;
      if (!field.value && key === 'sort') field.value = initial;
      draft[key] = field.value;
    }
    status(searchStatus);
    return searchSelections;
  } catch {
    status(searchStatus, '無法讀取上次的搜尋。', 'error');
  }
}

async function readPopupBounds() {
  try {
    const panel = await chrome.windows.getCurrent();
    if (panel.type !== 'popup') return;

    const { availLeft, availTop, availWidth, availHeight } = window.screen;
    if (!availWidth || !availHeight || !Number.isFinite(availLeft) || !Number.isFinite(availTop)) return;
    popupBounds = { id: panel.id, frameHeight: Math.max(0, panel.height - window.innerHeight) };
  } catch {
    // The initial window bounds already center the panel over the originating browser window.
  }
}

async function preparePanel() {
  if (!embedded) {
    const [onX] = await Promise.all([
      sourceTabId > 0 && chrome.tabs.sendMessage(sourceTabId, { type: 'is-x-page' }, { frameId: 0 }).catch(() => false),
      readPopupBounds(),
    ]);
    onXPage = onX === true;
    return;
  }
  const tab = await chrome.tabs.getCurrent().catch(() => undefined);
  sourceTabId = tab?.id ?? 0;
}

void Promise.all([restore(), preparePanel()]).then(async ([storedSelections]) => {
  if (!restoreSelections(storedSelections)) {
    for (const key of savedConditions) {
      if (draft[key].trim()) selections.x.add(key);
    }
    if (draft.exclude.trim()) selections.google.add('exclude');
  }
  draft.engine = onXPage ? 'x' : 'google';
  fields.namedItem('engine').value = draft.engine;
  ready = true;
  fieldset.disabled = false;
  if (embedded && !sourceTabId) status(searchStatus, '無法辨識目前分頁，請重新開啟面板。', 'error');
  refreshQuery();
  await syncPanelSize(false);
  if (embedded || popupBounds) {
    const observer = new ResizeObserver(() => syncPanelSize());
    observer.observe(panelHeader);
    observer.observe(panelContent);
  }
  document.body.classList.replace('positioning', 'entering');
  intentField.focus();
});
