import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildFilters, composeSearch, DEFAULT_DRAFT } from './search.js';
import { generateSuggestions, parseSuggestions, testConnection } from './openrouter.js';

const settings = { apiKey: 'mock-key', model: 'mock/model' };
const fixtures = [
  ['Google 軟體工程師面試', 'auto', 'en', [
    'Google (SWE OR "software engineer") interview', 'Google coding interview', 'Google interview debrief', 'Google software engineer hiring loop',
  ]],
  ['System Design 面試經驗', 'precise', 'en', [
    '"system design" interview experience', '"system design" interview debrief', '"system design" interview feedback', '"system design" mock interview',
  ]],
  ['手機遊戲', 'broad', 'ja', [
    '(スマホゲーム OR モバイルゲーム OR ソシャゲ)', 'スマホゲーム 新作', 'モバイルゲーム おすすめ', 'インディー スマホゲーム',
  ]],
  ['Web UI Design', 'auto', '', [
    '("web UI design" OR "website UI design")', 'web UI layout', 'website design inspiration', '網頁介面設計',
  ]],
  ['Three.js 動畫', 'broad', 'ko', [
    '(Three.js OR threejs) (애니메이션 OR 모션)', 'Three.js 인터랙션', 'Three.js 파티클', 'Three.js 스크롤 애니메이션',
  ]],
  ['前端效能優化', 'precise', 'zh', [
    '(前端效能 OR 網頁效能) 優化', '核心網頁指標 優化', '網頁 載入效能', '前端 渲染效能',
  ]],
];

function payload([first, ...rest]) {
  const item = (query) => ({ title: query, description: '測試用主題說明。', query });
  return { mainSearch: item(first), relatedSearches: rest.map(item) };
}

function completion(value) {
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] });
}

test('組合全部篩選條件並正確編碼最新搜尋網址', () => {
  const draft = {
    ...DEFAULT_DRAFT, likes: 'custom', likesCustom: '250', language: 'zh', content: 'videos',
    since: '2028-02-01', until: '2028-02-29', reposts: '20', author: '@ChromeDevTools', exclude: '廣告，buy now, filter:images',
  };
  const { query, url } = composeSearch('前端 OR C++', buildFilters(draft), 'latest');
  assert.equal(query, '(前端 OR C++) min_faves:250 lang:zh-tw -lang:zh-cn filter:videos since:2028-02-01 until:2028-03-01 min_retweets:20 from:ChromeDevTools -廣告 -"buy now" -"filter:images"');
  assert.equal(new URL(url).searchParams.get('q'), query);
  assert.equal(new URL(url).searchParams.get('f'), 'live');
  assert.equal(new URL(url).origin, 'https://x.com');
  assert.match(url, /C%2B%2B/u);
});

test('不限、預設值、各媒體類別與無效篩選', () => {
  assert.deepEqual(buildFilters(DEFAULT_DRAFT), ['lang:en', '-lang:zh-cn']);
  assert.deepEqual(buildFilters({ ...DEFAULT_DRAFT, language: '', likes: 'custom', likesCustom: '0', reposts: '0' }), ['-lang:zh-cn']);
  for (const content of ['images', 'videos', 'media', 'links']) {
    assert.deepEqual(buildFilters({ ...DEFAULT_DRAFT, content }), ['lang:en', '-lang:zh-cn', 'filter:' + content]);
  }
  assert.throws(() => buildFilters({ ...DEFAULT_DRAFT, likes: 'custom' }), /自訂/u);
  assert.throws(() => buildFilters({ ...DEFAULT_DRAFT, likes: 'custom', likesCustom: '1.2' }), /非負整數/u);
  assert.throws(() => buildFilters({ ...DEFAULT_DRAFT, author: '@' }), /發布者/u);
  assert.throws(() => buildFilters({ ...DEFAULT_DRAFT, since: '2026-02-29' }), /開始日期/u);
  assert.throws(() => buildFilters({ ...DEFAULT_DRAFT, since: '2026-12-02', until: '2026-12-01' }), /晚於/u);
  assert.equal(composeSearch('', ['lang:en'], 'top').url, '');
  assert.equal(composeSearch('(A OR B) C', ['lang:en'], 'top').query, '(A OR B) C lang:en');
  assert.equal(composeSearch('"A OR B"', ['lang:en'], 'top').query, '"A OR B" lang:en');
  assert.equal(new URL(composeSearch('A', [], 'top').url).searchParams.has('f'), false);
});

