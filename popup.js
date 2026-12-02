import { buildFilters, composeSearch, DEFAULT_DRAFT } from './search.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#search-form');
const fields = form.elements;
const fieldset = $('#search-fields');
const storage = chrome.storage.local;
const searchStatus = $('#search-status');
const filterStatus = $('#filter-status');
const copyStatus = $('#copy-status');
const mainQuery = $('#main-query');
const results = $('#results');
const searchButton = $('#search-button');
const previewButton = $('#preview-query');
const presetField = $('#search-preset');
const intentField = fields.namedItem('intent');
const sourceTabId = Number(new URLSearchParams(window.location.search).get('tab'));
const draft = { ...DEFAULT_DRAFT };
let xShortcut = false;
let ready = false;
let previewOpen = false;
let searching = false;
let search = null;

function status(element, message = '', kind = '') {
  element.textContent = message;
  element.dataset.kind = kind;
  element.hidden = !message;
}

function refreshQuery() {
  let error = '';
  try {
    search = composeSearch(draft.intent, buildFilters(draft), draft.sort);
  } catch (problem) {
    search = null;
    error = problem.message;
  }
  status(filterStatus, error, 'error');
  presetField.value = draft.intent;
  if (presetField.selectedIndex < 0) presetField.selectedIndex = 0;
  $('#custom-likes').hidden = draft.likes !== 'custom';
  const extraCount = ['since', 'until', 'reposts', 'author', 'exclude'].filter((key) => draft[key].trim()).length;
  $('#advanced-count').textContent = extraCount ? '（' + extraCount + '）' : '';

  const canSearch = ready && sourceTabId > 0 && Boolean(search?.url);
  searchButton.disabled = !canSearch || searching;
  previewButton.disabled = !canSearch;
  results.hidden = !previewOpen || !canSearch;
  previewButton.setAttribute('aria-expanded', String(!results.hidden));
  mainQuery.value = results.hidden ? '' : search.query;
}

function updateDraft(name, value) {
  draft[name] = value;
  status(searchStatus);
  status(copyStatus);
  refreshQuery();
  void storage.set({ searchDraft: { ...draft } }).catch(() => {
    status(searchStatus, 'Chrome 無法儲存搜尋輸入。', 'error');
  });
}

form.addEventListener('input', ({ target }) => {
  if (ready && Object.hasOwn(draft, target.name)) updateDraft(target.name, target.value);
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
  if (searchButton.disabled || searching || !search?.url) return;
  searching = true;
  searchButton.disabled = true;
  status(searchStatus);
  let target;
  try {
    target = await chrome.tabs.update(sourceTabId, { url: search.url, active: true });
  } catch {
    searching = false;
    refreshQuery();
    status(searchStatus, '無法在目前分頁開啟 X 搜尋，請重試。', 'error');
    return;
  }
  if (target?.windowId != null) {
    await chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
  }
  window.close();
});

previewButton.addEventListener('click', () => {
  if (!ready || !search?.url) return;
  previewOpen = !previewOpen;
  status(copyStatus);
  refreshQuery();
  if (previewOpen) mainQuery.focus();
});

document.addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape' && CSS.supports('appearance', 'base-select') && form.querySelector('select:open')) return;
  if (event.key === 'Escape' || (xShortcut && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
    && (event.code === 'KeyX' || event.key.toLowerCase() === 'x'))) {
    event.preventDefault();
    if (!event.repeat) window.close();
    return;
  }
  if (!ready || event.key !== 'Enter' || event.altKey || event.metaKey || event.shiftKey) return;
  if (!event.ctrlKey && event.target !== intentField) return;
  event.preventDefault();
  if (!event.repeat && !searchButton.disabled) form.requestSubmit();
});

$('#close-panel').addEventListener('click', () => window.close());

$('#copy').addEventListener('click', async () => {
  if (!mainQuery.value) return;
  try {
    await navigator.clipboard.writeText(mainQuery.value);
    status(copyStatus, '已複製搜尋語法。', 'success');
  } catch {
    status(copyStatus, '無法存取剪貼簿。可選取搜尋語法並手動複製。', 'error');
  }
});

async function restore() {
  try {
    const { searchDraft } = await storage.get('searchDraft');
    for (const [key, initial] of Object.entries(DEFAULT_DRAFT)) {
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
  } catch {
    status(searchStatus, '無法讀取上次的搜尋。', 'error');
  } finally {
    ready = true;
    fieldset.disabled = false;
    refreshQuery();
  }
}

async function centerPanel() {
  try {
    const panel = await chrome.windows.getCurrent();
    if (panel.type !== 'popup') return;

    const { availLeft, availTop, availWidth, availHeight } = window.screen;
    if (!availWidth || !availHeight || !Number.isFinite(availLeft) || !Number.isFinite(availTop)) return;
    const width = Math.min(panel.width, availWidth);
    const height = Math.min(panel.height, availHeight);
    const left = Math.round(availLeft + (availWidth - width) / 2);
    const top = Math.round(availTop + (availHeight - height) / 2);
    if (left !== panel.left || top !== panel.top || width !== panel.width || height !== panel.height) {
      await chrome.windows.update(panel.id, { left, top, width, height });
    }
  } catch {
    // The initial window bounds already center the panel over the originating browser window.
  }
}

if (sourceTabId > 0) {
  void chrome.tabs.sendMessage(sourceTabId, { type: 'is-x-page' }, { frameId: 0 }).then((onX) => {
    xShortcut = onX === true;
  }).catch(() => {});
}

void Promise.all([restore(), centerPanel()]).then(() => {
  document.body.classList.replace('positioning', 'entering');
  intentField.focus();
});
