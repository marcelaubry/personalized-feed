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

export function orderSourcesBy(sources, order) {
  const rank = new Map((order ?? []).map((id, index) => [id, index]));
  return sources
    .map((source, index) => ({ source, index }))
    .sort((a, b) => {
      const rankA = rank.has(a.source.id) ? rank.get(a.source.id) : Infinity;
      const rankB = rank.has(b.source.id) ? rank.get(b.source.id) : Infinity;
      if (rankA !== rankB) return rankA - rankB;
      return a.index - b.index;
    })
    .map(({ source }) => source);
}

export function sortIdsByCount(ids, countById) {
  return ids
    .map((id, index) => ({ id, index, count: countById.get(id) ?? 0 }))
    .sort((a, b) => a.count - b.count || a.index - b.index)
    .map(({ id }) => id);
}

export function moveToBottomOfCategory(ids, id, countById) {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const count = countById.get(id) ?? 0;
  const rest = ids.filter((entry) => entry !== id);
  let lastSameCount = -1;
  rest.forEach((entry, index) => {
    if ((countById.get(entry) ?? 0) === count) lastSameCount = index;
  });
  const insertAt = lastSameCount >= 0 && lastSameCount >= from ? lastSameCount + 1 : from;
  rest.splice(insertAt, 0, id);
  return rest;
}
