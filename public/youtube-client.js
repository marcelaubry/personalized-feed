export function stableHash(value, length = 16) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const input = String(value);
  for (let index = 0; index < input.length; index += 1) {
    const char = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ char, 2654435761);
    h2 = Math.imul(h2 ^ char, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`.slice(0, length);
}

function isYouTubeHost(hostname) {
  const host = hostname.toLowerCase();
  return host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
}

function decodePathSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizeYouTubeChannelInput(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new Error('Collez une adresse ou un nom de chaîne YouTube.');

  if (/^UC[\w-]{20,}$/.test(raw)) {
    return {
      kind: 'channelId',
      query: raw,
      inputUrl: `https://www.youtube.com/channel/${raw}`
    };
  }

  let candidate = raw;
  if (raw.startsWith('@')) candidate = `https://www.youtube.com/${raw}`;
  else if (/^(?:www\.|m\.)?youtube\.com\//i.test(raw) || /^youtu\.be\//i.test(raw)) candidate = `https://${raw}`;

  if (/^https?:\/\//i.test(candidate)) {
    let url;
    try {
      url = new URL(candidate);
    } catch {
      throw new Error('Cette adresse de chaîne est invalide.');
    }

    if (!isYouTubeHost(url.hostname)) {
      throw new Error('Seules les chaînes YouTube peuvent être ajoutées ici.');
    }

    const channelMatch = url.pathname.match(/\/channel\/(UC[\w-]+)/i);
    const feedChannelId = url.pathname.startsWith('/feeds/videos.xml') ? url.searchParams.get('channel_id') : null;
    const channelId = channelMatch?.[1] ?? (feedChannelId?.startsWith('UC') ? feedChannelId : null);
    if (channelId) {
      return {
        kind: 'channelId',
        query: channelId,
        inputUrl: url.toString()
      };
    }

    const handleMatch = url.pathname.match(/^\/(@[^/?#]+)/);
    if (handleMatch) {
      return {
        kind: 'handle',
        query: decodePathSegment(handleMatch[1].slice(1)),
        inputUrl: url.toString()
      };
    }

    const namedMatch = url.pathname.match(/^\/(?:c|user)\/([^/?#]+)/i);
    if (namedMatch) {
      return {
        kind: 'channelName',
        query: decodePathSegment(namedMatch[1]),
        inputUrl: url.toString()
      };
    }

    throw new Error('Cette adresse YouTube ne pointe pas vers une chaîne.');
  }

  return {
    kind: 'search',
    query: raw,
    inputUrl: raw
  };
}

export function pipedChannelEndpoint(descriptor) {
  if (descriptor.kind === 'channelId') return `/channel/${encodeURIComponent(descriptor.query)}`;
  if (descriptor.kind === 'handle') return `/@/${encodeURIComponent(descriptor.query)}`;
  if (descriptor.kind === 'channelName') return `/c/${encodeURIComponent(descriptor.query)}`;
  throw new Error('Ce type de recherche ne correspond pas à une chaîne précise.');
}

export function channelIdFromPipedUrl(value) {
  return String(value ?? '').match(/\/channel\/(UC[\w-]+)/i)?.[1] ?? null;
}

function normalizedChannelName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function choosePipedChannel(items, query) {
  const channels = (Array.isArray(items) ? items : []).filter(
    (item) => item?.type === 'channel' && channelIdFromPipedUrl(item.url)
  );
  if (!channels.length) return null;

  const wanted = normalizedChannelName(query);
  const scored = channels.map((channel, index) => {
    const name = normalizedChannelName(channel.name);
    let score = index + 20;
    if (name === wanted) score = index;
    else if (name && wanted && (name.startsWith(wanted) || wanted.startsWith(name))) {
      score = 5 + Math.abs(name.length - wanted.length) + index / 10;
    }
    return { channel, score };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0].channel;
}

export function channelIdFromYouTubeUrl(value) {
  const raw = String(value ?? '');
  return raw.match(/\/channel\/(UC[\w-]+)/i)?.[1] ?? raw.match(/[?&]channel_id=(UC[\w-]+)/i)?.[1] ?? null;
}

function videoIdFromPipedUrl(value) {
  const raw = String(value ?? '');
  return raw.match(/[?&]v=([\w-]{6,})/)?.[1] ?? raw.match(/(?:^|\/)watch\/([\w-]{6,})/)?.[1] ?? null;
}

function cleanText(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function publishedAtFromUploaded(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;
  const milliseconds = timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
  return new Date(milliseconds).toISOString();
}

export function normalizePipedStream(stream, source, fetchedAt) {
  const videoId = videoIdFromPipedUrl(stream?.url);
  const title = cleanText(stream?.title);
  if (!videoId || !title) return null;

  const externalId = `yt:video:${videoId}`;
  return {
    id: `item_${stableHash(`${source.id}:${externalId}`, 20)}`,
    sourceId: source.id,
    externalId,
    type: 'video',
    title,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    author: cleanText(stream.uploaderName) || source.title,
    summary: cleanText(stream.shortDescription ?? ''),
    image: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    publishedAt: publishedAtFromUploaded(stream.uploaded),
    updatedAt: null,
    firstSeenAt: fetchedAt,
    topics: []
  };
}

export function normalizePipedStreams(streams, source, fetchedAt) {
  const seen = new Set();
  return (Array.isArray(streams) ? streams : [])
    .map((stream) => normalizePipedStream(stream, source, fetchedAt))
    .filter((item) => {
      if (!item || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .sort((a, b) => Date.parse(b.publishedAt ?? b.firstSeenAt) - Date.parse(a.publishedAt ?? a.firstSeenAt));
}

function videoIdFromRss2JsonItem(item) {
  const guidMatch = String(item?.guid ?? '').match(/yt:video:([\w-]{6,})/);
  if (guidMatch) return guidMatch[1];
  const link = String(item?.link ?? '');
  return link.match(/[?&]v=([\w-]{6,})/)?.[1] ?? link.match(/\/shorts\/([\w-]{6,})/)?.[1] ?? null;
}

function parseRss2JsonDate(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw;
  const timestamp = Date.parse(normalized);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

export function normalizeRss2JsonItem(item, source, fetchedAt) {
  const videoId = videoIdFromRss2JsonItem(item);
  const title = cleanText(item?.title);
  if (!videoId || !title) return null;

  const externalId = `yt:video:${videoId}`;
  return {
    id: `item_${stableHash(`${source.id}:${externalId}`, 20)}`,
    sourceId: source.id,
    externalId,
    type: 'video',
    title,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    author: cleanText(item.author) || source.title,
    summary: '',
    image: cleanText(item.thumbnail) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    publishedAt: parseRss2JsonDate(item.pubDate),
    updatedAt: null,
    firstSeenAt: fetchedAt,
    topics: []
  };
}

export function normalizeRss2JsonItems(items, source, fetchedAt) {
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => normalizeRss2JsonItem(item, source, fetchedAt))
    .filter((item) => {
      if (!item || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .sort((a, b) => Date.parse(b.publishedAt ?? b.firstSeenAt) - Date.parse(a.publishedAt ?? a.firstSeenAt));
}
