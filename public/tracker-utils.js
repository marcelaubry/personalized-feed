export function itemTimestamp(item) {
  return Date.parse(item.publishedAt ?? item.firstSeenAt ?? 0) || 0;
}

export function sortVideosNewestFirst(items) {
  return [...items].sort((a, b) => itemTimestamp(b) - itemTimestamp(a));
}

export function videosForSource(items, sourceId) {
  return sortVideosNewestFirst(items.filter((item) => item.sourceId === sourceId && item.type === 'video'));
}

export function applyResetToWatched(watched, items, sourceIds, watchedAt) {
  const next = { ...watched };
  for (const sourceId of sourceIds) {
    const [latest, ...older] = videosForSource(items, sourceId);
    if (!latest) continue;
    delete next[latest.id];
    for (const item of older) {
      next[item.id] = watchedAt;
    }
  }
  return next;
}
