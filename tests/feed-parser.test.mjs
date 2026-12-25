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

test('removes promotional video description tails', () => {
  const promotionalFixture = atomFixture.replace(
    'A detailed &lt;b&gt;description&lt;/b&gt; of the video.',
    `📍Buy Gold & Silver At A Discount: https://bit.ly/example

Japan just revealed a bombshell budget, however, it comes with a big warning for the global bond market. Meanwhile, Europe is facing a massive gas crisis and the big winner will be the United States.

Follow me on X here: https://twitter.com/example

Helpful videos for gold investing:
- Start With Silver Or Go Straight For Gold?: https://youtu.be/example

Please note: I will earn a small commission from affiliate links.`
  );
  const feed = parseFeed(promotionalFixture, 'https://www.youtube.com/feeds/videos.xml?channel_id=UCexample');
  assert.equal(
    feed.items[0].summary,
    'Japan just revealed a bombshell budget, however, it comes with a big warning for the global bond market. Meanwhile, Europe is facing a massive gas crisis and the big winner will be the United States.'
  );
});

test('truncates at a sentence or word boundary instead of mid-word', () => {
  assert.equal(
    truncateText('The first sentence is complete. The second sentence continues far beyond the limit.', 52),
    'The first sentence is complete.'
  );
  assert.equal(
    truncateText('A long summary, with several clauses, continues through additional detail before ending', 45),
    'A long summary, with several clauses…'
  );
  const truncated = truncateText('A long summary without sentence punctuation keeps going through several complete words before stopping', 48);
  assert.equal(truncated, 'A long summary without sentence punctuation…');
  assert.equal(
    truncateText('Troops concentrated in Kramatorsk to his surprise continued moving forward', 41),
    'Troops concentrated in Kramatorsk…'
  );
});
