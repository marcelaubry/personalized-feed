import { applyResetToWatched, sortVideosNewestFirst, videosForSource } from './tracker-utils.js';

const DATA_URL = './data/feed.json';
const STORAGE_KEY = 'youtube-unwatched-tracker-v1';
const REFRESH_MS = 5 * 60 * 1000;
const UNDO_TOAST_MS = 20 * 1000;
const EDIT_CONFIG_URL = 'https://github.com/marcelaubry/personalized-feed/edit/main/sources.config.json';

const elements = {
  generatedAt: document.querySelector('#generated-at'),
  unwatchedCount: document.querySelector('#unwatched-count'),
  refreshButton: document.querySelector('#refresh-feed'),
  resetAllButton: document.querySelector('#reset-all'),
  editConfigLink: document.querySelector('#edit-config'),
  notice: document.querySelector('#notice'),
  channelsContainer: document.querySelector('#channels-container'),
  undoToast: document.querySelector('#undo-toast'),
  undoText: document.querySelector('#undo-text'),
  undoButton: document.querySelector('#undo-button')
};

const state = {
  feed: null,
  error: null,
  reloading: false,
  watched: loadWatched(),
  undo: null,
  undoTimer: null
};

function loadWatched() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const watched = parsed.watched && typeof parsed.watched === 'object' ? parsed.watched : {};
    return Object.fromEntries(
      Object.entries(watched).filter(([, value]) => typeof value === 'string' || value === true)
    );
  } catch {
    return {};
  }
}

function saveWatched() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ watched: state.watched }));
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

function allVideos() {
  return sortVideosNewestFirst((state.feed?.items ?? []).filter((item) => item.type === 'video'));
}

function unwatchedVideos(items) {
  return items.filter((item) => !state.watched[item.id]);
}

function setReloading(reloading) {
  state.reloading = reloading;
  elements.refreshButton.disabled = reloading;
  elements.refreshButton.textContent = reloading ? 'Actualisation…' : 'Actualiser';
}

function renderMeta() {
  const generatedAt = state.feed?.meta?.generatedAt ? new Date(state.feed.meta.generatedAt) : null;
  const totalUnwatched = unwatchedVideos(allVideos()).length;

  elements.generatedAt.textContent = generatedAt
    ? `Mis à jour ${relativeTime(state.feed.meta.generatedAt)} · ${formatDateTime(generatedAt)}`
    : state.reloading
      ? 'Recherche des vidéos…'
      : 'En attente de la première mise à jour';
  elements.unwatchedCount.textContent = plural(totalUnwatched, 'vidéo à regarder', 'vidéos à regarder');

  if (state.error && state.feed) {
    elements.notice.hidden = false;
    elements.notice.textContent = 'La dernière actualisation a échoué. La version précédente reste affichée.';
  } else {
    elements.notice.hidden = true;
    elements.notice.textContent = '';
  }
}

function thumbnailMarkup(item) {
  if (!item.image) {
    return '<div class="thumbnail thumbnail-placeholder" aria-hidden="true">YouTube</div>';
  }
  return `
    <div class="thumbnail">
      <img src="${escapeHtml(safeUrl(item.image))}" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <span class="play-badge" aria-hidden="true">▶</span>
    </div>`;
}

function videoCardMarkup(item) {
  const publishedAt = item.publishedAt ?? item.firstSeenAt;
  return `
    <a class="video-card" href="${escapeHtml(safeUrl(item.url))}" target="_blank" rel="noreferrer" data-video-link data-video-id="${escapeHtml(item.id)}">
      ${thumbnailMarkup(item)}
      <span class="video-info">
        <span class="video-title">${escapeHtml(item.title)}</span>
        <time class="video-date" datetime="${escapeHtml(publishedAt ?? '')}" title="${escapeHtml(publishedAt ? formatDateTime(new Date(publishedAt)) : '')}">${relativeTime(publishedAt)}</time>
      </span>
    </a>`;
}

