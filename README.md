# The Personal Wire

A public, New York Times–inspired personalized front page for the publications and channels you choose. The first edition tracks:

- [Sean Foo](https://www.youtube.com/@SeanFooGold)
- [The Duran](https://www.youtube.com/@TheDuran)

The site is published as a GitHub Pages project site at <https://marcelaubry.github.io/personalized-feed/>. A project site is separate from the account's user site (`marcelaubry.github.io`), so it can use Pages even when a personal website already exists.

## How it works

1. `sources.config.json` lists YouTube channels, RSS/Atom feeds, or publication homepages.
2. A scheduled GitHub Actions workflow runs every 20 minutes.
3. The workflow resolves each source, fetches new public feed items, and builds a static `dist/` edition.
4. GitHub Pages deploys that static edition.
5. In the browser, personalization stays local: saved stories, read state, hidden stories, and source priority are stored in `localStorage` rather than on a server.

The For you page ranks stories by recency, unread/read state, saved-story topics, saved-source affinity, and the source priority you choose.

## Add or change sources

Edit [`sources.config.json`](sources.config.json):

```json
{
  "refreshIntervalMinutes": 20,
  "sources": [
    { "title": "Sean Foo", "url": "https://www.youtube.com/@SeanFooGold" },
    { "title": "Example Blog", "url": "https://example.com" }
  ]
}
```

Supported inputs:

- YouTube channel handles and channel URLs
- RSS or Atom feed URLs
- Publication homepages that advertise an RSS/Atom feed
- Webpages without a feed, using a best-effort headline extraction fallback

Commit the change to `main`; the next Pages workflow run rebuilds the edition.

## Local development

```bash
npm ci
npm test
npm run build
npm run preview
```

Then open <http://localhost:4173>.

`npm run build` fetches live sources and writes the static site to `dist/`.

## Deployment

GitHub Pages must use **GitHub Actions** as its source under **Settings → Pages**. The workflow in [`.github/workflows/pages.yml`](.github/workflows/pages.yml) deploys pushes to `main`, manual workflow runs, and a 20-minute schedule.

GitHub's scheduler is best-effort, especially during busy periods, so updates are near-real-time rather than webhook-instant. YouTube channels are read through their public Atom feeds; no YouTube API key is required.
