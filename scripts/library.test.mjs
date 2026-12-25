import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../assets/js/library.js', import.meta.url), 'utf8');
const { selectBooks, joinCatalog, matchingNotes, groupCopies } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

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

const stats = { kind: 'note', title: '微信读书阅读统计', chapter: '', quote: '', content: '进度 22%', tags: [] };
const marked = { ...books[3], medium: 'ebook', category: '软件工程/架构设计', group: '技术', notes: [
    stats, { ...stats, kind: 'highlight', title: '微信读书划线', chapter: '第一章', quote: '一个 Ｃ-ＰＵ。', content: '' },
    { ...stats, kind: 'thought', title: '微信读书想法', chapter: '第二章', content: '另一种解法', tags: ['CPU', 'C++'] }
] };

test('group, original category, medium, content and historical status are independent', () => {
    const legacy = { ...books[3], medium: 'paper', group: '技术', filter: 'legacy-unread', articleUrl: '/post/', notes: [stats] };
    const catalog = [legacy, marked, books[0]];
    assert.deepEqual(selectBooks(catalog, { category: 'group:技术' }), [legacy, marked]);
    assert.deepEqual(selectBooks(catalog, { category: 'category:技术' }), [legacy]);
    assert.deepEqual(selectBooks(catalog, { medium: 'ebook', content: 'notes', status: 'unread' }), [marked]);
    assert.deepEqual(selectBooks(catalog, { content: 'notes' }), [marked]);
    assert.deepEqual(selectBooks(catalog, { content: 'article', status: 'legacy-unread' }), [legacy]);
    assert.deepEqual(selectBooks(catalog, { medium: 'paper', query: 'CPU' }), []);
});

test('snippets preserve punctuation, skip stats, and link to the original numbered note before grouping', () => {
    assert.deepEqual(matchingNotes(marked, 'CPU').map(n => [n.number, n.chapter, n.match]),
        [[1, '第一章', 'Ｃ-ＰＵ'], [2, '第二章', 'CPU']]);
    assert.equal(matchingNotes(marked, '技术 C++')[0].number, 2);
    assert.equal(matchingNotes(marked, '第二章 解法')[0].match, '解法');
    assert.deepEqual(matchingNotes(marked, '进度'), []);
    assert.deepEqual(matchingNotes(marked, '  '), []);
    assert.deepEqual(matchingNotes(books[0], '解法'), []);
});

test('ordering is stable, keeps different editions and sorts missing scores below zero', () => {
    assert.deepEqual(select({ sort: 'rating' }), ['b', 'd', 'c', 'a']);
    assert.deepEqual(select({ sort: 'title' }), ['c', 'd', 'b', 'a']);
    assert.deepEqual(select({ sort: 'recent' }), ['a', 'b', 'c', 'd']);
});

const paper = { ...books[0], slug: 'paper', workSlug: 'paper', medium: 'paper', description: '含电子书下载说明' };
const ebook = { ...marked, title: paper.title, slug: 'ebook', workSlug: 'paper', status: 'reading', doubanRating: 9.0 };
const audio = { ...books[1], title: paper.title, slug: 'audio', medium: 'audio' };
const copies = [ebook, audio, paper];

test('only confirmed copies share a card, respecting the public primary and the current sort', () => {
    assert.deepEqual(groupCopies(copies), [[paper, ebook], [audio]]);
    assert.deepEqual(groupCopies(selectBooks(copies, { sort: 'rating' }), 'rating'), [[ebook, paper], [audio]]);
    assert.deepEqual(groupCopies([ebook]), [[ebook]]);
    assert.deepEqual(groupCopies(books), books.map(book => [book]));
    assert.deepEqual(groupCopies([]), []);
});

test('medium terms, status, category and notes must match the same copy before grouping', () => {
    for (const query of ['实体书', '纸书', '纸质书']) {
        assert.deepEqual(selectBooks(copies, { query: query + ' Tom' }), [paper]);
    }
    assert.deepEqual(selectBooks(copies, { query: '电子书' }), [ebook]);
    assert.deepEqual(selectBooks(copies, { query: '有声书' }), [audio]);
    assert.deepEqual(selectBooks(copies, { query: '电子书', medium: 'paper' }), []);
    assert.deepEqual(selectBooks(copies, { query: '实体书', content: 'notes' }), []);
    assert.deepEqual(selectBooks(copies, { query: '电子书', status: 'finished' }), []);
    assert.deepEqual(groupCopies(selectBooks(copies, { query: 'CPU', category: 'group:技术', medium: 'ebook' })), [[ebook]]);
});

function cardFor(...books) {
    const copies = books.map(({slug}) => ({
        dataset: { slug, article: slug === 'b' ? '初探并发' : undefined }
    }));
    return { dataset: { slug: books[0].slug }, querySelectorAll: () => copies };
}

