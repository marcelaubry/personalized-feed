import { parseFeed, cleanText } from './feed-parser.mjs';
import { findFeedLink, htmlTitle } from './html-items.mjs';

const DEFAULT_USER_AGENT = 'PersonalizedFeed/0.1 (+https://github.com/marcelaubry/personalized-feed)';

export async function fetchText(url, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
        'user-agent': DEFAULT_USER_AGENT
      }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} while fetching ${url}`);
    return {
      text: await response.text(),
      finalUrl: response.url || url,
      contentType: response.headers?.get?.('content-type') ?? ''
    };
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeInputUrl(input) {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) throw new Error('A source URL is required');
  if (trimmed.startsWith('@')) return `https://www.youtube.com/${trimmed}`;
  if (/^(youtube\.com|www\.youtube\.com|m\.youtube\.com|youtu\.be)\//i.test(trimmed)) return `https://${trimmed}`;
  if (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return new URL(trimmed).toString();
}

function isYouTubeUrl(url) {
  const host = url.hostname.toLowerCase();
  return host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
}

function channelIdFromUrl(url) {
  const feedChannel = url.searchParams.get('channel_id');
  if (url.pathname.startsWith('/feeds/videos.xml') && feedChannel?.startsWith('UC')) return feedChannel;
  const match = url.pathname.match(/\/channel\/(UC[\w-]+)/i);
  return match?.[1] ?? null;
}

function extractChannelId(html) {
  const patterns = [
    /"channelId"\s*:\s*"(UC[\w-]+)"/,
    /"externalId"\s*:\s*"(UC[\w-]+)"/,
    /<meta\s+itemprop="identifier"\s+content="(UC[\w-]+)"/,
    /channel_id=(UC[\w-]+)/
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function looksLikeXml(text, contentType) {
  if (/(rss|atom|xml)/i.test(contentType)) return true;
  const withoutDeclaration = text.replace(/^\s*<\?xml[^>]*\?>\s*/i, '').slice(0, 200).toLowerCase();
  return withoutDeclaration.startsWith('<rss') || withoutDeclaration.startsWith('<feed');
}

async function resolveYouTubeSource(url, inputUrl, options, requestedTitle) {
  let channelId = channelIdFromUrl(url);
  if (!channelId) {
    const page = await fetchText(url.toString(), options);
    channelId = extractChannelId(page.text);
  }
  if (!channelId) throw new Error(`Could not determine the YouTube channel ID for ${inputUrl}`);

  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const feedResponse = await fetchText(feedUrl, options);
  const initialFeed = parseFeed(feedResponse.text, feedUrl);
  const channelUrl = `https://www.youtube.com/channel/${channelId}`;

  return {
    kind: 'youtube',
    inputUrl,
    title: requestedTitle || initialFeed.title || 'YouTube channel',
    url: initialFeed.homeUrl || channelUrl,
    feedUrl,
    monitorUrl: channelUrl,
    initialFeed
  };
}

async function resolveWebSource(url, inputUrl, options, requestedTitle) {
  const response = await fetchText(url.toString(), options);

  if (looksLikeXml(response.text, response.contentType)) {
    const initialFeed = parseFeed(response.text, response.finalUrl);
    return {
      kind: 'feed',
      inputUrl,
      title: requestedTitle || initialFeed.title,
      url: initialFeed.homeUrl || response.finalUrl,
      feedUrl: response.finalUrl,
      monitorUrl: initialFeed.homeUrl || response.finalUrl,
      initialFeed
    };
  }

  const advertisedFeed = findFeedLink(response.text, response.finalUrl);
  if (advertisedFeed) {
    try {
      const feedResponse = await fetchText(advertisedFeed, options);
      const initialFeed = parseFeed(feedResponse.text, feedResponse.finalUrl);
      return {
        kind: 'feed',
        inputUrl,
        title: requestedTitle || initialFeed.title || htmlTitle(response.text),
        url: initialFeed.homeUrl || response.finalUrl,
        feedUrl: feedResponse.finalUrl,
        monitorUrl: initialFeed.homeUrl || response.finalUrl,
        initialFeed
      };
    } catch {
      // Some sites advertise broken feeds. Falling back to page monitoring is more useful than failing outright.
    }
  }

  return {
    kind: 'webpage',
    inputUrl,
    title: requestedTitle || htmlTitle(response.text) || url.hostname,
    url: response.finalUrl,
    feedUrl: null,
    monitorUrl: response.finalUrl,
    initialHtml: response.text
  };
}

export async function resolveSource(input, { fetchImpl = fetch, timeoutMs = 15000, title: requestedTitle = '' } = {}) {
  const inputUrl = String(input ?? '').trim();
  const normalized = normalizeInputUrl(inputUrl);
  const url = new URL(normalized);
  const options = { fetchImpl, timeoutMs };

  if (isYouTubeUrl(url)) return resolveYouTubeSource(url, inputUrl, options, cleanText(requestedTitle));
  return resolveWebSource(url, inputUrl, options, cleanText(requestedTitle));
}
