import { parseFeed } from './feed-parser.mjs';
import { extractHtmlItems } from './html-items.mjs';
import { fetchText } from './source-resolver.mjs';

export async function fetchSourceItems(source, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  if (source.initialFeed) return source.initialFeed;

  if (source.kind === 'webpage') {
    const html = source.initialHtml ?? (await fetchText(source.monitorUrl, { fetchImpl, timeoutMs })).text;
    return {
      title: source.title,
      homeUrl: source.monitorUrl,
      items: extractHtmlItems(html, source.monitorUrl)
    };
  }

  const response = await fetchText(source.feedUrl, { fetchImpl, timeoutMs });
  return parseFeed(response.text, response.finalUrl);
}
