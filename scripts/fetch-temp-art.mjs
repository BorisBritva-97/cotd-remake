/**
 * Fetch temporary card art from the Met Open Access dataset for pool cards
 * that have no artwork.
 *
 * Pipeline:
 *   1. Parse MetObjects.csv (downloaded once to scripts/tmp/) and select
 *      candidate objects whose metadata matches theme keywords.
 *   2. Fetch /objects/{id} details for image URLs (polite rate).
 *   3. Download images to public/temp-card-art/.
 *   4. Assign images to cards by token overlap; write
 *      src/data/temp_card_art.json mapping cardId -> local path.
 *
 * Usage: node scripts/fetch-temp-art.mjs [--limit N] [--per-query N]
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import readline from 'node:readline';

const API = 'https://collectionapi.metmuseum.org/public/collection/v1';
const OUT_DIR = 'public/temp-card-art';
const MAP_PATH = 'src/data/temp_card_art.json';
const CARDS_PATH = 'scripts/tmp/artless-cards.json';
const CSV_PATH = 'scripts/tmp/MetObjects.csv';
const DETAIL_CONCURRENCY = 4;
const DOWNLOAD_CONCURRENCY = 8;
const PER_QUERY_DEFAULT = 25;
const MAX_CANDIDATES = 2600;

const QUERIES = [
  // creatures
  'dragon', 'unicorn', 'phoenix', 'griffin', 'lion', 'eagle', 'wolf',
  'bear', 'horse', 'serpent', 'spider', 'scorpion', 'fish', 'shark',
  'whale', 'frog', 'beetle', 'butterfly', 'bat', 'fox', 'stag',
  // people / fantasy figures
  'knight', 'warrior', 'archer', 'mage', 'wizard', 'witch', 'priest',
  'monk', 'bard', 'jester', 'dancer', 'musician', 'hunter', 'smith',
  'blacksmith', 'sailor', 'pirate', 'soldier', 'gladiator', 'hero',
  'god', 'goddess', 'angel', 'demon', 'satyr', 'centaur', 'mermaid',
  'sphinx',
  // monsters / undead
  'goblin', 'orc', 'troll', 'dwarf', 'elf', 'giant', 'titan',
  'vampire', 'skeleton', 'skull', 'zombie', 'ghost', 'golem', 'imp',
  'harpy', 'minotaur', 'medusa', 'kraken', 'basilisk',
  // weapons / armor / tools
  'sword', 'axe', 'spear', 'dagger', 'mace', 'bow', 'arrow', 'shield',
  'helmet', 'armor', 'mail', 'gauntlet', 'staff', 'wand', 'scepter',
  'hammer', 'anvil',
  // vessels / objects / materials
  'chalice', 'goblet', 'amphora', 'krater', 'vase', 'ewer',
  'potion', 'gem', 'jewel', 'crown', 'tiara', 'ring', 'brooch',
  'necklace', 'coin', 'medal', 'key', 'book', 'scroll', 'map',
  'compass', 'hourglass', 'lantern', 'torch', 'candle', 'lamp',
  'mirror', 'bell', 'horn', 'drum', 'harp', 'lyre', 'trumpet',
  'chess', 'dice', 'tarot', 'mask',
  // nature / elements
  'tree', 'forest', 'flower', 'rose', 'lily', 'ivy', 'mushroom',
  'mountain', 'cave', 'waterfall', 'river', 'lake', 'island',
  'volcano', 'glacier', 'storm', 'lightning', 'thunder', 'fire',
  'flame', 'sun', 'moon', 'star', 'cloud', 'shadow',
  'gold', 'silver', 'bronze', 'iron', 'pearl', 'crystal', 'marble',
  'obsidian', 'amber', 'jade', 'ivory', 'bone', 'feather', 'fur',
  'leather', 'silk', 'wool', 'velvet', 'tapestry',
  // architecture / places
  'castle', 'palace', 'temple', 'tower', 'bridge', 'gate', 'fountain',
  'garden', 'ruins', 'statue', 'obelisk', 'column', 'arch', 'ship',
  'boat', 'sail', 'anchor', 'harbor', 'tent', 'cottage', 'mill', 'forge',
];

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'for', 'with',
  'by', 'at', 'from', 'is', 'it', 'its', 'your', 'you', 'my', 'our',
  'their', 'his', 'her', 'this', 'that', 'these', 'those', 'be', 'are',
  'was', 'were', 'has', 'have', 'had', 'not', 'no', 'when', 'if', 'as',
  'card', 'set', 'copy', 'true', 'false', 'lesser', 'greater', 'reaper',
]);

function tokens(text) {
  return new Set(
    String(text ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w)),
  );
}

/** Split one CSV line into fields (quote-aware; assumes no embedded newlines). */
function splitCsvLine(line) {
  const fields = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQ = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      fields.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  fields.push(field);
  return fields;
}

