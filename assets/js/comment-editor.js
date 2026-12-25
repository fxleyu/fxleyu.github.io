// Utterances owns GitHub sign-in, drafts, thread creation and submission inside
// its cross-origin frame. Never inspect the frame document or handle user tokens.
export function setupEditor(root, onClose) {
    const editor = root.querySelector('#comment-editor');
    const panel = root.querySelector('.comment-panel');
    const tools = root.querySelector('.comment-tools');
    const open = root.querySelector('[data-write]');
    const close = root.querySelector('[data-close]');
    const reload = root.querySelector('[data-reload]');
    const status = root.querySelector('[data-editor-status]');
    const embed = root.querySelector('.comment-embed');
    const fallback = root.querySelector('.comment-fallback');
    const count = root.querySelector('[data-count]');
    let state = 'idle';
    let timer;
    let number;

    function unavailable() {
        clearTimeout(timer);
        state = 'error';
        status.textContent = '编辑器暂时无法加载，请稍后重试。';
        status.classList.add('is-error');
        reload.hidden = false;
        if (!editor.hidden) fallback.hidden = false;
    }

    function mount() {
        state = 'loading';
        status.textContent = '正在加载留言编辑器…';
        status.classList.remove('is-error');
        reload.hidden = fallback.hidden = true;
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://utteranc.es/client.js';
        script.crossOrigin = 'anonymous';
        script.setAttribute('repo', root.dataset.repository);
        if (number) script.setAttribute('issue-number', String(number));
        else script.setAttribute('issue-term', root.dataset.term);
        script.setAttribute('theme', 'github-light');
        script.onerror = () => {
            if (embed.contains(script)) unavailable();
        };
        timer = setTimeout(unavailable, 15000);
        embed.replaceChildren(script);
    }

    function revealComposer() {
        if (editor.hidden) return;
        // Utterances measures its list and editor in separate passes. The writing
        // controls are last, so keep the bottom of the thread in view as it grows.
        if (editor.getBoundingClientRect().bottom > window.innerHeight - 16) {
            editor.scrollIntoView({ block: 'end' });
        }
    }

    function show(issueNumber) {
        number = issueNumber;
        close.hidden = editor.hidden = false;
        count.hidden = tools.hidden = panel.hidden = true;
        open.setAttribute('aria-expanded', 'true');
        fallback.hidden = state !== 'error';
        if (state === 'idle') mount();
        close.focus({ preventScroll: true });
        if (root.getBoundingClientRect().top < 70 || root.getBoundingClientRect().top > window.innerHeight) {
            root.scrollIntoView({ block: 'start' });
        }
        if (state === 'ready') requestAnimationFrame(revealComposer);
    }

    // A loaded script or iframe alone doesn't guarantee that the editor rendered.
    // The widget announces its layout once it has something to display.
    window.addEventListener('message', event => {
        if (event.origin !== 'https://utteranc.es' || !event.source ||
            event.source !== embed.querySelector('iframe')?.contentWindow ||
            event.data?.type !== 'resize' || !(Number(event.data.height) > 0)) return;
        clearTimeout(timer);
        state = 'ready';
        status.textContent = '';
        reload.hidden = true;
        if (editor.hidden) return;
        fallback.hidden = true;
        // Do not steal scrolling while the reader is elsewhere on the page.
        if (document.activeElement === close) requestAnimationFrame(revealComposer);
    });
    reload.addEventListener('click', () => {
        close.focus({ preventScroll: true });
        mount();
    });
    close.addEventListener('click', () => {
        close.hidden = editor.hidden = true;
        count.hidden = tools.hidden = panel.hidden = false;
        open.setAttribute('aria-expanded', 'false');
        open.focus({ preventScroll: true });
        if (root.getBoundingClientRect().top < 70) root.scrollIntoView({ block: 'start' });
        onClose();
    });
    return show;
}
