import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSource } from './lib/source-resolver.mjs';
import { fetchSourceItems } from './lib/source-fetcher.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');
const configPath = path.join(rootDir, 'sources.config.json');

function stableHash(value, length = 16) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, length);
}

function sourceIdFor(resolved) {
  return `src_${stableHash(resolved.feedUrl ?? resolved.monitorUrl ?? resolved.inputUrl, 12)}`;
}

function normalizeForOutput(item, source, generatedAt) {
  const externalId = item.externalId || item.url || item.title;
  return {
    id: `item_${stableHash(`${source.id}:${externalId}`, 20)}`,
    sourceId: source.id,
    externalId,
    type: item.type ?? 'article',
    title: item.title,
    url: item.url,
    author: item.author || source.title,
    summary: item.summary || '',
    image: item.image || '',
    publishedAt: item.publishedAt || null,
    updatedAt: item.updatedAt || null,
    firstSeenAt: generatedAt,
    topics: item.topics ?? []
  };
}

async function buildSource(entry, generatedAt) {
  const startedAt = Date.now();
  const resolved = await resolveSource(entry.url, { title: entry.title ?? '' });
  const sourceId = sourceIdFor(resolved);
  const feed = await fetchSourceItems(resolved);
  const source = {
    id: sourceId,
    kind: resolved.kind,
    title: resolved.title,
    inputUrl: entry.url,
    url: resolved.url,
    feedUrl: resolved.feedUrl,
    status: 'ok',
    lastError: null,
    itemCount: feed.items.length,
    fetchDurationMs: Date.now() - startedAt
  };

  const items = feed.items.map((item) => normalizeForOutput(item, source, generatedAt));
  return { source, items };
}

function fallbackSource(entry, error) {
  return {
    source: {
      id: `src_${stableHash(entry.url, 12)}`,
      kind: 'unknown',
      title: entry.title || entry.url,
      inputUrl: entry.url,
      url: entry.url,
      feedUrl: null,
      status: 'error',
      lastError: error.message,
      itemCount: 0,
      fetchDurationMs: null
    },
    items: []
  };
}

const VERSIONED_ASSETS = ['app.js', 'tracker-utils.js', 'youtube-client.js', 'styles.css'];

async function versionStaticAssets() {
  const hash = createHash('sha256');
  for (const asset of VERSIONED_ASSETS) hash.update(await readFile(path.join(distDir, asset)));
  const version = hash.digest('hex').slice(0, 10);
  for (const file of ['index.html', 'app.js']) {
    const filePath = path.join(distDir, file);
    let content = await readFile(filePath, 'utf8');
    for (const asset of VERSIONED_ASSETS) {
      content = content
        .replaceAll(`'./${asset}'`, `'./${asset}?v=${version}'`)
        .replaceAll(`"./${asset}"`, `"./${asset}?v=${version}"`);
    }
    await writeFile(filePath, content);
  }
}

async function build() {
  const generatedAt = new Date().toISOString();
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const results = await Promise.all(
    (config.sources ?? []).map(async (entry) => {
      try {
        return await buildSource(entry, generatedAt);
      } catch (error) {
        console.warn(`Source failed: ${entry.url} — ${error.message}`);
        return fallbackSource(entry, error);
      }
    })
  );

  const itemIds = new Set();
  const items = results
    .flatMap((result) => result.items)
    .filter((item) => {
      if (itemIds.has(item.id)) return false;
      itemIds.add(item.id);
      return true;
    })
    .sort((a, b) => Date.parse(b.publishedAt ?? b.firstSeenAt) - Date.parse(a.publishedAt ?? a.firstSeenAt));

  const sources = results.map((result) => result.source);
  const payload = {
    meta: {
      generatedAt,
      refreshIntervalMinutes: config.refreshIntervalMinutes ?? 20,
      itemCount: items.length,
      sourceCount: sources.length,
      repository: 'https://github.com/marcelaubry/personalized-feed'
    },
    sources,
    items
  };

  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });
  await cp(publicDir, distDir, { recursive: true });
  await mkdir(path.join(distDir, 'data'), { recursive: true });
  await writeFile(path.join(distDir, 'data', 'feed.json'), `${JSON.stringify(payload, null, 2)}\n`);
  await versionStaticAssets();
  await copyFile(path.join(distDir, 'index.html'), path.join(distDir, '404.html'));

  console.log(`Built ${items.length} items from ${sources.length} sources at ${generatedAt}`);
  for (const source of sources) {
    console.log(`- ${source.title}: ${source.status} (${source.itemCount} items)`);
  }
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
