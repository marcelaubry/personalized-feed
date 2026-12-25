import { cleanText, truncateText } from './feed-parser.mjs';

function parseAttributes(tag) {
  const attributes = {};
  const pattern = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/g;
  let match;
  while ((match = pattern.exec(tag))) {
    attributes[match[1].toLowerCase()] = match[3] ?? match[4] ?? match[5] ?? '';
  }
  return attributes;
}

function stripBoilerplate(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(nav|footer|form|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
}

function looksLikeContentUrl(url, baseUrl) {
  if (!url || url.startsWith('#') || /^(javascript|mailto|tel):/i.test(url)) return false;
  let parsed;
  try {
    parsed = new URL(url, baseUrl);
  } catch {
    return false;
  }
  const base = new URL(baseUrl);
  if (parsed.host !== base.host) return false;
  if (!/^https?:$/.test(parsed.protocol)) return false;
  const path = parsed.pathname.replace(/\/+$/, '');
  if (!path || path === '/') return false;
  const segments = path.split('/').filter(Boolean);
  if (segments.length < 2 && !/\d{4}|\d{2,}|watch|article|post|story|video/i.test(path)) return false;
  if (/(tag|tags|category|author|about|contact|privacy|terms|login|signin|subscribe|newsletter|search)(\/|$)/i.test(path)) return false;
  return true;
}

export function extractHtmlItems(html, pageUrl, { limit = 30 } = {}) {
  const body = stripBoilerplate(html);
  const items = [];
  const seen = new Set();
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = anchorPattern.exec(body))) {
    const attributes = parseAttributes(match[1]);
    const href = attributes.href;
    if (!looksLikeContentUrl(href, pageUrl)) continue;

    const title = cleanText(match[2]);
    if (title.length < 32 || title.length > 220) continue;
    if (/^(click here|read more|learn more|sign up|log in|subscribe)/i.test(title)) continue;

    let url;
    try {
      url = new URL(href, pageUrl).toString();
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);

    items.push({
      externalId: url,
      title,
      url,
      author: '',
      summary: '',
      image: '',
      publishedAt: null,
      updatedAt: null,
      topics: [],
      type: 'article'
    });
    if (items.length >= limit) break;
  }

  return items;
}

export function findFeedLink(html, pageUrl) {
  const linkPattern = /<link\b[^>]*>/gi;
  let match;
  const candidates = [];
  while ((match = linkPattern.exec(html))) {
    const attributes = parseAttributes(match[0]);
    const rel = (attributes.rel ?? '').toLowerCase();
    const type = (attributes.type ?? '').toLowerCase();
    const href = attributes.href;
    if (!href || !rel.includes('alternate')) continue;
    if (type.includes('rss') || type.includes('atom') || type.includes('xml')) {
      try {
        candidates.push(new URL(href, pageUrl).toString());
      } catch {
        // Ignore malformed feed advertisements.
      }
    }
  }
  return candidates[0] ?? null;
}

export function htmlTitle(html) {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? truncateText(match[1], 120) : '';
}
