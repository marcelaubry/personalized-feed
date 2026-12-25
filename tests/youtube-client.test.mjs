import assert from 'node:assert/strict';
import test from 'node:test';
import {
  channelIdFromPipedUrl,
  channelIdFromYouTubeUrl,
  choosePipedChannel,
  normalizePipedStreams,
  normalizeRss2JsonItems,
  normalizeYouTubeChannelInput,
  pipedChannelEndpoint,
  stableHash
} from '../public/youtube-client.js';

test('normalizes YouTube handles, channel URLs and feed URLs', () => {
  assert.deepEqual(normalizeYouTubeChannelInput('@ScienceEtonnante'), {
    kind: 'handle',
    query: 'ScienceEtonnante',
    inputUrl: 'https://www.youtube.com/@ScienceEtonnante'
  });

  assert.deepEqual(normalizeYouTubeChannelInput('https://www.youtube.com/channel/UCaNlbnghtwlsGF-KzAFThqA/videos'), {
    kind: 'channelId',
    query: 'UCaNlbnghtwlsGF-KzAFThqA',
    inputUrl: 'https://www.youtube.com/channel/UCaNlbnghtwlsGF-KzAFThqA/videos'
  });

  assert.deepEqual(
    normalizeYouTubeChannelInput('https://www.youtube.com/feeds/videos.xml?channel_id=UCaNlbnghtwlsGF-KzAFThqA'),
    {
      kind: 'channelId',
      query: 'UCaNlbnghtwlsGF-KzAFThqA',
      inputUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCaNlbnghtwlsGF-KzAFThqA'
    }
  );

  assert.deepEqual(normalizeYouTubeChannelInput('youtube.com/@ScienceEtonnante'), {
    kind: 'handle',
    query: 'ScienceEtonnante',
    inputUrl: 'https://youtube.com/@ScienceEtonnante'
  });
});

test('treats plain text as a channel search', () => {
  assert.deepEqual(normalizeYouTubeChannelInput('Science étonnante'), {
    kind: 'search',
    query: 'Science étonnante',
    inputUrl: 'Science étonnante'
  });
});

test('rejects non-YouTube URLs and non-channel YouTube URLs', () => {
  assert.throws(() => normalizeYouTubeChannelInput('https://example.com/feed.xml'), /YouTube/);
  assert.throws(() => normalizeYouTubeChannelInput('https://www.youtube.com/watch?v=abc12345'), /chaîne/);
});

test('builds Piped lookup endpoints and extracts channel ids', () => {
  assert.equal(
    pipedChannelEndpoint({ kind: 'handle', query: 'ScienceEtonnante' }),
    '/@/ScienceEtonnante'
  );
  assert.equal(
    pipedChannelEndpoint({ kind: 'channelId', query: 'UCaNlbnghtwlsGF-KzAFThqA' }),
    '/channel/UCaNlbnghtwlsGF-KzAFThqA'
  );
  assert.equal(channelIdFromPipedUrl('/channel/UCaNlbnghtwlsGF-KzAFThqA'), 'UCaNlbnghtwlsGF-KzAFThqA');
});

test('normalizes Piped streams into feed videos', () => {
  const source = { id: 'custom_test', title: 'Test channel' };
  const items = normalizePipedStreams(
    [
      {
        url: '/watch?v=oldvideo1',
        type: 'stream',
        title: 'Older video',
        uploaded: 1730000000000,
        uploaderName: 'Test channel'
      },
      {
        url: '/watch?v=newvideo1',
        type: 'stream',
        title: '  Newest\nvideo  ',
        uploaded: 1735000000000,
        uploaderName: 'Test channel',
        shortDescription: 'Description'
      },
      {
        url: '/watch?v=newvideo1',
        type: 'stream',
        title: 'Duplicate',
        uploaded: 1735000000000
      },
      {
        url: '/not-a-video',
        type: 'stream',
        title: 'Ignored',
        uploaded: 1735000000000
      }
    ],
    source,
    '2026-12-25T20:00:00.000Z'
  );

  assert.deepEqual(items.map((item) => item.externalId), ['yt:video:newvideo1', 'yt:video:oldvideo1']);
  assert.equal(items[0].title, 'Newest video');
  assert.equal(items[0].url, 'https://www.youtube.com/watch?v=newvideo1');
  assert.equal(items[0].image, 'https://i.ytimg.com/vi/newvideo1/hqdefault.jpg');
  assert.equal(items[0].publishedAt, new Date(1735000000000).toISOString());
  assert.equal(items[0].sourceId, 'custom_test');
});

test('chooses an exact or containing channel name before loose search matches', () => {
  const items = [
    { type: 'channel', name: '葉ちゅべ', url: '/channel/UCwrongwrongwrong1' },
    { type: 'channel', name: 'YouTube', url: '/channel/UCrightrightright1' }
  ];
  assert.equal(choosePipedChannel(items, 'youtube')?.url, '/channel/UCrightrightright1');

  const partial = [
    { type: 'channel', name: 'Sean Foo', url: '/channel/UCseanfooseanfoo1' },
    { type: 'channel', name: 'Sean Foo Wright', url: '/channel/UCseanwright001' }
  ];
  assert.equal(choosePipedChannel(partial, 'Sean Foo Gold')?.url, '/channel/UCseanfooseanfoo1');
});

test('normalizes rss2json YouTube items into feed videos', () => {
  const source = { id: 'custom_test', title: 'Test channel' };
  const items = normalizeRss2JsonItems(
    [
      {
        title: ' RSS video ',
        pubDate: '2026-12-25 15:45:27',
        link: 'https://www.youtube.com/watch?v=abc12345',
        guid: 'yt:video:abc12345',
        author: 'Test channel',
        thumbnail: 'https://i2.ytimg.com/vi/abc12345/hqdefault.jpg',
        description: '<p>not stored</p>'
      },
      {
        title: 'Short video',
        pubDate: '2026-12-24 20:01:24',
        link: 'https://www.youtube.com/shorts/short123',
        author: 'Test channel'
      }
    ],
    source,
    '2026-12-25T20:00:00.000Z'
  );

  assert.deepEqual(items.map((item) => item.externalId), ['yt:video:abc12345', 'yt:video:short123']);
  assert.equal(items[0].publishedAt, '2026-12-25T15:45:27.000Z');
  assert.equal(items[0].summary, '');
  assert.equal(items[1].url, 'https://www.youtube.com/watch?v=short123');
  assert.equal(items[1].image, 'https://i.ytimg.com/vi/short123/hqdefault.jpg');
});

test('extracts YouTube channel ids from canonical urls', () => {
  assert.equal(channelIdFromYouTubeUrl('https://www.youtube.com/channel/UCaNlbnghtwlsGF-KzAFThqA'), 'UCaNlbnghtwlsGF-KzAFThqA');
  assert.equal(
    channelIdFromYouTubeUrl('https://www.youtube.com/feeds/videos.xml?channel_id=UCaNlbnghtwlsGF-KzAFThqA'),
    'UCaNlbnghtwlsGF-KzAFThqA'
  );
});

test('stableHash is deterministic and input-sensitive', () => {
  assert.equal(stableHash('same-input'), stableHash('same-input'));
  assert.notEqual(stableHash('same-input'), stableHash('other-input'));
});
