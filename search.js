export const DEFAULT_DRAFT = Object.freeze({
  intent: '',
  engine: 'x',
  mode: 'auto',
  likes: '',
  likesCustom: '',
  language: 'en',
  content: '',
  sort: 'top',
  since: '',
  until: '',
  reposts: '',
  author: '',
  exclude: '',
});

export const LANGUAGES = Object.freeze({
  '': '不限語言',
  en: '英文',
  zh: '中文',
  ja: '日文',
  ko: '韓文',
});

const CONTENT_FILTERS = new Map([
  ['images', 'filter:images'],
  ['videos', 'filter:videos'],
  ['media', 'filter:media'],
  ['links', 'filter:links'],
]);

function count(value, label) {
  if (!value) return '';
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(label + '請輸入有效的非負整數。');
  }
  return Number(value) || '';
}

function date(value, label) {
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(label + '格式有誤。');
  const parsed = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value.startsWith('0000')) {
    throw new Error(label + '格式有誤。');
  }
  return value;
}

function nextDay(value) {
  const parsed = new Date(value + 'T00:00:00Z');
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return date(parsed.toISOString().split('T')[0], '結束日期');
}

function dateRange(draft) {
  const since = date(draft.since, '開始日期');
  const until = date(draft.until, '結束日期');
  if (since && until && since > until) throw new Error('結束日期須等於或晚於開始日期。');
  return { since, until };
}

function exclusions(value) {
  const terms = value.split(/[,，\n]/u).map((item) => item.trim()).filter(Boolean);
  return [...new Set(terms)].map((term) => {
    // Quote text that might otherwise be interpreted as query syntax.
    const cleaned = term.replace(/["“”\\]/gu, '').trim();
    if (!cleaned) return '';
    return /^[\p{L}\p{N}_#]+$/u.test(cleaned) && !/^(OR|AND|NOT)$/i.test(cleaned)
      ? '-' + cleaned
      : '-"' + cleaned + '"';
  }).filter(Boolean);
}

export function buildFilters(draft, excludeSimplified = true) {
  if (draft.likes === 'custom' && !draft.likesCustom) {
    throw new Error('請填寫自訂最低按讚數。');
  }
  const likes = count(draft.likes === 'custom' ? draft.likesCustom : draft.likes, '最低按讚數');
  const reposts = count(draft.reposts, '最低轉發數');
  const { since, until } = dateRange(draft);
  const author = draft.author.trim().replace(/^@/, '');
  if (draft.author.trim() && !/^[a-z0-9_]{1,15}$/i.test(author)) {
    throw new Error('發布者請填寫一個 X 帳號，可含 @。帳號限英數字及底線，共 1 至 15 字。');
  }

  const language = draft.language === 'zh' ? 'zh-tw' : draft.language;
  return [
    likes && 'min_faves:' + likes,
    Object.hasOwn(LANGUAGES, draft.language) && language && 'lang:' + language,
    excludeSimplified && '-lang:zh-cn',
    CONTENT_FILTERS.get(draft.content),
    since && 'since:' + since,
    until && 'until:' + nextDay(until),
    reposts && 'min_retweets:' + reposts,
    author && 'from:' + author,
    ...exclusions(draft.exclude),
  ].filter(Boolean);
}

function hasTopLevelOr(query) {
  let depth = 0;
  for (const [token] of query.matchAll(/"(?:\\.|[^"\\])*"|[()]|[^\s()"]+/gu)) {
    if (token === '(') depth++;
    else if (token === ')') depth--;
    else if (token === 'OR' && depth === 0) return true;
  }
  return false;
}

function combineQuery(base, filters) {
  const grouped = filters.length && hasTopLevelOr(base) ? '(' + base + ')' : base;
  return grouped ? [grouped, ...filters].join(' ') : filters.join(' ');
}

export function combineAlternatives(intent, alternatives) {
  const base = intent.trim();
  const terms = alternatives.split(/[,，]/u).map((term) => term.trim()).filter(Boolean);
  if (!base || !terms.length) return base;
  return [base, ...terms].map((term) => /\s/u.test(term) ? '(' + term + ')' : term).join(' OR ');
}

export function composeSearch(query, filters, sort) {
  const base = query.trim();
  if (!base) return { query: '', url: '' };
  const combined = combineQuery(base, filters);
  const url = new URL('https://x.com/search');
  url.searchParams.set('q', combined);
  if (sort === 'latest') url.searchParams.set('f', 'live');
  return { query: combined, url: url.href };
}

function numberRange(start, end) {
  const lower = start.trim();
  const upper = end.trim();
  if (!lower && !upper) return '';
  // Google reads a leading "-" as an exclusion, so only zero and positive numbers are accepted.
  const numeric = /^\d+(?:\.\d+)?$/u;
  if (!numeric.test(lower) || !numeric.test(upper)) throw new Error('請填入數字區間的起始與結束數字，限 0 以上。');
  if (Number(lower) > Number(upper)) throw new Error('起始數字須小於或等於結束數字。');
  return lower + '..' + upper;
}

export function composeGoogleSearch(draft, { after = '', before = '', rangeStart = '', rangeEnd = '' } = {}) {
  const base = draft.intent.trim();
  if (!base) return { query: '', url: '' };

  const query = combineQuery(base, [
    after && 'after:' + after,
    before && 'before:' + before,
    numberRange(rangeStart, rangeEnd),
    ...exclusions(draft.exclude),
  ].filter(Boolean));
  const url = new URL('https://www.google.com/search');
  url.searchParams.set('q', query);
  return { query, url: url.href };
}
