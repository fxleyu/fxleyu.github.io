import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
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

function node(tag, hidden = false) {
    return {
        tag, hidden, children: [], listeners: {}, classList: { add() {}, remove() {} },
        set innerHTML(_) { throw Error('Comments must not insert HTML'); },
        setAttribute(name, value) { this[name] = value; },
        addEventListener(name, fn) { this.listeners[name] = fn; },
        get childElementCount() { return this.children.length; },
        append(...kids) { this.children.push(...kids); },
        replaceChildren(...kids) { this.children = kids; },
        contains(child) { return this.children.includes(child); },
        querySelector(tag) { return this.children.find(child => child.tag === tag); },
        getBoundingClientRect() { return { top: 100, bottom: 600 }; },
        focus() {}
    };
}

function fixture(responses, { pinned, hash = '', search = '' } = {}) {
    const root = node('section');
    root.dataset = { repository, term, issue: pinned, avatar: '/owner.png' };
    const list = node('ol', true), count = node('span'), status = node('p'), fallback = node('p');
    const refresh = node('button'), more = node('button', true), write = node('button');
    const editor = node('div', true), panel = node('div'), embed = node('div'), editorStatus = node('p');
    const close = node('button', true), reload = node('button', true), tools = node('div', true);
    const action = node('a');
    action.href = 'https://github.com/' + repository + '/issues' + (pinned ? '/' + pinned : '?q=filter');
    fallback.append(action);
    root.querySelector = selector => ({
        ol: list, '[data-count]': count, '[data-list-status]': status, '.comment-fallback': fallback,
        '[data-refresh]': refresh, '[data-more]': more, '[data-write]': write, '.comment-tools': tools,
        '#comment-editor': editor, '.comment-panel': panel, '.comment-embed': embed,
        '[data-editor-status]': editorStatus, '[data-close]': close, '[data-reload]': reload
    })[selector];
    let observe;
    class IntersectionObserver {
        constructor(callback) { observe = callback; }
        observe(target) { assert.equal(target, root); }
        disconnect() { observe = null; }
    }
    const requests = [];
    const window = { ...node(), location: { hash, search }, innerHeight: 800, IntersectionObserver };
    const fetch = async url => {
        requests.push(url);
        const next = responses.shift();
        return next instanceof Response ? next : Response.json(next);
    };
    vm.runInNewContext(source, {
        window, document: { querySelector: selector => selector === 'section.article-comments' ? root : null, createElement: node },
        AbortController, IntersectionObserver, URLSearchParams, requestAnimationFrame: fn => fn(),
        setTimeout: fn => fn, clearTimeout() {}, fetch
    });
    const near = isIntersecting => observe?.([{ isIntersecting }]);
    return { list, count, status, fallback, action, refresh, more, requests, near, write, tools,
        editor, editorStatus, embed, panel, close, reload, message: window.listeners.message };
}

test('only approaching the list triggers a read; refresh discovers the first post as plain text', async () => {
    const view = fixture([search(), search(issue)]);
    view.near(false);
    assert.equal(view.requests.length, 0);
    view.near(true);
    await setImmediate();
    assert.match(view.status.textContent, /还没有留言/);
    view.near(true);
    assert.equal(view.requests.length, 1);
    await view.refresh.listeners.click();
    assert.equal(view.count.textContent, '1');
    const [avatar, meta, body] = view.list.children[0].children;
    assert.equal(avatar.children[0].src, '/owner.png');
    assert.equal(meta.children.at(-1).href, 'https://github.com/' + repository + '/issues/17');
    assert.equal(body.textContent, issue.body_text);
    assert.equal(view.embed.childElementCount, 0);
});

