# Tablite

Tablite is a simple guitar tab browser focused on low-friction search and native reading for community tab archives.

## What It Includes

- 606 searchable entries cached locally.
- 448 Phish tabs from Emil's Tabs, pullable into the native reader when the local server is running.
- 158 Grateful Dead source links from JDarks, searchable as free PDF links without copying PDF contents into the app.
- Optional auto-scroll with speed control.
- No paid APIs or metered services.

## Run Locally

Open `index.html` directly to browse and search the bundled catalog.

For full native tab pulling from approved text sources, run:

```bash
npm start
```

Then open:

```text
http://127.0.0.1:4173
```

## Refresh The Catalog

```bash
npm run sync
```

This rebuilds `data/catalog.json` from free public sources and updates `catalog-data.js` for direct-file mode.

## Source Policy

The app only pulls full native text from sources that expose copyable/plain-text community files. Ambiguous or PDF-only sources are listed as source links until redistribution permission is explicit.
