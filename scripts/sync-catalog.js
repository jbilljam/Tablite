const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'data');
const catalogPath = path.join(dataDir, 'catalog.json');
const bundledCatalogPath = path.join(root, 'catalog-data.js');
const githubTreeUrl = 'https://api.github.com/repos/ehedaya/emilstabs.org/git/trees/master?recursive=1';
const rawRoot = 'https://raw.githubusercontent.com/ehedaya/emilstabs.org/master/';
const siteRoot = 'https://emilstabs.org/';
const jdarksDeadUrl = 'https://jdarks.com/grateful-dead';

function titleFromPath(filePath) {
  return path.basename(filePath, '.txt').replace(/_/g, ' ').trim();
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
  const response = await fetch(githubTreeUrl, { headers: { 'User-Agent': 'Tablight local catalog sync' } });
  if (!response.ok) throw new Error(`GitHub tree failed: ${response.status}`);
  const data = await response.json();
  return data.tree.filter(item => item.type === 'blob' && item.path.startsWith('files/tabs/') && item.path.endsWith('.txt')).map(item => {
    const title = titleFromPath(item.path);
    return {
      id: `emils:${item.path}`,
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
  const response = await fetch(jdarksDeadUrl, { headers: { 'User-Agent': 'Tablight local catalog sync' } });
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
async function main() {
  await fs.mkdir(dataDir, { recursive: true });
  const [emils, jdarks] = await Promise.all([buildEmilsCatalog(), buildJDarksCatalog()]);
  const catalog = [...emils, ...jdarks].sort((a, b) => a.band.localeCompare(b.band) || a.title.localeCompare(b.title));
  await fs.writeFile(catalogPath, JSON.stringify({ generatedAt: new Date().toISOString(), count: catalog.length, catalog }, null, 2));
  await fs.writeFile(bundledCatalogPath, `window.TABLIGHT_CATALOG = ${JSON.stringify(catalog)};\n`);
  console.log(`Saved ${catalog.length} entries to ${catalogPath}`);
  console.log(`Updated bundled catalog at ${bundledCatalogPath}`);
}
main().catch(error => {
  console.error(error);
  process.exit(1);
});
