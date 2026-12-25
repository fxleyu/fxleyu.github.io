const api = 'https://api.github.com';
const positive = value => Number.isSafeInteger(value) && value > 0;

async function read(url, signal) {
    const response = await fetch(url, {
        signal, credentials: 'omit', cache: 'no-cache', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/vnd.github.text+json' }
    });
    if (!response.ok) {
        const error = new Error('GitHub HTTP ' + response.status);
        if (response.status === 429 || (response.status === 403 && (
            response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after') ||
            /rate limit/i.test(await response.text())
        ))) error.code = 'rate';
        throw error;
    }
    return { data: await response.json(), link: response.headers.get('link') || '' };
}

async function findIssue(repository, term, signal) {
    if (typeof term !== 'string' || !term || /["\r\n]/.test(term)) throw new Error('Invalid discussion term');
    const query = `repo:${repository} is:issue in:title "${term}"`;
    const { data } = await read(`${api}/search/issues?q=${encodeURIComponent(query)}&per_page=100`, signal);
    // Search tokenizes punctuation. Only compare literal titles after checking the entire result set.
    if (data?.incomplete_results !== false || !Array.isArray(data.items) || data.total_count !== data.items.length ||
        data.items.some(item => !item?.title || typeof item.title !== 'string' || item.pull_request || !positive(item.number))) {
        throw new Error('Invalid or incomplete issue search');
    }
    const matches = data.items.filter(item => item.title === term);
    if (matches.length > 1) {
        const error = new Error('Multiple discussions match this path');
        error.code = 'ambiguous';
        throw error;
    }
    return matches[0];
}

function comment(item, opening = false) {
    const login = item?.user === null ? 'ghost' : item?.user?.login;
    let body = item?.body_text ?? item?.body;
    if (opening && body == null && (item.body === null || item.body_text === null)) body = '';
    if ((!opening && !positive(item?.id)) || typeof login !== 'string' || !login || typeof body !== 'string' ||
        typeof item.created_at !== 'string' || !Number.isFinite(Date.parse(item.created_at))) {
        throw new Error('Invalid GitHub comment');
    }
    const entry = { id: opening ? null : item.id, login, body, createdAt: item.created_at };
    if (positive(item.user?.id)) entry.authorId = item.user.id;
    return entry;
}

export async function loadDiscussion({ repository, term, issueNumber, page = 1, signal }) {
    if (typeof repository !== 'string' || !/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(repository) ||
        !positive(page) || (issueNumber != null && !positive(issueNumber))) {
        throw new Error('Invalid discussion parameters');
    }
    const base = `${api}/repos/${repository}`;
    const issue = issueNumber == null
        ? await findIssue(repository, term, signal)
        : (await read(`${base}/issues/${issueNumber}`, signal)).data;
    if (issueNumber == null && issue === undefined) return { number: null, locked: false, comments: [], hasMore: false };
    if (!positive(issue?.number) || (issueNumber != null && issue.number !== issueNumber) || issue.pull_request ||
        (issue.repository_url && issue.repository_url.toLowerCase() !== base.toLowerCase()) ||
        typeof issue.locked !== 'boolean' || !Number.isSafeInteger(issue.comments) || issue.comments < 0) {
        throw new Error('Invalid GitHub issue');
    }
    const { number, locked } = issue;
    const comments = [];
    // Utterances put the article link in the issue body. Reader-created issues start with a real message.
    if (page === 1 && issue.user?.login !== 'utterances-bot') {
        // A reader's image-only message can have no plain text. Keep its permalink.
        comments.push(comment(issue, true));
    }
    if (issue.comments === 0) return { number, locked, comments, hasMore: false };
    // Never follow URLs from issue content or pagination headers.
    const { data, link } = await read(`${base}/issues/${number}/comments?per_page=30&page=${page}`, signal);
    if (!Array.isArray(data) || (page === 1 && !data.length)) throw new Error('Invalid GitHub replies');
    for (const reply of data) comments.push(comment(reply));
    return { number, locked, comments, hasMore: /\brel="next"/i.test(link) };
}
