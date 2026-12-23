/* Search locally. Only the public catalog is fetched; queries never enter URLs. */
function normalize(text) {
    return String(text || '').normalize('NFKC').toLowerCase().replace(/[\s\-‐‑–]/gu, '');
}

function termsFor(query) {
    return query.trim().split(/\s+/u).map(normalize).filter(Boolean);
}

// Match the published statistics record and anchor numbering in _plugins/library.rb.
function readingNotes(book) {
    return (book.notes || []).filter(n => !(n.kind === 'note' && n.title === '微信读书阅读统计' &&
        !n.chapter && !n.quote && !n.tags.length));
}

function noteFields(note) {
    return [note.quote, note.content, note.chapter, note.title, ...note.tags];
}

export function selectBooks(books, { query = '', category = '', status = '', medium = '', content = '', sort = 'recent' } = {}) {
    const terms = termsFor(query);
    const filtered = books.filter(book => {
        if (category.startsWith('group:')) {
            if (book.group !== category.slice(6)) return false;
        } else if (category && (book.category?.trim() || '未分类') !== category.replace(/^category:/, '')) return false;
        if (status && (book.filter || book.status) !== status) return false;
        if (medium && book.medium !== medium) return false;
        if (content === 'notes' && !readingNotes(book).length) return false;
        if (content === 'article' && !book.articleUrl) return false;
        if (!terms.length) return true;
        const text = [book.title, book.author, book.category, book.isbn, book.publisher, book.publishedDate,
            book.description, book.review, book.articleTitle, book.location,
            ...(book.notes || []).flatMap(noteFields)
        ].map(normalize).join('\n');
        return terms.every(term => text.includes(term));
    });
    if (sort === 'rating') {
        filtered.sort((a, b) => (b.doubanRating ?? -1) - (a.doubanRating ?? -1));
    } else if (sort === 'title') {
        const byTitle = new Intl.Collator('zh-CN', { numeric: true });
        filtered.sort((a, b) => byTitle.compare(a.title, b.title));
    }
    return filtered;
}

// Map a normalized match back to the original spelling and punctuation.
function excerpt(text, terms) {
    const folded = normalize(text);
    const term = terms.find(word => folded.includes(word));
    if (!term) return null;
    const index = folded.indexOf(term);
    const chars = Array.from(text);
    let start = 0, end = 0, length = 0;
    while (end < chars.length && length < index + term.length) {
        if (length <= index) start = end;
        length += normalize(chars[end++]).length;
    }
    return {
        before: (start > 18 ? '…' : '') + chars.slice(Math.max(0, start - 18), start).join(''),
        match: chars.slice(start, end).join(''),
        after: chars.slice(end, end + 30).join('') + (chars.length > end + 30 ? '…' : '')
    };
}

export function matchingNotes(book, query) {
    const terms = termsFor(query);
    if (!terms.length) return [];
    const matches = [];
    readingNotes(book).forEach((note, i) => {
        for (const field of noteFields(note)) {
            const snippet = excerpt(field, terms);
            if (!snippet) continue;
            matches.push({ number: i + 1, kind: note.kind, chapter: note.chapter || '未分章节', ...snippet });
            break;
        }
    });
    return matches;
}

function showMatches(book, query, expanded) {
    const card = book.card;
    card.querySelector('.shelf-matches')?.remove();
    const matches = matchingNotes(book, query);
    if (!matches.length) return;
    const details = document.createElement('details');
    details.className = 'shelf-matches';
    details.open = expanded ?? matches.length <= 3;
    const summary = document.createElement('summary');
    summary.textContent = '查看 ' + matches.length + ' 处匹配';
    details.append(summary);
    const detail = card.querySelector('.shelf-detail').href;
    for (const item of matches) {
        const link = document.createElement('a');
        link.href = detail + '#note-' + item.number;
        const label = document.createElement('span');
        const kind = item.kind === 'highlight' ? '划线' : item.kind === 'thought' ? '想法' : '笔记';
        label.textContent = item.chapter + ' · ' + kind + ' ' + item.number;
        const mark = document.createElement('mark');
        mark.textContent = item.match;
        link.append(label, item.before, mark, item.after);
        details.append(link);
    }
    card.append(details);
}

export function joinCatalog(snapshot, version, cards) {
    if (snapshot?.version !== version || !Array.isArray(snapshot.books) || snapshot.books.length !== cards.length) {
        throw new Error('The catalog version differs from the rendered page');
    }
    return snapshot.books.map((book, index) => {
        const card = cards[index];
        if (book.slug !== card.dataset.slug) throw new Error('The catalog order differs from the rendered page');
        return { ...book, card, group: card.dataset.group, filter: card.dataset.filter,
            articleTitle: card.querySelector('.shelf-article')?.textContent };
    });
}

// One same-tab round trip. A direct visit to a book must not restore an unrelated search.
const returnKey = 'library-return';
function rememberVisit(from, to, shelf) {
    try {
        sessionStorage.setItem(returnKey, JSON.stringify({ from, to, shelf }));
    } catch { /* Storage may be disabled. Browser Back still has history.state. */ }
}

function takeVisit() {
    try {
        const visit = JSON.parse(sessionStorage.getItem(returnKey));
        sessionStorage.removeItem(returnKey);
        if (visit?.to === location.pathname && document.referrer) {
            const referrer = new URL(document.referrer);
            if (referrer.origin === location.origin && referrer.pathname === visit.from) return visit.shelf;
        }
    } catch { /* Use the default shelf. */ }
}

