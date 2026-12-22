import { createHash } from 'node:crypto';
import { appendFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const origin = 'https://fxleyu-library-snapshot.fxleyu.workers.dev';
const workflow = 'fxleyu/fxleyu.github.io/.github/workflows/pages.yml@refs/heads/master';
const catalogPath = new URL('../_data/library.json', import.meta.url);
const validVersion = version => typeof version === 'string' && /^[a-f0-9]{64}$/.test(version);

// Never follow a redirect while carrying either a runner credential or the short-lived JWT.
async function getJSON(url, token, maxBytes) {
  const headers = { Accept: 'application/json', 'User-Agent': 'fxleyu-library-release/1.0' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    throw new Error('Release request failed');
  }
  const text = await response.text();
  if (Buffer.byteLength(text) > maxBytes) throw new Error('Response too large');
  return JSON.parse(text);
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

function publicBook(book) {
  return book && Object.keys(book).length === fields.length &&
    fields.every(k => Object.hasOwn(book, k) && (k === 'doubanRating'
      ? book[k] === null || (Number.isFinite(book[k]) && book[k] >= 0 && book[k] <= 10)
      : typeof book[k] === 'string')) &&
    /^[a-zA-Z0-9][\w-]*$/.test(book.slug) && book.title.trim() &&
    (!book.coverUrl || /^\/(?:img\/library\/[\w-]+\.(?:svg|png|webp|jpe?g)|library\/covers\/[\w-]+\.(?:png|webp|jpe?g))$/i.test(book.coverUrl)) &&
    (!book.articleUrl || /^(?:https:\/\/fxleyu\.github\.io)?\/(?!\/)[^\s\\?#]*$/.test(book.articleUrl)) &&
    (!book.doubanUrl || /^https:\/\/book\.douban\.com\/subject\/[1-9]\d*\/?$/.test(book.doubanUrl));
}

// This job has OIDC access. It runs no npm packages, Jekyll plugins or pull-request code.
export async function pullLibrary(env) {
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
  if (data?.version !== version || Object.keys(data).length !== 2 || !Array.isArray(data.books) ||
      !data.books.every(publicBook) || new Set(data.books.map(b => b.slug)).size !== data.books.length ||
      createHash('sha256').update(JSON.stringify(data.books)).digest('hex') !== version) {
    throw new Error('Invalid or outdated library release');
  }
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const data = await pullLibrary(process.env);
    if (data) await writeFile(catalogPath, JSON.stringify(data) + '\n');
    await appendFile(process.env.GITHUB_OUTPUT, 'build=' + Boolean(data) + '\n');
    console.log(data ? 'Verified the public library release.' : 'Published library is up to date.');
  } catch {
    // Network exceptions can contain the runner's OIDC endpoint. Never print them.
    console.error('Library release verification failed. Leaving the live site unchanged.');
    process.exitCode = 1;
  }
}
