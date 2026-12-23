import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkSite, pullLibrary } from './pull-library.mjs';

const env = {
  GITHUB_REPOSITORY_ID: '82434276',
  GITHUB_REF: 'refs/heads/master',
  GITHUB_WORKFLOW_REF: 'fxleyu/fxleyu.github.io/.github/workflows/pages.yml@refs/heads/master',
  GITHUB_EVENT_NAME: 'push',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://test.actions.githubusercontent.com/token',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner'
};
const book = {
  slug: 'test', title: 'Test', author: '', publisher: '', publishedDate: '', isbn: '',
  category: '', status: 'reading', description: '', coverUrl: '', doubanUrl: '',
  doubanRating: null, ratingUpdatedAt: '', review: '', articleUrl: ''
};
const note = { title: '', chapter: '', kind: 'note', content: 'test', quote: '', tags: ['tag'] };
const expanded = { ...book, medium: 'paper', location: 'A', notes: [note] };
const digest = value => createHash('sha256').update(value).digest('hex');
const jpg = Buffer.from('ffd8ff00ffd9', 'hex');
const coverUrl = '/library/covers/' + digest(jpg) + '.jpg';
const image = (bytes, type = 'image/jpeg') => new Response(bytes, { headers: { 'Content-Type': type } });

function mockRelease(t, books, cover) {
  const version = digest(JSON.stringify(books));
  return t.mock.method(globalThis, 'fetch', async (url, { headers, redirect }) => {
    assert.equal(redirect, 'error');
    const { origin, pathname, search } = new URL(url);
    if (origin === 'https://test.actions.githubusercontent.com') {
      assert.equal(headers.Authorization, 'Bearer runner');
      assert.equal(search, '?audience=fxleyu-library');
      return Response.json({ value: 'test.jwt.value' });
    }
    if (origin === 'https://fxleyu.github.io') {
      assert.equal(headers.Authorization, undefined);
      return Response.json({ version });
    }
    assert.equal(origin, 'https://fxleyu-library-snapshot.fxleyu.workers.dev');
    assert.equal(headers.Authorization, 'Bearer test.jwt.value');
    assert.equal(search, '');
    if (pathname === '/release/manifest') return Response.json({ version });
    if (pathname === '/release/catalog') return Response.json({ version, books });
    return cover(pathname, headers.Accept);
  });
}

