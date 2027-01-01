/**
 * Downloads card artwork referenced by `image_url` in the card dumps into
 * `public/card-art/` and writes `src/data/card_art.json` mapping each remote
 * URL to its local path. Re-run any time the dumps change.
 *
 * Fandom's Special:FilePath URLs 403 for direct fetches, so filenames are
 * resolved through the MediaWiki API (api.php) to static.wikia.nocookie.net
 * URLs, which are then downloaded with curl (Node fetch is TLS-fingerprinted
 * by the CDN and also 403s).
 *
 * Usage: node scripts/fetch-card-art.mjs [--force]
 */
import { mkdir, readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ART_DIR = path.join(ROOT, 'public', 'card-art');
const MAP_PATH = path.join(ROOT, 'src', 'data', 'card_art.json');
const FORCE = process.argv.includes('--force');
const API = 'https://clashofthedragons.fandom.com/api.php';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const REFERER = 'https://clashofthedragons.fandom.com/';
const BATCH = 20;

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function urlSlug(url) {
  try {
    const parsed = new URL(url);
    const last = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
    return slugify(last) || 'card';
  } catch {
    return 'card';
  }
}

function urlHash(url) {
  let hash = 5381;
  for (let i = 0; i < url.length; i += 1) {
    hash = (hash * 33 + url.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36).slice(0, 6);
}

/** Extract the File: title from a Special:FilePath URL. */
function fileTitleFromUrl(url) {
  try {
    let last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    // Template junk occasionally leaks into image_url ("|text=...", "{{...}}").
    // The real filename is the prefix before the first junk character.
    const junkAt = last.search(/[|{}\n]/);
    if (junkAt >= 0) last = last.slice(0, junkAt);
    last = last.trim();
    if (last.length === 0) return null;
    return `File:${last}`;
  } catch {
    return null;
  }
}

async function collectUrls() {
  const urls = new Set();
  for (const file of ['clash_cards_new.json', 'clash_cards_clean.json']) {
    const raw = JSON.parse(
      await readFile(path.join(ROOT, 'src', 'data', file), 'utf8'),
    );
    const cards = Array.isArray(raw) ? raw : (raw.cards ?? []);
    for (const card of cards) {
      const url = card.image_url ?? card.imageUrl ?? card.image;
      if (typeof url === 'string' && /^https?:\/\//.test(url)) urls.add(url);
    }
  }
  return [...urls];
}

/** Resolve Special:FilePath URLs to direct image URLs via the wiki API. */
async function resolveImageUrls(urls) {
  const resolved = new Map(); // original url -> direct url | null
  const titles = urls.map(fileTitleFromUrl);
  for (let start = 0; start < urls.length; start += BATCH) {
    const batchUrls = urls.slice(start, start + BATCH);
    const batchTitles = titles.slice(start, start + BATCH);
    const query = batchTitles.map(encodeURIComponent).join('|');
    const apiUrl =
      `${API}?action=query&format=json&formatversion=2` +
      `&prop=imageinfo&iiprop=url&redirects=1&titles=${query}`;
    let json = null;
    for (let attempt = 0; attempt < 3 && json === null; attempt += 1) {
      try {
        const response = await fetch(apiUrl, {
          headers: { 'user-agent': UA },
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error(`API HTTP ${response.status}`);
        const parsed = await response.json();
        if (parsed?.error !== undefined || parsed?.query === undefined) {
          throw new Error(`API error: ${JSON.stringify(parsed?.error ?? 'no query')}`);
        }
        json = parsed;
      } catch (error) {
        console.error(`API batch ${start} attempt ${attempt + 1} failed:`, String(error).slice(0, 200));
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    if (json === null) {
      for (const url of batchUrls) resolved.set(url, null);
      continue;
    }
    // Map normalized titles back to pages.
    const byTitle = new Map();
    for (const page of json.query?.pages ?? []) {
      const info = page.imageinfo?.[0];
      if (page.title && info?.url) byTitle.set(page.title, info.url);
    }
    // Handle redirects: normalized/redirects entries adjust titles.
    const redirectMap = new Map();
    for (const entry of json.query?.redirects ?? []) {
      redirectMap.set(entry.from, entry.to);
    }
    for (const norm of json.query?.normalized ?? []) {
      redirectMap.set(norm.from, norm.to);
    }
    for (let i = 0; i < batchUrls.length; i += 1) {
      const original = batchUrls[i];
      let title = batchTitles[i];
      if (title === null || title === undefined) {
        resolved.set(original, null);
        continue;
      }
      // Follow title redirects/normalization.
      for (let hops = 0; hops < 4; hops += 1) {
        const next = redirectMap.get(title);
        if (next === undefined) break;
        title = next;
      }
      resolved.set(original, byTitle.get(title) ?? null);
    }
    if (start % (BATCH * 4) === 0) {
      console.log(`resolved ${Math.min(start + BATCH, urls.length)}/${urls.length}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return resolved;
}

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

async function downloadWithCurl(directUrl, targetBase) {
  // Probe content-type via curl headers first.
  const head = await execFileAsync('curl', [
    '-sIL', '-A', UA, '-e', REFERER, '--max-time', '25', directUrl,
  ]).catch(() => null);
  const headOut = head?.stdout ?? '';
  const mimeMatch = /content-type:\s*([^\r\n]+)/i.exec(headOut);
  const mime = (mimeMatch?.[1] ?? '').split(';')[0].trim().toLowerCase();
  const ext = EXT_BY_MIME[mime] ?? '.png';
  const filename = `${targetBase}${ext}`;
  const target = path.join(ART_DIR, filename);
  await execFileAsync('curl', [
    '-sfL', '-A', UA, '-e', REFERER,
    '--max-time', '60', '--retry', '2',
    '-o', target, directUrl,
  ]);
  const { size } = await stat(target);
  if (size < 100) throw new Error(`suspiciously small (${size}B)`);
  return filename;
}

async function main() {
  await mkdir(ART_DIR, { recursive: true });
  const urls = await collectUrls();
  console.log(`found ${urls.length} unique image URLs`);

  const resolved = await resolveImageUrls(urls);
  const missing = [...resolved.entries()].filter(([, v]) => v === null);
  console.log(`resolved ${resolved.size - missing.length}, unresolved ${missing.length}`);

  // Index existing downloads by their hash-suffixed base name so cached
  // files with any extension are reused.
  const existingFiles = new Set(await readdir(ART_DIR));
  const cachedName = (base) =>
    [...existingFiles].find((f) => f.startsWith(`${base}.`)) ?? null;

  const artMap = {};
  const failures = [];
  let done = 0;

  const CONCURRENCY = 6;
  let index = 0;
  const entries = [...resolved.entries()].filter(([, v]) => v !== null);

  async function worker() {
    while (index < entries.length) {
      const [original, direct] = entries[index++];
      const base = `${urlSlug(original)}-${urlHash(original)}`;
      try {
        const cached = cachedName(base);
        if (!FORCE && cached !== null) {
          artMap[original] = `/card-art/${cached}`;
        } else {
          const file = await downloadWithCurl(direct, base);
          existingFiles.add(file);
          artMap[original] = `/card-art/${file}`;
        }
      } catch (error) {
        failures.push({ url: original, direct, error: String(error) });
      }
      done += 1;
      if (done % 25 === 0 || done === entries.length) {
        console.log(`downloaded ${done}/${entries.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const sorted = Object.fromEntries(
    Object.entries(artMap).sort(([a], [b]) => a.localeCompare(b)),
  );
  await writeFile(MAP_PATH, JSON.stringify(sorted, null, 1) + '\n');
  console.log(`art map: ${Object.keys(artMap).length} entries -> src/data/card_art.json`);
  if (missing.length > 0) {
    console.log(`unresolved (file missing on wiki): ${missing.length}`);
    for (const [url] of missing.slice(0, 10)) console.log('  ', url);
  }
  if (failures.length > 0) {
    console.log(`download failures: ${failures.length}`);
    for (const f of failures.slice(0, 10)) console.log('  ', f.url, f.error);
    await writeFile(
      path.join(ROOT, 'scripts', 'card-art-failures.json'),
      JSON.stringify(failures, null, 1) + '\n',
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