/** Select candidate Object IDs from the CSV by keyword match on metadata. */
async function selectCandidates(perQuery) {
  console.log('streaming MetObjects.csv (341MB, one-time)...');
  const rl = readline.createInterface({
    input: createReadStream(CSV_PATH, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  const querySet = new Set(QUERIES);
  const perQueryCount = new Map(QUERIES.map((q) => [q, 0]));
  const candidates = new Map(); // objectId -> true
  let header = null;
  let idx = {};
  let rows = 0;

  for await (const line of rl) {
    if (header === null) {
      header = splitCsvLine(line).map((h) => h.replace(/^﻿/, ''));
      idx = Object.fromEntries(header.map((h, i) => [h, i]));
      continue;
    }
    rows += 1;
    const f = splitCsvLine(line);
    if (f[idx['Is Public Domain']] !== 'True') continue;
    const haystack = [
      f[idx['Object Name']],
      f[idx['Title']],
      f[idx['Classification']],
      f[idx['Medium']],
      f[idx['Tags']],
      f[idx['Culture']],
      f[idx['Period']],
    ].join(' ').toLowerCase();
    const words = new Set(haystack.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/));
    let matched = false;
    for (const w of words) {
      if (querySet.has(w) && (perQueryCount.get(w) ?? 0) < perQuery) {
        perQueryCount.set(w, (perQueryCount.get(w) ?? 0) + 1);
        matched = true;
      }
    }
    if (matched) {
      const id = Number(f[idx['Object ID']]);
      if (Number.isFinite(id) && id > 0) {
        candidates.set(id, true);
        if (candidates.size >= MAX_CANDIDATES) break;
      }
    }
    if (rows % 100000 === 0) console.log(`  scanned ${rows} rows, ${candidates.size} candidates`);
  }
  console.log(`csv rows scanned: ${rows}`);
  console.log(`candidates selected: ${candidates.size}`);
  return [...candidates.keys()];
}

async function fetchJson(url, retries = 3) {
  for (let attempt = 0; attempt < retries; attempt += 1) {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'cotd-remake/1.0 (temp card art)' },
    });
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    // 403 = Incapsula rate-limit: back off harder.
    const wait = res.status === 403 ? 5000 * (attempt + 1) : 1000 * (attempt + 1);
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new Error(`fetch failed: ${url}`);
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let idx = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (idx < items.length) {
        const i = idx;
        idx += 1;
        out[i] = await fn(items[i], i);
        // polite pacing for the Met API
        await new Promise((r) => setTimeout(r, 60 + Math.random() * 80));
      }
    }),
  );
  return out;
}

