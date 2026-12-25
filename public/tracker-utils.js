export function itemTimestamp(item) {
  return Date.parse(item.publishedAt ?? item.firstSeenAt ?? 0) || 0;
}

export function sortVideosNewestFirst(items) {
  return [...items].sort((a, b) => itemTimestamp(b) - itemTimestamp(a));
}

export function videosForSource(items, sourceId) {
  return sortVideosNewestFirst(items.filter((item) => item.sourceId === sourceId && item.type === 'video'));
}

export function videoDisplayLimit({ expanded, newlyAdded, compactLimit, newlyAddedLimit }) {
  if (expanded) return Infinity;
  return newlyAdded ? Math.max(compactLimit, newlyAddedLimit) : compactLimit;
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

export function mergeVideoItems(existingItems, incomingItems, limit = 15) {
  const merged = new Map();
  for (const item of existingItems ?? []) {
    if (item?.id) merged.set(item.id, item);
  }
  for (const item of incomingItems ?? []) {
    if (!item?.id) continue;
    const existing = merged.get(item.id);
    merged.set(
      item.id,
      existing
        ? {
            ...existing,
            ...item,
            publishedAt: item.publishedAt ?? existing.publishedAt ?? null,
            image: item.image || existing.image || '',
            firstSeenAt: existing.firstSeenAt ?? item.firstSeenAt ?? null
          }
        : item
    );
  }
  return sortVideosNewestFirst([...merged.values()].filter((item) => item.type === 'video')).slice(0, limit);
}
