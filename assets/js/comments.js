import { loadDiscussion } from './comment-api.js';

function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
}

// GitHub supplies the text, never markup or the destination of a link.
function commentRow(comment, issueURL, owner) {
    const { login, id, createdAt, body } = comment;
    const row = document.createElement('li');
    const initial = element('span', login.slice(0, 1).toUpperCase(), 'comment-initial');
    initial.setAttribute('aria-hidden', 'true');
    const meta = element('div', '', 'comment-meta');
    meta.append(element('strong', login));
    if (login.toLowerCase() === owner.toLowerCase()) meta.append(element('span', '博主', 'comment-author'));

    const link = document.createElement('a');
    link.href = id === null ? issueURL : issueURL + '#issuecomment-' + id;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const time = element('time', new Date(createdAt).toLocaleDateString('zh-CN', { dateStyle: 'long' }));
    time.dateTime = createdAt;
    link.append(time);
    meta.append(link);
    const content = element('p', body.trim() ? body : '请点击日期在 GitHub 查看原文。');
    content.dir = 'auto';
    row.append(initial, meta, content);
    return row;
}

function setupComments(root) {
    const { repository, term, issue } = root.dataset;
    const base = 'https://github.com/' + repository + '/issues/';
    const owner = repository.split('/')[0];
    const list = root.querySelector('ol');
    const count = root.querySelector('[data-count]');
    const status = root.querySelector('[role=status]');
    const action = root.querySelector('.comment-actions a');
    const fallback = { href: action.href, text: action.textContent };
    const refresh = root.querySelector('[data-refresh]');
    const more = root.querySelector('[data-more]');
    let number = issue ? Number(issue) : null;
    let page = 0;
    let state = 'idle';

    async function load(nextPage) {
        if (state === 'loading') return;
        state = 'loading';
        more.disabled = refresh.disabled = true;
        status.textContent = '正在加载留言…';
        status.classList.remove('is-error');
        list.setAttribute('aria-busy', 'true');
        // Do not offer to start a second thread while the lookup is uncertain.
        action.href = number ? base + number : fallback.href;
        action.textContent = number ? '在 GitHub 查看讨论 ↗' : fallback.text;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
            const result = await loadDiscussion({
                repository, term, issueNumber: number, page: nextPage, signal: controller.signal
            });
            const rows = result.comments.map(comment => commentRow(comment, base + result.number, owner));
            if (nextPage === 1) list.replaceChildren(...rows);
            else list.append(...rows);
            page = nextPage;
            number = result.number;
            const size = list.childElementCount;
            list.hidden = !size;
            count.textContent = size + (result.hasMore ? '+' : '') + ' 条';
            more.hidden = !result.hasMore;
            more.textContent = '加载更多留言';
            refresh.textContent = '刷新留言';
            if (!number) {
                status.textContent = '还没有留言。请保留 GitHub 预填的标题，在正文中写下第一条留言。';
                action.href = base + 'new?title=' + encodeURIComponent(term);
                action.textContent = '在 GitHub 写第一条留言 ↗';
            } else {
                status.textContent = size ? '' : '还没有留言。';
                if (result.locked) status.textContent = '讨论已锁定。';
                action.href = base + number;
                action.textContent = result.locked ? '在 GitHub 查看讨论 ↗' : '在 GitHub 留言 ↗';
            }
        } catch (error) {
            status.classList.add('is-error');
            if (error.code === 'rate') status.textContent = 'GitHub 请求次数已达上限，请稍后重试。';
            else if (controller.signal.aborted) status.textContent = '加载超时，请重试或前往 GitHub 查看。';
            else status.textContent = '暂时无法加载留言，请重试或前往 GitHub 查看。';
            if (nextPage > 1) more.textContent = '重试加载更多';
            else refresh.textContent = '重新加载';
        } finally {
            clearTimeout(timer);
            list.setAttribute('aria-busy', 'false');
            refresh.hidden = false;
            more.disabled = refresh.disabled = false;
            state = 'settled';
        }
    }

    // Native details keeps the discussion link accessible without JavaScript.
    root.addEventListener('toggle', () => {
        if (root.open && state === 'idle') load(1);
    });
    refresh.addEventListener('click', () => load(1));
    more.addEventListener('click', () => load(page + 1));
    // Leave the link intact for this navigation. A new issue can take time to appear in search.
    action.addEventListener('click', () => {
        if (!action.href.startsWith(base + 'new?')) return;
        setTimeout(() => {
            if (!action.href.startsWith(base + 'new?')) return;
            action.href = fallback.href;
            action.textContent = fallback.text;
            status.textContent = '发表后请刷新留言。新讨论可能稍后才会显示，请勿重复创建。';
        }, 0);
    });
    function followAnchor() {
        if (window.location.hash === '#' + root.id) root.open = true;
    }
    window.addEventListener('hashchange', followAnchor);
    followAnchor();
    if (root.open) load(1);
}

const comments = document.querySelector('details.article-comments');
if (comments) setupComments(comments);
