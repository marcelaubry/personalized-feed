import {
  applyResetToWatched,
  mergeVideoItems,
  moveToBottomOfCategory,
  orderSourcesBy,
  sortIdsByCount,
  sortVideosNewestFirst,
  videoDisplayLimit,
  videosForSource
} from './tracker-utils.js';
import {
  channelIdFromPipedUrl,
  channelIdFromYouTubeUrl,
  choosePipedChannel,
  normalizePipedStreams,
  normalizeRss2JsonItems,
  normalizeYouTubeChannelInput,
  pipedChannelEndpoint,
  stableHash
} from './youtube-client.js';

const DATA_URL = './data/feed.json';
const STORAGE_KEY = 'youtube-unwatched-tracker-v1';
const REFRESH_MS = 5 * 60 * 1000;
const CUSTOM_SOURCE_REFRESH_MS = 15 * 60 * 1000;
const COMPACT_VIDEO_LIMIT = 4;
const MOBILE_COMPACT_VIDEO_LIMIT = 1;
const NEW_CHANNEL_VIDEO_LIMIT = 10;
const UNDO_TOAST_MS = 20 * 1000;
const compactViewport = window.matchMedia('(max-width: 760px)');
const RSS2JSON_API_URL = 'https://api.rss2json.com/v1/api.json';
const PIPED_INSTANCE_LIST_URL = 'https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md';
const PIPED_INSTANCE_SEEDS = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.reallyaweso.me',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.ducks.party',
  'https://pipedapi.leptons.xyz'
];

const elements = {
  generatedAt: document.querySelector('#generated-at'),
  unwatchedCount: document.querySelector('#unwatched-count'),
  refreshButton: document.querySelector('#refresh-feed'),
  resetAllButton: document.querySelector('#reset-all'),
  sortButton: document.querySelector('#sort-channels'),
  addChannelForm: document.querySelector('#add-channel-form'),
  addChannelInput: document.querySelector('#add-channel-input'),
  addChannelButton: document.querySelector('#add-channel-button'),
  addChannelError: document.querySelector('#add-channel-error'),
  notice: document.querySelector('#notice'),
  channelsContainer: document.querySelector('#channels-container'),
  undoToast: document.querySelector('#undo-toast'),
  undoText: document.querySelector('#undo-text'),
  undoButton: document.querySelector('#undo-button')
};

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validTimestampMap(value) {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, timestamp]) => typeof timestamp === 'string' || timestamp === true)
  );
}

function normalizeStoredCustomSource(value) {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.channelId !== 'string') return null;
  return {
    id: value.id,
    kind: 'youtube',
    custom: true,
    channelId: value.channelId,
    title: typeof value.title === 'string' && value.title ? value.title : 'Chaîne YouTube',
    inputUrl: typeof value.inputUrl === 'string' ? value.inputUrl : '',
    url: typeof value.url === 'string' ? value.url : `https://www.youtube.com/channel/${value.channelId}`,
    feedUrl: typeof value.feedUrl === 'string' ? value.feedUrl : `https://www.youtube.com/feeds/videos.xml?channel_id=${value.channelId}`,
    status: value.status === 'error' ? 'error' : 'ok',
    lastError: typeof value.lastError === 'string' ? value.lastError : null,
    items: Array.isArray(value.items) ? value.items.filter(isRecord) : [],
    addedAt: typeof value.addedAt === 'string' ? value.addedAt : null,
    fetchedAt: typeof value.fetchedAt === 'string' ? value.fetchedAt : null,
    lastAttemptAt: typeof value.lastAttemptAt === 'string' ? value.lastAttemptAt : null
  };
}

function loadPersistedState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return {
      watched: validTimestampMap(parsed.watched),
      clicked: validTimestampMap(parsed.clicked),
      hiddenSourceIds: Array.isArray(parsed.hiddenSourceIds)
        ? parsed.hiddenSourceIds.filter((id) => typeof id === 'string')
        : [],
      customSources: Array.isArray(parsed.customSources)
        ? parsed.customSources.map(normalizeStoredCustomSource).filter(Boolean)
        : [],
      newlyAddedSourceIds: Array.isArray(parsed.newlyAddedSourceIds)
        ? parsed.newlyAddedSourceIds.filter((id) => typeof id === 'string')
        : [],
      sourceOrder: Array.isArray(parsed.sourceOrder)
        ? parsed.sourceOrder.filter((id) => typeof id === 'string')
        : []
    };
  } catch {
    return { watched: {}, clicked: {}, hiddenSourceIds: [], customSources: [], newlyAddedSourceIds: [], sourceOrder: [] };
  }
}