function plainClick(event) {
    return !event.defaultPrevented && !event.button && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

function setupBook(page) {
    const visit = takeVisit() || history.state?.libraryReturn;
    if (visit) {
        try { history.replaceState({ ...history.state, libraryReturn: visit }, ''); } catch { /* Optional. */ }
        page.addEventListener('click', event => {
            const back = event.target.closest('.interior-back');
            if (back && plainClick(event)) rememberVisit(location.pathname, back.pathname, visit);
        });
    }
    function revealNote() {
        if (!/^#note-\d+$/.test(location.hash)) return;
        const note = document.getElementById(location.hash.slice(1));
        if (!note) return;
        note.closest('details').open = true;
        note.focus({ preventScroll: true });
        note.scrollIntoView({ block: 'center' });
    }
    revealNote();
    window.addEventListener('hashchange', revealNote);
}

async function setupBookshelf(root) {
    const results = root.querySelector('#shelf-results');
    const cards = [...results.querySelectorAll('.shelf-book')];
    if (!cards.length) return;
    const controls = root.querySelectorAll('[data-controls]');
    controls.forEach(control => { control.hidden = false; control.inert = true; });
    root.setAttribute('aria-busy', 'true');
    let books;
    try {
        const response = await fetch(root.dataset.catalog, { credentials: 'omit', cache: 'no-cache' });
        if (!response.ok) throw new Error('Catalog unavailable');
        books = joinCatalog(await response.json(), root.dataset.version, cards);
    } catch {
        root.classList.add('shelf-unavailable');
        controls.forEach(control => { control.hidden = true; });
        root.querySelector('#shelf-warning').hidden = false;
        root.querySelector('.library-filters').hidden = true;
        root.querySelector('#shelf-retry').onclick = () => location.reload();
        return;
    } finally {
        root.removeAttribute('aria-busy');
        controls.forEach(control => { control.inert = false; });
    }

    const input = root.querySelector('#shelf-query');
    const selects = [...root.querySelectorAll('select')];
    const statuses = [...root.querySelectorAll('[data-status]')];
    const views = [...root.querySelectorAll('[data-view]')];
    const count = root.querySelector('#shelf-count');
    const reset = root.querySelector('#shelf-reset');
    let status = '';
    let view = 'grid';

    function currentState() {
        const state = { query: input.value, status, view, version: root.dataset.version };
        for (const select of selects) state[select.id.slice(6)] = select.value;
        return state;
    }

    function save(state) {
        try {
            history.replaceState({ ...history.state, shelf: state }, '');
        } catch { /* Browsers may throttle very rapid state changes. */ }
    }

    function update(expanded = {}) {
        const state = currentState();
        const matches = selectBooks(books, state);
        const filtering = Boolean(status || state.category || state.medium || state.content || input.value.trim());
        for (const book of matches) showMatches(book, state.query, expanded[book.slug]);
        results.replaceChildren(...matches.map(book => book.card));
        results.classList.toggle('is-list', view === 'list');
        for (const button of views) {
            button.setAttribute('aria-pressed', String(button.dataset.view === view));
        }
        for (const button of statuses) {
            const pressed = status === button.dataset.status;
            button.classList.toggle('is-active', pressed);
            button.setAttribute('aria-pressed', String(pressed));
        }
        count.textContent = !filtering ? '共 ' + books.length + ' 本'
            : matches.length ? '找到 ' + matches.length + ' 本，共 ' + books.length + ' 本'
            : '没有找到匹配的书。试试更短的关键词，或清除筛选。';
        count.parentElement.hidden = false;
        count.parentElement.classList.toggle('is-total', !filtering);
        reset.hidden = !filtering;
        save(state);
    }

    const saved = takeVisit() || history.state?.shelf;
    if (saved) {
        input.value = saved.query || '';
        for (const select of selects) {
            const value = saved[select.id.slice(6)];
            if ([...select.options].some(option => option.value === value)) select.value = value;
        }
        if (statuses.some(button => button.dataset.status === saved.status)) status = saved.status;
        if (views.some(button => button.dataset.view === saved.view)) view = saved.view;
    }
    for (const button of statuses) {
        button.addEventListener('click', () => { status = button.dataset.status; update(); });
    }
    for (const button of views) {
        button.addEventListener('click', () => { view = button.dataset.view; update(); });
    }
    input.addEventListener('input', event => { if (!event.isComposing) update(); });
    input.addEventListener('compositionend', () => update());
    for (const select of selects) select.addEventListener('change', () => update());
    reset.addEventListener('click', () => {
        status = '';
        for (const select of selects) if (select.id !== 'shelf-sort') select.value = '';
        input.value = '';
        update();
        input.focus();
    });
    results.addEventListener('click', event => {
        const link = event.target.closest('a');
        if (!link || !plainClick(event) || !link.pathname.startsWith(location.pathname + 'b/')) return;
        const state = currentState();
        state.scroll = window.scrollY;
        state.expanded = Object.fromEntries([...results.querySelectorAll('.shelf-matches')].map(details =>
            [details.closest('.shelf-book').dataset.slug, details.open]));
        save(state);
        rememberVisit(location.pathname, link.pathname, state);
    });
    update(saved?.expanded);
    if (saved?.version === root.dataset.version && Number.isFinite(saved.scroll)) {
        requestAnimationFrame(() => window.scrollTo({ top: saved.scroll, behavior: 'instant' }));
    }
}

if (typeof document !== 'undefined') {
    const root = document.getElementById('bookshelf');
    if (root) setupBookshelf(root);
    const page = document.querySelector('.book-page');
    if (page) setupBook(page);
}
