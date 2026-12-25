import { loadDiscussion } from './comment-api.js';
import { setupEditor } from './comment-editor.js';

function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
}

function avatar(comment, ownerAvatar) {
    const badge = element('span', comment.login.slice(0, 1).toUpperCase(), 'comment-avatar');
    badge.setAttribute('aria-hidden', 'true');
    if (ownerAvatar || comment.authorId) {
        const image = document.createElement('img');
        image.alt = '';
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('load', () => image.classList.add('is-loaded'));
        image.addEventListener('error', () => image.remove());
        image.src = ownerAvatar || 'https://avatars.githubusercontent.com/u/' + comment.authorId + '?s=80';
        badge.append(image);
    }
    return badge;
}

// GitHub supplies the text, never markup or the destination of a link.
function commentRow(comment, issueURL, owner, ownerAvatar) {
    const { login, id, createdAt, body } = comment;
    const isOwner = login.toLowerCase() === owner.toLowerCase();
    const row = document.createElement('li');
    const meta = element('div', '', 'comment-meta');
    meta.append(element('strong', login));
    if (isOwner) meta.append(element('span', '博主', 'comment-author'));

    const link = document.createElement('a');
    link.href = id === null ? issueURL : issueURL + '#issuecomment-' + id;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const date = new Date(createdAt).toLocaleDateString('zh-CN', { dateStyle: 'long' });
    link.setAttribute('aria-label', date + '，查看 ' + login + ' 的原文');
    const time = element('time', date);
    time.dateTime = createdAt;
    link.append(time);
    meta.append(link);
    const content = element('p', body.trim() ? body : '请点击日期在 GitHub 查看原文。');
    content.dir = 'auto';
    row.append(avatar(comment, isOwner && ownerAvatar), meta, content);
    return row;
}

function setupComments(root) {
    const { repository, term, issue } = root.dataset;
    const owner = repository.split('/')[0];
    const list = root.querySelector('ol');
    const count = root.querySelector('[data-count]');
    const status = root.querySelector('[data-list-status]');
    const fallback = root.querySelector('.comment-fallback');
    const refresh = root.querySelector('[data-refresh]');
    const more = root.querySelector('[data-more]');
    const write = root.querySelector('[data-write]');
    let number = issue ? Number(issue) : null;
    let page = 0;
    let loading = false;
    let pendingWrite = false;
    const showEditor = setupEditor(root, () => load(1));

    async function load(nextPage) {
        if (loading || !root.querySelector('#comment-editor').hidden) return;
        loading = true;
        more.disabled = refresh.disabled = true;
        fallback.hidden = true;
        status.textContent = '正在加载留言…';
        status.classList.remove('is-error');
        list.setAttribute('aria-busy', 'true');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
            const result = await loadDiscussion({
                repository, term, issueNumber: number, page: nextPage, signal: controller.signal
            });
            const url = 'https://github.com/' + repository + '/issues/' + result.number;
            const rows = result.comments.map(comment => commentRow(comment, url, owner, root.dataset.avatar));
            if (nextPage === 1) list.replaceChildren(...rows);
            else list.append(...rows);
            page = nextPage;
            number = result.number;
            const size = list.childElementCount;
            list.hidden = !size;
            count.textContent = size ? size + (result.hasMore ? '+' : '') : '';
            more.hidden = !result.hasMore;
            more.textContent = '加载更多留言';
            write.hidden = result.locked;
            status.textContent = size ? '' : '还没有留言，来聊聊你的想法吧。';
            if (result.locked) status.textContent = '讨论已锁定。';
            if (number) {
                const link = fallback.querySelector('a');
                link.href = url;
                link.textContent = '在 GitHub 查看讨论 ↗';
            }
        } catch (error) {
            status.classList.add('is-error');
            if (error.code === 'rate') status.textContent = '请求过于频繁，请稍后刷新留言。';
            else if (error.code === 'ambiguous') {
                write.hidden = true;
                status.textContent = '这篇文章有多个讨论，请在 GitHub 查看。';
            } else if (controller.signal.aborted) status.textContent = '留言加载超时，请刷新重试。';
            else status.textContent = '暂时无法加载留言，请刷新重试。';
            fallback.hidden = false;
            if (nextPage > 1) more.textContent = '重试加载更多';
        } finally {
            clearTimeout(timer);
            list.setAttribute('aria-busy', 'false');
            more.disabled = refresh.disabled = false;
            loading = false;
            if (pendingWrite && !write.hidden) showEditor(number);
            pendingWrite = false;
        }
    }

    root.querySelector('.comment-tools').hidden = false;
    fallback.hidden = true;
    refresh.addEventListener('click', () => load(1));
    more.addEventListener('click', () => load(page + 1));
    write.addEventListener('click', () => {
        if (!loading) showEditor(number);
        else {
            pendingWrite = true;
            status.textContent = '正在打开留言编辑器…';
        }
    });
    if (new URLSearchParams(window.location.search).has('utterances')) {
        showEditor(number);
    } else if (window.location.hash === '#comments' || !('IntersectionObserver' in window)) {
        load(1);
    } else {
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            if (!page) load(1);
        }, { rootMargin: '320px 0px' });
        observer.observe(root);
    }
}

const comments = document.querySelector('section.article-comments');
if (comments) setupComments(comments);
