import assert from 'node:assert/strict';
import test from 'node:test';
import { applyResetToWatched, mergeVideoItems, videoDisplayLimit, videosForSource } from '../public/tracker-utils.js';

const items = [
  {
    id: 'newest-a',
    sourceId: 'source-a',
    type: 'video',
    publishedAt: '2026-12-25T15:00:00.000Z'
  },
  {
    id: 'middle-a',
    sourceId: 'source-a',
    type: 'video',
    publishedAt: '2026-12-24T15:00:00.000Z'
  },
  {
    id: 'oldest-a',
    sourceId: 'source-a',
    type: 'video',
    publishedAt: '2026-12-23T15:00:00.000Z'
  },
  {
    id: 'newest-b',
    sourceId: 'source-b',
    type: 'video',
    publishedAt: '2026-12-25T12:00:00.000Z'
  },
  {
    id: 'article-a',
    sourceId: 'source-a',
    type: 'article',
    publishedAt: '2026-12-25T16:00:00.000Z'
  }
];

test('groups only videos for a source, newest first', () => {
  assert.deepEqual(
    videosForSource(items, 'source-a').map((item) => item.id),
    ['newest-a', 'middle-a', 'oldest-a']
  );
});

test('channel reset keeps only the newest video unwatched', () => {
  const watched = applyResetToWatched(
    { 'newest-a': '2026-12-25T16:00:00.000Z', untouched: true },
    items,
    ['source-a'],
    '2026-12-25T17:00:00.000Z'
  );

  assert.equal(watched['newest-a'], undefined);
  assert.equal(watched['middle-a'], '2026-12-25T17:00:00.000Z');
  assert.equal(watched['oldest-a'], '2026-12-25T17:00:00.000Z');
  assert.equal(watched['newest-b'], undefined);
  assert.equal(watched.untouched, true);
});

test('global reset applies independently to every requested source', () => {
  const watched = applyResetToWatched({}, items, ['source-a', 'source-b'], '2026-12-25T17:00:00.000Z');

  assert.equal(watched['newest-a'], undefined);
  assert.equal(watched['newest-b'], undefined);
  assert.equal(watched['middle-a'], '2026-12-25T17:00:00.000Z');
  assert.equal(watched['oldest-a'], '2026-12-25T17:00:00.000Z');
});

test('mergeVideoItems deduplicates, preserves backlog and sorts newest first', () => {
  const merged = mergeVideoItems(
    [items[1], items[2]],
    [items[0], { ...items[1], title: 'updated title' }],
    15
  );

  assert.deepEqual(merged.map((item) => item.id), ['newest-a', 'middle-a', 'oldest-a']);
  assert.equal(merged[1].title, 'updated title');

  const limited = mergeVideoItems(items, [], 2);
  assert.deepEqual(limited.map((item) => item.id), ['newest-a', 'newest-b']);

  const preserved = mergeVideoItems(
    [{ ...items[0], publishedAt: '2026-12-25T15:00:00.000Z', firstSeenAt: '2026-12-25T15:05:00.000Z' }],
    [{ ...items[0], publishedAt: null, firstSeenAt: '2026-12-26T00:00:00.000Z' }],
    15
  );
  assert.equal(preserved[0].publishedAt, '2026-12-25T15:00:00.000Z');
  assert.equal(preserved[0].firstSeenAt, '2026-12-25T15:05:00.000Z');
});

test('videoDisplayLimit shows ten videos for a newly added channel', () => {
  const limits = { compactLimit: 4, newlyAddedLimit: 10 };
  assert.equal(videoDisplayLimit({ ...limits, expanded: false, newlyAdded: false }), 4);
  assert.equal(videoDisplayLimit({ ...limits, expanded: false, newlyAdded: true }), 10);
  assert.equal(videoDisplayLimit({ ...limits, compactLimit: 1, expanded: false, newlyAdded: true }), 10);
  assert.equal(videoDisplayLimit({ ...limits, expanded: true, newlyAdded: false }), Infinity);
});
