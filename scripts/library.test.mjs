import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../assets/js/library.js', import.meta.url), 'utf8');
const { selectBooks, joinCatalog } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const books = [
    { slug: 'a', title: '书 10', author: 'Tom', category: '设计', status: 'finished', isbn: '978-1-2345-6789-7', doubanRating: null },
    { slug: 'b', title: '书 2', author: 'Tom', category: '设计', status: 'reading', review: '重读感想', doubanRating: 8.1 },
    { slug: 'c', title: '书 1', author: '李', category: '', status: 'paused', description: 'C++', doubanRating: 0 },
    { slug: 'd', title: '书 1', author: '李', category: '技术', status: 'unread', doubanRating: 8.1 }
];
const select = options => selectBooks(books, options).map(book => book.slug);

test('library search combines category, status and literal terms across public fields', () => {
    assert.deepEqual(select({ query: 'ｔｏｍ　9781234567897' }), ['a']);
    assert.deepEqual(select({ query: 'tom', category: '设计', status: 'reading' }), ['b']);
    assert.deepEqual(select({ query: '重读' }), ['b']);
    assert.deepEqual(select({ query: 'Ｃ++', category: '未分类' }), ['c']);
    assert.deepEqual(select({ query: '不存在' }), []);
    assert.deepEqual(select({ status: 'paused', category: '技术' }), []);
});

test('published locations, note text and tags are searchable alongside legacy records', () => {
    const annotated = { ...books[0], location: 'A 架', notes: [{
        title: '摘录', chapter: '第一章', quote: '推理', content: '重读', tags: ['逻辑']
    }] };
    assert.deepEqual(selectBooks([...books, annotated], { query: 'Tom A架 第一章 推理 重读 逻辑' }), [annotated]);
});

test('ordering is stable, keeps different editions and sorts missing scores below zero', () => {
    assert.deepEqual(select({ sort: 'rating' }), ['b', 'd', 'c', 'a']);
    assert.deepEqual(select({ sort: 'title' }), ['c', 'd', 'b', 'a']);
    assert.deepEqual(select({ sort: 'recent' }), ['a', 'b', 'c', 'd']);
});

test('only a matching catalog may rearrange the static cards and attached articles are searchable', () => {
    const catalog = { version: 'public-v1', books };
    const cards = books.map(({slug}) => ({
        dataset: { slug },
        querySelector: () => slug === 'b' ? { textContent: '初探并发' } : null
    }));
    const joined = joinCatalog(catalog, 'public-v1', cards);
    assert.equal(selectBooks(joined, { query: '初探' })[0].card, cards[1]);
    assert.throws(() => joinCatalog(catalog, 'public-v2', cards), /version/);
    assert.throws(() => joinCatalog(catalog, 'public-v1', cards.slice(1)), /version/);
    assert.throws(() => joinCatalog(catalog, 'public-v1', [...cards].reverse()), /order/);
});

test('the offline shell does not retain the public catalog, withdrawn pages or jackets', async () => {
    const handlers = {};
    const self = {
        location: new URL('https://example.org/blog/sw.js'),
        addEventListener: (event, handler) => { handlers[event] = handler; }
    };
    const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
    vm.runInNewContext(worker, { self, URL, fetch: () => { throw new Error('handler cached fetch'); } });
    const request = path => handlers.fetch({ request: { url: new URL(path, self.location.href), method: 'GET' } });
    for (const path of ['library/', 'library/catalog.json', 'library/version.json',
        'library/b/test-book/', 'library/covers/a.png', 'img/library/a.svg']) {
        assert.doesNotThrow(() => request(path));
    }
    assert.throws(() => request('archive/'), /handler cached fetch/);
});
