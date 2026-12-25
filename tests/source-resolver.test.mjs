import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSource } from '../scripts/lib/source-resolver.mjs';

const youtubeFeed = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Resolved Channel</title><entry><id>video-1</id><title>Video</title><link href="https://www.youtube.com/watch?v=video-1" /></entry></feed>`;

function responseFor(url, body, contentType = 'text/html') {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': contentType }
  });
}

test('resolves a YouTube handle to its channel feed', async () => {
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    if (url === 'https://www.youtube.com/@ExampleChannel') {
      return responseFor(url, '<html><script>{"channelId":"UCabc123456789"}</script></html>');
    }
    if (url === 'https://www.youtube.com/feeds/videos.xml?channel_id=UCabc123456789') {
      return responseFor(url, youtubeFeed, 'application/atom+xml');
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const source = await resolveSource('https://www.youtube.com/@ExampleChannel', { fetchImpl });
  assert.equal(source.kind, 'youtube');
  assert.equal(source.title, 'Resolved Channel');
  assert.equal(source.feedUrl, 'https://www.youtube.com/feeds/videos.xml?channel_id=UCabc123456789');
  assert.equal(source.initialFeed.title, 'Resolved Channel');
  assert.deepEqual(requested, [
    'https://www.youtube.com/@ExampleChannel',
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCabc123456789'
  ]);
});

test('falls back to webpage monitoring when no feed is advertised', async () => {
  const fetchImpl = async (url) => responseFor(url, '<html><head><title>Example Site</title></head><body>Hello</body></html>');
  const source = await resolveSource('example.com', { fetchImpl, title: 'Example' });
  assert.equal(source.kind, 'webpage');
  assert.equal(source.title, 'Example');
  assert.equal(source.monitorUrl, 'https://example.com/');
});