function sniffExt(buf) {
  if (buf.length > 12 && buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  if (
    buf.length > 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'webp';
  return 'jpg';
}

async function download(url, destBase) {
  for (const ext of ['jpg', 'png', 'webp']) {
    if (existsSync(`${destBase}.${ext}`)) return `${destBase}.${ext}`;
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 2000) throw new Error('too small');
      const dest = `${destBase}.${sniffExt(buf)}`;
      writeFileSync(dest, buf);
      return dest;
    } catch {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  return null;
}

async function main() {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(name);
    return i !== -1 ? Number(process.argv[i + 1]) : dflt;
  };
  const limit = arg('--limit', Infinity);
  const perQuery = arg('--per-query', PER_QUERY_DEFAULT);

  const cards = JSON.parse(readFileSync(CARDS_PATH, 'utf8'));
  const targets = cards.slice(0, limit);
  console.log(`artless cards: ${cards.length}, processing ${targets.length}`);

  mkdirSync(OUT_DIR, { recursive: true });

  const objectIds = await selectCandidates(perQuery);

  // Phase 2: object details (title/tags/image URL) — cached to disk.
  const DETAIL_CACHE = 'scripts/tmp/met-details.json';
  let detailsCache = {};
  if (existsSync(DETAIL_CACHE)) {
    detailsCache = JSON.parse(readFileSync(DETAIL_CACHE, 'utf8'));
    console.log(`detail cache: ${Object.keys(detailsCache).length} entries`);
  }
  const needDetails = objectIds.filter((id) => detailsCache[id] === undefined);
  console.log(`fetching details for ${needDetails.length} objects...`);
  let done = 0;
  await pool(needDetails, DETAIL_CONCURRENCY, async (id) => {
    try {
      const o = await fetchJson(`${API}/objects/${id}`);
      detailsCache[id] =
        o && (o.primaryImageSmall || o.primaryImage)
          ? {
              title: o.title ?? '',
              tags: (o.tags ?? []).map((t) => t.term).filter(Boolean),
              classification: o.classification ?? '',
              medium: o.medium ?? '',
              imageUrl: o.primaryImageSmall || o.primaryImage,
            }
          : null;
    } catch {
      detailsCache[id] = null;
    }
    done += 1;
    if (done % 200 === 0) {
      console.log(`details ${done}/${needDetails.length}`);
      writeFileSync(DETAIL_CACHE, JSON.stringify(detailsCache));
    }
  });
  writeFileSync(DETAIL_CACHE, JSON.stringify(detailsCache));

  const objects = objectIds
    .map((id) => {
      const d = detailsCache[id];
      if (!d) return null;
      return {
        id,
        title: d.title,
        imageUrl: d.imageUrl,
        tokenSet: tokens(
          [d.title, d.classification, d.medium, ...d.tags].join(' '),
        ),
      };
    })
    .filter(Boolean);
  console.log(`objects with usable images: ${objects.length}`);

  // Phase 3: download images.
  const downloaded = new Map();
  let dlOk = 0;
  const dlResults = await pool(objects, DOWNLOAD_CONCURRENCY, async (o) => {
    const dest = await download(o.imageUrl, join(OUT_DIR, `met-${o.id}`));
    if (dest !== null) {
      dlOk += 1;
      if (dlOk % 200 === 0) console.log(`downloaded ${dlOk}...`);
      return { id: o.id, path: `/temp-card-art/${dest.split(/[\\/]/).pop()}` };
    }
    return null;
  });
  for (const r of dlResults) if (r) downloaded.set(r.id, r.path);
  const usable = objects.filter((o) => downloaded.has(o.id));
  console.log(`downloaded: ${usable.length}`);

  // Phase 4: assign images to cards by token overlap, unique where possible.
  const cardTokens = targets.map((c) =>
    tokens([c.name, c.type, c.element, ...(c.classes ?? []), ...(c.tags ?? [])].join(' ')),
  );
  const used = new Set();
  const assignment = {};
  let matched = 0;
  let fallback = 0;

  const score = (ct, ot) => {
    let s = 0;
    for (const t of ct) if (ot.has(t)) s += 1;
    return s;
  };

  for (let i = 0; i < targets.length; i += 1) {
    let best = null;
    let bestScore = 0;
    for (const o of usable) {
      if (used.has(o.id)) continue;
      const s = score(cardTokens[i], o.tokenSet);
      if (s > bestScore) {
        bestScore = s;
        best = o;
      }
    }
    if (best !== null && bestScore > 0) {
      used.add(best.id);
      assignment[targets[i].id] = downloaded.get(best.id);
      matched += 1;
    }
  }
  const remaining = usable.filter((o) => !used.has(o.id));
  let ri = 0;
  for (let i = 0; i < targets.length; i += 1) {
    if (assignment[targets[i].id] !== undefined) continue;
    const o = remaining[ri % remaining.length];
    ri += 1;
    if (o === undefined) break;
    used.add(o.id);
    assignment[targets[i].id] = downloaded.get(o.id);
    fallback += 1;
  }
  const anyPaths = [...downloaded.values()];
  for (let i = 0; i < targets.length; i += 1) {
    if (assignment[targets[i].id] === undefined && anyPaths.length > 0) {
      assignment[targets[i].id] = anyPaths[i % anyPaths.length];
      fallback += 1;
    }
  }

  writeFileSync(MAP_PATH, JSON.stringify(assignment, null, 2));
  console.log(`assigned: ${matched} keyword-matched, ${fallback} fallback`);
  console.log(`map written to ${MAP_PATH} (${Object.keys(assignment).length} entries)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