test('each linked copy retains its own detail and note target in the public card', () => {
    const catalog = { version: 'public-v1', books: copies };
    const cards = [cardFor(paper, ebook), cardFor(audio)];
    const joined = joinCatalog(catalog, 'public-v1', cards);
    assert.deepEqual(joined.map(b => b.slug), ['ebook', 'audio', 'paper']);
    assert.equal(joined[0].card, joined[2].card);
    assert.equal(selectBooks(joined, { query: 'CPU' })[0].copy.dataset.slug, 'ebook');
    assert.throws(() => joinCatalog(catalog, 'public-v1', [cardFor(paper), cards[1]]), /order/);
    assert.throws(() => joinCatalog(catalog, 'public-v1', [cardFor(ebook, paper), cards[1]]), /order/);
});

const record = {
    ...paper, publisher: '', publishedDate: '', coverUrl: '', doubanUrl: '', ratingUpdatedAt: '',
    review: '', articleUrl: '', location: '书房', notes: []
};
const { isbn, ...digital } = {
    ...record, slug: 'ebook', medium: 'ebook', location: '书库', notes: ebook.notes, status: 'reading'
};

test('one catalog ISBN supplies independent searchable copies without changing the versioned release', () => {
    const { workSlug, ...other } = { ...record, slug: 'other', isbn: '9781111111113' };
    const release = { version: 'v2', books: [{ ...record, copies: [digital] }, other] };
    const before = structuredClone(release);
    const cards = [cardFor(record, digital), cardFor(other)];
    const rows = joinCatalog(release, 'v2', cards);
    assert.deepEqual(release, before);
    assert.equal(rows.length, 3);
    assert.equal(groupCopies(rows).length, 2);
    assert.deepEqual(rows.map(b => b.isbn), [isbn, isbn, other.isbn]);
    assert.deepEqual(rows.map(b => b.location), ['书房', '书库', '书房']);
    assert.ok(rows.every(b => !('copies' in b)));
    assert.equal(selectBooks(rows, { query: isbn + ' 电子书 CPU' })[0].slug, 'ebook');
    assert.deepEqual(selectBooks(rows, { query: isbn + ' 纸书 CPU' }), []);
    assert.equal(selectBooks(rows, { content: 'notes' }).length, 1);
});

test('additional copies cannot supply another ISBN, private fields, nested copies or conflicting work links', () => {
    const join = book => joinCatalog({ version: 'v2', books: [book] }, 'v2', [cardFor(record, digital)]);
    for (const change of [{ isbn }, { copies: [] }, { workSlug: 'other' }, { private: 1 },
        { title: { private: 1 } }, { notes: [{ ...stats, content: { private: 1 } }] },
        { notes: [{ ...stats, other: 'secret' }] }, { notes: [{ ...stats, tags: [{}] }] }]) {
        assert.throws(() => join({ ...record, copies: [{ ...digital, ...change }] }), /Invalid catalog/);
    }
    for (const change of [{ copies: [] }, { copies: null }, { isbn: ' ' }, { workSlug: '' }]) {
        assert.throws(() => join({ ...record, copies: [digital], ...change }), /Invalid catalog/);
    }
});

test('only a matching catalog may rearrange the static cards and attached articles are searchable', () => {
    const catalog = { version: 'public-v1', books };
    const cards = books.map(book => cardFor(book));
    const joined = joinCatalog(catalog, 'public-v1', cards);
    assert.equal(selectBooks(joined, { query: '初探' })[0].card, cards[1]);
    assert.throws(() => joinCatalog(catalog, 'public-v2', cards), /version/);
    assert.throws(() => joinCatalog(catalog, 'public-v1', cards.slice(1)), /version/);
    assert.throws(() => joinCatalog(catalog, 'public-v1', [...cards].reverse()), /order/);
});

test('the offline shell excludes library content and comment sign-in callbacks', async () => {
    const handlers = {};
    const self = {
        location: new URL('https://example.org/blog/sw.js'),
        addEventListener: (event, handler) => { handlers[event] = handler; }
    };
    const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
    vm.runInNewContext(worker, { self, URL, fetch: () => { throw new Error('handler cached fetch'); } });
    const request = path => handlers.fetch({ request: { url: new URL(path, self.location.href), method: 'GET' } });
    for (const path of ['library/', 'library/catalog.json', 'library/version.json',
        'library/b/test-book/', 'library/covers/a.png', 'img/library/a.svg', 'article/?utterances=mock']) {
        assert.doesNotThrow(() => request(path));
    }
    assert.throws(() => request('archive/'), /handler cached fetch/);
});
