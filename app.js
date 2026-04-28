const $ = (selector) => document.querySelector(selector);
let songs = [];
let active = null;
let filter = 'all';
let running = false;
let raf;
let last = 0;

const list = $('#list');
const reader = $('#reader');
const tab = $('#tab');

const statusFor = (song) => song.completeness === 'complete'
  ? { label: 'Complete', className: 'complete', note: `Complete tab loaded from ${song.source}.` }
  : song.importMode === 'external'
    ? { label: 'Source', className: 'preview', note: `${song.source} is indexed as a free source link. Native copying is paused until redistribution permission is explicit.` }
    : { label: 'Ready', className: 'preview', note: `Ready to pull the complete tab from ${song.source}.` };

function inferTags(song) {
  const title = song.title.toLowerCase();
  const tags = [song.band.toLowerCase()];
  if (/solo|riff|lick|tab/.test(title)) tags.push('tab');
  if (/bass/.test(title)) tags.push('bass');
  if (!tags.includes('tab') && !tags.includes('bass')) tags.push('chords');
  return tags;
}

function match(song) {
  const q = $('#q').value.trim().toLowerCase();
  const okFilter = filter === 'all'
    || (filter === 'jam' && ['phish', 'grateful dead'].includes(song.band.toLowerCase()))
    || song.tags.includes(filter)
    || (filter === 'chords' && song.tags.includes('chords'));
  const hay = [song.title, song.band, song.source, ...song.tags].join(' ').toLowerCase();
  return okFilter && (!q || hay.includes(q));
}

function renderList() {
  const found = songs.filter(match);
  $('#libraryCount').textContent = songs.length ? `${songs.length} songs` : 'Loading...';
  $('#heading').textContent = $('#q').value ? 'Search results' : 'Community archive';
  $('#count').textContent = `${found.length} shown`;
  list.innerHTML = found.length ? found.map((song, index) => {
    const status = statusFor(song);
    return `<button class="song ${song === active ? 'active' : ''}" type="button" data-id="${song.id}"><span class="rank">${index + 1}</span><span><h3>${song.title}</h3><p>${song.band} · ${song.source}</p><span class="tags"><span class="tag ${status.className}">${status.label}</span>${song.tags.map(tag => `<span class="tag">${tag}</span>`).join('')}</span></span></button>`;
  }).join('') : `<div class="empty">No matches yet. Try a Phish song, riff, bass, chords, or tab.</div>`;
}

function paintTab(text) {
  return text
    .replace(/(^|\n)([A-G][#b]?(?:m|maj|min|dim|sus|add)?\d*(?:\/[A-G][#b]?)?(?:\s+[A-G][#b]?(?:m|maj|min|dim|sus|add)?\d*(?:\/[A-G][#b]?)?)*)/g, (m, a, b) => `${a}<span class="chord">${b}</span>`)
    .replace(/(\[[^\]]+\])/g, '<span class="comment">$1</span>');
}

function previewText(song) {
  if (song.importMode === 'external') {
    return `Open the source PDF for this Grateful Dead tab.\n\nNative copying is disabled until source permission is explicit.\n\nSource file:\n${song.topUrl}`;
  }
  return `Select Pull tab to load the complete native version from ${song.source}.\n\nSource file:\n${song.topUrl}`;
}

function show(song) {
  active = song;
  running = false;
  updateScrollButton();
  const status = statusFor(song);
  $('#mark').textContent = song.title[0] || 'T';
  $('#sourceName').textContent = song.source;
  $('#statusBadge').textContent = status.label;
  $('#statusBadge').className = `status-badge ${status.className}`;
  $('#tabNote').textContent = status.note;
  $('#title').textContent = song.title;
  $('#artist').textContent = song.band;
  $('#sourceLink').href = song.topUrl;
  $('#sourceLink').textContent = song.importMode === 'external' ? 'Open PDF' : 'Source file';
  $('#importButton').disabled = false;
  $('#importButton').textContent = song.importMode === 'external' ? 'Open source' : (song.completeness === 'complete' ? 'Refresh tab' : 'Pull tab');
  tab.innerHTML = paintTab(song.tab || previewText(song));
  reader.scrollTo({ top: 0 });
  renderList();
}

async function importTab(song) {
  if (location.protocol === 'file:') {
    throw new Error('Native pull requires the local server. The catalog still works offline.');
  }
  const response = await fetch(`/api/tab?source=${encodeURIComponent(song.id)}`);
  if (!response.ok) throw new Error('Tab source unavailable');
  return response.json();
}

async function importActiveTab() {
  const song = active;
  if (!song) return;
  if (song.importMode === 'external') {
    window.open(song.topUrl, '_blank', 'noreferrer');
    return;
  }
  const button = $('#importButton');
  button.disabled = true;
  button.textContent = 'Pulling...';
  $('#tabNote').textContent = `Pulling the complete tab from ${song.source}...`;
  try {
    const data = await importTab(song);
    song.tab = data.tab;
    song.completeness = 'complete';
    show(song);
  } catch (error) {
    $('#tabNote').textContent = 'Could not pull this tab right now. Check the local server/network and try again.';
    button.disabled = false;
    button.textContent = 'Try pull again';
  }
}

async function loadCatalog() {
  try {
    if (location.protocol !== 'file:') {
      const response = await fetch('/api/catalog');
      if (!response.ok) throw new Error('Catalog unavailable');
      songs = await response.json();
    } else {
      throw new Error('Use bundled catalog for local file mode');
    }
  } catch (error) {
    songs = Array.isArray(window.TABLIGHT_CATALOG) ? window.TABLIGHT_CATALOG : [];
  }

  if (!songs.length) {
    list.innerHTML = '<div class="empty">Could not load the community catalog. Open through the local server or regenerate catalog-data.js.</div>';
    $('#libraryCount').textContent = 'Offline';
    return;
  }

  songs = songs.map(song => ({ ...song, tags: song.tags?.length ? song.tags : inferTags(song) }));
  show(songs[0]);
}

function updateScrollButton() {
  $('#scrollToggle').setAttribute('aria-pressed', String(running));
  $('#scrollIcon').textContent = running ? '⏸' : '▶';
  $('#scrollLabel').textContent = running ? 'Pause' : 'Auto-scroll';
}

function tick(t) {
  if (!running) return;
  if (!last) last = t;
  const speed = Number($('#speed').value);
  reader.scrollTop += (t - last) * speed / 28;
  last = t;
  if (reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 2) {
    running = false;
    last = 0;
    updateScrollButton();
    return;
  }
  raf = requestAnimationFrame(tick);
}

list.addEventListener('click', (event) => {
  const button = event.target.closest('.song');
  if (button) show(songs.find(song => song.id === button.dataset.id));
});

document.querySelectorAll('.filter').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.filter').forEach(item => item.classList.remove('active'));
  button.classList.add('active');
  filter = button.dataset.filter;
  renderList();
}));

$('#q').addEventListener('input', renderList);
$('#importButton').addEventListener('click', importActiveTab);
$('#scrollToggle').addEventListener('click', () => {
  running = !running;
  last = 0;
  updateScrollButton();
  if (running) {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }
});
$('#topButton').addEventListener('click', () => {
  running = false;
  last = 0;
  updateScrollButton();
  reader.scrollTo({ top: 0, behavior: 'smooth' });
});

loadCatalog();
