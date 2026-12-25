import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFeed, truncateText } from '../scripts/lib/feed-parser.mjs';

const atomFixture = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>Example Channel</title>
  <link rel="alternate" href="https://www.youtube.com/channel/UCexample" />
  <entry>
    <id>yt:video:abc123</id>
    <yt:videoId>abc123</yt:videoId>
    <title>Markets rally &amp;amp; politics shift</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc123" />
    <author><name>Example Author</name></author>
    <published>2026-12-24T15:00:00+00:00</published>
    <updated>2026-12-24T16:00:00+00:00</updated>
    <media:group>
      <media:thumbnail url="https://img.example.com/thumb.jpg" width="480" height="360" />
      <media:description>A detailed &lt;b&gt;description&lt;/b&gt; of the video.</media:description>
    </media:group>
  </entry>
</feed>`;

const rssFixture = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <title>Example News</title>
    <link>https://example.com</link>
    <item>
      <guid>post-1</guid>
      <title>City council passes budget</title>
      <link>https://example.com/2026/12/city-council-budget</link>
      <pubDate>Wed, 24 Dec 2026 12:00:00 GMT</pubDate>
      <description><![CDATA[<p>The council approved the measure after debate.</p>]]></description>
      <enclosure url="https://example.com/image.jpg" type="image/jpeg" />
      <category>Politics</category>
    </item>
  </channel>
</rss>`;

test('parses Atom video feeds', () => {
  const feed = parseFeed(atomFixture, 'https://www.youtube.com/feeds/videos.xml?channel_id=UCexample');
  assert.equal(feed.title, 'Example Channel');
  assert.equal(feed.items.length, 1);
  const [item] = feed.items;
  assert.equal(item.type, 'video');
  assert.equal(item.externalId, 'yt:video:abc123');
  assert.equal(item.title, 'Markets rally & politics shift');
  assert.equal(item.url, 'https://www.youtube.com/watch?v=abc123');
  assert.equal(item.image, 'https://img.example.com/thumb.jpg');
  assert.equal(item.publishedAt, '2026-12-24T15:00:00.000Z');
  assert.match(item.summary, /description of the video/);
});

test('parses RSS article feeds', () => {
  const feed = parseFeed(rssFixture, 'https://example.com/feed.xml');
  assert.equal(feed.title, 'Example News');
  assert.equal(feed.items.length, 1);
  const [item] = feed.items;
  assert.equal(item.type, 'article');
  assert.equal(item.externalId, 'post-1');
  assert.equal(item.image, 'https://example.com/image.jpg');
  assert.deepEqual(item.topics, ['Politics']);
  assert.equal(item.summary, 'The council approved the measure after debate.');
});

test('removes video boilerplate from summaries and truncates at word boundaries', () => {
  const boilerplateFeed = atomFixture.replace(
    'A detailed &lt;b&gt;description&lt;/b&gt; of the video.',
    `Japan revealed a bombshell budget with a warning for the global bond market.
Follow me on X here: https://x.example.com/channel
Helpful videos for gold investing:
- Start With Silver Or Go Straight For Gold?
- How High Can Gold Prices Go?`
  );
  const feed = parseFeed(boilerplateFeed, 'https://www.youtube.com/feeds/videos.xml?channel_id=UCexample');
  const [item] = feed.items;
  assert.equal(item.summary, 'Japan revealed a bombshell budget with a warning for the global bond market.');
  assert.doesNotMatch(item.summary, /helpful videos|follow me|start with silver/i);

  const words = 'alpha '.repeat(80).trim();
  const truncated = truncateText(words, 80);
  const withoutEllipsis = truncated.slice(0, -1);
  assert.equal(words[withoutEllipsis.length], ' ');
});
