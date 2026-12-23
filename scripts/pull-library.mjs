import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://fxleyu-library-snapshot.fxleyu.workers.dev';
const workflow = 'fxleyu/fxleyu.github.io/.github/workflows/pages.yml@refs/heads/master';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const validVersion = version => typeof version === 'string' && /^[a-f0-9]{64}$/.test(version);
const releaseCover = /^\/library\/covers\/([a-f0-9]{64})\.(jpg|png|webp)$/;
const coverTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const maxCoverBytes = 2_000_000;

// Never follow a redirect while carrying either a runner credential or the short-lived JWT.
async function getBytes(url, token, maxBytes, accept) {
  const headers = { Accept: accept, 'User-Agent': 'fxleyu-library-release/1.0' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (response.status !== 200 || Number(response.headers.get('content-length')) > maxBytes ||
      (accept !== 'application/json' && type !== accept)) {
    await response.body?.cancel();
    throw new Error('Release request failed');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Response too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function getJSON(url, token, maxBytes) {
  return JSON.parse((await getBytes(url, token, maxBytes, 'application/json')).toString('utf8'));
}

async function identity(env) {
  const url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.actions.githubusercontent.com') ||
      url.username || url.password || url.port || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
    throw new Error('Missing trusted OIDC endpoint');
  }
  url.searchParams.set('audience', 'fxleyu-library');
  const { value } = await getJSON(url, env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, 32768);
  if (typeof value !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) throw new Error('Invalid identity');
  return value;
}

const fields = [
  'slug', 'title', 'author', 'publisher', 'publishedDate', 'isbn', 'category', 'status',
  'description', 'coverUrl', 'doubanUrl', 'doubanRating', 'ratingUpdatedAt', 'review', 'articleUrl'
];

function publicNote(note) {
  return note && Object.keys(note).length === 6 &&
    ['title', 'chapter', 'content', 'quote'].every(key => typeof note[key] === 'string') &&
    ['note', 'highlight', 'thought'].includes(note.kind) &&
    Array.isArray(note.tags) && note.tags.every(tag => typeof tag === 'string');
}

function publicBook(book) {
  if (!book) return false;
  const extended = Object.hasOwn(book, 'medium');
  if (extended && (!['paper', 'ebook', 'audio'].includes(book.medium) || typeof book.location !== 'string' ||
      !Array.isArray(book.notes) || !book.notes.every(publicNote))) return false;
  return Object.keys(book).length === fields.length + (extended ? 3 + Number(Object.hasOwn(book,'workSlug')) : 0) &&
    fields.every(k => Object.hasOwn(book, k) && (k === 'doubanRating'
      ? book[k] === null || (Number.isFinite(book[k]) && book[k] >= 0 && book[k] <= 10)
      : typeof book[k] === 'string')) &&
    /^[a-zA-Z0-9][\w-]*$/.test(book.slug) && book.title.trim() &&
    (!book.coverUrl || /^\/img\/library\/[\w-]+\.(?:svg|png|webp|jpe?g)$/i.test(book.coverUrl) ||
      releaseCover.test(book.coverUrl) || (!extended && /^\/library\/covers\/[\w-]+\.(?:png|webp|jpe?g)$/i.test(book.coverUrl))) &&
    (!book.articleUrl || /^(?:https:\/\/fxleyu\.github\.io)?\/(?!\/)[^\s\\?#]*$/.test(book.articleUrl)) &&
    (!book.doubanUrl || /^https:\/\/book\.douban\.com\/subject\/[1-9]\d*\/?$/.test(book.doubanUrl));
}

function checkCatalog(data, version) {
  const invalid = () => { throw new Error('Invalid or outdated library release'); };
  if (data?.version !== version || Object.keys(data).length !== 2 || !Array.isArray(data.books) ||
      sha256(JSON.stringify(data.books)) !== version) invalid();
  const groups=new Map(), anchors=new Set(), slugs=new Set(), isbns=new Set();
  for (const entry of data.books) {
    if (!entry || typeof entry!=='object') invalid();
    const {copies,...primary}=entry;
    if (!publicBook(primary) || (primary.isbn && (!/^97[89]\d{10}$/.test(primary.isbn) || isbns.has(primary.isbn)))) invalid();
    if (primary.isbn) isbns.add(primary.isbn);
    if (copies!==undefined && (!primary.isbn || !primary.workSlug || !Array.isArray(copies) || !copies.length ||
      copies.some(c=>!c || Object.hasOwn(c,'isbn') || c.workSlug!==primary.workSlug))) invalid();
    for (const book of [primary,...(copies||[]).map(c=>({...c,isbn:primary.isbn}))]) {
      if ((book!==primary && !publicBook(book)) || slugs.has(book.slug)) invalid();
      slugs.add(book.slug);
      if (!Object.hasOwn(book,'workSlug')) continue;
      if (book.slug===book.workSlug) anchors.add(book.slug);
      groups.set(book.workSlug,(groups.get(book.workSlug)||0)+1);
    }
  }
  for (const [slug,size] of groups) if (size<2 || !anchors.has(slug)) invalid();
}

function checkCover(bytes, digest, ext) {
  const matches = ext === 'jpg' ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    : ext === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
  if (!matches || bytes.length > maxCoverBytes || sha256(bytes) !== digest) throw new Error('Invalid cover');
}

async function forEachCover(books, visit) {
  const covers = [...new Set(books.flatMap(book => [book.coverUrl,...(book.copies||[]).map(c=>c.coverUrl)])
    .filter(url => releaseCover.test(url)))];
  for (let i = 0; i < covers.length; i += 4) {
    await Promise.all(covers.slice(i, i + 4).map(url => {
      const [, digest, ext] = releaseCover.exec(url);
      return visit(digest + '.' + ext, digest, ext);
    }));
  }
}

// Fail before publishing if artifact extraction or the site build lost any cover.
export async function checkSite(root) {
  const site = join(root, '_site/library');
  const data = JSON.parse(await readFile(join(site, 'catalog.json'), 'utf8'));
  const { version } = JSON.parse(await readFile(join(root, '_data/library.json'), 'utf8'));
  checkCatalog(data, version);
  const manifest = JSON.parse(await readFile(join(site, 'version.json'), 'utf8'));
  if (manifest.version !== version) throw new Error('Invalid site version');
  await forEachCover(data.books, async (name, digest, ext) => {
    checkCover(await readFile(join(site, 'covers', name)), digest, ext);
  });
}

// This job has OIDC access. It runs no npm packages, Jekyll plugins or pull-request code.
export async function pullLibrary(env, output) {
  if (env.GITHUB_REPOSITORY_ID !== '82434276' || env.GITHUB_REF !== 'refs/heads/master' ||
      env.GITHUB_WORKFLOW_REF !== workflow || !['push', 'schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error('Untrusted workflow');
  }
  const token = await identity(env);
  const { version } = await getJSON(origin + '/release/manifest', token, 2048);
  if (!validVersion(version)) throw new Error('Invalid manifest');
  if (env.GITHUB_EVENT_NAME === 'schedule') {
    const live = await getJSON('https://fxleyu.github.io/library/version.json?check=' + Date.now(), null, 2048);
    if (live?.version === version) return null;
  }
  const data = await getJSON(origin + '/release/catalog', token, 2000000);
  checkCatalog(data, version);
  if (output) {
    await mkdir(output);
    await mkdir(join(output, 'library/covers'), { recursive: true });
    await mkdir(join(output, '_data'));
  }
  await forEachCover(data.books, async (name, digest, ext) => {
    const bytes = await getBytes(origin + '/release/covers/' + name, token, maxCoverBytes, coverTypes[ext]);
    checkCover(bytes, digest, ext);
    if (output) await writeFile(join(output, 'library/covers', name), bytes);
  });
  if (output) await writeFile(join(output, '_data/library.json'), JSON.stringify(data) + '\n');
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === '--check-site') {
      await checkSite(process.cwd());
    } else {
      const data = await pullLibrary(process.env, join(process.env.RUNNER_TEMP, 'library-release'));
      await appendFile(process.env.GITHUB_OUTPUT, 'build=' + Boolean(data) + '\n');
      console.log(data ? 'Verified the public library release.' : 'Published library is up to date.');
    }
  } catch {
    // Network exceptions can contain the runner's OIDC endpoint. Never print them.
    console.error('Library release verification failed. Leaving the live site unchanged.');
    process.exitCode = 1;
  }
}
