const DATA_URL = './data/feed.json';
const STORAGE_KEY = 'personal-wire-preferences-v1';
const REFRESH_MS = 5 * 60 * 1000;

const elements = {
  currentDate: document.querySelector('#current-date'),
  updateLine: document.querySelector('#update-line'),
  searchInput: document.querySelector('#search-input'),
  sourceFilter: document.querySelector('#source-filter'),
  reloadFeed: document.querySelector('#reload-feed'),
  notice: document.querySelector('#notice'),
  sourcesList: document.querySelector('#sources-list'),
  feedMeta: document.querySelector('#feed-meta'),
  feedContainer: document.querySelector('#feed-container')
};

const state = {
  feed: null,
  error: null,
  view: 'foryou',
  query: '',
  sourceFilter: 'all',
  reloading: false,
  prefs: loadPreferences()
};

function loadPreferences() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return {
      itemStates: parsed.itemStates && typeof parsed.itemStates === 'object' ? parsed.itemStates : {},
      sourceWeights: parsed.sourceWeights && typeof parsed.sourceWeights === 'object' ? parsed.sourceWeights : {}
    };
  } catch {
    return { itemStates: {}, sourceWeights: {} };
  }
}

function savePreferences() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.prefs));
  } catch {
    // Local personalization is optional; private browsing should not break the paper.
  }
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function safeUrl(value) {
  try {
    const url = new URL(value, window.location.href);
    return /^https?:$/.test(url.protocol) ? url.toString() : '#';
  } catch {
    return '#';
  }
}

function itemState(itemId) {
  return state.prefs.itemStates[itemId] ?? { read: false, saved: false, hidden: false };
}

const preservedAcronyms = new Set([
  'ASEAN', 'BRICS', 'CETA', 'FIFA', 'GDPR', 'HIPAA', 'NAFTA', 'NASA', 'NATO', 'NCAA', 'NORAD',
  'OPEC', 'UEFA', 'UNESCO', 'WADA'
]);

