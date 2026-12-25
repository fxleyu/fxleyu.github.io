import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';

// Exercise the same entry point as the generated post, including its API client.
const source = await readFile(new URL('../assets/dist/comments.min.js', import.meta.url), 'utf8');
const repository = 'reader/site.github.io';
const term = '2019/05/12/AQS/';
const search = (...items) => ({ items, incomplete_results: false, total_count: items.length });
const issue = {
    title: term, number: 17, comments: 0, locked: false, user: { login: 'reader' },
    created_at: '2026-01-01T12:00:00Z', body_text: '<strong>first</strong>'
};

function node(tag) {
    return {
        tag, children: [], listeners: {}, classList: { add() {}, remove() {} },
        set innerHTML(_) { throw Error('Comments must not insert HTML'); },
        setAttribute(name, value) { this[name] = value; },
        addEventListener(name, fn) { this.listeners[name] = fn; },
        get childElementCount() { return this.children.length; },
        append(...kids) { this.children.push(...kids); },
        replaceChildren(...kids) { this.children = kids; }
    };
}

function fixture(responses, { pinned, hash = '' } = {}) {
    const root = node('details');
    root.dataset = { repository, term, issue: pinned };
    root.id = 'comments';
    const list = node('ol'), count = node('span'), status = node('p'), action = node('a');
    const refresh = node('button'), more = node('button');
    action.href = 'https://github.com/' + repository + '/issues?q=filter';
    root.querySelector = selector => ({
        ol: list, '[data-count]': count, '[role=status]': status,
        '.comment-actions a': action, '[data-refresh]': refresh, '[data-more]': more
    })[selector];
    const requests = [];
    const window = { ...node(), location: { hash } };
    const fetch = async url => {
        requests.push(url);
        const next = responses.shift();
        return next instanceof Response ? next : Response.json(next);
    };
    vm.runInNewContext(source, {
        window, document: { querySelector: () => root, createElement: node },
        AbortController, setTimeout, clearTimeout, fetch
    });
    function toggle(open) {
        root.open = open;
        root.listeners.toggle();
    }
    return { root, list, count, status, action, refresh, more, requests, toggle };
}

test('no comment traffic until opened, no duplicate loads, and refresh discovers the first post as plain text', async () => {
    const view = fixture([search(), search(issue)]);
    assert.equal(view.requests.length, 0);
    view.toggle(true);
    view.toggle(false);
    view.toggle(true);
    await setImmediate();
    assert.equal(view.count.textContent, '0 条');
    const target = new URL(view.action.href);
    assert.equal(target.pathname, '/' + repository + '/issues/new');
    assert.equal(target.searchParams.get('title'), term);
    view.action.listeners.click();
    await delay(5);
    assert.match(view.action.href, /issues\?q=filter/);
    assert.match(view.status.textContent, /刷新/);
    view.toggle(false);
    view.toggle(true);
    assert.equal(view.requests.length, 1);
    await view.refresh.listeners.click();
    assert.equal(view.count.textContent, '1 条');
    assert.equal(view.list.children[0].children.at(-1).textContent, issue.body_text);
    assert.equal(view.action.href, 'https://github.com/' + repository + '/issues/17');
});

test('direct links open pinned discussions, stay usable after a failed response, and support retry and pagination', async () => {
    const thread = { ...issue, comments: 31, locked: true, user: { login: 'utterances-bot' } };
    const reply = { ...issue, id: 101, body_text: 'one' };
    const page = Response.json([reply], { headers: { Link: '<unused>; rel="next"' } });
    const view = fixture([
        thread, new Response('', { status: 503 }), thread, page,
        thread, new Response('', { status: 429 }), thread, [{ ...reply, id: 102 }]
    ], { pinned: '17', hash: '#comments' });
    await setImmediate();
    assert.equal(view.root.open, true);
    assert.match(view.status.textContent, /无法加载/);
    assert.ok(!view.count.textContent);
    assert.equal(view.action.href, 'https://github.com/' + repository + '/issues/17');
    await view.refresh.listeners.click();
    assert.equal(view.list.childElementCount, 1);
    assert.equal(view.more.hidden, false);
    await view.more.listeners.click();
    assert.match(view.status.textContent, /上限/);
    assert.equal(view.list.childElementCount, 1);
    await view.more.listeners.click();
    assert.equal(view.list.childElementCount, 2);
    assert.equal(view.more.hidden, true);
    assert.match(view.status.textContent, /已锁定/);
    assert.match(view.requests.at(-1), /&page=2$/);
});

test('a failed refresh of an empty result removes the new issue link', async () => {
    const view = fixture([search(), { ...search(), incomplete_results: true }]);
    view.toggle(true);
    await setImmediate();
    await view.refresh.listeners.click();
    assert.match(view.status.textContent, /无法加载/);
    assert.match(view.action.href, /issues\?q=filter/);
});