async function staging(t) {
  const root = await mkdtemp(join(tmpdir(), 'library-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, 'library-release');
}

test('verified catalog and deduplicated covers keep site paths through the build', async t => {
  const output = await staging(t);
  const png = Buffer.from('89504e470d0a1a0a00', 'hex');
  const webp = Buffer.from('RIFF____WEBPVP8 ');
  const assets = new Map([
    [coverUrl, [jpg, 'image/jpeg']],
    ['/library/covers/' + digest(png) + '.png', [png, 'image/png']],
    ['/library/covers/' + digest(webp) + '.webp', [webp, 'image/webp']]
  ]);
  const books = [...assets.keys(), coverUrl].map((url, i) => ({ ...expanded, slug: 'b' + i, coverUrl: url }));
  const fetch = mockRelease(t, books, (path, accept) => {
    const [bytes, type] = assets.get(path.replace('/release/', '/library/'));
    assert.equal(accept, type);
    return image(bytes, type);
  });
  const data = await pullLibrary(env, output);
  assert.equal(fetch.mock.callCount(), 6);
  assert.deepEqual(JSON.parse(await readFile(join(output, '_data/library.json'))), data);
  for (const [url, [bytes]] of assets) assert.deepEqual(await readFile(join(output, url)), bytes);

  await mkdir(join(output, '_site'));
  await cp(join(output, 'library'), join(output, '_site/library'), { recursive: true });
  await writeFile(join(output, '_site/library/catalog.json'), JSON.stringify(data));
  await writeFile(join(output, '_site/library/version.json'), JSON.stringify({ version: data.version }));
  await checkSite(output);
  await writeFile(join(output, '_site', coverUrl), png);
  await assert.rejects(checkSite(output), /Invalid cover/);
});

test('previous releases and bundled covers need no image request', async t => {
  const books = [book, { ...book, slug: 'local', coverUrl: '/img/library/test.svg' },
    { ...book, slug: 'legacy', coverUrl: '/library/covers/test.jpeg' }];
  const fetch = mockRelease(t, books);
  const output = await staging(t);
  await pullLibrary(env, output);
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(JSON.parse(await readFile(join(output, '_data/library.json'))).books, books);
});

test('pull requests never authenticate and unchanged schedules skip all downloads', async t => {
  const fetch = mockRelease(t, [{ ...expanded, coverUrl }]);
  await assert.rejects(pullLibrary({ ...env, GITHUB_EVENT_NAME: 'pull_request' }), /Untrusted workflow/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await pullLibrary({ ...env, GITHUB_EVENT_NAME: 'schedule' }), null);
  assert.equal(fetch.mock.callCount(), 3);
});

test('only exact public schemas and content-addressed paths reach the cover endpoint', async t => {
  for (const fields of [
    { coverUrl: 'https://example.com/a.jpg' }, { coverUrl: '/library/covers/../a.jpg' },
    { coverUrl: coverUrl + '?other' }, { coverUrl: '/library/covers/a.jpg' },
    { medium: 'other' }, { location: null }, { notes: null }, { id: 'private' },
    { notes: [{ ...note, id: 'private' }] }, { notes: [{ ...note, kind: 'other' }] },
    { notes: [{ ...note, tags: [1] }] }, { notes: [{ ...note, quote: undefined }] }
  ]) {
    const fetch = mockRelease(t, [{ ...expanded, coverUrl, ...fields }]);
    await assert.rejects(pullLibrary(env), /Invalid or outdated/);
    assert.equal(fetch.mock.callCount(), 3);
    fetch.mock.restore();
  }
});

test('linked copies only reference an anchor in their own public group', async t => {
  const a = { ...expanded, workSlug:'test' };
  const b = { ...a, slug:'other', medium:'ebook' };
  const valid = mockRelease(t, [a,b]);
  assert.deepEqual((await pullLibrary(env)).books, [a,b]);
  valid.mock.restore();
  for (const rows of [[a],[expanded,b],[{...a,workSlug:'other'},b],
    [a,{...b,workSlug:null}], [a,{...b,workId:'not-public'}],
    [{...a,workSlug:'hidden'},{...b,workSlug:'hidden'}]]) {
    const fetch = mockRelease(t, rows);
    await assert.rejects(pullLibrary(env), /Invalid or outdated/);
    fetch.mock.restore();
  }
});

test('one ISBN has one parent, children are fully validated before loading their covers', async t => {
  const primary = { ...expanded, isbn:'9780306406157', workSlug:'test' };
  const { isbn, ...copy } = { ...primary, medium:'ebook', slug:'other', coverUrl };
  const entry = { ...primary, copies:[copy] };
  const valid = mockRelease(t,[entry],()=>image(jpg));
  const output = await staging(t);
  assert.deepEqual((await pullLibrary(env,output)).books,[entry]);
  assert.deepEqual(await readFile(join(output,coverUrl)),jpg);
  valid.mock.restore();
  for (const books of [[primary,{...copy,isbn}], [{...entry,isbn:''}], [{...entry,copies:null}],
    [primary,{...copy,isbn:'0-306-40615-2'}],
    ...[{isbn},{workSlug:'other'},{copies:[copy]},{slug:'test'},{private:true},{notes:[{...note,id:1}]}]
      .map(patch=>[{...entry,copies:[{...copy,...patch}]}])]) {
    const fetch=mockRelease(t,books);
    await assert.rejects(pullLibrary(env), /Invalid or outdated/);
    assert.equal(fetch.mock.callCount(),3);
    fetch.mock.restore();
  }
});

test('failed, redirected, mislabelled, corrupt and oversized covers block publication', async t => {
  const oversized = Buffer.alloc(2_000_001);
  jpg.copy(oversized);
  for (const [response, expected = jpg] of [
    [new Response(null, { status: 404 })], [Response.redirect('https://example.com/')],
    [image(jpg, 'image/png')], [image('wrong'), 'wrong'],
    [image(Buffer.concat([jpg, jpg]))], [image(oversized), oversized]
  ]) {
    const output = await staging(t);
    const fetch = mockRelease(t, [{ ...expanded, coverUrl: '/library/covers/' + digest(expected) + '.jpg' }], () => response);
    await assert.rejects(pullLibrary(env, output), /Release request failed|Invalid cover|too large/);
    await assert.rejects(readFile(join(output, '_data/library.json')), { code: 'ENOENT' });
    fetch.mock.restore();
  }
});