test('以六個指定主題檢查模型合約、策略、語言與獨立搜尋網址', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer mock-key');
    const body = JSON.parse(options.body);
    assert.equal(body.model, settings.model);
    assert.equal(body.response_format.type, 'json_schema');
    assert.equal(body.response_format.json_schema.strict, true);
    assert.equal(body.provider.require_parameters, true);
    const input = JSON.parse(body.messages[1].content);
    requests.push(input);
    const fixture = fixtures.find(([intent]) => intent === input.searchIntent);
    return completion(payload(fixture[3]));
  });

  for (const [intent, mode, language, queries] of fixtures) {
    const draft = { ...DEFAULT_DRAFT, intent, mode, language, likes: '50', author: '@Test' };
    const result = await generateSuggestions(settings, draft);
    const searches = [result.mainSearch, ...result.relatedSearches].map(({ query }) => composeSearch(query, buildFilters(draft), 'top'));
    assert.deepEqual(searches.map(({ query }) => query.split(' min_faves:50')[0]), queries);
    assert.equal(new Set(searches.map(({ url }) => url)).size, 4);
    assert.ok(searches.every(({ query }) => query.endsWith('from:Test')));
    assert.ok(searches.every(({ query }) => {
      const filters = query.split(' ');
      const languageFilter = language === 'zh' ? 'lang:zh-tw' : 'lang:' + language;
      return filters.includes('-lang:zh-cn')
        && (language ? filters.includes(languageFilter) : !filters.some((filter) => filter.startsWith('lang:')));
    }));
  }
  assert.equal(new Set(requests.map(({ strategy }) => strategy)).size, 3);
  assert.deepEqual(requests.map(({ postLanguage }) => postLanguage), ['英文', '英文', '日文', '不限語言', '韓文', '中文']);
  assert.deepEqual(Object.keys(requests[0]), ['searchIntent', 'strategy', 'postLanguage']);
  assert.equal(requests.length, 6);
});

test('拒絕格式錯誤、重複主題查詢與模型自行附加的運算子', () => {
  const data = payload(fixtures[0][3]);
  assert.equal(parseSuggestions(data), data);
  assert.throws(() => parseSuggestions({ ...data, relatedSearches: [] }), /格式/u);
  assert.throws(() => parseSuggestions({ ...data, relatedSearches: Array(3).fill(data.mainSearch) }), /格式/u);
  for (const query of ['Google min_faves:10', 'Google nonsense:value', '(Google OR )', 'Google "SWE', 'Google -spam', 'Google OR']) {
    assert.throws(() => parseSuggestions({ ...data, mainSearch: { ...data.mainSearch, query } }), /格式/u);
  }
});

