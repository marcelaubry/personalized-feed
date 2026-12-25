import assert from 'node:assert/strict';
import test from 'node:test';
import { extractHtmlItems, findFeedLink, htmlTitle } from '../scripts/lib/html-items.mjs';

const page = `<!doctype html><html><head>
<title>Example Publication</title>
<link rel="alternate" type="application/rss+xml" href="/feed.xml">
</head><body>
<nav><a href="/about">About the publication and its masthead</a></nav>
<main>
<a href="/2026/12/25/world/a-long-reporting-story">A long reporting story about a major world event</a>
<a href="/2026/12/25/business/markets-move">Markets move as investors weigh a changing economic outlook</a>
<a href="/tags/politics">Politics coverage and analysis from our reporters</a>
<a href="https://other.example.com/story">An external story that should not be indexed here</a>
</main>
</body></html>`;

test('finds advertised feeds and page title', () => {
  assert.equal(findFeedLink(page, 'https://example.com/'), 'https://example.com/feed.xml');
  assert.equal(htmlTitle(page), 'Example Publication');
});

test('extracts likely content links from a webpage', () => {
  const items = extractHtmlItems(page, 'https://example.com/');
  assert.deepEqual(
    items.map((item) => item.url),
    [
      'https://example.com/2026/12/25/world/a-long-reporting-story',
      'https://example.com/2026/12/25/business/markets-move'
    ]
  );
  assert.equal(items[0].type, 'article');
});
