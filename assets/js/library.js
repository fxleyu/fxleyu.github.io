/* Keep queries in the current history entry. Only the public JSON index leaves the page. */
function normalize(text) {
    return String(text || '').normalize('NFKC').toLowerCase().replace(/[\s\-‐‑–]/gu, '');
}

export function selectBooks(books, { query = '', category = '', status = '', sort = 'recent' } = {}) {
    const terms = query.trim().split(/\s+/u).map(normalize).filter(Boolean);
    const filtered = books.filter(book => {
        if (category && (book.category || '未分类') !== category) return false;
        if (status && book.status !== status) return false;
        if (!terms.length) return true;
        const text = [book.title, book.author, book.category, book.isbn, book.publisher, book.publishedDate,
            book.description, book.review, book.articleTitle, book.location,
            ...(book.notes || []).flatMap(note => [note.title, note.chapter, note.content, note.quote, ...note.tags])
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

export function joinCatalog(snapshot, version, cards) {
    if (snapshot?.version !== version || !Array.isArray(snapshot.books) || snapshot.books.length !== cards.length) {
        throw new Error('The catalog version differs from the rendered page');
    }
    return snapshot.books.map((book, index) => {
        const card = cards[index];
        if (book.slug !== card.dataset.slug) throw new Error('The catalog order differs from the rendered page');
        return { ...book, card, articleTitle: card.querySelector('.shelf-article')?.textContent };
    });
}

async function setupBookshelf(root) {
    const results = root.querySelector('#shelf-results');
    const cards = [...results.querySelectorAll('.shelf-book')];
    if (!cards.length) return;
    let books;
    try {
        const response = await fetch(root.dataset.catalog, { credentials: 'omit', cache: 'no-cache' });
        if (!response.ok) throw new Error('Catalog unavailable');
        books = joinCatalog(await response.json(), root.dataset.version, cards);
    } catch {
        root.querySelector('#shelf-warning').hidden = false;
        root.querySelector('.library-filters').hidden = true;
        return;
    }

    const input = root.querySelector('#shelf-query');
    const category = root.querySelector('#shelf-category');
    const sort = root.querySelector('#shelf-sort');
    const statuses = [...root.querySelectorAll('[data-status]')];
    const views = [...root.querySelectorAll('[data-view]')];
    const count = root.querySelector('#shelf-count');
    const reset = root.querySelector('#shelf-reset');
    let status = '';
    let view = 'grid';

    function update() {
        const state = { query: input.value, category: category.value, sort: sort.value, status, view };
        const matches = selectBooks(books, state);
        const filtering = Boolean(status || category.value || input.value.trim());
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
            : '没有符合条件的书';
        count.parentElement.hidden = false;
        count.parentElement.classList.toggle('is-total', !filtering);
        reset.hidden = !filtering;
        try {
            window.history.replaceState({ ...window.history.state, shelf: state }, '');
        } catch { /* Browsers may throttle very rapid state changes. */ }
    }

    const saved = window.history.state?.shelf;
    if (saved) {
        input.value = saved.query || '';
        if ([...sort.options].some(option => option.value === saved.sort)) sort.value = saved.sort;
        if ([...category.options].some(option => option.value === saved.category)) category.value = saved.category;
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
    input.addEventListener('compositionend', update);
    category.addEventListener('change', update);
    sort.addEventListener('change', update);
    reset.addEventListener('click', () => {
        status = '';
        category.value = '';
        input.value = '';
        update();
        input.focus();
    });
    root.querySelectorAll('[data-controls]').forEach(control => { control.hidden = false; });
    update();
}

if (typeof document !== 'undefined') {
    const root = document.getElementById('bookshelf');
    if (root) setupBookshelf(root);
}