const persisted = loadPersistedState();

const state = {
  feed: null,
  error: null,
  reloading: false,
  watched: persisted.watched,
  clicked: persisted.clicked,
  hiddenSourceIds: new Set(persisted.hiddenSourceIds),
  customSources: persisted.customSources,
  expandedSources: new Set(),
  newlyAddedSources: new Set(persisted.newlyAddedSourceIds),
  sourceOrder: persisted.sourceOrder,
  addingSource: false,
  undo: null,
  undoTimer: null,
  customRefreshPromise: null,
  pipedInstanceListPromise: null,
  preferredPipedInstance: null
};

function savePreferences() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        watched: state.watched,
        clicked: state.clicked,
        hiddenSourceIds: [...state.hiddenSourceIds],
        customSources: state.customSources,
        newlyAddedSourceIds: [...state.newlyAddedSources],
        sourceOrder: state.sourceOrder
      })
    );
  } catch {
    // Le suivi reste fonctionnel même si le navigateur bloque le stockage local.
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

function plural(count, singular, pluralForm) {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

function formatDateTime(date) {
  return new Intl.DateTimeFormat('fr-CA', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

function relativeTime(isoDate) {
  const timestamp = Date.parse(isoDate ?? '');
  if (Number.isNaN(timestamp)) return 'date inconnue';

  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60]
  ];
  const formatter = new Intl.RelativeTimeFormat('fr-CA', { numeric: 'auto' });
  for (const [unit, seconds] of units) {
    const value = Math.floor(elapsedSeconds / seconds);
    if (value >= 1) return formatter.format(-value, unit);
  }
  return 'à l’instant';
}

function itemsForSource(source) {
  if (source.custom) {
    return sortVideosNewestFirst((source.items ?? []).filter((item) => item.type === 'video'));
  }
  return videosForSource(state.feed?.items ?? [], source.id);
}

function visibleSources() {
  const builtInSources = (state.feed?.sources ?? [])
    .filter((source) => !state.hiddenSourceIds.has(source.id))
    .map((source) => ({ ...source, custom: false }));
  const customSources = state.customSources.map((source) => ({ ...source, custom: true }));
  return orderSourcesBy([...builtInSources, ...customSources], state.sourceOrder);
}

function sourceDisplayLimit(source) {
  return videoDisplayLimit({
    expanded: state.expandedSources.has(source.id),
    newlyAdded: state.newlyAddedSources.has(source.id),
    compactLimit: compactViewport.matches ? MOBILE_COMPACT_VIDEO_LIMIT : COMPACT_VIDEO_LIMIT,
    newlyAddedLimit: NEW_CHANNEL_VIDEO_LIMIT
  });
}

function displayedVideoCount(source) {
  return Math.min(unwatchedVideos(itemsForSource(source)).length, sourceDisplayLimit(source));
}

function displayedCountsById(sources) {
  return new Map(sources.map((source) => [source.id, displayedVideoCount(source)]));
}

function saveSourceOrder(visibleIds) {
  const visible = new Set(visibleIds);
  state.sourceOrder = [...visibleIds, ...state.sourceOrder.filter((id) => !visible.has(id))];
  savePreferences();
  render();
}

function sortChannels() {
  const sources = visibleSources();
  saveSourceOrder(sortIdsByCount(sources.map((source) => source.id), displayedCountsById(sources)));
}

function moveSourceToBottom(sourceId) {
  const sources = visibleSources();
  saveSourceOrder(moveToBottomOfCategory(sources.map((source) => source.id), sourceId, displayedCountsById(sources)));
}

function allVisibleVideos() {
  return sortVideosNewestFirst(visibleSources().flatMap((source) => itemsForSource(source)));
}

function allKnownVideos() {
  const builtInItems = (state.feed?.items ?? []).filter((item) => item.type === 'video');
  const customItems = state.customSources.flatMap((source) => (source.items ?? []).filter((item) => item.type === 'video'));
  return sortVideosNewestFirst([...builtInItems, ...customItems]);
}

function unwatchedVideos(items) {
  return items.filter((item) => !state.watched[item.id]);
}

function setReloading(reloading) {
  state.reloading = reloading;
  elements.refreshButton.disabled = reloading;
  elements.refreshButton.textContent = reloading ? 'Actualisation…' : 'Actualiser';
}

function setAddingSource(adding) {
  state.addingSource = adding;
  elements.addChannelInput.disabled = adding;
  elements.addChannelButton.disabled = adding;
  elements.addChannelButton.textContent = adding ? 'Ajout…' : 'Ajouter';
}

function setAddChannelError(message = '') {
  elements.addChannelError.hidden = !message;
  elements.addChannelError.textContent = message;
}

function renderMeta() {
  const generatedAt = state.feed?.meta?.generatedAt ? new Date(state.feed.meta.generatedAt) : null;
  const totalUnwatched = unwatchedVideos(allVisibleVideos()).length;

  elements.generatedAt.textContent = generatedAt
    ? `Mis à jour ${relativeTime(state.feed.meta.generatedAt)} · ${formatDateTime(generatedAt)}`
    : state.reloading
      ? 'Recherche des vidéos…'
      : 'En attente de la première mise à jour';
  elements.unwatchedCount.textContent = plural(totalUnwatched, 'vidéo à regarder', 'vidéos à regarder');

  if (state.error && state.feed) {
    elements.notice.hidden = false;
    elements.notice.textContent = 'La dernière actualisation a échoué. La version précédente reste affichée.';
  } else if (state.error && state.customSources.length) {
    elements.notice.hidden = false;
    elements.notice.textContent = 'Le flux principal est indisponible; les chaînes ajoutées dans ce navigateur restent affichées.';
  } else {
    elements.notice.hidden = true;
    elements.notice.textContent = '';
  }
}

function thumbnailMarkup(item) {
  if (!item.image) {
    return '<div class="thumbnail thumbnail-placeholder" aria-hidden="true">YT</div>';
  }
  return `
    <div class="thumbnail">
      <img src="${escapeHtml(safeUrl(item.image))}" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <span class="play-badge" aria-hidden="true">▶</span>
    </div>`;
}

function videoCardMarkup(item) {
  const publishedAt = item.publishedAt ?? item.firstSeenAt;
  const clicked = state.clicked[item.id] ? ' clicked' : '';
  const title = escapeHtml(item.title);
  return `
    <article class="video-card${clicked}">
      <a class="video-main" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noreferrer" data-video-link data-video-id="${escapeHtml(item.id)}" title="${title}">
        ${thumbnailMarkup(item)}
        <span class="video-info">
          <span class="video-title">${title}</span>
          <time class="video-date" datetime="${escapeHtml(publishedAt ?? '')}" title="${escapeHtml(publishedAt ? formatDateTime(new Date(publishedAt)) : '')}">${relativeTime(publishedAt)}</time>
        </span>
      </a>
      <button type="button" class="video-dismiss" data-dismiss-video="${escapeHtml(item.id)}" aria-label="Marquer « ${title} » comme visionnée" title="Marquer comme visionnée">×</button>
    </article>`;
}

function channelVideosMarkup(source, unwatched) {
  if (!unwatched.length) {
    return '<div class="caught-up">À jour</div>';
  }

  const expanded = state.expandedSources.has(source.id);
  const limit = sourceDisplayLimit(source);
  const visible = unwatched.slice(0, limit);
  const hiddenCount = unwatched.length - visible.length;
  const toggle = hiddenCount > 0 || expanded
    ? `<button type="button" class="expand-button" data-toggle-source="${escapeHtml(source.id)}">
        ${expanded ? 'Réduire' : `+ ${hiddenCount} autre${hiddenCount > 1 ? 's' : ''}`}
      </button>`
    : '';

  return `<div class="video-list">${visible.map(videoCardMarkup).join('')}</div>${toggle}`;
}

function channelMarkup(source) {
  const videos = itemsForSource(source);
  const unwatched = unwatchedVideos(videos);
  const latest = videos[0];
  const latestLabel = latest ? relativeTime(latest.publishedAt ?? latest.firstSeenAt) : 'aucune vidéo';
  const canReset = videos.length > 0;
  const error = source.status === 'error'
    ? `<div class="source-error">Impossible d’actualiser cette chaîne : ${escapeHtml(source.lastError ?? 'erreur inconnue')}</div>`
    : '';
  const title = escapeHtml(source.title);

  return `
    <section class="channel-section" aria-labelledby="channel-${escapeHtml(source.id)}">
      <div class="channel-header">
        <div class="channel-heading">
          <h2 id="channel-${escapeHtml(source.id)}">
            <a href="${escapeHtml(safeUrl(source.url))}" target="_blank" rel="noreferrer">${title}</a>
          </h2>
          <p>${plural(unwatched.length, 'vidéo non visionnée', 'vidéos non visionnées')} · dernière publication ${latestLabel}</p>
        </div>
        <div class="channel-actions">
          <button type="button" class="channel-move" data-move-source="${escapeHtml(source.id)}" aria-label="Déplacer ${title} en bas de sa catégorie" title="Déplacer en bas de sa catégorie (même nombre de vidéos affichées)">↓</button>
          <button type="button" class="reset-button" data-reset-source="${escapeHtml(source.id)}" ${canReset ? '' : 'disabled'}>
            Reset
          </button>
          <button type="button" class="channel-remove" data-remove-source="${escapeHtml(source.id)}" aria-label="Retirer ${title} de la liste" title="Retirer cette chaîne">×</button>
        </div>
      </div>
      ${error}
      ${channelVideosMarkup(source, unwatched)}
    </section>`;
}

function hiddenSourcesMarkup() {
  const hiddenSources = (state.feed?.sources ?? []).filter((source) => state.hiddenSourceIds.has(source.id));
  if (!hiddenSources.length) return '';

  const buttons = hiddenSources
    .map(
      (source) => `<button type="button" data-restore-source="${escapeHtml(source.id)}">Réafficher ${escapeHtml(source.title)}</button>`
    )
    .join('');
  return `<div class="hidden-sources"><span>Chaînes retirées :</span>${buttons}</div>`;
}

function renderChannels() {
  const customOnly = state.customSources.length > 0;
  if (state.error && !state.feed && !customOnly) {
    elements.channelsContainer.innerHTML = `
      <div class="error-state">
        <h2>Impossible de charger les vidéos</h2>
        <p>${escapeHtml(state.error)}</p>
      </div>`;
    return;
  }

  if (!state.feed && !customOnly) return;

  const sources = visibleSources();
  if (!sources.length) {
    elements.channelsContainer.innerHTML = `
      ${hiddenSourcesMarkup()}
      <div class="empty-state">
        <h2>Aucune chaîne affichée</h2>
        <p>Ajoutez une chaîne avec le champ ci-dessus, ou réaffichez une chaîne retirée.</p>
      </div>`;
    return;
  }

  elements.channelsContainer.innerHTML = `${hiddenSourcesMarkup()}${sources.map(channelMarkup).join('')}`;
}

function renderUndo() {
  if (!state.undo) {
    elements.undoToast.hidden = true;
    return;
  }
  elements.undoText.textContent = state.undo.message;
  elements.undoToast.hidden = false;
}

function render() {
  renderMeta();
  renderChannels();
  renderUndo();
}

function clearUndo() {
  if (state.undoTimer) clearTimeout(state.undoTimer);
  state.undoTimer = null;
  state.undo = null;
}

function setUndo(action) {
  clearUndo();
  state.undo = action;
  state.undoTimer = setTimeout(() => {
    state.undo = null;
    state.undoTimer = null;
    renderUndo();
  }, UNDO_TOAST_MS);
}

function markClicked(itemId) {
  if (state.clicked[itemId]) return;
  state.clicked[itemId] = new Date().toISOString();
  savePreferences();
  render();
}

function dismissVideo(itemId) {
  const item = allKnownVideos().find((video) => video.id === itemId);
  const previous = state.watched[itemId] ?? null;
  state.watched[itemId] = new Date().toISOString();
  savePreferences();
  setUndo({
    type: 'video',
    itemId,
    previous,
    message: item ? `« ${item.title} » est marquée comme visionnée.` : 'Vidéo marquée comme visionnée.'
  });
  render();
}

function removeSource(sourceId) {
  const source = visibleSources().find((entry) => entry.id === sourceId);
  if (!source) return;

  let action;
  if (source.custom) {
    const index = state.customSources.findIndex((entry) => entry.id === sourceId);
    if (index < 0) return;
    const [snapshot] = state.customSources.splice(index, 1);
    action = {
      type: 'custom-source',
      snapshot,
      index,
      message: `« ${source.title} » est retirée de la liste.`
    };
  } else {
    state.hiddenSourceIds.add(sourceId);
    action = {
      type: 'built-in-source',
      sourceId,
      message: `« ${source.title} » est retirée de la liste.`
    };
  }

  state.expandedSources.delete(sourceId);
  savePreferences();
  setUndo(action);
  render();
}

function restoreHiddenSource(sourceId) {
  if (!state.hiddenSourceIds.delete(sourceId)) return;
  savePreferences();
  render();
}

function undoLastAction() {
  if (!state.undo) return;
  const action = state.undo;

  if (action.type === 'video') {
    if (action.previous === null) delete state.watched[action.itemId];
    else state.watched[action.itemId] = action.previous;
  } else if (action.type === 'custom-source') {
    state.customSources.splice(Math.min(action.index, state.customSources.length), 0, action.snapshot);
  } else if (action.type === 'built-in-source') {
    state.hiddenSourceIds.delete(action.sourceId);
  }

  savePreferences();
  clearUndo();
  render();
}

function resetSources(sourceIds) {
  clearUndo();
  state.watched = applyResetToWatched(state.watched, allKnownVideos(), sourceIds, new Date().toISOString());
  savePreferences();
  render();
}

function confirmAndReset(sourceId = null) {
  if (!state.feed && !state.customSources.length) return;
  const sources = visibleSources();
  const sourceIds = sourceId ? [sourceId] : sources.map((source) => source.id);
  const source = sourceId ? sources.find((entry) => entry.id === sourceId) : null;
  const message = source
    ? `Ne garder que la dernière vidéo de ${source.title} et marquer toutes les autres comme visionnées ?`
    : 'Ne garder que la dernière vidéo de chaque chaîne affichée et marquer toutes les autres comme visionnées ?';
  if (window.confirm(message)) resetSources(sourceIds);
}

function toggleSourceExpansion(sourceId) {
  if (state.expandedSources.has(sourceId)) state.expandedSources.delete(sourceId);
  else state.expandedSources.add(sourceId);
  render();
}

async function fetchWithTimeout(url, { timeoutMs = 7000, accept = 'application/json' } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(url, options) {
  const response = await fetchWithTimeout(url, options);
  return response.json();
}

function extractPipedInstances(markdown) {
  return [...String(markdown).matchAll(/\|\s*(https:\/\/[^\s|]+)\s*\|/g)]
    .map((match) => match[1].replace(/[.,]+$/, ''))
    .filter((url, index, urls) => /piped/i.test(url) && urls.indexOf(url) === index);
}

async function pipedInstanceCandidates() {
  const preferred = state.preferredPipedInstance ? [state.preferredPipedInstance] : [];
  return [...new Set([...preferred, ...PIPED_INSTANCE_SEEDS])];
}

async function dynamicPipedInstanceCandidates() {
  if (!state.pipedInstanceListPromise) {
    state.pipedInstanceListPromise = fetchWithTimeout(PIPED_INSTANCE_LIST_URL, {
      timeoutMs: 5000,
      accept: 'text/plain'
    })
      .then((response) => response.text())
      .then(extractPipedInstances)
      .catch(() => []);
  }

  const dynamic = await state.pipedInstanceListPromise;
  const seeds = await pipedInstanceCandidates();
  return [...new Set([...seeds, ...dynamic])];
}

async function fetchPipedInstance(instance, path, validate) {
  const data = await fetchJson(`${instance}${path}`, { timeoutMs: 7000 });
  if (!validate(data)) throw new Error('Réponse inattendue');
  return { data, instance };
}

async function racePipedBatch(instances, path, validate) {
  return Promise.any(instances.map((instance) => fetchPipedInstance(instance, path, validate)));
}

async function fetchPipedJson(path, validate) {
  const seeds = await pipedInstanceCandidates();

  for (const instance of seeds.slice(0, 2)) {
    try {
      const result = await fetchPipedInstance(instance, path, validate);
      state.preferredPipedInstance = result.instance;
      return result.data;
    } catch {
      // Les instances publiques sont volatiles; la suivante est essayée immédiatement.
    }
  }

  const seedResult = await racePipedBatch(seeds.slice(2), path, validate).catch(() => null);
  if (seedResult) {
    state.preferredPipedInstance = seedResult.instance;
    return seedResult.data;
  }

  const candidates = await dynamicPipedInstanceCandidates();
  const remaining = candidates.filter((instance) => !seeds.includes(instance)).slice(0, 12);
  const batches = [];
  for (let index = 0; index < remaining.length; index += 4) {
    batches.push(remaining.slice(index, index + 4));
  }

  for (const batch of batches) {
    const result = await racePipedBatch(batch, path, validate).catch(() => null);
    if (result) {
      state.preferredPipedInstance = result.instance;
      return result.data;
    }
  }

  throw new Error('Le service public de résolution YouTube est momentanément indisponible.');
}

async function resolveChannelDescriptor(descriptor) {
  if (descriptor.kind === 'search') {
    const search = await fetchPipedJson(
      `/search?q=${encodeURIComponent(descriptor.query)}&filter=channels`,
      (data) => isRecord(data) && Array.isArray(data.items)
    );
    const channel = choosePipedChannel(search.items, descriptor.query);
    if (!channel) throw new Error('Aucune chaîne YouTube ne correspond à cette recherche.');
    return {
      channelId: channelIdFromPipedUrl(channel.url),
      title: channel.name || descriptor.query
    };
  }

  const endpoint = pipedChannelEndpoint(descriptor);
  const channel = await fetchPipedJson(
    endpoint,
    (data) => isRecord(data) && typeof data.id === 'string' && data.id.startsWith('UC')
  );
  return {
    channelId: channel.id,
    title: channel.name || descriptor.query
  };
}

async function fetchRss2Json(feedTarget) {
  const data = await fetchJson(`${RSS2JSON_API_URL}?rss_url=${encodeURIComponent(feedTarget)}`, { timeoutMs: 9000 });
  if (data?.status !== 'ok') throw new Error(data?.message || 'Impossible de lire le flux YouTube.');
  return data;
}

function rssTargetForDescriptor(descriptor) {
  if (descriptor.kind === 'channelId') {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${descriptor.query}`;
  }
  return descriptor.inputUrl;
}

async function resolveWithRss2Json(descriptor) {
  const data = await fetchRss2Json(rssTargetForDescriptor(descriptor));
  const channelId =
    channelIdFromYouTubeUrl(data.feed?.link) ??
    channelIdFromYouTubeUrl(data.feed?.url) ??
    (descriptor.kind === 'channelId' ? descriptor.query : null);
  if (!channelId) throw new Error('Impossible de déterminer l’identifiant de cette chaîne.');
  return {
    channelId,
    title: data.feed?.title || data.feed?.author || descriptor.query,
    initialItemsData: data.items ?? []
  };
}

async function resolveChannelAndInitialItems(descriptor) {
  if (descriptor.kind !== 'search') {
    try {
      return await resolveWithRss2Json(descriptor);
    } catch {
      // Piped sert de secours pour résoudre la chaîne; ses vidéos sont moins complètes.
    }
  }

  const resolved = await resolveChannelDescriptor(descriptor);
  return { ...resolved, initialItemsData: null };
}

async function fetchRss2JsonItems(source, channelId, fetchedAt) {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const data = await fetchRss2Json(feedUrl);
  return normalizeRss2JsonItems(data.items, source, fetchedAt);
}

async function fetchPipedItems(source, channelId, fetchedAt) {
  const streams = await fetchPipedJson(
    `/feed/unauthenticated?channels=${encodeURIComponent(channelId)}`,
    (data) => Array.isArray(data)
  );
  return normalizePipedStreams(streams, source, fetchedAt);
}

async function fetchPipedItemsBySource(sources, fetchedAt) {
  const channelIds = sources.map((source) => source.channelId).filter(Boolean);
  if (!channelIds.length) return new Map(sources.map((source) => [source.id, []]));
  const streams = await fetchPipedJson(
    `/feed/unauthenticated?channels=${encodeURIComponent(channelIds.join(','))}`,
    (data) => Array.isArray(data)
  );
  const streamsByChannel = new Map();
  for (const stream of streams) {
    const channelId = channelIdFromPipedUrl(stream?.uploaderUrl);
    if (!channelId) continue;
    if (!streamsByChannel.has(channelId)) streamsByChannel.set(channelId, []);
    streamsByChannel.get(channelId).push(stream);
  }
  return new Map(
    sources.map((source) => [
      source.id,
      normalizePipedStreams(streamsByChannel.get(source.channelId) ?? [], source, fetchedAt)
    ])
  );
}

async function fetchRss2JsonThenPipedItems(source, channelId, fetchedAt) {
  try {
    return await fetchRss2JsonItems(source, channelId, fetchedAt);
  } catch (rssError) {
    try {
      return await fetchPipedItems(source, channelId, fetchedAt);
    } catch {
      throw rssError;
    }
  }
}

async function fetchCustomSourceItems(source, channelId, fetchedAt) {
  const hasBacklog = (source.items ?? []).length > 0;

  if (!hasBacklog) return fetchRss2JsonThenPipedItems(source, channelId, fetchedAt);

  try {
    return await fetchPipedItems(source, channelId, fetchedAt);
  } catch (pipedError) {
    try {
      return await fetchRss2JsonItems(source, channelId, fetchedAt);
    } catch {
      throw pipedError;
    }
  }
}

function sourceMatchesChannel(source, channelId, inputUrl) {
  const urls = [source.inputUrl, source.url, source.feedUrl].filter(Boolean);
  return (
    source.channelId === channelId ||
    source.feedUrl?.includes(`channel_id=${channelId}`) ||
    source.url?.includes(`/channel/${channelId}`) ||
    urls.includes(inputUrl)
  );
}

async function buildCustomSource(input) {
  const descriptor = normalizeYouTubeChannelInput(input);
  const { channelId, title, initialItemsData } = await resolveChannelAndInitialItems(descriptor);
  const inputUrl = descriptor.inputUrl;
  const builtInDuplicate = (state.feed?.sources ?? []).find((source) => sourceMatchesChannel(source, channelId, inputUrl));
  if (builtInDuplicate) {
    if (state.hiddenSourceIds.has(builtInDuplicate.id)) {
      state.hiddenSourceIds.delete(builtInDuplicate.id);
      showLatestVideosOfAddedSource(builtInDuplicate.id, videosForSource(state.feed?.items ?? [], builtInDuplicate.id));
      savePreferences();
      return null;
    }
    throw new Error('Cette chaîne est déjà dans la liste.');
  }

  const customDuplicate = state.customSources.find((source) => sourceMatchesChannel(source, channelId, inputUrl));
  if (customDuplicate) throw new Error('Cette chaîne est déjà dans la liste.');

  const now = new Date().toISOString();
  const shell = {
    id: `custom_${stableHash(channelId, 12)}`,
    kind: 'youtube',
    custom: true,
    channelId,
    title,
    inputUrl,
    url: `https://www.youtube.com/channel/${channelId}`,
    feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
    status: 'ok',
    lastError: null,
    items: [],
    addedAt: now,
    fetchedAt: null,
    lastAttemptAt: now
  };

  try {
    shell.items = initialItemsData
      ? normalizeRss2JsonItems(initialItemsData, shell, now)
      : await fetchCustomSourceItems(shell, channelId, now);
    shell.fetchedAt = now;
  } catch (error) {
    shell.status = 'error';
    shell.lastError = error instanceof Error ? error.message : 'Erreur inconnue';
  }

  return shell;
}

function showLatestVideosOfAddedSource(sourceId, items) {
  state.newlyAddedSources.add(sourceId);
  for (const item of sortVideosNewestFirst(items ?? []).slice(0, NEW_CHANNEL_VIDEO_LIMIT)) {
    delete state.watched[item.id];
  }
}

async function addChannel(event) {
  event.preventDefault();
  const input = elements.addChannelInput.value.trim();
  if (!input || state.addingSource) return;

  setAddingSource(true);
  setAddChannelError();
  try {
    const source = await buildCustomSource(input);
    if (source) {
      state.customSources.push(source);
      showLatestVideosOfAddedSource(source.id, source.items);
    }
    savePreferences();
    elements.addChannelInput.value = '';
    render();
  } catch (error) {
    setAddChannelError(error instanceof Error ? error.message : 'Impossible d’ajouter cette chaîne.');
  } finally {
    setAddingSource(false);
  }
}

function customSourceNeedsRefresh(source, force) {
  if (force) return true;
  const lastAttempt = Date.parse(source.lastAttemptAt ?? 0);
  return Number.isNaN(lastAttempt) || Date.now() - lastAttempt > CUSTOM_SOURCE_REFRESH_MS;
}

async function refreshCustomSources({ force = false } = {}) {
  if (!state.customSources.length) return;
  if (state.customRefreshPromise) return state.customRefreshPromise;

  state.customRefreshPromise = (async () => {
    const dueSources = state.customSources.filter((source) => customSourceNeedsRefresh(source, force));
    if (!dueSources.length) return;

    const attemptAt = new Date().toISOString();
    let batchResults = null;
    try {
      batchResults = await fetchPipedItemsBySource(dueSources, attemptAt);
    } catch {
      // Si l'agrégation Piped échoue, rss2json sert de secours chaîne par chaîne.
    }

    for (const source of dueSources) {
      source.lastAttemptAt = attemptAt;
      try {
        const freshItems = batchResults
          ? batchResults.get(source.id) ?? []
          : await fetchRss2JsonThenPipedItems(source, source.channelId, attemptAt);
        source.items = mergeVideoItems(source.items, freshItems);
        source.status = 'ok';
        source.lastError = null;
        source.fetchedAt = attemptAt;
      } catch (error) {
        source.status = 'error';
        source.lastError = error instanceof Error ? error.message : 'Erreur inconnue';
      }
    }

    savePreferences();
    render();
  })().finally(() => {
    state.customRefreshPromise = null;
  });

  return state.customRefreshPromise;
}

async function loadFeed({ forceCustomRefresh = false } = {}) {
  setReloading(true);
  try {
    const response = await fetch(`${DATA_URL}?edition=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status} pendant le chargement des vidéos`);
    state.feed = await response.json();
    state.error = null;
  } catch (error) {
    state.error = error instanceof Error ? error.message : 'Impossible de charger les vidéos';
  } finally {
    setReloading(false);
    render();
    refreshCustomSources({ force: forceCustomRefresh });
  }
}

function setupEvents() {
  elements.refreshButton.addEventListener('click', () => loadFeed({ forceCustomRefresh: true }));
  elements.resetAllButton.addEventListener('click', () => confirmAndReset());
  elements.sortButton.addEventListener('click', sortChannels);
  elements.undoButton.addEventListener('click', undoLastAction);
  elements.addChannelForm.addEventListener('submit', addChannel);
  elements.addChannelInput.addEventListener('input', () => setAddChannelError());

  compactViewport.addEventListener('change', render);

  document.addEventListener('click', (event) => {
    const dismissButton = event.target.closest('[data-dismiss-video]');
    if (dismissButton) {
      dismissVideo(dismissButton.dataset.dismissVideo);
      return;
    }

    const videoLink = event.target.closest('[data-video-link]');
    if (videoLink) {
      event.preventDefault();
      window.open(videoLink.href, '_blank', 'noopener,noreferrer');
      markClicked(videoLink.dataset.videoId);
      return;
    }

    const resetButton = event.target.closest('[data-reset-source]');
    if (resetButton) {
      confirmAndReset(resetButton.dataset.resetSource);
      return;
    }

    const moveButton = event.target.closest('[data-move-source]');
    if (moveButton) {
      moveSourceToBottom(moveButton.dataset.moveSource);
      return;
    }

    const removeButton = event.target.closest('[data-remove-source]');
    if (removeButton) {
      removeSource(removeButton.dataset.removeSource);
      return;
    }

    const toggleButton = event.target.closest('[data-toggle-source]');
    if (toggleButton) {
      toggleSourceExpansion(toggleButton.dataset.toggleSource);
      return;
    }

    const restoreButton = event.target.closest('[data-restore-source]');
    if (restoreButton) restoreHiddenSource(restoreButton.dataset.restoreSource);
  });
}

setupEvents();
loadFeed();
setInterval(() => loadFeed(), REFRESH_MS);