function editorialTitle(value = '') {
  return String(value).replace(/\b[A-Z]{4,}(?:['’]S)?\b/g, (word) => {
    const suffix = /(['’]S)$/.exec(word)?.[1] ?? '';
    const base = suffix ? word.slice(0, -suffix.length) : word;
    if (preservedAcronyms.has(base)) return word;
    return `${base[0]}${base.slice(1).toLowerCase()}${suffix.toLowerCase()}`;
  });
}

function trimSentenceFragment(value) {
  return value
    .replace(/(?:\s+(?:a|an|and|as|at|but|by|for|from|her|his|in|into|its|of|on|or|the|their|to|toward|towards|while|with|without))+$/i, '')
    .replace(/[\s,.;:!?—-]+$/, '');
}

function teaserText(value = '', maxLength) {
  const clean = String(value).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;

  const excerpt = clean.slice(0, maxLength - 1);
  const sentenceEnds = [...excerpt.matchAll(/[.!?]["'”’)]?(?=\s|$)/g)].map((match) => match.index + match[0].length);
  const sentenceEnd = Math.max(-1, ...sentenceEnds);
  if (sentenceEnd >= maxLength * 0.5) return excerpt.slice(0, sentenceEnd);

  const clauseEnd = Math.max(excerpt.lastIndexOf(', '), excerpt.lastIndexOf('; '), excerpt.lastIndexOf(' — '));
  if (clauseEnd >= maxLength * 0.45) {
    return `${trimSentenceFragment(excerpt.slice(0, clauseEnd))}…`;
  }

  const wordEnd = excerpt.lastIndexOf(' ');
  const clipped = trimSentenceFragment(wordEnd > maxLength * 0.55 ? excerpt.slice(0, wordEnd) : excerpt);
  return `${clipped}…`;
}

function updateItemState(itemId, patch) {
  state.prefs.itemStates[itemId] = { ...itemState(itemId), ...patch };
  savePreferences();
  render();
}

function sourceWeight(sourceId) {
  return Number(state.prefs.sourceWeights[sourceId] ?? 1);
}

function sourcesById() {
  return new Map((state.feed?.sources ?? []).map((source) => [source.id, source]));
}

function formatEditionDate(date = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  }).format(date);
}

function formatClock(date) {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
}

function relativeTime(isoDate) {
  if (!isoDate) return 'Newly indexed';
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) return 'Newly indexed';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 2) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(timestamp);
}

function itemTimestamp(item) {
  return Date.parse(item.publishedAt ?? item.firstSeenAt ?? state.feed?.meta?.generatedAt ?? 0) || 0;
}

function significantTerms(value) {
  const stopWords = new Set([
    'about', 'after', 'again', 'against', 'also', 'and', 'are', 'because', 'been', 'before', 'being',
    'but', 'can', 'could', 'for', 'from', 'has', 'have', 'how', 'into', 'its', 'just', 'more', 'new',
    'not', 'now', 'over', 'says', 'that', 'the', 'their', 'this', 'what', 'when', 'why', 'will', 'with',
    'you', 'your'
  ]);
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((word) => word.length >= 4 && !stopWords.has(word));
}

function topicProfile() {
  const items = state.feed?.items ?? [];
  const terms = new Map();
  for (const item of items) {
    const status = itemState(item.id);
    if (!status.saved) continue;
    for (const term of significantTerms(`${item.title} ${(item.topics ?? []).join(' ')}`)) {
      terms.set(term, (terms.get(term) ?? 0) + 1);
    }
  }
  return terms;
}

function savedCountBySource() {
  const counts = new Map();
  for (const item of state.feed?.items ?? []) {
    if (itemState(item.id).saved) counts.set(item.sourceId, (counts.get(item.sourceId) ?? 0) + 1);
  }
  return counts;
}

function personalizationScore(item, profile, savedSources) {
  const ageHours = Math.max(0, Date.now() - itemTimestamp(item)) / 36e5;
  const recency = 100 / (1 + ageHours / 20);
  const status = itemState(item.id);
  const terms = significantTerms(`${item.title} ${item.summary} ${(item.topics ?? []).join(' ')}`);
  const topicMatches = terms.reduce((score, term) => score + Math.min(profile.get(term) ?? 0, 3), 0);
  const sourceAffinity = savedSources.get(item.sourceId) ?? 0;

  let score = recency * sourceWeight(item.sourceId);
  score += Math.min(topicMatches * 7, 42);
  score += Math.min(sourceAffinity * 9, 36);
  if (!status.read) score += 12;
  if (status.saved) score += 22;
  if (status.read) score -= 18;
  return score;
}

function visibleItems() {
  const items = state.feed?.items ?? [];
  const sourceMap = sourcesById();
  const query = state.query.trim().toLowerCase();
  const profile = topicProfile();
  const savedSources = savedCountBySource();

  const filtered = items.filter((item) => {
    const status = itemState(item.id);
    const source = sourceMap.get(item.sourceId);
    if (status.hidden) return false;
    if (state.sourceFilter !== 'all' && item.sourceId !== state.sourceFilter) return false;
    if (state.view === 'videos' && item.type !== 'video') return false;
    if (state.view === 'saved' && !status.saved) return false;
    if (!query) return true;
    const haystack = [item.title, item.summary, item.author, source?.title, ...(item.topics ?? [])]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  return filtered.sort((a, b) => {
    if (state.view === 'foryou') {
      return personalizationScore(b, profile, savedSources) - personalizationScore(a, profile, savedSources);
    }
    return itemTimestamp(b) - itemTimestamp(a);
  });
}

function actionMarkup(item) {
  const status = itemState(item.id);
  return `
    <div class="story-actions" aria-label="Story controls">
      <button type="button" class="action-button save" data-action="save" data-item-id="${escapeHtml(item.id)}" aria-pressed="${status.saved}">
        ${status.saved ? 'Saved' : 'Save'}
      </button>
      <button type="button" class="action-button" data-action="read" data-item-id="${escapeHtml(item.id)}" aria-pressed="${status.read}">
        ${status.read ? 'Mark unread' : 'Mark read'}
      </button>
      <button type="button" class="action-button" data-action="hide" data-item-id="${escapeHtml(item.id)}">
        Hide
      </button>
    </div>`;
}

function mediaMarkup(item, variant) {
  if (!item.image) {
    return '<div class="story-media" aria-hidden="true"><div class="media-placeholder">The Wire</div></div>';
  }
  const loading = variant === 'lead' ? 'eager' : 'lazy';
  const fetchPriority = variant === 'lead' ? ' fetchpriority="high"' : '';
  return `
    <div class="story-media">
      <img src="${escapeHtml(safeUrl(item.image))}" alt="" loading="${loading}"${fetchPriority} referrerpolicy="no-referrer" />
    </div>`;
}

function storyMarkup(item, variant) {
  const source = sourcesById().get(item.sourceId);
  const status = itemState(item.id);
  const typeLabel = item.type === 'video' ? 'Video' : 'Article';
  const classes = ['story', variant, status.read ? 'is-read' : '', status.saved ? 'is-saved' : '']
    .filter(Boolean)
    .join(' ');
  const titleUrl = safeUrl(item.url);
  const sourceUrl = safeUrl(source?.url ?? '#');
  const teaserLength = variant === 'secondary' ? 105 : 140;
  const teaser = variant === 'lead' ? item.summary : teaserText(item.summary, teaserLength);
  const summary = teaser ? `<p class="story-summary">${escapeHtml(teaser)}</p>` : '';
  const topics = (item.topics ?? []).slice(0, 2).map((topic) => `<span>${escapeHtml(topic)}</span>`).join('');

  const body = `
    <div class="kicker">
      <a class="source-name" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(source?.title ?? 'Unknown source')}</a>
      <span aria-hidden="true">/</span>
      <span>${typeLabel}</span>
      <span aria-hidden="true">/</span>
      <time datetime="${escapeHtml(item.publishedAt ?? item.firstSeenAt ?? '')}">${relativeTime(item.publishedAt ?? item.firstSeenAt)}</time>
      ${topics}
    </div>
    <h2 class="story-title"><a href="${escapeHtml(titleUrl)}" target="_blank" rel="noreferrer">${escapeHtml(editorialTitle(item.title))}</a></h2>
    ${summary}
    <div class="byline">${escapeHtml(item.author || source?.title || '')}</div>`;

  if (variant === 'compact') {
    return `
      <article class="${classes}">
        <div class="compact-layout ${item.image ? '' : 'no-media'}">
          <div>${body}${actionMarkup(item)}</div>
          ${item.image ? mediaMarkup(item, variant) : ''}
        </div>
      </article>`;
  }

  return `
    <article class="${classes}">
      ${body}
      ${mediaMarkup(item, variant)}
      ${actionMarkup(item)}
    </article>`;
}

function emptyStateMarkup(items) {
  if (!state.feed) return '';
  const savedView = state.view === 'saved';
  const query = state.query.trim();
  const title = savedView ? 'No stories saved yet' : query ? 'Nothing matches that search' : 'The wire is quiet';
  const copy = savedView
    ? 'Save a story and it will appear here, ready for your next reading session.'
    : query
      ? 'Try a broader search or choose another section.'
      : items.length === 0
        ? 'No published stories were available in the latest edition build.'
        : 'Adjust the section or filters to keep reading.';
  return `
    <div class="empty-state">
      <h2>${title}</h2>
      <p>${copy}</p>
    </div>`;
}

function renderFeed() {
  if (state.error && !state.feed) {
    elements.feedContainer.innerHTML = `
      <div class="error-state">
        <h2>The edition could not be loaded</h2>
        <p>${escapeHtml(state.error)}</p>
      </div>`;
    return;
  }

  const items = visibleItems();
  if (!items.length) {
    elements.feedContainer.innerHTML = emptyStateMarkup(items);
    return;
  }

  const [lead, ...rest] = items;
  const secondary = rest.slice(0, 2);
  const compact = rest.slice(2);
  elements.feedContainer.innerHTML = `
    <div class="front-grid">
      ${storyMarkup(lead, 'lead')}
      <div class="secondary-stack">
        ${secondary.map((item) => storyMarkup(item, 'secondary')).join('')}
      </div>
    </div>
    <div class="headline-list">
      ${compact.map((item) => storyMarkup(item, 'compact')).join('')}
    </div>`;
}

function renderSources() {
  const sources = state.feed?.sources ?? [];
  if (!sources.length) {
    elements.sourcesList.innerHTML = '<li class="source-item">No sources are configured yet.</li>';
    return;
  }

  elements.sourcesList.innerHTML = sources
    .map((source) => {
      const weight = String(sourceWeight(source.id));
      return `
        <li class="source-item">
          <div class="source-heading">
            <div>
              <a class="source-title" href="${escapeHtml(safeUrl(source.url))}" target="_blank" rel="noreferrer">${escapeHtml(source.title)}</a>
              <span class="source-kind">${escapeHtml(source.kind)} wire</span>
            </div>
            <span class="source-count">${source.itemCount} stories</span>
          </div>
          <div class="source-controls">
            <label class="weight-select">Priority
              <select data-source-weight="${escapeHtml(source.id)}" aria-label="Priority for ${escapeHtml(source.title)}">
                <option value="1.5" ${weight === '1.5' ? 'selected' : ''}>High</option>
                <option value="1" ${weight === '1' ? 'selected' : ''}>Standard</option>
                <option value="0.45" ${weight === '0.45' ? 'selected' : ''}>Quiet</option>
              </select>
            </label>
          </div>
          ${source.status === 'error' ? `<div class="source-error">${escapeHtml(source.lastError ?? 'Refresh failed')}</div>` : ''}
        </li>`;
    })
    .join('');
}

function renderMeta() {
  const meta = state.feed?.meta;
  const generatedAt = meta?.generatedAt ? new Date(meta.generatedAt) : null;
  elements.currentDate.textContent = formatEditionDate();
  elements.updateLine.textContent = generatedAt
    ? `Updated ${formatClock(generatedAt)}`
    : state.reloading
      ? 'Checking the wires'
      : 'Edition pending';

  const failedSources = (state.feed?.sources ?? []).filter((source) => source.status === 'error');
  if (failedSources.length) {
    elements.notice.hidden = false;
    elements.notice.textContent = `${failedSources.length} source${failedSources.length === 1 ? '' : 's'} could not be refreshed in the latest edition build.`;
  } else {
    elements.notice.hidden = true;
    elements.notice.textContent = '';
  }

  const count = visibleItems().length;
  const viewLabel = {
    foryou: 'For you',
    latest: 'Latest',
    videos: 'Videos',
    saved: 'Saved'
  }[state.view];
  elements.feedMeta.innerHTML = `
    <span>${viewLabel} · ${count} stor${count === 1 ? 'y' : 'ies'}</span>
    <span>${generatedAt ? `Edition built ${relativeTime(meta.generatedAt)}` : 'Preparing first edition'}</span>
    ${state.view === 'foryou' ? '<span class="ranking-note">Ranked by recency, saves, reads, and source priority</span>' : ''}`;
}

function renderNavigation() {
  document.querySelectorAll('[data-view]').forEach((button) => {
    const active = button.dataset.view === state.view;
    button.setAttribute('aria-current', active ? 'true' : 'false');
  });
}

function populateSourceFilter() {
  const sources = state.feed?.sources ?? [];
  const signature = sources.map((source) => `${source.id}:${source.title}`).join('|');
  if (elements.sourceFilter.dataset.signature === signature) return;
  elements.sourceFilter.dataset.signature = signature;
  const current = state.sourceFilter;
  elements.sourceFilter.innerHTML = `
    <option value="all">All sources</option>
    ${sources.map((source) => `<option value="${escapeHtml(source.id)}">${escapeHtml(source.title)}</option>`).join('')}`;
  elements.sourceFilter.value = sources.some((source) => source.id === current) ? current : 'all';
  state.sourceFilter = elements.sourceFilter.value;
}

function render() {
  populateSourceFilter();
  renderNavigation();
  renderSources();
  renderMeta();
  renderFeed();
}

async function loadFeed() {
  state.reloading = true;
  elements.reloadFeed.disabled = true;
  elements.reloadFeed.textContent = 'Checking…';
  try {
    const response = await fetch(`${DATA_URL}?edition=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status} while loading the latest edition`);
    state.feed = await response.json();
    state.error = null;
  } catch (error) {
    state.error = error instanceof Error ? error.message : 'Unable to load the latest edition';
  } finally {
    state.reloading = false;
    elements.reloadFeed.disabled = false;
    elements.reloadFeed.textContent = 'Check for a new edition';
    render();
  }
}

function setupEvents() {
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      state.view = button.dataset.view;
      render();
    });
  });

  elements.searchInput.addEventListener('input', () => {
    state.query = elements.searchInput.value;
    render();
  });

  elements.sourceFilter.addEventListener('change', () => {
    state.sourceFilter = elements.sourceFilter.value;
    render();
  });

  elements.reloadFeed.addEventListener('click', loadFeed);

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const itemId = button.dataset.itemId;
    const status = itemState(itemId);
    if (button.dataset.action === 'save') updateItemState(itemId, { saved: !status.saved });
    if (button.dataset.action === 'read') updateItemState(itemId, { read: !status.read });
    if (button.dataset.action === 'hide') updateItemState(itemId, { hidden: true });
  });

  document.addEventListener('change', (event) => {
    const select = event.target.closest('[data-source-weight]');
    if (!select) return;
    state.prefs.sourceWeights[select.dataset.sourceWeight] = Number(select.value);
    savePreferences();
    render();
  });
}

setupEvents();
loadFeed();
setInterval(loadFeed, REFRESH_MS);
