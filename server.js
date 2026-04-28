const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const root = __dirname;
const port = Number(process.env.PORT || 4173);
const githubTreeUrl = 'https://api.github.com/repos/ehedaya/emilstabs.org/git/trees/master?recursive=1';
const rawRoot = 'https://raw.githubusercontent.com/ehedaya/emilstabs.org/master/';
const siteRoot = 'https://emilstabs.org/';
const jdarksDeadUrl = 'https://jdarks.com/grateful-dead';
let catalogCache;
const localCatalogPath = path.join(root, 'data', 'catalog.json');
const tabCache = new Map();

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': status === 200 ? 'no-store' : 'no-store' });
  res.end(body);
}

function titleFromPath(filePath) {
  return path.basename(filePath, '.txt').replace(/_/g, ' ').trim();
}

function idFromPath(filePath) {
  return `emils:${filePath}`;
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function tagsForTitle(title) {
  const lower = title.toLowerCase();
  const tags = ['phish'];
  if (/bass/.test(lower)) tags.push('bass');
  if (/solo|riff|lick|tab/.test(lower)) tags.push('tab');
  if (!tags.includes('bass') && !tags.includes('tab')) tags.push('chords');
  return tags;
}

async function buildEmilsCatalog() {
  const response = await fetch(githubTreeUrl, { headers: { 'User-Agent': 'Tablight local catalog builder' } });
  if (!response.ok) throw new Error(`GitHub tree failed: ${response.status}`);
  const data = await response.json();
  return data.tree
    .filter(item => item.type === 'blob' && item.path.startsWith('files/tabs/') && item.path.endsWith('.txt'))
    .map(item => {
      const title = titleFromPath(item.path);
      return {
        id: idFromPath(item.path),
        title,
        band: 'Phish',
        source: 'Emil’s Tabs',
        type: tagsForTitle(title).includes('bass') ? 'bass' : 'jam',
        importMode: 'pull',
        topUrl: `${siteRoot}${item.path.replace(/^files\//, '')}`.replace(/ /g, '%20'),
        rawUrl: `${rawRoot}${item.path.split('/').map(encodeURIComponent).join('/')}`,
        tags: tagsForTitle(title),
        size: item.size,
        completeness: 'ready'
      };
    });
}

async function buildJDarksCatalog() {
  const response = await fetch(jdarksDeadUrl, { headers: { 'User-Agent': 'Tablight local catalog builder' } });
  if (!response.ok) return [];
  const html = await response.text();
  const matches = [...html.matchAll(/<a\b[^>]*href="([^"]*(?:\.pdf|\.docx)[^"]*)"[\s\S]*?<\/a>/gi)];
  const seen = new Set();
  return matches.map(match => {
    const href = match[1].replace(/&amp;/g, '&');
    const label = match[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = label.replace(/\s*\((pdf|docx)\)\s*Download\s*$/i, '').trim();
    const fullUrl = href.startsWith('//') ? `https:${href}` : (href.startsWith('http') ? href : new URL(href, jdarksDeadUrl).href);
    const id = `jdarks:${slug(title)}:${slug(fullUrl).slice(-18)}`;
    if (!title || seen.has(id)) return null;
    seen.add(id);
    return {
      id,
      title,
      band: 'Grateful Dead',
      source: 'JDarks',
      type: 'jam',
      importMode: 'external',
      topUrl: fullUrl,
      tags: ['grateful dead', 'dead', 'pdf', 'source'],
      completeness: 'source'
    };
  }).filter(Boolean);
}


async function buildCatalog() {
  if (catalogCache) return catalogCache;
  try {
    const local = JSON.parse(await fs.promises.readFile(localCatalogPath, 'utf8'));
    if (Array.isArray(local.catalog)) {
      catalogCache = local.catalog;
      return catalogCache;
    }
  } catch (error) {
    // Fall back to live free sources when no local sync has been created yet.
  }
  const [emils, jdarks] = await Promise.all([buildEmilsCatalog(), buildJDarksCatalog()]);
  catalogCache = [...emils, ...jdarks].sort((a, b) => a.band.localeCompare(b.band) || a.title.localeCompare(b.title));
  return catalogCache;
}

async function handleCatalog(req, res) {
  try {
    const catalog = await buildCatalog();
    send(res, 200, JSON.stringify(catalog), 'application/json; charset=utf-8');
  } catch (error) {
    send(res, 502, JSON.stringify({ error: 'Could not load Emil’s Tabs catalog.' }), 'application/json; charset=utf-8');
  }
}

async function handleTab(req, res, url) {
  const source = url.searchParams.get('source');
  const catalog = await buildCatalog();
  const entry = catalog.find(item => item.id === source);
  if (!entry) {
    send(res, 404, JSON.stringify({ error: 'No approved source for this song.' }), 'application/json; charset=utf-8');
    return;
  }

  try {
    if (!tabCache.has(entry.id)) {
      const remote = await fetch(entry.rawUrl, { headers: { 'User-Agent': 'Tablight local tab viewer' } });
      if (!remote.ok) throw new Error(`Remote responded ${remote.status}`);
      tabCache.set(entry.id, await remote.text());
    }
    send(res, 200, JSON.stringify({ ...entry, tab: tabCache.get(entry.id) }), 'application/json; charset=utf-8');
  } catch (error) {
    send(res, 502, JSON.stringify({ error: 'Could not pull the approved tab source.' }), 'application/json; charset=utf-8');
  }
}

function handleStatic(req, res, url) {
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(root, requested));
  if (!filePath.startsWith(root)) {
    send(res, 403, 'Forbidden');
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      send(res, 404, 'Not found');
      return;
    }
    send(res, 200, data, contentTypes[path.extname(filePath)] || 'application/octet-stream');
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/catalog') {
    handleCatalog(req, res);
    return;
  }
  if (url.pathname === '/api/tab') {
    handleTab(req, res, url);
    return;
  }
  handleStatic(req, res, url);
});

server.listen(port, () => {
  console.log(`Tablight running at http://127.0.0.1:${port}`);
});