test('處理額度、模型錯誤、無效 JSON 和連線測試，不回傳供應商的原始訊息', async (t) => {
  const replies = [
    Response.json({ error: { message: 'mock-key' } }, { status: 402 }),
    Response.json({ error: { code: 429, message: 'mock-key' } }),
    Response.json({ choices: [{ message: { content: 'mock-key' } }] }),
    completion({ ok: true }),
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (const match of [/額度/u, /頻率/u, /JSON/u]) {
    await assert.rejects(generateSuggestions(settings, DEFAULT_DRAFT), (error) => match.test(error.message) && !error.message.includes('mock-key'));
  }
  await testConnection(settings);
  await assert.rejects(testConnection({ ...settings, apiKey: '' }), /API Key/u);
  assert.equal(fetch.mock.callCount(), 4);
  assert.match(composeSearch('System Design 面試經驗', ['lang:en'], 'top').query, /^System Design 面試經驗/u);
});

test('Manifest V3 權限與執行入口', async () => {
  const read = (file) => readFile(new URL(file, import.meta.url), 'utf8');
  const manifest = JSON.parse(await read('manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.host_permissions, ['https://openrouter.ai/*']);
  assert.ok(await read(manifest.background.service_worker));
  assert.equal(manifest.action.default_popup, undefined);
  assert.deepEqual(manifest.content_scripts.map((script) => script.matches), [['https://x.com/*']]);
  assert.equal(manifest.commands, undefined);
  const popup = await read('popup.html');
  for (const [, file] of popup.matchAll(/(?:src|href)="([^"]+)"/gu)) assert.ok(await read(file));
});

test('Popup 可直接送出搜尋並在本機預覽及複製語法', async (t) => {
  function element() {
    return {
      dataset: {}, value: '', listeners: {}, hidden: false, disabled: false,
      addEventListener(name, listener) { this.listeners[name] = listener; },
      focus() {},
      setAttribute(name, value) { this[name] = value; },
    };
  }

  const html = await readFile(new URL('popup.html', import.meta.url), 'utf8');
  const startPopup = () => {
    const elements = Object.fromEntries([...html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/gu)]
      .map(([tag, id]) => [id, { ...element(), hidden: /\shidden(?=\s|>)/u.test(tag) }]));
    const searchFields = Object.fromEntries(Object.keys(DEFAULT_DRAFT)
      .filter((name) => html.includes('name="' + name + '"'))
      .map((name) => [name, { ...element(), name }]));
    elements['search-form'].elements = { namedItem: (name) => searchFields[name] };
    elements['search-form'].requestSubmit = () => elements['search-form'].listeners.submit({ preventDefault() {} });
    if (elements['settings-form']) elements['settings-form'].elements = {};
    globalThis.document = {
      ...element(),
      body: { classList: { replace() {} } },
      querySelector: (selector) => elements[selector.slice(1)],
    };
    return { elements, searchFields };
  };

  // Provide extension globals while testing module behavior without a browser.
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  let closed = 0;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    value: { location: { search: '?tab=12' }, close() { closed++; } },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'document', { value: {}, configurable: true, writable: true });
  const previousClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const copied = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { async writeText(value) { copied.push(value); } },
  });
  const legacyResult = { data: payload(fixtures[0][3]) };
  const store = { openRouterSettings: settings, lastSearchResult: legacyResult, searchDraft: { mode: 'precise' } };
  const updated = [];
  let created = 0;
  let navigationError = false;
  let onX = false;
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      storage: { local: {
        async get() { return structuredClone(store); },
        async set(data) { Object.assign(store, structuredClone(data)); },
      } },
      tabs: {
        async create() { created++; },
        async update(tabId, { url, active }) {
          assert.equal(tabId, 12);
          assert.equal(active, true);
          if (navigationError) throw new Error('No active tab');
          updated.push(new URL(url));
        },
        async sendMessage() { return onX; },
      },
      windows: { async getCurrent() { return { type: 'normal' }; } },
    },
  });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousChrome) Object.defineProperty(globalThis, 'chrome', previousChrome);
    else delete globalThis.chrome;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    if (previousClipboard) Object.defineProperty(navigator, 'clipboard', previousClipboard);
    else delete navigator.clipboard;
  });
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  const send = (control, type, extra = {}) => control.listeners[type]({ target: control, preventDefault() {}, ...extra });
  const fetch = t.mock.method(globalThis, 'fetch', async () => completion(legacyResult.data));

  const { elements, searchFields } = startPopup();
  const input = (name, value) => {
    searchFields[name].value = value;
    return send(elements['search-form'], 'input', { target: searchFields[name] });
  };
  await import('./popup.js?ui-first');
  await turn();
  assert.equal(searchFields.language.value, 'en');
  input('likes', '50');
  input('language', 'zh');
  const preset = elements['search-preset'];
  preset.value = '"UI design" OR "介面設計"';
  send(preset, 'change');
  assert.equal(searchFields.intent.value, '"UI design" OR "介面設計"');
  assert.equal(store.searchDraft.intent, searchFields.intent.value);
  send(elements['preview-query'], 'click');
  assert.equal(elements['main-query'].value, '("UI design" OR "介面設計") min_faves:50 lang:zh-tw -lang:zh-cn');
  send(elements['preview-query'], 'click');
  input('likes', '');
  input('language', 'en');
  input('intent', 'Google 軟體工程師面試');
  send(globalThis.document, 'keydown', { altKey: true, key: 'x' });
  assert.equal(closed, 0);
  navigationError = true;
  await send(elements['search-form'], 'submit');
  assert.match(elements['search-status'].textContent, /無法/u);
  assert.equal(elements.results.hidden, true);
  assert.equal(elements['search-button'].disabled, false);
  assert.equal(closed, 0);
  navigationError = false;

  send(elements['preview-query'], 'click');
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(elements.results.hidden, false);
  assert.equal(elements['main-query'].value, 'Google 軟體工程師面試 lang:en -lang:zh-cn');
  assert.equal(updated.length, 0);
  assert.equal(created, 0);
  assert.equal(elements['settings-button'], undefined);
  assert.equal(searchFields.mode, undefined);

  input('likes', 'custom');
  assert.equal(elements['search-button'].disabled, true);
  assert.equal(elements['preview-query'].disabled, true);
  assert.match(elements['filter-status'].textContent, /自訂/u);
  input('likes', '100');
  input('language', '');
  input('sort', 'latest');
  assert.equal(elements['main-query'].value, 'Google 軟體工程師面試 min_faves:100 -lang:zh-cn');
  await send(elements.copy, 'click');
  assert.deepEqual(copied, ['Google 軟體工程師面試 min_faves:100 -lang:zh-cn']);

  await send(elements['search-form'], 'submit');
  assert.equal(updated.length, 1);
  assert.equal(updated[0].searchParams.get('q'), 'Google 軟體工程師面試 min_faves:100 -lang:zh-cn');
  assert.equal(updated[0].searchParams.get('f'), 'live');

  onX = true;
  const reopened = startPopup();
  await import('./popup.js?ui-reopened');
  await turn();
  assert.equal(reopened.searchFields.intent.value, 'Google 軟體工程師面試');
  assert.equal(reopened.searchFields.language.value, '');
  assert.equal(reopened.searchFields.sort.value, 'latest');
  assert.equal(reopened.elements.results.hidden, true);
  send(globalThis.document, 'keydown', { target: reopened.searchFields.intent, key: 'Enter', isComposing: true });
  assert.equal(updated.length, 1);
  send(globalThis.document, 'keydown', { target: reopened.searchFields.intent, key: 'Enter', shiftKey: true });
  assert.equal(updated.length, 1);
  send(globalThis.document, 'keydown', { target: reopened.searchFields.intent, key: 'Enter' });
  await turn();
  assert.equal(updated.length, 2);
  assert.equal(updated[1].href, updated[0].href);
  assert.equal(created, 0);
  assert.equal(closed, 2);
  send(globalThis.document, 'keydown', { altKey: true, key: 'x' });
  assert.equal(closed, 3);
  assert.deepEqual(store.openRouterSettings, settings);
  assert.deepEqual(store.lastSearchResult, legacyResult);
  assert.equal(store.searchDraft.mode, 'precise');
  assert.equal(fetch.mock.callCount(), 0);
});
