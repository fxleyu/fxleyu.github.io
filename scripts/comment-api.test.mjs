import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../assets/js/comment-api.js', import.meta.url), 'utf8');
const { loadDiscussion } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const params = { repository: 'reader/site.github.io', term: '2020/05/16/post/' };
const base = 'https://api.github.com/repos/' + params.repository;
const createdAt = '2020-05-17T12:00:00Z';
const issue = {
    number: 8, title: params.term, locked: false, comments: 0, repository_url: base,
    user: { login: 'reader' }, created_at: createdAt, body: '首条留言'
};
const reply = { id: 75, user: { id: 99, login: 'author' }, created_at: createdAt, body_text: '<img src=x>', body: 'raw' };
const search = (...items) => ({ total_count: items.length, incomplete_results: false, items });

function mockGitHub(t, ...responses) {
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        requests.push({ url: new URL(url), options });
        assert.ok(responses.length, 'Unexpected GitHub request');
        const response = responses.shift();
        return response instanceof Response ? response : Response.json(response);
    });
    return requests;
}

test('search keeps the exact path and ignores similar titles; a human issue body starts the discussion', async t => {
    const similar = { ...issue, number: 7, title: params.term + 'more/' };
    const requests = mockGitHub(t, search(similar, issue), search(similar), search());
    assert.deepEqual(await loadDiscussion(params), {
        number: 8, locked: false, comments: [{ id: null, login: 'reader', body: '首条留言', createdAt }], hasMore: false
    });
    assert.equal(requests[0].url.searchParams.get('q'), 'repo:reader/site.github.io is:issue in:title "2020/05/16/post/"');
    const empty = { number: null, locked: false, comments: [], hasMore: false };
    assert.deepEqual(await loadDiscussion(params), empty);
    assert.deepEqual(await loadDiscussion(params), empty);
});

test('an image-only opening message retains its author and permalink, even without plain text', async t => {
    mockGitHub(t, search({ ...issue, body_text: '', body: '![](example.png)' }));
    const result = await loadDiscussion(params);
    assert.equal(result.comments.length, 1);
    assert.equal(result.comments[0].id, null);
    assert.equal(result.comments[0].login, 'reader');
});

test('a pinned issue survives a rename and skips the Utterances article link, retaining real replies', async t => {
    const signal = new AbortController().signal;
    const requests = mockGitHub(t, {
        ...issue, title: 'former-path/', user: { login: 'utterances-bot' }, comments: 1,
        locked: true, comments_url: 'https://untrusted.example/'
    }, [reply]);
    assert.deepEqual(await loadDiscussion({ ...params, issueNumber: 8, signal }), {
        number: 8, locked: true, comments: [{ id: 75, authorId: 99, login: 'author', body: '<img src=x>', createdAt }], hasMore: false
    });
    assert.deepEqual(requests.map(r => r.url.href), [base + '/issues/8', base + '/issues/8/comments?per_page=30&page=1']);
    for (const { options } of requests) {
        assert.equal(options.signal, signal);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'error');
        assert.deepEqual(options.headers, { Accept: 'application/vnd.github.text+json' });
    }
});

test('pagination uses link relations without following arbitrary URLs or repeating the first message', async t => {
    const thread = { ...issue, comments: 31 };
    const first = Response.json(Array.from({ length: 30 }, (_, i) => ({ ...reply, id: i + 1 })), {
        headers: { Link: '<https://untrusted.example/>; rel="next", <https://untrusted.example/>; rel="last"' }
    });
    const requests = mockGitHub(t, search(thread), first, thread, [reply]);
    const start = await loadDiscussion(params);
    assert.equal(start.hasMore, true);
    assert.equal(start.comments.length, 31);
    assert.equal(start.comments[0].id, null);
    const end = await loadDiscussion({ ...params, issueNumber: start.number, page: 2 });
    assert.equal(end.hasMore, false);
    assert.deepEqual(end.comments.map(entry => entry.id), [75]);
    assert.equal(requests.at(-1).url.href, base + '/issues/8/comments?per_page=30&page=2');
});

test('duplicate, truncated, incomplete and malformed results fail instead of inviting another issue', async t => {
    const invalid = [
        search(issue, { ...issue, number: 9 }), { ...search(), total_count: 101 }, { ...search(), incomplete_results: true },
        {}, search({}), search({ ...issue, pull_request: {} }), search({ ...issue, repository_url: base + 'x' }),
        search({ ...issue, locked: 'false' }), search({ ...issue, body: undefined }), search({ ...issue, comments: -1 })
    ];
    mockGitHub(t, ...invalid, { ...issue, pull_request: {} }, { ...issue, number: 1 });
    for (const _ of invalid) await assert.rejects(loadDiscussion(params), /Multiple discussions|Invalid/);
    for (let i = 0; i < 2; i++) await assert.rejects(loadDiscussion({ ...params, issueNumber: 8 }), /Invalid GitHub issue/);
});

test('empty, malformed or failed reply responses are not successful reads', async t => {
    const thread = { ...issue, comments: 1 };
    const invalid = [[], {}, [{ ...reply, id: null }], [{ ...reply, user: {} }], new Response('bad', { status: 500 })];
    mockGitHub(t, ...invalid.flatMap(value => [thread, value]));
    for (const _ of invalid) await assert.rejects(loadDiscussion({ ...params, issueNumber: 8 }), /Invalid|HTTP 500/);
});

test('rate limits are distinguished from permission errors, invalid JSON and bad configuration', async t => {
    const requests = mockGitHub(t,
        new Response('', { status: 429 }),
        new Response('', { status: 403, headers: { 'X-RateLimit-Remaining': '0' } }),
        new Response('secondary rate limit', { status: 403 }),
        new Response('Forbidden', { status: 403 }),
        new Response('<html>')
    );
    for (let i = 0; i < 3; i++) await assert.rejects(loadDiscussion(params), { code: 'rate' });
    await assert.rejects(loadDiscussion(params), error => !error.code && /403/.test(error.message));
    await assert.rejects(loadDiscussion(params), SyntaxError);
    for (const overrides of [{ page: 0 }, { issueNumber: -1 }, { repository: 'a/..' }, { term: '" in:body' }]) {
        await assert.rejects(loadDiscussion({ ...params, ...overrides }), /Invalid/);
    }
    assert.equal(requests.length, 5);
});