function channelMarkup(source) {
  const videos = videosForSource(state.feed?.items ?? [], source.id);
  const unwatched = unwatchedVideos(videos);
  const latest = videos[0];
  const latestLabel = latest ? relativeTime(latest.publishedAt ?? latest.firstSeenAt) : 'aucune vidéo';
  const canReset = videos.length > 0;
  const error = source.status === 'error'
    ? `<div class="source-error">Impossible d’actualiser cette chaîne : ${escapeHtml(source.lastError ?? 'erreur inconnue')}</div>`
    : '';

  const content = unwatched.length
    ? `<div class="video-grid">${unwatched.map(videoCardMarkup).join('')}</div>`
    : `<div class="caught-up">Aucune vidéo non visionnée pour cette chaîne.</div>`;

  return `
    <section class="channel-section" aria-labelledby="channel-${escapeHtml(source.id)}">
      <div class="channel-header">
        <div>
          <h2 id="channel-${escapeHtml(source.id)}">
            <a href="${escapeHtml(safeUrl(source.url))}" target="_blank" rel="noreferrer">${escapeHtml(source.title)}</a>
          </h2>
          <p>
            ${plural(unwatched.length, 'vidéo non visionnée', 'vidéos non visionnées')}
            · ${plural(videos.length, 'vidéo récente', 'vidéos récentes')}
            · dernière publication ${latestLabel}
          </p>
        </div>
        <button type="button" class="reset-button" data-reset-source="${escapeHtml(source.id)}" ${canReset ? '' : 'disabled'}>
          Reset chaîne
        </button>
      </div>
      ${error}
      ${content}
    </section>`;
}

function renderChannels() {
  if (state.error && !state.feed) {
    elements.channelsContainer.innerHTML = `
      <div class="error-state">
        <h2>Impossible de charger les vidéos</h2>
        <p>${escapeHtml(state.error)}</p>
      </div>`;
    return;
  }

  if (!state.feed) return;

  const sources = state.feed.sources ?? [];
  if (!sources.length) {
    elements.channelsContainer.innerHTML = `
      <div class="empty-state">
        <h2>Aucune chaîne configurée</h2>
        <p>Ajoutez une chaîne YouTube dans <code>sources.config.json</code>, puis attendez la prochaine publication du site.</p>
      </div>`;
    return;
  }

  elements.channelsContainer.innerHTML = sources.map(channelMarkup).join('');
}

function renderUndo() {
  if (!state.undo) {
    elements.undoToast.hidden = true;
    return;
  }
  const item = allVideos().find((video) => video.id === state.undo.itemId);
  elements.undoText.textContent = item ? `« ${item.title} » est marquée comme visionnée.` : 'Vidéo marquée comme visionnée.';
  elements.undoToast.hidden = false;
}

function render() {
  elements.editConfigLink.href = EDIT_CONFIG_URL;
  renderMeta();
  renderChannels();
  renderUndo();
}

function clearUndo() {
  if (state.undoTimer) clearTimeout(state.undoTimer);
  state.undoTimer = null;
  state.undo = null;
}

function markWatched(itemId) {
  const previous = state.watched[itemId] ?? null;
  state.watched[itemId] = new Date().toISOString();
  saveWatched();

  clearUndo();
  state.undo = { itemId, previous };
  state.undoTimer = setTimeout(() => {
    state.undo = null;
    state.undoTimer = null;
    renderUndo();
  }, UNDO_TOAST_MS);
  render();
}

function undoMarkWatched() {
  if (!state.undo) return;
  const { itemId, previous } = state.undo;
  if (previous === null) delete state.watched[itemId];
  else state.watched[itemId] = previous;
  saveWatched();
  clearUndo();
  render();
}

function resetSources(sourceIds) {
  clearUndo();
  state.watched = applyResetToWatched(state.watched, state.feed?.items ?? [], sourceIds, new Date().toISOString());
  saveWatched();
  render();
}

function confirmAndReset(sourceId = null) {
  if (!state.feed) return;
  const sourceIds = sourceId ? [sourceId] : (state.feed.sources ?? []).map((source) => source.id);
  const source = sourceId ? (state.feed.sources ?? []).find((entry) => entry.id === sourceId) : null;
  const message = source
    ? `Ne garder que la dernière vidéo de ${source.title} et marquer toutes les autres comme visionnées ?`
    : 'Ne garder que la dernière vidéo de chaque chaîne et marquer toutes les autres comme visionnées ?';
  if (window.confirm(message)) resetSources(sourceIds);
}

async function loadFeed() {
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
  }
}

function setupEvents() {
  elements.refreshButton.addEventListener('click', loadFeed);
  elements.resetAllButton.addEventListener('click', () => confirmAndReset());
  elements.undoButton.addEventListener('click', undoMarkWatched);

  document.addEventListener('click', (event) => {
    const videoLink = event.target.closest('[data-video-link]');
    if (videoLink) {
      event.preventDefault();
      window.open(videoLink.href, '_blank', 'noopener,noreferrer');
      markWatched(videoLink.dataset.videoId);
      return;
    }

    const resetButton = event.target.closest('[data-reset-source]');
    if (resetButton) confirmAndReset(resetButton.dataset.resetSource);
  });
}

setupEvents();
loadFeed();
setInterval(loadFeed, REFRESH_MS);