test('direct links support retry and pagination; a locked discussion cancels a pending write', async () => {
    const thread = { ...issue, comments: 31, locked: true, user: { login: 'utterances-bot' } };
    const reply = { ...issue, id: 101, body_text: 'one' };
    const page = Response.json([reply], { headers: { Link: '<unused>; rel="next"' } });
    const view = fixture([
        thread, new Response('', { status: 503 }), thread, page,
        thread, new Response('', { status: 429 }), thread, [{ ...reply, id: 102 }]
    ], { pinned: '17', hash: '#comments' });
    await setImmediate();
    assert.match(view.status.textContent, /无法加载/);
    assert.equal(view.fallback.hidden, false);
    assert.ok(!view.count.textContent);
    assert.equal(view.action.href, 'https://github.com/' + repository + '/issues/17');
    const loading = view.refresh.listeners.click();
    view.write.listeners.click();
    await loading;
    assert.equal(view.write.hidden, true);
    assert.equal(view.embed.childElementCount, 0);
    assert.equal(view.list.childElementCount, 1);
    assert.equal(view.more.hidden, false);
    await view.more.listeners.click();
    assert.match(view.status.textContent, /频繁/);
    assert.equal(view.list.childElementCount, 1);
    await view.more.listeners.click();
    assert.equal(view.list.childElementCount, 2);
    assert.equal(view.more.hidden, true);
    assert.match(view.status.textContent, /已锁定/);
    assert.match(view.requests.at(-1), /&page=2$/);
});

test('failed refresh shows the fallback; ambiguous titles prevent writing', async () => {
    const view = fixture([search(), { ...search(), incomplete_results: true }, search(issue, { ...issue, number: 18 })]);
    view.near(true);
    await setImmediate();
    await view.refresh.listeners.click();
    assert.match(view.status.textContent, /无法加载/);
    assert.equal(view.fallback.hidden, false);
    assert.match(view.action.href, /issues\?q=filter/);
    await view.refresh.listeners.click();
    assert.equal(view.write.hidden, true);
    assert.match(view.status.textContent, /多个讨论/);
});

test('write waits for the issue number, trusts only its own frame and preserves it across closing', async () => {
    const view = fixture([search(issue), issue]);
    view.near(true);
    view.write.listeners.click();
    assert.equal(view.embed.childElementCount, 0);
    await setImmediate();
    const [script] = view.embed.children;
    assert.equal(script.src, 'https://utteranc.es/client.js');
    assert.equal(script.repo, repository);
    assert.equal(script['issue-number'], '17');
    assert.equal(script['issue-term'], undefined);
    assert.equal(view.panel.hidden, true);
    assert.equal(view.tools.hidden, true);
    assert.equal(view.close.hidden, false);
    const frame = { tag: 'iframe', contentWindow: {} };
    view.embed.replaceChildren(frame);
    const resize = { origin: 'https://utteranc.es', source: frame.contentWindow, data: { type: 'resize', height: 400 } };
    view.message({ ...resize, origin: 'https://untrusted.example' });
    view.message({ ...resize, source: {} });
    view.message({ ...resize, data: { type: 'resize', height: 0 } });
    assert.match(view.editorStatus.textContent, /正在加载/);
    view.message(resize);
    assert.equal(view.editorStatus.textContent, '');
    view.close.listeners.click();
    await setImmediate();
    assert.equal(view.panel.hidden, false);
    assert.equal(view.tools.hidden, false);
    assert.equal(view.close.hidden, true);
    assert.equal(view.editor.hidden, true);
    assert.equal(view.requests.length, 2);
    view.write.listeners.click();
    assert.equal(view.editor.hidden, false);
    assert.equal(view.embed.children[0], frame);
});

test('sign-in return restores the editor by path and a failed embed can retry', () => {
    const view = fixture([], { search: '?utterances=mock' });
    assert.equal(view.requests.length, 0);
    assert.equal(view.editor.hidden, false);
    const [script] = view.embed.children;
    assert.equal(script['issue-term'], term);
    assert.equal(script['issue-number'], undefined);
    script.onerror();
    assert.equal(view.fallback.hidden, false);
    assert.equal(view.reload.hidden, false);
    view.reload.listeners.click();
    assert.equal(view.embed.childElementCount, 1);
    assert.notEqual(view.embed.children[0], script);
    assert.equal(view.fallback.hidden, true);
});
