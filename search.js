export const DEFAULT_DRAFT = Object.freeze({
  intent: '',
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

function exclusions(value) {
  const terms = value.split(/[,，\n]/u).map((item) => item.trim()).filter(Boolean);
  return [...new Set(terms)].map((term) => {
    // Quote text that might otherwise be interpreted as X query syntax.
    const cleaned = term.replace(/["“”\\]/gu, '').trim();
    if (!cleaned) return '';
    return /^[\p{L}\p{N}_#]+$/u.test(cleaned) && !/^(OR|AND|NOT)$/i.test(cleaned)
      ? '-' + cleaned
      : '-"' + cleaned + '"';
  }).filter(Boolean);
}

export function buildFilters(draft) {
  if (draft.likes === 'custom' && !draft.likesCustom) {
    throw new Error('請填寫自訂最低按讚數。');
  }
  const likes = count(draft.likes === 'custom' ? draft.likesCustom : draft.likes, '最低按讚數');
  const reposts = count(draft.reposts, '最低轉發數');
  const since = date(draft.since, '開始日期');
  const until = date(draft.until, '結束日期');
  if (since && until && since > until) throw new Error('結束日期須等於或晚於開始日期。');
  const author = draft.author.trim().replace(/^@/, '');
  if (draft.author.trim() && !/^[a-z0-9_]{1,15}$/i.test(author)) {
    throw new Error('發布者請填寫一個 X 帳號，可含 @。帳號限英數字及底線，共 1 至 15 字。');
  }

  const language = draft.language === 'zh' ? 'zh-tw' : draft.language;
  return [
    likes && 'min_faves:' + likes,
    Object.hasOwn(LANGUAGES, draft.language) && language && 'lang:' + language,
    '-lang:zh-cn',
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

export function composeSearch(query, filters, sort) {
  const base = query.trim();
  if (!base) return { query: '', url: '' };
  const grouped = filters.length && hasTopLevelOr(base) ? '(' + base + ')' : base;
  const combined = [grouped, ...filters].join(' ');
  const url = new URL('https://x.com/search');
  url.searchParams.set('q', combined);
  if (sort === 'latest') url.searchParams.set('f', 'live');
  return { query: combined, url: url.href };
}
