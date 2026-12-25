import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  textNodeName: '#text',
  cdataPropName: '#cdata',
  trimValues: true,
  parseTagValue: false,
  processEntities: true
});

const entityMap = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"'
};

export function decodeHtmlEntities(value = '') {
  return String(value).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1]?.toLowerCase() === 'x';
      const codePoint = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return entityMap[entity] ?? match;
  });
}

export function stripHtml(value = '') {
  return decodeHtmlEntities(String(value).replace(/<[^>]*>/g, ' '));
}

export function cleanText(value = '') {
  return stripHtml(value).replace(/\s+/g, ' ').trim();
}

function trimSentenceFragment(value) {
  return value
    .replace(/(?:\s+(?:a|an|and|as|at|but|by|for|from|her|his|in|into|its|of|on|or|the|their|to|toward|towards|while|with|without))+$/i, '')
    .replace(/[\s,.;:!?—-]+$/, '');
}

export function truncateText(value = '', maxLength = 280) {
  const clean = cleanText(value);
  if (clean.length <= maxLength) return clean;

  const excerpt = clean.slice(0, maxLength - 1);
  const sentenceEnds = [...excerpt.matchAll(/[.!?]["'”’)]?(?=\s|$)/g)].map((match) => match.index + match[0].length);
  const sentenceEnd = Math.max(-1, ...sentenceEnds);
  if (sentenceEnd >= maxLength * 0.45) return excerpt.slice(0, sentenceEnd);

  const clauseEnd = Math.max(excerpt.lastIndexOf(', '), excerpt.lastIndexOf('; '), excerpt.lastIndexOf(' — '));
  if (clauseEnd >= maxLength * 0.65) {
    return `${trimSentenceFragment(excerpt.slice(0, clauseEnd))}…`;
  }

  const wordEnd = excerpt.lastIndexOf(' ');
  const clipped = trimSentenceFragment(wordEnd > maxLength * 0.55 ? excerpt.slice(0, wordEnd) : excerpt);
  return `${clipped}…`;
}

function cleanSummaryText(value = '', maxLength = 280) {
  const withLineBreaks = String(value)
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  const decoded = decodeHtmlEntities(withLineBreaks);
  const promotionalPattern = /(affiliate|bit\.ly|buy gold|buy silver|checkout|commission|discount|disclaimer|educational purposes|entertainment purposes|financial advisor|follow me|follow us|helpful videos|investment advice|join me|learn how to buy|limited to the|linktree|merch|not constitute|patreon|paypal|physical gold|physical silver|promo code|shop now|sign up|sponsor|subscribe|use the code)/i;
  const lines = decoded
    .split(/\n+/)
    .map((line) =>
      line
        .replace(/\p{Extended_Pictographic}/gu, ' ')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
  const editorialLines = lines.filter((line) => !promotionalPattern.test(line) && !/^[-*•]/.test(line) && line.length >= 24);
  const summary = editorialLines.length
    ? editorialLines.join(' ')
    : lines.join(' ').replace(/https?:\/\/\S+/gi, ' ').replace(/\p{Extended_Pictographic}/gu, ' ');
  return truncateText(summary, maxLength);
}

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function nodeText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return nodeText(value[0]);
  if (typeof value === 'object') {
    if (value['#text'] !== undefined) return nodeText(value['#text']);
    if (value['#cdata'] !== undefined) return nodeText(value['#cdata']);
  }
  return '';
}

function firstText(...values) {
  for (const value of values) {
    const text = cleanText(nodeText(value));
    if (text) return text;
  }
  return '';
}

function normalizeDate(...values) {
  for (const value of values) {
    const raw = nodeText(value);
    if (!raw) continue;
    const timestamp = Date.parse(raw);
    if (!Number.isNaN(timestamp)) return new Date(timestamp).toISOString();
  }
  return null;
}

function absoluteUrl(value, baseUrl) {
  const raw = cleanText(nodeText(value));
  if (!raw) return '';
  try {
    return new URL(raw, baseUrl).toString();
  } catch {
    return raw;
  }
}

function atomLink(linkValue, baseUrl) {
  const links = asArray(linkValue);
  if (!links.length) return '';
  const chosen = links.find((link) => {
    if (typeof link === 'string') return true;
    const rel = link?.['@_rel'];
    return !rel || rel === 'alternate';
  }) ?? links[0];
  if (typeof chosen === 'string') return absoluteUrl(chosen, baseUrl);
  return absoluteUrl(chosen?.['@_href'] ?? chosen?.['#text'] ?? '', baseUrl);
}

function imageExtensionScore(url) {
  return /\.(avif|gif|jpe?g|png|webp)(\?|#|$)/i.test(url) ? 35 : 0;
}

function scanImage(node, key = '', best = { score: 0, url: '' }) {
  if (!node) return best;
  if (Array.isArray(node)) {
    for (const child of node) best = scanImage(child, key, best);
    return best;
  }
  if (typeof node !== 'object') return best;

  const attrs = node;
  const directUrl = node['@_url'] ?? node['@_href'] ?? '';
  if (directUrl) {
    const type = String(node['@_type'] ?? '');
    const medium = String(node['@_medium'] ?? '');
    let score = imageExtensionScore(directUrl);
    if (key === 'thumbnail') score = Math.max(score, 100);
    if (key === 'image') score = Math.max(score, 90);
    if (key === 'enclosure' && type.startsWith('image/')) score = Math.max(score, 80);
    if (key === 'content' && (medium === 'image' || type.startsWith('image/'))) score = Math.max(score, 70);
    if (score > best.score) best = { score, url: directUrl };
  }

  if ((key === 'image' || key === 'thumbnail') && typeof node.url === 'string' && node.url) {
    const score = key === 'thumbnail' ? 95 : 85;
    if (score > best.score) best = { score, url: node.url };
  }

  for (const [childKey, childValue] of Object.entries(node)) {
    if (childKey.startsWith('@_') || childKey === '#text' || childKey === '#cdata') continue;
    best = scanImage(childValue, childKey, best);
  }
  return best;
}

function detectType({ feedUrl, url, item }) {
  const haystack = `${feedUrl} ${url}`.toLowerCase();
  if (haystack.includes('youtube.com') || haystack.includes('youtu.be')) return 'video';
  const mediaContent = asArray(item?.group?.content ?? item?.content);
  if (mediaContent.some((content) => String(content?.['@_type'] ?? '').startsWith('video/'))) return 'video';
  return 'article';
}

function normalizeItem(rawItem, { feedUrl, feedTitle, kind }) {
  const isAtom = kind === 'atom';
  const title = firstText(rawItem.title);
  const url = isAtom
    ? atomLink(rawItem.link, feedUrl)
    : absoluteUrl(rawItem.link ?? rawItem.guid, feedUrl);
  const externalId = firstText(rawItem.guid, rawItem.id, rawItem.videoId, url, title);
  const publishedAt = normalizeDate(
    rawItem.published,
    rawItem.pubDate,
    rawItem.date,
    rawItem.updated,
    rawItem.modified
  );
  const updatedAt = normalizeDate(rawItem.updated, rawItem.modified, rawItem.pubDate);
  const author = firstText(
    rawItem.author?.name,
    rawItem.author,
    rawItem.creator,
    rawItem.managingEditor,
    feedTitle
  );
  const summarySource = rawItem.encoded ?? rawItem.content ?? rawItem.description ?? rawItem.summary ?? rawItem.group?.description ?? '';
  const summary = cleanSummaryText(nodeText(summarySource), 280);
  const imageMatch = scanImage(rawItem);
  const image = imageMatch.url ? absoluteUrl(imageMatch.url, feedUrl) : '';
  const topics = asArray(rawItem.category)
    .map((category) => firstText(category?.term ?? category?.['@_term'] ?? category))
    .filter(Boolean)
    .slice(0, 6);

  if (!title || !url) return null;
  return {
    externalId,
    title,
    url,
    author,
    summary,
    image,
    publishedAt,
    updatedAt,
    topics,
    type: detectType({ feedUrl, url, item: rawItem })
  };
}

export function parseFeed(xml, feedUrl = '') {
  let document;
  try {
    document = parser.parse(xml);
  } catch (error) {
    throw new Error(`Unable to parse feed XML: ${error.message}`);
  }

  if (document?.rss?.channel) {
    const channel = Array.isArray(document.rss.channel) ? document.rss.channel[0] : document.rss.channel;
    const feedTitle = firstText(channel.title) || 'Untitled feed';
    const items = asArray(channel.item)
      .map((item) => normalizeItem(item, { feedUrl, feedTitle, kind: 'rss' }))
      .filter(Boolean);
    return { title: feedTitle, homeUrl: atomLink(channel.link, feedUrl), items };
  }

  if (document?.feed) {
    const feed = Array.isArray(document.feed) ? document.feed[0] : document.feed;
    const feedTitle = firstText(feed.title) || 'Untitled feed';
    const items = asArray(feed.entry)
      .map((entry) => normalizeItem(entry, { feedUrl, feedTitle, kind: 'atom' }))
      .filter(Boolean);
    return { title: feedTitle, homeUrl: atomLink(feed.link, feedUrl), items };
  }

  throw new Error('Document is not an RSS or Atom feed');
}
