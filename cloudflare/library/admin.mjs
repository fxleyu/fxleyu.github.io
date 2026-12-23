var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/metadata.js
var string = __name((value) => typeof value === "string" ? value.trim() : "", "string");
var list = __name((value) => Array.isArray(value) ? value : [], "list");
var failure = __name((message2, status = 400) => Object.assign(new Error(message2), { status }), "failure");
function digits(input) {
  return string(input).normalize("NFKC").replace(/[‐‑‒–—−]/g, "-").replace(/^isbn(?:\s*-\s*1[03])?\s*:?\s*/i, "").replace(/[\s-]/g, "").toUpperCase();
}
__name(digits, "digits");
function check13(firstTwelve) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(firstTwelve[i]) * (i % 2 ? 3 : 1);
  return String((10 - sum % 10) % 10);
}
__name(check13, "check13");
function normalizeISBN(value) {
  const code = digits(value);
  if (/^97[89]\d{10}$/.test(code) && code[12] === check13(code)) return code;
  if (!/^\d{9}[\dX]$/.test(code) || /^0+$/.test(code)) return "";
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (10 - i) * (code[i] === "X" ? 10 : Number(code[i]));
  if (sum % 11 !== 0) return "";
  const base = "978" + code.slice(0, 9);
  return base + check13(base);
}
__name(normalizeISBN, "normalizeISBN");
function doubanSubject(value) {
  const id2 = string(value).match(/^https:\/\/book\.douban\.com\/subject\/([1-9]\d{0,17})\/?(?:[?#][^\s]*)?$/i)?.[1];
  return id2 ? "https://book.douban.com/subject/" + id2 + "/" : "";
}
__name(doubanSubject, "doubanSubject");
function candidate(fields) {
  return {
    title: "",
    author: "",
    publisher: "",
    publishedDate: "",
    isbn: "",
    category: "",
    status: "unread",
    description: "",
    coverUrl: "",
    externalId: "",
    medium: "paper",
    doubanUrl: "",
    doubanRating: null,
    ratingUpdatedAt: "",
    ...fields
  };
}
__name(candidate, "candidate");
var values = __name((value) => Array.isArray(value) ? value : value == null ? [] : [value], "values");
var names = __name((items) => values(items).map((item) => string(item?.name ?? item)).filter(Boolean).join("\u3001"), "names");
var label = __name((value) => typeof value === "number" && Number.isSafeInteger(value) ? String(value) : string(value), "label");
var first = __name((value) => label(values(value)[0]), "first");
var key = __name((value) => value.normalize("NFKC").toLowerCase().replace(/[\s《》]/g, ""), "key");
function titleOf(edition) {
  let title = string(edition?.title);
  if (!title) return "";
  const subtitle = string(edition?.subtitle), version2 = first(edition?.edition_name);
  const chinese = /\p{Script=Han}/u.test(title);
  if (subtitle && !key(title).includes(key(subtitle))) title += (chinese ? "\uFF1A" : ": ") + subtitle;
  if (version2 && !key(title).includes(key(version2))) title += chinese ? "\uFF08" + version2 + "\uFF09" : " (" + version2 + ")";
  return title;
}
__name(titleOf, "titleOf");
function editionByISBN(data, isbn) {
  const edition = data["ISBN:" + isbn];
  if (!string(edition?.title)) return [];
  const ids = edition.identifiers;
  const codes = [...values(ids?.isbn_13), ...values(ids?.isbn_10)];
  if (codes.some((code) => normalizeISBN(label(code)) !== isbn)) return [];
  const cover2 = string(edition.cover?.medium || edition.cover?.small || edition.cover?.large);
  return [candidate({
    title: titleOf(edition),
    author: names(edition.authors),
    publisher: names(edition.publishers),
    publishedDate: first(edition.publish_date),
    category: names(values(edition.subjects).slice(0, 1)),
    description: string(edition.description?.value ?? edition.description),
    isbn,
    externalId: string(edition.key) || "ISBN:" + isbn,
    coverUrl: /^https:\/\/covers\.openlibrary\.org\/b\/(id|isbn)\/\d+-[SML]\.jpg$/.test(cover2) ? cover2 : ""
  })];
}
__name(editionByISBN, "editionByISBN");
function searchCandidates(data, query2) {
  if (!Array.isArray(data.docs)) throw failure("Open Library \u672A\u8FD4\u56DE\u6709\u6548\u4E66\u76EE\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002", 502);
  const keyword = key(query2);
  const preferChinese = /\p{Script=Han}/u.test(query2);
  const ranked = [];
  for (const work of data.docs.slice(0, 10)) {
    const editions = list(work?.editions?.docs);
    for (const edition of editions.length ? editions.slice(0, 5) : [{}]) {
      if (!edition) continue;
      const title = titleOf(edition) || titleOf(work);
      if (!title) continue;
      const ids = new Set(values(edition.isbn).map((code) => normalizeISBN(label(code))).filter(Boolean));
      const cover2 = first(edition.cover_i);
      const author = names(edition.author_name) || names(work.author_name);
      const book2 = candidate({ title, author, externalId: string(work?.key) });
      if (ids.size <= 1 && values(edition.publish_date).length <= 1) {
        book2.isbn = [...ids][0] || "";
        book2.publisher = names(edition.publisher);
        book2.publishedDate = first(edition.publish_date);
        book2.coverUrl = /^[1-9]\d{0,12}$/.test(cover2) ? "https://covers.openlibrary.org/b/id/" + cover2 + "-M.jpg" : "";
        book2.externalId = string(edition.key) || book2.externalId;
      }
      const exact = key(title) === keyword || key(string(edition.title)) === keyword;
      const chinese = values(edition.language).some((lang) => ["chi", "zho", "zh"].includes(lang));
      const rank2 = (exact ? 8 : key(title).includes(keyword) ? 4 : 0) + (preferChinese && chinese ? 2 : 0) + Number(Boolean(book2.isbn));
      ranked.push({ rank: rank2, book: book2 });
    }
  }
  return ranked.sort((a, b) => b.rank - a.rank).map(({ book: book2 }) => book2);
}
__name(searchCandidates, "searchCandidates");
async function lookup(q, env = {}) {
  const query2 = string(q);
  if (!query2 || query2.length > 256 || /[\x00-\x1F]/.test(query2)) {
    throw failure("\u8BF7\u8F93\u5165\u6709\u6548\u4E66\u540D\u3001ISBN \u6216\u8C46\u74E3\u56FE\u4E66\u8BE6\u60C5\u94FE\u63A5\u3002");
  }
  const doubanUrl = doubanSubject(query2);
  if (doubanUrl) {
    return {
      books: [candidate({ doubanUrl })],
      doubanUrl,
      notice: "\u5DF2\u6838\u5BF9\u94FE\u63A5\u683C\u5F0F\u3002\u8BF7\u6253\u5F00\u8C46\u74E3\u6761\u76EE\uFF0C\u786E\u8BA4\u7248\u672C\u540E\u624B\u5DE5\u586B\u5199\u8BC4\u5206\uFF0C\u6682\u65E0\u8BC4\u5206\u8BF7\u7559\u7A7A\u3002"
    };
  }
  const isbn = normalizeISBN(query2);
  if (!isbn && (/^isbn(?:[-‐‑–— :：]|\d)/i.test(query2.normalize("NFKC")) || /^\d{9,12}[\dX]$/.test(digits(query2)))) {
    throw failure("ISBN \u957F\u5EA6\u6216\u6821\u9A8C\u4F4D\u4E0D\u6B63\u786E\uFF0C\u8BF7\u6838\u5BF9\u540E\u91CD\u8BD5\u3002");
  }
  if (!isbn && /:\/\/|^(?:file|javascript|data|mailto|ftp|http|https):|^\/\//i.test(query2)) {
    throw failure("\u4EC5\u652F\u6301 https://book.douban.com/subject/\u6570\u5B57/ \u683C\u5F0F\u7684\u8BE6\u60C5\u94FE\u63A5\u3002");
  }
  const title = query2.replace(/^《([^《》]+)》$/, "$1").trim();
  if (!title) throw failure("\u8BF7\u8F93\u5165\u4E66\u540D\u3002");
  const url = new URL(isbn ? "https://openlibrary.org/api/books" : "https://openlibrary.org/search.json");
  url.search = new URLSearchParams(isbn ? {
    bibkeys: "ISBN:" + isbn,
    format: "json",
    jscmd: "data"
  } : {
    q: title,
    lang: "zh",
    limit: "10",
    fields: "key,title,subtitle,author_name,editions,editions.key,editions.title,editions.subtitle,editions.edition_name,editions.author_name,editions.language,editions.isbn,editions.publisher,editions.publish_date,editions.cover_i"
  });
  const contact = string(env.OPENLIBRARY_CONTACT);
  const userAgent = "PersonalLibrary/1.0" + (contact ? " (" + contact + ")" : "");
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": userAgent },
      signal: AbortSignal.timeout(1e4),
      redirect: "manual"
    });
  } catch {
    throw failure("Open Library \u6682\u65F6\u65E0\u6CD5\u8BBF\u95EE\uFF0C\u53EF\u624B\u52A8\u5F55\u5165\u3002", 502);
  }
  if (response.status === 429) throw failure("\u4E66\u76EE\u67E5\u8BE2\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u67E5\u3002", 429);
  const data = response.ok ? await response.json().catch(() => null) : null;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw failure("Open Library \u672A\u8FD4\u56DE\u6709\u6548\u4E66\u76EE\uFF0C\u53EF\u624B\u52A8\u5F55\u5165\u3002", 502);
  }
  return {
    books: isbn ? editionByISBN(data, isbn) : searchCandidates(data, title),
    doubanSearchUrl: "https://search.douban.com/book/subject_search?search_text=" + encodeURIComponent(query2)
  };
}
__name(lookup, "lookup");

// src/covers.js
var doubanImage = /^https:\/\/img\d?\.doubanio\.com\/view\/subject\/[lms]\/public\/s[\da-z_-]{1,50}\.(?:jpe?g|png|webp)$/i;
var isDoubanCover = __name((value) => typeof value === "string" && doubanImage.test(value), "isDoubanCover");
function weReadCover(value) {
  if (typeof value !== "string" || value.length > 1200) return "";
  return /^https:\/\/(?:(?:cdn\.weread\.qq\.com|weread-1258476243\.file\.myqcloud\.com)\/weread\/cover|wfqqreader-1252317822\.image\.myqcloud\.com\/cover|weread\.qq\.com\/cover)\/[\w/-]+(?:\.(?:png|jpe?g|webp))?$/i.test(value) ? value : "";
}
function catalogCover(value) {
  return typeof value === "string" && (/^\/img\/library\/[\w-]+\.(?:jpg|jpeg|png|svg|webp)$/i.test(value) || isDoubanCover(value) || weReadCover(value) || /^https:\/\/covers\.openlibrary\.org\/b\/(?:id|isbn)\/\d{1,13}-[SML]\.jpg(?:\?default=false)?$/.test(value) || /^https:\/\/books\.google\.com\/books\/content\?id=[\w-]{6,24}&printsec=frontcover&img=1&zoom=1$/.test(value)) ? value : "";
}
__name(catalogCover, "catalogCover");
function thumbnailMap(text3, keys) {
  const result = new Map();
  const literal = text3.length <= 65536 && text3.trim().match(/^var\s+_GBSBookInfo\s*=\s*(\{[\s\S]*\})\s*;?$/)?.[1];
  if (!literal) return result;
  let data;
  try {
    data = JSON.parse(literal);
  } catch {
    return result;
  }
  for (const key2 of keys) {
    const row = data[key2];
    if (row?.bib_key !== key2 || !row.thumbnail_url) continue;
    try {
      const url = new URL(row.thumbnail_url);
      const id2 = url.searchParams.get("id");
      if (url.hostname !== "books.google.com" || url.port || url.username || url.password || !/^https?:$/.test(url.protocol) || url.pathname !== "/books/content" || url.searchParams.get("printsec") !== "frontcover" || url.searchParams.get("img") !== "1" || !id2 || !/^[-\w]{6,24}$/.test(id2)) continue;
      result.set(key2.slice(5), "https://books.google.com/books/content?id=" + id2 + "&printsec=frontcover&img=1&zoom=1");
    } catch {
    }
  }
  return result;
}
__name(thumbnailMap, "thumbnailMap");
async function available(url) {
  try {
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2500), headers: {
      Accept: "image/jpeg,image/png,image/webp",
      ...isDoubanCover(url) ? { Referer: "https://book.douban.com/", "User-Agent": "fxleyu-personal-library/1.0 (+https://fxleyu.github.io/library/)" } : {}
    } });
    await r.body?.cancel();
    return r.status === 200 && /^image\/(?:jpeg|png|webp)\b/i.test(r.headers.get("content-type") || "");
  } catch {
    return false;
  }
}
__name(available, "available");
async function supplementCovers(rows) {
  const targets = rows.filter((b) => b && b.provider !== "\u9986\u5185\u8BB0\u5F55" && normalizeISBN(b.isbn) && (!b.coverUrl || isDoubanCover(b.coverUrl))).slice(0, 5);
  if (!targets.length) return;
  const keys = [...new Set(targets.map((b) => "ISBN:" + normalizeISBN(b.isbn)))];
  const url = new URL("https://books.google.com/books");
  url.search = new URLSearchParams({ jscmd: "viewapi", bibkeys: keys.join(",") });
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3500), redirect: "manual" });
    if (!r.ok || Number(r.headers.get("content-length")) > 65536) {
      await r.body?.cancel();
      return;
    }
    const covers = thumbnailMap(await r.text(), keys);
    await Promise.all(targets.map(async (b) => {
      const alt = covers.get(normalizeISBN(b.isbn));
      if (!alt || b.coverUrl && await available(b.coverUrl)) return;
      if (!await available(alt)) return;
      b.coverUrl = alt;
      b.coverSource = "Google Books";
      b.sources = [...b.sources || [], { title: "Google Books \u5C01\u9762", url: "https://books.google.com/books?id=" + new URL(alt).searchParams.get("id") }];
    }));
  } catch {
  }
}
__name(supplementCovers, "supplementCovers");

// src/artwork.js
var maxSize = 3 * 1024 * 1024;
function mime(bytes) {
  const starts = __name((prefix, at = 0) => prefix.every((n, i) => bytes[i + at] === n), "starts");
  if (starts([255, 216, 255]) && bytes.length >= 4) return "image/jpeg";
  if (starts([137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
  if (starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8)) return "image/webp";
  return "";
}
__name(mime, "mime");
function archiveTarget(original, location, pack) {
  const match = original.match(/^https:\/\/covers\.openlibrary\.org\/b\/(id|isbn)\/(\d+)-([SML])\.jpg/);
  if (!match || !location) return null;
  const dest = new URL(location);
  if (dest.protocol !== "https:" || dest.username || dest.password || dest.port || dest.hash) return null;
  if (!pack) {
    const path = dest.pathname.match(/^\/download\/([sml]_covers_\d{4,6})\/(\1_\d{2}\.zip)\/(\d{10,13}-([SML])\.jpg)$/);
    if (dest.hostname !== "archive.org" || dest.search || !path || path[4] !== match[3] || path[1][0] !== match[3].toLowerCase()) return null;
    if (match[1] === "id" && Number(path[3].split("-")[0]) !== Number(match[2])) return null;
    return { url: dest.href, zip: path[1] + "/" + path[2], filename: path[3] };
  }
  const archive = dest.searchParams.get("archive") || "";
  if (!/^ia\d{4,10}\.[a-z]{2}\.archive\.org$/.test(dest.hostname) || dest.pathname !== "/view_archive.php" || dest.searchParams.size !== 2 || dest.searchParams.get("file") !== pack.filename || !/^\/\d+\/items\//.test(archive) || archive.replace(/^\/\d+\/items\//, "") !== pack.zip) return null;
  return { url: dest.href };
}
__name(archiveTarget, "archiveTarget");
async function image(url) {
  let reader;
  try {
    const options = {
      redirect: "manual",
      signal: AbortSignal.timeout(12500),
      headers: {
        Accept: "image/jpeg,image/png,image/webp",
        "User-Agent": "fxleyu-personal-library/1.0 (+https://fxleyu.github.io/library/)",
        ...isDoubanCover(url) ? { Referer: "https://book.douban.com/" } : {}
      }
    };
    let target = url, pack, r;
    for (let step = 0; step <= 2; step++) {
      r = await fetch(target, options);
      if (![301, 302, 303, 307, 308].includes(r.status)) break;
      await r.body?.cancel();
      if (step === 2) return null;
      pack = archiveTarget(url, r.headers.get("location"), pack);
      if (!pack) return null;
      target = pack.url;
    }
    const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (r.status !== 200 || r.redirected || r.url && r.url !== target || !r.body || Number(r.headers.get("content-length")) > maxSize || !["image/jpeg", "image/webp", "image/png"].includes(type)) {
      await r.body?.cancel();
      return null;
    }
    reader = r.body.getReader();
    let size = 0;
    const chunks = [];
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSize) return null;
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of chunks) {
      bytes.set(part, offset);
      offset += part.length;
    }
    if (mime(bytes) !== type) return null;
    return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400" } });
  } catch {
    return null;
  } finally {
    await reader?.cancel().catch(() => {
    });
  }
}
__name(image, "image");
async function coverResponse(request, cache = globalThis.caches?.default) {
  const { origin, searchParams } = new URL(request.url);
  const url = searchParams.get("url");
  if (!catalogCover(url) || url.startsWith("/") || searchParams.size !== 1) return new Response(null, { status: 400 });
  const key2 = new Request(origin + "/__book_art/v1/" + encodeURIComponent(url));
  let asset;
  try {
    asset = await cache?.match(key2);
  } catch {
  }
  if (!asset) {
    asset = await image(url);
    if (!asset) return new Response(null, { status: 502 });
    try {
      await cache?.put(key2, asset.clone());
    } catch {
    }
  }
  return new Response(asset.body, { headers: {
    "Content-Type": asset.headers.get("content-type"),
    "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff"
  } });
}
__name(coverResponse, "coverResponse");

// src/auth.js
var OWNER_ID = 3362121;
var FLOW_COOKIE = "__Host-library-oauth";
var SESSION_COOKIE = "__Host-library-session";
var LOGIN_TTL = 600;
var SESSION_TTL = 8 * 60 * 60;
var encoder = new TextEncoder();
function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
__name(base64url, "base64url");
var randomToken = __name(() => base64url(crypto.getRandomValues(new Uint8Array(32))), "randomToken");
var sha256 = __name(async (text3) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text3))), "sha256");
var digest = __name(async (text3) => Array.from(await sha256(text3), (byte) => byte.toString(16).padStart(2, "0")).join(""), "digest");
var cookie = __name((name, value, seconds) => name + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + seconds, "cookie");
var clear = __name((name) => cookie(name, "", 0), "clear");
function readCookie(request, name) {
  const entries2 = (request.headers.get("cookie") || "").split(";").map((s) => s.trim()).filter((entry) => entry.startsWith(name + "="));
  return entries2.length === 1 ? entries2[0].slice(name.length + 1) : "";
}
__name(readCookie, "readCookie");
function loginError(status, reason) {
  return new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>登录个人图书馆</title><main style="max-width:36rem;margin:15vh auto;padding:1rem;font:16px/1.8 system-ui"><h1>未能登录个人图书馆</h1><p>' + reason + '</p><p><a href="https://fxleyu.github.io/library/">返回公开书架</a>　<a href="/auth/login">重新使用 GitHub 登录</a></p></main></html>',
    { status, headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Set-Cookie": clear(FLOW_COOKIE)
    } }
  );
}
__name(loginError, "loginError");
var apiError = __name((status, error) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } }), "apiError");
async function startLogin(env) {
  const verifier = randomToken();
  const flow = verifier + "." + (Date.now() + LOGIN_TTL * 1e3);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: env.ORIGIN + "/auth/callback",
    state: await digest("state:" + flow),
    code_challenge: base64url(await sha256(verifier)),
    code_challenge_method: "S256",
    allow_signup: "false",
    prompt: "select_account"
  });
  return new Response(null, { status: 302, headers: {
    Location: url.href,
    "Set-Cookie": cookie(FLOW_COOKIE, flow, LOGIN_TTL),
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
  } });
}
__name(startLogin, "startLogin");
async function owner(env, code, verifier) {
  const exchange = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(12e3),
    headers: { "User-Agent": "fxleyu-library-owner/1.0", Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      code_verifier: verifier,
      redirect_uri: env.ORIGIN + "/auth/callback"
    })
  });
  if (!exchange.ok) throw new Error("OAuth exchange failed");
  const result = await exchange.json();
  if (result.error || typeof result.access_token !== "string" || !result.access_token) {
    throw new Error("Missing OAuth token");
  }
  const account = await fetch("https://api.github.com/user", {
    redirect: "manual",
    signal: AbortSignal.timeout(12e3),
    headers: {
      Authorization: "Bearer " + result.access_token,
      "User-Agent": "fxleyu-library-owner/1.0",
      Accept: "application/vnd.github+json"
    }
  });
  if (!account.ok) throw new Error("GitHub identity unavailable");
  return (await account.json()).id === OWNER_ID;
}
__name(owner, "owner");
async function finishLogin(request, env, params) {
  const flow = readCookie(request, FLOW_COOKIE);
  const [, verifier, expires] = /^([\w-]{43})\.(\d{13})$/.exec(flow) || [];
  const now = Date.now();
  const code = params.get("code");
  if (!verifier || Number(expires) <= now || Number(expires) > now + LOGIN_TTL * 1e3 || params.has("error") || params.getAll("code").length !== 1 || !/^[\w-]{1,512}$/.test(code) || params.getAll("state").length !== 1 || params.get("state") !== await digest("state:" + flow)) {
    return loginError(403, "\u672C\u6B21\u767B\u5F55\u5DF2\u53D6\u6D88\u6216\u8FC7\u671F\uFF0C\u8BF7\u4ECE\u7BA1\u7406\u9875\u91CD\u65B0\u53D1\u8D77\u767B\u5F55\u3002");
  }
  if (!await owner(env, code, verifier)) return loginError(403, "当前 GitHub 账号没有管理权限。浏览公开书架无需登录。");
  const token = randomToken();
  const previous = readCookie(request, SESSION_COOKIE);
  const time = Date.now();
  const writes = [env.DB.prepare("DELETE FROM sessions WHERE expires <= ?").bind(time)];
  if (/^[\w-]{43}$/.test(previous)) {
    writes.push(env.DB.prepare("DELETE FROM sessions WHERE digest = ?").bind(await digest(previous)));
  }
  writes.push(env.DB.prepare("INSERT INTO sessions (digest, expires) VALUES (?, ?)").bind(await digest(token), time + SESSION_TTL * 1e3));
  await env.DB.batch(writes);
  const headers = new Headers({
    Location: env.ORIGIN + "/",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
  });
  headers.append("Set-Cookie", clear(FLOW_COOKIE));
  headers.append("Set-Cookie", cookie(SESSION_COOKIE, token, SESSION_TTL));
  return new Response(null, { status: 303, headers });
}
__name(finishLogin, "finishLogin");
async function session(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!/^[\w-]{43}$/.test(token)) return null;
  const hash2 = await digest(token);
  const row = await env.DB.prepare("SELECT expires FROM sessions WHERE digest = ?").bind(hash2).first();
  if (!row) return null;
  if (!Number.isSafeInteger(row.expires) || row.expires <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE digest = ?").bind(hash2).run();
    return null;
  }
  return { hash: hash2, csrf: await digest("csrf:" + token) };
}
__name(session, "session");
async function authenticate(request, env) {
  const { origin, pathname, searchParams } = new URL(request.url);
  const { method, headers } = request;
  if (origin !== env.ORIGIN || !origin.startsWith("https://")) return apiError(403, "\u8BF7\u4ECE\u7BA1\u7406\u7AD9\u70B9\u8BBF\u95EE\u3002");
  if (method === "GET" && (pathname === "/auth/login" || pathname === "/auth/callback")) {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
      return loginError(503, "\u7BA1\u7406\u7AD9\u70B9\u5C1A\u672A\u914D\u7F6E GitHub \u767B\u5F55\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002");
    }
    try {
      return pathname === "/auth/login" ? await startLogin(env) : await finishLogin(request, env, searchParams);
    } catch {
      return loginError(503, "\u6682\u65F6\u65E0\u6CD5\u5B8C\u6210 GitHub \u767B\u5F55\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
    }
  }
  try {
    const current = await session(request, env);
    if (method !== "GET" && method !== "HEAD") {
      if (!current) return apiError(401, "\u4F1A\u8BDD\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002");
      if (headers.get("Origin") !== env.ORIGIN || headers.get("X-Library") !== "1" || headers.get("X-CSRF-Token") !== current.csrf || headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return apiError(403, "\u8BF7\u6C42\u6821\u9A8C\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u7BA1\u7406\u9875\u540E\u91CD\u8BD5\u3002");
      }
      if (method === "POST" && pathname === "/auth/logout") {
        await env.DB.prepare("DELETE FROM sessions WHERE digest = ?").bind(current.hash).run();
        const out = new Headers({ "Cache-Control": "no-store" });
        out.append("Set-Cookie", clear(SESSION_COOKIE));
        out.append("Set-Cookie", clear(FLOW_COOKIE));
        return new Response(null, { status: 204, headers: out });
      }
    }
    return current ? { user: "fxleyu", csrf: current.csrf } : null;
  } catch {
    return apiError(503, "\u6682\u65F6\u65E0\u6CD5\u9A8C\u8BC1\u767B\u5F55\u72B6\u6001\uFF0C\u8BF7\u7A0D\u540E\u5237\u65B0\u9875\u9762\u3002");
  }
}
__name(authenticate, "authenticate");

// src/catalog.js
function fail(message2, status = 400) {
  throw Object.assign(new Error(message2), { status });
}
__name(fail, "fail");
async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(hash, "hash");
var optional = __name((v, n = 250) => {
  if (v == null) return "";
  if (typeof v !== "string" || v.length > n || v.includes("\0")) fail("\u8BF7\u68C0\u67E5\u5B57\u6BB5\u7C7B\u578B\u548C\u957F\u5EA6\u9650\u5236\uFF08\u6700\u591A " + n + " \u5B57\u7B26\uFF09\u3002");
  return v.trim();
}, "optional");
function choice(value, allowed) {
  if (!value) return allowed[0];
  if (!allowed.includes(value)) fail("\u4E0D\u652F\u6301\u7684\u6765\u6E90\u6216\u72B6\u6001\u3002");
  return value;
}
__name(choice, "choice");
var link = __name((url, rule) => {
  if (url && !rule.test(url)) fail("\u8BF7\u68C0\u67E5\u94FE\u63A5\u683C\u5F0F\u3002");
  return url;
}, "link");
var coverPattern = /^\/img\/library\/[\w-]+\.(?:svg|webp|png|jpe?g)$/i;
var jpegPrefix = "data:image/jpeg;base64,";
function privateCover(value) {
  if (typeof value === "string" && value.startsWith(jpegPrefix)) {
    if (value.length > 16e3) fail("\u5C01\u9762\u8D85\u8FC7 16000 \u5B57\u7B26\uFF0C\u8BF7\u7F29\u5C0F\u56FE\u7247\u540E\u91CD\u8BD5\u3002");
    const encoded = value.slice(jpegPrefix.length);
    let bytes;
    try {
      bytes = atob(encoded);
    } catch {
      fail("\u5C01\u9762\u56FE\u7247\u7F16\u7801\u65E0\u6548\u3002");
    }
    if (btoa(bytes) !== encoded || bytes.length < 8 || !bytes.startsWith("\xFF\xD8\xFF") || !bytes.endsWith("\xFF\xD9"))
      fail("\u8BF7\u4F7F\u7528\u6709\u6548\u7684 JPEG \u5C01\u9762\u3002");
    return value;
  }
  const url = optional(value, 1200);
  return coverPattern.test(url) ? url : link(url, /^https:\/\/[a-z0-9.-]+\/[^\s\\]*$/i);
}
__name(privateCover, "privateCover");
function source(data, old) {
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("\u65E0\u6548\u8BB0\u5F55\u3002");
  if (data.source === "weread" || old?.source === "weread") fail("\u5FAE\u4FE1\u8BFB\u4E66\u5185\u5BB9\u4EC5\u5141\u8BB8\u5728\u7EBF\u67E5\u770B\u3002");
  return choice(old?.source || data.source, ["manual", "photo", "file", "history"]);
}
__name(source, "source");
var cleanId = __name((value) => link(optional(value, 100), /^[a-z0-9][a-z0-9_-]*$/i) || crypto.randomUUID(), "cleanId");
// Keep each imported field independent from the owner's original review. An
// intentional edit (including clearing a field) wins over later shelf syncs.
function reviewFields(data, old, restore) {
  const fields = {};
  for (const [name,limit] of [["wereadRatingInfo",1000],["wereadReview",12000]]) {
    const previous = old?.[name] || "";
    const value = Object.hasOwn(data,name) ? optional(data[name],limit) : previous;
    const edited = name + "Edited";
    if (value) fields[name] = value;
    if (old ? old[edited] || value !== previous : restore && data[edited] === true) fields[edited] = true;
  }
  return fields;
}
// Only the shelf importer can supply reading data. Edits can change visibility
// and remove existing entries, never inject content into a synced notebook.
function readingFields(data, old, restore) {
  const fields = {};
  if (old?.wereadSync) fields.wereadSync = old.wereadSync;
  else if (restore && data.wereadSync?.sourcePrivate === true) fields.wereadSync = {sourcePrivate:true};
  if (data.statusManual !== undefined && typeof data.statusManual !== "boolean") fail("请检查阅读状态设置。");
  if (data.statusManual ?? (old && ((old.statusManual ?? old.status === "paused") || old.status !== data.status)))
    fields.statusManual = true;
  else if ((data.statusManual ?? old?.statusManual) === false) fields.statusManual = false;
  const settings = data.wereadSharing ?? old?.wereadSharing;
  if (settings !== undefined) {
    const {highlights, thoughts, stats} = settings;
    if (![highlights, thoughts, stats].every(value => typeof value === "boolean"))
      fail("请检查微信读书公开设置。");
    fields.wereadSharing = {highlights, thoughts, stats};
    if (!stats && (old?.wereadSharing?.statsDeleted || (restore && settings.statsDeleted === true)))
      fields.wereadSharing.statsDeleted = true;
  }
  if (old && data.deleteReadingStats !== undefined && typeof data.deleteReadingStats !== "boolean")
    fail("请检查阅读统计删除选项。");
  if (old && data.deleteReadingStats) {
    fields.wereadSharing = {highlights:false, thoughts:false, ...fields.wereadSharing, stats:false, statsDeleted:true};
  } else if (old?.readingStats) fields.readingStats = old.readingStats;

  const previous = old?.wereadRemoved ?? (restore ? data.wereadRemoved : undefined) ?? [];
  if (!Array.isArray(previous) || previous.some(k => typeof k !== "string" || !/^[a-f0-9]{64}$/.test(k)))
    fail("无效的微信读书删除记录。");
  const removed = new Set(previous);
  const remove = old ? data.removeWereadNotes ?? [] : [];
  if (!Array.isArray(remove)) fail("请检查要删除的微信读书笔记。");
  if (remove.length) {
    const known = new Set(old.wereadNotes?.map(n => n.key));
    for (const key of remove) {
      if (!known.has(key)) fail("要删除的微信读书笔记不在这本书中，请刷新后重试。");
      removed.add(key);
    }
  }
  if (removed.size) fields.wereadRemoved = [...removed];
  if (old?.wereadNotes) fields.wereadNotes = old.wereadNotes.filter(n => !removed.has(n.key));
  return fields;
}
function asBook(data, old = null, restore = false) {
  const linked = old?.source === "weread-shelf" || (!old && restore && data?.source === "weread-shelf");
  const origin = linked ? "weread-shelf" : source(data, old);
  const externalId = linked && old ? old.externalId : optional(data.externalId);
  if (linked && !shelfId.test(externalId)) fail("无效的微信读书书目标识。");
  const id2 = old?.id || cleanId(restore ? data.id : "");
  const slug = old?.slug || (restore && data.slug ? cleanId(data.slug) : "b-" + id2);
  const title = optional(data.title, 400), isbn = normalizeISBN(data.isbn ?? old?.isbn);
  if (!title) fail("\u8BF7\u586B\u5199\u4E66\u540D\u3002");
  if (data.isbn && !isbn) fail("ISBN \u6821\u9A8C\u672A\u901A\u8FC7\uFF0C\u8BF7\u6838\u5BF9\u6216\u7559\u7A7A\u3002");
  const doubanUrl = doubanSubject(data.doubanUrl);
  if (data.doubanUrl && !doubanUrl) fail("\u8BF7\u8F93\u5165\u6B63\u786E\u7684\u8C46\u74E3\u56FE\u4E66\u8BE6\u60C5\u94FE\u63A5\u3002");
  const doubanRating = data.doubanRating == null || data.doubanRating === "" ? null : data.doubanRating;
  const ratingUpdatedAt = doubanRating === null ? "" : optional(data.ratingUpdatedAt, 10);
  if (doubanRating !== null && (!doubanUrl || !Number.isFinite(doubanRating) || doubanRating < 0 || doubanRating > 10 || !/^\d{4}-\d\d-\d\d$/.test(ratingUpdatedAt) || !Number.isFinite(Date.parse(ratingUpdatedAt)) || new Date(ratingUpdatedAt).toISOString().slice(0, 10) !== ratingUpdatedAt))
    fail("\u6709\u8BC4\u5206\u65F6\u9700\u8981\u6709\u6548\u8C46\u74E3\u94FE\u63A5\u30010 \u81F3 10 \u5206\u7684\u6570\u503C\u548C\u6838\u5BF9\u65E5\u671F\u3002");
  const description = optional(data.description, 6e3);
  const sameText = old?.description === description;
  const original = data.descriptionSource ?? (sameText ? old?.descriptionSource : "");
  const matchingLink = !old || old.doubanUrl === doubanUrl || !sameText;
  const descriptionSource = !description ? "" : original === "douban" && doubanUrl && matchingLink ? "douban" : original === "weread" ? "weread" : original === "ai" ? "ai" : original === "manual" || original === "douban" ? "manual" : "";
  const coverUrl = privateCover(data.coverUrl);
  const articleUrl = link(optional(data.articleUrl, 600), /^(?:https:\/\/fxleyu\.github\.io)?\/(?!\/)[^\s\\?#]*$/);
  return {
    id: id2,
    slug,
    // A correction to an existing ISBN leaves the old edition's group.
    ...(old?.workId && (!old.isbn || old.isbn === isbn) ? {workId:old.workId} : {}),
    title,
    author: optional(data.author, 500),
    publisher: optional(data.publisher),
    publishedDate: optional(data.publishedDate, 80),
    isbn,
    category: optional(data.category, 120),
    status: choice(data.status, ["unread", "reading", "finished", "paused", "unknown"]),
    description,
    descriptionSource,
    coverUrl,
    doubanUrl,
    doubanRating,
    ratingUpdatedAt,
    review: optional(data.review, 12e3),
    ...(linked ? reviewFields(data, old, restore) : {}),
    articleUrl,
    location: optional(data.location),
    public: data.public === true,
    source: origin,
    medium: choice(data.medium ?? old?.medium, ["paper", "ebook", "audio"]),
    externalId,
    ...(linked ? readingFields(data, old, restore) : {}),
    createdAt: old?.createdAt || restore && optional(data.createdAt, 40) || (new Date()).toISOString(),
    updatedAt: (new Date()).toISOString()
  };
}
__name(asBook, "asBook");
function asNote(data, old, restore, map) {
  const origin = source(data, old);
  const id2 = old?.id || cleanId(restore ? data.id : "");
  const bookId = data.bookId ? map.get(data.bookId) || cleanId(data.bookId) : "";
  const content = optional(data.content, 6e4), quote = optional(data.quote, 3e4);
  if (!content && !quote) fail("\u7B14\u8BB0\u6B63\u6587\u548C\u4E66\u6458\u4E0D\u80FD\u540C\u65F6\u4E3A\u7A7A\u3002");
  const tags = data.tags || [];
  if (!Array.isArray(tags) || tags.length > 100) fail("\u6807\u7B7E\u683C\u5F0F\u9519\u8BEF\u6216\u8D85\u8FC7 100 \u4E2A\u3002");
  return {
    id: id2,
    bookId,
    content,
    quote,
    title: optional(data.title, 400),
    chapter: optional(data.chapter, 400),
    tags: [...new Set(tags.map((t) => optional(t, 100)).filter(Boolean))],
    source: origin,
    kind: choice(data.kind, ["note", "highlight", "thought"]),
    externalId: optional(data.externalId),
    sourceUrl: link(optional(data.sourceUrl, 1600), /^https:\/\/[a-z0-9.-]+\/[^\s\\]*$/i),
    createdAt: old?.createdAt || restore && optional(data.createdAt, 40) || (new Date()).toISOString(),
    updatedAt: (new Date()).toISOString()
  };
}
__name(asNote, "asNote");
function bookKey(b) {
  // Legacy rows can have an unqualified ISBN/URL as their identity. Derive
  // comparisons from the payload, and qualify new identities for every medium.
  if (b.source === "weread-shelf") return "weread:" + b.externalId;
  const medium = b.medium || "paper";
  if (b.isbn || b.doubanUrl) return medium + ":" + (b.isbn || b.doubanUrl);
  return JSON.stringify([b.title, b.author, b.publisher, b.publishedDate, medium]).normalize("NFKC").toLowerCase().replace(/\s/g, "");
}
__name(bookKey, "bookKey");
// Every writer still works with a hydrated copy. The write triggers replace
// its normalized ISBN by an edition reference within the same SQL statement.
// This also covers WeRead imports, rating refreshes and batched restores.
const editionSchema = [
  `CREATE TABLE IF NOT EXISTS editions (
    id INTEGER PRIMARY KEY,
    isbn TEXT NOT NULL UNIQUE CHECK(length(isbn)=13 AND isbn NOT GLOB '*[^0-9]*' AND substr(isbn,1,3) IN ('978','979'))
  )`,
  "CREATE INDEX IF NOT EXISTS books_by_edition ON books(json_extract(payload,'$.editionId'))",
  // This check runs in the same write as the copy. Concurrent manual/WeRead
  // requests cannot both claim the same medium even with different IDs.
  ...["INSERT","UPDATE OF payload"].map((event,i)=>`CREATE TRIGGER IF NOT EXISTS unique_medium_${i} BEFORE ${event} ON books
    WHEN coalesce(json_extract(NEW.payload,'$.isbn'),'')<>''
      ${i ? "AND coalesce(json_extract(OLD.payload,'$.isbn'),'')=''" : ""}
      AND EXISTS (
        SELECT 1 FROM editions e JOIN books b ON json_extract(b.payload,'$.editionId')=e.id
        WHERE e.isbn=json_extract(NEW.payload,'$.isbn') AND b.id<>NEW.id
          AND coalesce(json_extract(b.payload,'$.medium'),'paper')=coalesce(json_extract(NEW.payload,'$.medium'),'paper')
          ${i ? "AND (json_extract(OLD.payload,'$.editionId') IS NOT e.id OR json_extract(OLD.payload,'$.medium') IS NOT json_extract(NEW.payload,'$.medium'))" : ""}
      )
    BEGIN SELECT RAISE(IGNORE); END`),
  ...["INSERT","UPDATE OF payload"].map((event,i)=>`CREATE TRIGGER IF NOT EXISTS book_edition_${i} AFTER ${event} ON books
    WHEN coalesce(json_extract(NEW.payload,'$.isbn'),'')<>''
    BEGIN
      INSERT INTO editions(isbn) VALUES(json_extract(NEW.payload,'$.isbn')) ON CONFLICT(isbn) DO NOTHING;
      UPDATE books SET
        identity=CASE WHEN json_extract(NEW.payload,'$.source')='weread-shelf' THEN NEW.identity ELSE 'copy:'||NEW.id END,
        payload=json_set(json_remove(NEW.payload,'$.isbn'),'$.editionId',
          (SELECT id FROM editions WHERE isbn=json_extract(NEW.payload,'$.isbn')))
      WHERE id=NEW.id;
    END`),
  // An older Worker sees no ISBN and would overwrite references with blanks.
  // Only an explicit correction from this version supplies the null marker.
  `CREATE TRIGGER IF NOT EXISTS protect_book_edition BEFORE UPDATE OF payload ON books
    WHEN json_extract(OLD.payload,'$.editionId') IS NOT NULL AND json_type(NEW.payload,'$.editionId') IS NULL
      AND coalesce(json_extract(NEW.payload,'$.isbn'),'')=''
    BEGIN SELECT RAISE(ABORT,'missing edition reference'); END`
];
async function ensureEditions(db) {
  if (await db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='protect_book_edition'").first()) return;
  // An upgrade must never delete or renumber a copy. Normalize legacy ISBN-10
  // in JS with the same checksum rules as entry, keeping all old note links.
  const {results} = await db.prepare(`SELECT DISTINCT json_extract(payload,'$.isbn') AS isbn
    FROM books WHERE coalesce(json_extract(payload,'$.isbn'),'')<>''`).all();
  const legacy = results.map(({isbn})=>{
    const normalized = normalizeISBN(isbn);
    if (!normalized) fail("旧藏本中有无法校验的 ISBN，升级已停止，原数据未改动。",409);
    return [isbn,normalized];
  });
  const statements = editionSchema.map(sql=>db.prepare(sql));
  if (legacy.length) statements.push(db.prepare(`UPDATE books AS b SET payload=json_set(b.payload,'$.isbn',json_extract(j.value,'$[1]'))
    FROM json_each(?) AS j WHERE json_extract(b.payload,'$.isbn')=json_extract(j.value,'$[0]')`).bind(JSON.stringify(legacy)));
  await db.batch(statements);
}
const readCopies = `SELECT b.payload,e.isbn FROM books b LEFT JOIN editions e ON e.id=json_extract(b.payload,'$.editionId')`;
function hydrateCopy({payload,isbn}) {
  const item=JSON.parse(payload);
  if (item.editionId != null && !isbn) fail("藏本引用的书目不存在，请核对备份。",409);
  delete item.editionId;
  item.isbn=isbn || item.isbn || "";
  return item;
}
var noteKey = __name((n) => hash(JSON.stringify([n.bookId, n.kind, n.chapter, n.content, n.quote])), "noteKey");
async function records(db, table) {
  if (table === "books") return (await db.prepare(readCopies+" ORDER BY b.rowid").all()).results.map(hydrateCopy);
  return (await db.prepare("SELECT payload FROM notes ORDER BY rowid").all()).results.map(row=>JSON.parse(row.payload));
}
__name(records, "records");
// Each statement binds a single array of [identity, record] pairs. Size it in
// UTF-8 bytes so long notes and non-ASCII titles stay below D1's value limit.
function insertGroups(db, statements, sql) {
  const encoder = new TextEncoder();
  const maxBytes = 1_500_000;
  let rows = [], bytes = 2; // brackets
  function flush() {
    if (!rows.length) return;
    statements.push(db.prepare(sql).bind("[" + rows.join(",") + "]"));
    rows = [];
    bytes = 2;
  }
  function add(identity, record) {
    const row = JSON.stringify([identity, record]);
    const size = encoder.encode(row).byteLength;
    if (size + 2 > maxBytes) fail("单条记录过大，请缩减后重试。", 413);
    if (bytes + size + 1 > maxBytes) flush();
    bytes += size + Number(rows.length > 0);
    rows.push(row);
  }
  return { add, flush };
}
// A full backup is opt-in. Never copy arbitrary fields from a file into a book.
function restoreReading(b, entry) {
  if (b.source !== "weread-shelf") return;
  const validDate = s => typeof s === "string" && s.length <= 40 && Number.isFinite(Date.parse(s));
  if (typeof entry.wereadSync?.sourcePrivate === "boolean") b.wereadSync = {sourcePrivate:entry.wereadSync.sourcePrivate};
  if (entry.wereadNotes != null) {
    const seen = new Set(b.wereadRemoved);
    if (!Array.isArray(entry.wereadNotes)) fail("微信笔记格式错误。");
    b.wereadNotes = entry.wereadNotes.map(n => {
      if (!n || !["highlight","thought"].includes(n.kind) || typeof n.key !== "string" ||
          !/^[a-f0-9]{64}$/.test(n.key) || seen.has(n.key) || (n.createdAt !== "" && !validDate(n.createdAt)))
        fail("微信笔记标识或时间无效，或包含已删除的记录。");
      seen.add(n.key);
      const quote = n.kind === "highlight" ? optional(n.quote,30000) : "";
      const content = n.kind === "thought" ? optional(n.content,60000) : "";
      if (!quote && !content) fail("微信笔记内容为空。");
      return {key:n.key,kind:n.kind,chapter:optional(n.chapter,400),quote,content,createdAt:n.createdAt};
    });
  }
  if (new TextEncoder().encode(JSON.stringify([b.wereadNotes || [], b.wereadRemoved || []])).length > 1200000)
    fail("单书微信笔记过大。",413);
  if (entry.readingStats != null && !b.wereadSharing?.statsDeleted) {
    const {progress,readTime,lastReadAt,syncedAt} = entry.readingStats;
    const valid = (v, max) => v === null || (Number.isSafeInteger(v) && v >= 0 && v <= max);
    if (!validDate(syncedAt) || !valid(progress,100) || !valid(readTime,Number.MAX_SAFE_INTEGER) || !valid(lastReadAt,253402271999))
      fail("单书阅读统计格式错误。");
    b.readingStats = {progress,readTime,lastReadAt,syncedAt};
  }
}

async function insert(db, books, notes2, restore = false, {preview=false, full=false, includeId=false} = {}) {
  const max = restore ? 5000 : 100;
  if (![books, notes2].every((a) => Array.isArray(a) && a.length <= max)) fail("\u8BF7\u68C0\u67E5\u6570\u636E\u683C\u5F0F\uFF0C\u5355\u6279\u6700\u591A " + max + " \u6761\u3002");
  if (!books.length && !notes2.length) fail("\u6CA1\u6709\u53EF\u5BFC\u5165\u7684\u6570\u636E\u3002");
  const existing = await records(db, "books");
  const byId = new Map(existing.map(b => [b.id,b])), blocked = new Set();
  const plan = {books:0,notes:0,duplicates:0,conflicts:[],copies:0,stats:0};
  const used = new Map(), remap = new Map(), statements = [];
  const bookRows = insertGroups(db, statements, `INSERT INTO books(id,slug,identity,payload)
    SELECT json_extract(value,'$[1].id'), json_extract(value,'$[1].slug'),
           json_extract(value,'$[0]'), json_extract(value,'$[1]')
    FROM json_each(?) RETURNING id`);
  const noteRows = insertGroups(db, statements, `INSERT INTO notes(id,identity,book_id,payload)
    SELECT json_extract(value,'$[1].id'), json_extract(value,'$[0]'),
           nullif(json_extract(value,'$[1].bookId'),''), json_extract(value,'$[1]')
    FROM json_each(?) WHERE 1 ON CONFLICT DO NOTHING RETURNING id`);
  const keys = b => ["id:" + b.id, "slug:" + b.slug, "key:"+bookKey(b),
    ...(b.isbn ? ["format:"+b.medium+":"+b.isbn] : [])];
  const knownSubjects = new Map();
  const additions = [], restoredGroups = new Map();
  const remember = b => {
    keys(b).forEach(k=>used.set(k,b.id));
    if (b.source!=="weread-shelf" && b.doubanUrl) knownSubjects.set(b.medium+":"+b.doubanUrl,b.id);
  };
  existing.forEach(remember);
  for (const entry of books) {
    const b = asBook(entry, null, restore);
    if (full) restoreReading(b, entry);
    if (restore && entry.workId != null && (typeof entry.workId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entry.workId)))
      fail("备份中的藏本关联标识无效。");
    const hits = new Set(keys(b).map((key2) => used.get(key2)).filter(Boolean));
    // An ISBN outranks Douban. A fallback subject only identifies an edition
    // if at least one side lacks the ISBN.
    if (b.source!=="weread-shelf" && b.doubanUrl) {
      const match=knownSubjects.get(b.medium+":"+b.doubanUrl);
      if (match && (!b.isbn || !byId.get(match).isbn)) hits.add(match);
    }
    if (hits.size > 1) fail("\u4E66\u76EE\u6807\u8BC6\u4E0E\u591A\u4E2A\u7248\u672C\u51B2\u7A81\uFF0C\u672A\u5BFC\u5165\u3002", 409);
    const target = [...hits][0] || b.id;
    if (restore && entry.id) {
      if (remap.has(entry.id)) fail("\u91CD\u590D\u7684\u5907\u4EFD\u6807\u8BC6\u3002");
      remap.set(entry.id, target);
    }
    if (hits.size) {
      const match = byId.get(target);
      if (bookKey(match) !== bookKey(b) || match.public !== b.public) {
        plan.conflicts.push({title:b.title, existing:match.title});
        if (entry.id) blocked.add(entry.id);
      } else plan.duplicates++;
      continue;
    }
    plan.books++;
    plan.copies += b.wereadNotes?.length || 0;
    if (b.readingStats) plan.stats++;
    byId.set(b.id,b);
    remember(b);
    additions.push(b);
    if (restore && entry.workId) {
      if (!restoredGroups.has(entry.workId)) restoredGroups.set(entry.workId, []);
      restoredGroups.get(entry.workId).push(b);
    }
  }
  // Backup IDs describe relations only within the new rows in this file.
  // They cannot attach a restored book to an existing group in the library.
  for (const members of restoredGroups.values()) {
    if (members.length < 2) continue;
    const workId = crypto.randomUUID();
    for (const b of members) b.workId = workId;
  }
  for (const b of additions) bookRows.add(bookKey(b), b);
  bookRows.flush();
  const noteIds = new Map(), identities = new Set();
  if (preview) {
    for (const {id,identity} of (await db.prepare("SELECT id,identity FROM notes").all()).results) {
      noteIds.set(id,identity);
      identities.add(identity);
    }
  }
  for (const entry of notes2) {
    if (blocked.has(entry.bookId)) {
      plan.conflicts.push({title:entry.title || "关联笔记",existing:"关联图书冲突"});
      continue;
    }
    const n = asNote(entry, null, restore, remap);
    if (n.bookId && !used.has("id:" + n.bookId)) fail("\u627E\u4E0D\u5230\u7B14\u8BB0\u5173\u8054\u7684\u4E66\uFF0C\u8BF7\u68C0\u67E5\u5907\u4EFD\u3002");
    const key = await noteKey(n);
    if (preview) {
      if (noteIds.has(n.id) && noteIds.get(n.id) !== key) plan.conflicts.push({title:n.title || "笔记", existing:"同标识的不同笔记"});
      else if (noteIds.has(n.id) || identities.has(key)) plan.duplicates++;
      else { plan.notes++; noteIds.set(n.id,key); identities.add(key); }
    }
    noteRows.add(key, n);
  }
  noteRows.flush();
  if (preview) return plan;
  // The whole merge must commit together, including links to newly added books.
  const result = statements.length ? await db.batch(statements) : [];
  // D1 counts the edition trigger's writes in meta.changes. Only rows of
  // the actual INSERT count as new copies or notes.
  const added = result.reduce((sum, r) => sum + (r.results?.length ?? r.meta.changes), 0);
  return { added, skipped: books.length + notes2.length - added,
    ...(includeId && books.length === 1 && added === 1 ? {id:additions[0].id} : {}) };
}
__name(insert, "insert");
async function includeBooks(db, body) {
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 5000 || Object.keys(body).length !== 1 ||
      ids.some(id => typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(id)) || new Set(ids).size !== ids.length)
    fail("请选择 1 至 5000 本不同的藏书。");
  // Only a JSON boolean true enters a snapshot. Guard privacy at write time and
  // keep concurrent changes to the other fields, including synced annotations.
  const result = await db.prepare(`UPDATE books
    SET payload=json_set(payload, '$.public', json('true'), '$.updatedAt', ?)
    WHERE id IN (SELECT value FROM json_each(?))
      AND json_type(payload)='object'
      AND json_type(payload,'$.public') IS NOT 'true'
      AND json_extract(payload,'$.source') IS NOT 'weread'
      AND coalesce(json_extract(payload,'$.wereadSync.sourcePrivate'),0)=0`)
    .bind(new Date().toISOString(), JSON.stringify(ids)).run();
  const added = result.meta.changes;
  return {added, skipped:ids.length-added};
}
// ISBN defines a single edition. A confirmed work can span multiple editions,
// and an old library can contain work links on just one of its copies.
const editionKey = b => b.isbn ? 'isbn:'+b.isbn : 'copy:'+b.id;
function workGroups(books) {
  const parent = new Map();
  function root(key) {
    let current=key;
    while (parent.has(current)) current=parent.get(current);
    if (current!==key) parent.set(key,current);
    return current;
  }
  for (const b of books) {
    if (!b.workId) continue;
    const edition=root(editionKey(b)), work=root('work:'+b.workId);
    if (edition!==work) parent.set(edition,work);
  }
  const groups = new Map();
  for (const b of books) {
    const key=root(editionKey(b));
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(b);
  }
  return [...groups.values()];
}
async function groupBooks(db, body, unlink) {
  const {ids, versions} = body || {};
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 5000 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(id)) ||
      !Array.isArray(versions) || versions.length !== ids.length || Object.keys(body).length !== 2 ||
      versions.some(v => typeof v !== "string" || v.length > 40))
    fail("请选择至少两个不同的藏本，并核对全部关联藏本。");
  const conflict="藏本或关联关系已变化，请刷新后重新选择完整的藏本组。";
  const {results:rows}=await db.prepare(`SELECT b.id,e.isbn,json_extract(b.payload,'$.workId') AS workId
    FROM books b LEFT JOIN editions e ON e.id=json_extract(b.payload,'$.editionId')
    WHERE b.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all();
  if (rows.length!==ids.length) fail(conflict,409);
  if (new Set(rows.map(editionKey)).size===1) fail("同一 ISBN 的藏本属于同一书目，不能拆分或重复关联。",409);
  if (unlink !== (workGroups(rows).length===1)) fail(conflict,409);
  const stamp = new Date();
  const used = new Set(versions);
  while (used.has(stamp.toISOString())) stamp.setTime(stamp.getTime()+1);
  const first=editionKey(rows.find(b=>b.id===ids[0]));
  const rest=rows.filter(b=>editionKey(b)!==first);
  const detachAll=unlink && new Set(rest.map(editionKey)).size===1;
  const keepId=unlink && rest.find(b=>b.workId)?.workId || crypto.randomUUID();
  const keep=new Set(rest.map(b=>b.id));
  const members=ids.map((id,i)=>[id,versions[i],!unlink||(!detachAll&&keep.has(id))?keepId:null]);
  // Verify completeness under both relationships at write time. In particular,
  // a concurrent import of the same ISBN must invalidate a pending selection.
  const result = await db.prepare(`WITH selected AS MATERIALIZED (
      SELECT b.id, json_extract(b.payload,'$.workId') AS work, json_extract(b.payload,'$.editionId') AS edition,
        json_extract(j.value,'$[2]') AS nextWork
      FROM json_each(?) AS j JOIN books AS b ON b.id=json_extract(j.value,'$[0]')
      WHERE coalesce(json_extract(b.payload,'$.updatedAt'),'')=json_extract(j.value,'$[1]')
        AND json_extract(b.payload,'$.source') IS NOT 'weread'
    ), eligible AS MATERIALIZED (
      SELECT count(*)=? AND NOT EXISTS (
        SELECT 1 FROM books WHERE id NOT IN (SELECT id FROM selected)
          AND (json_extract(payload,'$.workId') IN (SELECT work FROM selected)
            OR json_extract(payload,'$.editionId') IN (SELECT edition FROM selected))
      ) AS ok FROM selected
    )
    UPDATE books SET payload=json_set(
      CASE WHEN selected.nextWork IS NULL THEN json_remove(books.payload,'$.workId')
        ELSE json_set(books.payload,'$.workId',selected.nextWork) END,'$.updatedAt',?)
    FROM selected WHERE books.id=selected.id AND (SELECT ok FROM eligible)`)
    .bind(JSON.stringify(members),ids.length,stamp.toISOString()).run();
  if (result.meta.changes !== ids.length) fail(conflict,409);
  return {ok:true};
}
async function change(db, table, id2, body, method) {
  const prev = await db.prepare(table==="books" ? readCopies+" WHERE b.id=?" : "SELECT payload FROM notes WHERE id=?").bind(id2).first();
  if (!prev) fail("\u8BB0\u5F55\u4E0D\u5B58\u5728\u3002", 404);
  const old = table==="books" ? hydrateCopy(prev) : JSON.parse(prev.payload);
  let update;
  if (method === "DELETE") update = db.prepare("DELETE FROM " + table + " WHERE id=? AND payload=?").bind(id2, prev.payload);
  else {
    if (body.updatedAt && old.updatedAt !== body.updatedAt) fail("\u8BB0\u5F55\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5\u3002", 409);
    if (table === "books") {
      const b = asBook(body, old);
      // Only the persisted payload needs an explicit detach marker. Do not
      // accept edition IDs from a client, or pass them to copy matching.
      const payload = old.isbn && !b.isbn ? {...b, editionId:null} : b;
      // A legacy identity may lack the medium, or only index the ISBN. Check
      // both identifiers in the same statement when changing the edition.
      const check = (b.isbn || b.doubanUrl) &&
        (old.isbn !== b.isbn || old.doubanUrl !== b.doubanUrl || old.medium !== b.medium);
      const overlap = ` AND NOT EXISTS (
        SELECT 1 FROM books AS other LEFT JOIN editions e ON e.id=json_extract(other.payload,'$.editionId') WHERE other.id<>?
          AND coalesce(json_extract(other.payload,'$.medium'),'paper')=?
          AND (e.isbn=? OR ((e.id IS NULL OR ? IS NULL) AND json_extract(other.payload,'$.doubanUrl')=?)))`;
      update = db.prepare("UPDATE books SET identity=?,payload=? WHERE id=? AND payload=?" + (check ? overlap : ""))
        .bind(bookKey(b), JSON.stringify(payload), id2, prev.payload, ...(check ? [id2,b.medium,b.isbn||null,b.isbn||null,b.doubanUrl||null] : []));
    } else {
      const n = asNote(body, old, false, new Map());
      update = db.prepare("UPDATE notes SET identity=?,book_id=?,payload=? WHERE id=? AND payload=?").bind(await noteKey(n), n.bookId || null, JSON.stringify(n), id2, prev.payload);
    }
  }
  const result = table==="books" && old.isbn ? (await db.batch([update,
    db.prepare(`DELETE FROM editions WHERE isbn=? AND NOT EXISTS
      (SELECT 1 FROM books WHERE json_extract(payload,'$.editionId')=editions.id)`).bind(old.isbn)
  ]))[0] : await update.run();
  if (!result.meta.changes) fail("记录已变化，或此载体已在馆内。请刷新后核对。",409);
  return { ok: true };
}
__name(change, "change");
// Only a confirmed release writes to the public database. Preview uses the same
// content digest, so a changed cover requires a new preview before publication.
async function resolveCovers(rows, db, pending) {
  const exists = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='publication_covers'").first();
  const cached = new Map();
  if (exists) {
    const { results } = await db.prepare("SELECT source_hash, path FROM publication_covers").all();
    for (const row of results) cached.set(row.source_hash, row.path);
  }
  const paths = new Map();
  async function resolve(book) {
    const url = book.coverUrl;
    if (!url || coverPattern.test(url)) return;
    const upload = url.startsWith(jpegPrefix);
    // Do not fetch arbitrary URLs, including links containing credentials.
    if (!upload && !catalogCover(url)) return;
    const source = await hash(url);
    let path = cached.get(source);
    if (!path && !pending) {
      // Status checks must never download images or block the library on a provider.
      paths.set(url,"pending");
      return;
    }
    if (!path) {
      let bytes;
      if (upload) {
        const data = privateCover(url).slice(jpegPrefix.length);
        bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      } else {
        const request = new Request("https://fxleyu-library-admin.fxleyu.workers.dev/api/cover?url=" + encodeURIComponent(url));
        const res = await coverResponse(request);
        if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
      }
      const ext = bytes && ({"image/jpeg":"jpg", "image/png":"png", "image/webp":"webp"})[mime(bytes)];
      if (!ext || bytes.length > 2000000) fail("《" + book.title + "》的封面不可用或超过 2 MB，请重试或更换封面。", 422);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const id = Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
      path = "/library/covers/" + id + "." + ext;
      cached.set(source, path);
      pending.set(path, {source, bytes});
    }
    paths.set(url, path);
  }
  const unique = [...new Map(rows.map(b => [b.coverUrl, b])).values()];
  for (let i = 0; i < unique.length; i += 4) await Promise.all(unique.slice(i, i + 4).map(resolve));
  return paths;
}
// D1 serializes binary bindings as arrays of numbers. Limit the input to
// each batch *before* calling bind(). A valid larger image travels alone.
function planCovers(pending) {
  const groups=[];
  let batch=[], bytes=0, total=0;
  // Downloads finish in arbitrary order. Group by size so a preview and
  // its unchanged submission always report the same number of batches.
  const covers=[...pending].sort((a,b)=>b[1].bytes.byteLength-a[1].bytes.byteLength);
  for (const [path,{source,bytes:art}] of covers) {
    if (batch.length && (bytes+art.byteLength>1_000_000 || batch.length>=64)) {
      groups.push(batch);
      batch=[];
      bytes=0;
    }
    batch.push({path,source,art});
    bytes+=art.byteLength;
    total+=art.byteLength;
  }
  if (batch.length) groups.push(batch);
  return {groups, summary:{count:pending.size,bytes:total,batches:groups.length}};
}
const stageSchema=`CREATE TABLE IF NOT EXISTS publication_cover_stage(
  token TEXT NOT NULL, path TEXT NOT NULL, source_hash TEXT NOT NULL, bytes BLOB NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY(token,path))`;

function releaseFailure(error, step, summary, batch) {
  // D1 errors may include bound values. Never log raw errors, titles or URLs.
  const text=String(error?.message || "")+" "+String(error?.cause || "");
  const reason=/too large|too big|413|memory|bytes/i.test(text) ? "size" :
    /too many|quota|rate limit/i.test(text) ? "quota" :
    /timed? ?out/i.test(text) ? "timeout" : "database";
  const ref=crypto.randomUUID().slice(0,8);
  console.error(JSON.stringify({event:"library.release",ref,step,reason,batch,...summary}));
  const message=step==="stage" ? "第 "+batch+" / "+summary.batches+" 批封面暂存失败，本次未发布，请重试。" :
    "未能确认书架版本是否写入，请先刷新发布页核对上线状态。";
  fail(message+"（排查码 "+ref+"）",503);
}

async function storeRelease(db, base, next, {groups,summary}) {
  const token=crypto.randomUUID();
  const staged=groups.length>0;
  const discard=()=>db.prepare("DELETE FROM publication_cover_stage WHERE token=?").bind(token);
  let batch=0, step="stage", result;
  try {
    for (const group of groups) {
      batch++;
      const sql=batch===1 ? [db.prepare(stageSchema),
        db.prepare("DELETE FROM publication_cover_stage WHERE created_at < unixepoch()-3600")] : [];
      for (const {path,source,art} of group) {
        sql.push(db.prepare(`INSERT INTO publication_cover_stage(token,path,source_hash,bytes,created_at)
          VALUES(?,?,?,?,unixepoch())`).bind(token,path,source,art.buffer));
      }
      await db.batch(sql);
    }
    step="commit";
    // The stage is invisible to preview, the snapshot service and rollback.
    // Both version writes must have the same completeness guard. A missing
    // batch must not even overwrite the previously saved rollback version.
    const guard=staged ? "(SELECT count(*) FROM publication_cover_stage WHERE token=?)=?" : "1";
    const args=staged ? [token,summary.count] : [];
    const save=db.prepare(`INSERT OR REPLACE INTO previous_publication(id,version,json)
      SELECT id,version,json FROM publication WHERE id=1 AND version=? AND version<>? AND ${guard}`)
      .bind(base,next.version,...args);
    const commit=db.prepare(`INSERT INTO publication(id,version,json) SELECT 1,?,? WHERE ${guard}
      ON CONFLICT(id) DO UPDATE SET version=excluded.version,json=excluded.json WHERE publication.version=?`)
      .bind(next.version,JSON.stringify(next),...args,base);
    const statements=[save,commit,db.prepare("CREATE TABLE IF NOT EXISTS publication_covers(path TEXT PRIMARY KEY, source_hash TEXT NOT NULL, bytes BLOB NOT NULL)")];
    if (staged) {
      statements.push(db.prepare(`INSERT OR REPLACE INTO publication_covers(path,source_hash,bytes)
        SELECT path,source_hash,bytes FROM publication_cover_stage WHERE token=? AND ${guard}
        AND EXISTS(SELECT 1 FROM publication WHERE id=1 AND version=?)`).bind(token,...args,next.version),discard());
    }
    statements.push(pruneCovers(db,next.version));
    result=await db.batch(statements);
  } catch (error) {
    if (staged) {
      try { await discard().run(); } catch { /* Next staging pass expires orphaned rows. */ }
    }
    releaseFailure(error,step,summary,batch);
  }
  if (!result[1].meta.changes) fail("当前版本已变化或暂存封面不完整，请重新预览。",409);
}

function pruneCovers(db, version) {
  // Keep the previous release usable for rollback. Withdrawn images are never
  // served unless the active release still references them.
  return db.prepare(`DELETE FROM publication_covers WHERE path NOT IN (
    SELECT json_extract(b.value,'$.coverUrl') FROM publication p, json_each(p.json,'$.books') b
    UNION SELECT json_extract(c.value,'$.coverUrl') FROM publication p, json_each(p.json,'$.books') b, json_each(b.value,'$.copies') c
    UNION SELECT json_extract(b.value,'$.coverUrl') FROM previous_publication p, json_each(p.json,'$.books') b
    UNION SELECT json_extract(c.value,'$.coverUrl') FROM previous_publication p, json_each(p.json,'$.books') b, json_each(b.value,'$.copies') c
  ) AND EXISTS (SELECT 1 FROM publication WHERE id=1 AND version=?)`).bind(version);
}
function publishedReview(book) {
  if (book.source !== "weread-shelf") return book.review;
  return [book.review, book.wereadRatingInfo && "微信读书评分\n" + book.wereadRatingInfo,
    book.wereadReview && "我的微信读书评价\n" + book.wereadReview].filter(Boolean).join("\n\n");
}
function publishedReadingStats(stats, audio) {
  const details = [];
  const progress = metric(stats.progress, 100);
  if (!audio && progress !== null) details.push("进度 " + progress + "%");
  const action = audio ? "收听" : "阅读";
  const seconds = metric(stats.readTime);
  if (seconds !== null && !(seconds === 0 && progress > 0)) {
    const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
    const duration = [hours && hours + " 小时", minutes && minutes + " 分钟",
      (seconds % 60 || !seconds) ? seconds % 60 + " 秒" : ""].filter(Boolean).join(" ");
    details.push(action + "时长 " + duration);
  }
  const last = metric(stats.lastReadAt, 253402271999);
  if (last) details.push("上次" + action + " " + new Date((last + 28800) * 1000).toISOString().slice(0,16).replace("T"," ") + "（北京时间）");
  return details.join(" · ");
}
// Keep the snapshot's six-field note format. No remote identifiers, deletion
// keys, sync timestamps or account-level statistics belong in the public DB.
function publishedReading(book) {
  const share = book.wereadSharing;
  if (book.source !== "weread-shelf" || !share) return [];
  const result = [];
  if (share.stats === true && !share.statsDeleted && book.readingStats) {
    const content = publishedReadingStats(book.readingStats, book.medium === "audio");
    if (content) result.push({title:"微信读书阅读统计", chapter:"", kind:"note", content, quote:"", tags:[]});
  }
  for (const n of book.wereadNotes || []) {
    if (n.kind === "highlight" && share.highlights === true)
      result.push({title:"微信读书划线", chapter:n.chapter, kind:n.kind, content:"", quote:n.quote, tags:[]});
    if (n.kind === "thought" && share.thoughts === true)
      result.push({title:"微信读书想法", chapter:n.chapter, kind:n.kind, content:n.content, quote:"", tags:[]});
  }
  return result;
}
// Keep a single catalog entry per ISBN. Each additional holding has its own
// public fields and slug, and inherits only the ISBN of the first visible copy.
function packEditions(copies) {
  const editions=new Map(), records=[];
  for (const copy of copies) {
    const existing=copy.isbn && editions.get(copy.isbn);
    if (!existing) {
      const record={...copy};
      records.push(record);
      if (record.isbn) editions.set(record.isbn,record);
    } else {
      if (!existing.workSlug || existing.workSlug!==copy.workSlug) fail("同一 ISBN 的藏本关联不一致，请刷新后核对。",409);
      const {isbn,...extra}=copy;
      (existing.copies??=[]).push(extra);
    }
  }
  return records;
}
function releaseCopies(records) {
  return records.flatMap(({copies,...first})=>[first,...(copies||[]).map(copy=>({...copy,isbn:first.isbn}))]);
}
async function snapshot(rows, notes, db, pending) {
  const selected = rows.filter(b => b.public === true && b.source !== "weread");
  const covers = await resolveCovers(selected, db, pending);
  const books = packEditions(publicBooks(selected,notes,covers));
  const value = JSON.stringify(books);
  if (new TextEncoder().encode(value).length > 1800000) {
    const sizes = books.map(b=>({title:b.title,bytes:new TextEncoder().encode(JSON.stringify(b)).length}));
    const largest = sizes.sort((a,b)=>b.bytes-a.bytes).slice(0,3).map(b=>"《"+b.title+"》约 "+Math.ceil(b.bytes/1000)+" KB");
    fail("公开数据超过 1.8 MB。请先检查笔记与简介篇幅较大的书，如 "+largest.join("、")+"。",413);
  }
  return { version:await hash(value), books };
}
function publicBooks(selected, notes, covers) {
  // Use only public slugs. Withdrawing a copy cannot leave behind its private
  // ID, slug or even the existence of a group with only one visible member.
  const primary = new Map();
  for (const copies of workGroups(selected)) {
    if (copies.length<2) continue;
    const slug=copies.map(b=>b.slug).sort()[0];
    for (const b of copies) primary.set(b.slug,slug);
  }
  const linked = new Map();
  for (const n of notes) {
    if (!n.bookId || n.source === "weread") continue;
    if (!linked.has(n.bookId)) linked.set(n.bookId, []);
    linked.get(n.bookId).push({
      title: n.title || "", chapter: n.chapter || "", kind: n.kind || "note", content: n.content || "", quote: n.quote || "", tags: n.tags || []
    });
  }
  return selected.sort((a, b) => a.source === "history" ? b.source === "history" ? 0 : 1 : b.source === "history" ? -1 : b.createdAt.localeCompare(a.createdAt)).map(b => ({
    slug: b.slug, title: b.title, author: b.author, publisher: b.publisher,
    publishedDate: b.publishedDate, isbn: b.isbn, category: b.category, status: b.status,
    description: b.description, coverUrl: coverPattern.test(b.coverUrl) ? b.coverUrl : covers.get(b.coverUrl) || "",
    doubanUrl: b.doubanUrl, doubanRating: b.doubanRating, ratingUpdatedAt: b.ratingUpdatedAt,
    review: publishedReview(b), articleUrl: b.articleUrl, medium: b.medium || "paper", location: b.location || "",
    notes: [...(linked.get(b.id) || []), ...publishedReading(b)],
    ...(primary.has(b.slug) ? {workSlug:primary.get(b.slug)} : {})
  }));
}

// Compare the private draft with the last submission and the actual Pages build.
// If an older live version has expired from history, visibility remains unknown.
async function publicationStatus(env) {
  const [liveVersion,current,rows,notes] = await Promise.all([
    online(),env.PUBLIC_DB.prepare("SELECT version,json FROM publication WHERE id=1").first(),
    records(env.DB,"books"),records(env.DB,"notes")
  ]);
  const version = current?.version || "";
  const submitted = current ? releaseCopies(JSON.parse(current.json).books) : [];
  let live = liveVersion && liveVersion === version ? submitted : null;
  if (liveVersion && !live) {
    const previous = await env.PUBLIC_DB.prepare("SELECT json FROM previous_publication WHERE id=1 AND version=?").bind(liveVersion).first();
    if (previous) live = releaseCopies(JSON.parse(previous.json).books);
  }
  const selected = rows.filter(b=>b.public === true && b.source !== "weread");
  const draft = releaseCopies(packEditions(publicBooks(selected, notes, await resolveCovers(selected,env.PUBLIC_DB,null))));
  const submittedBySlug = new Map(submitted.map(b=>[b.slug,JSON.stringify(b)]));
  const changed = draft.filter(b=>submittedBySlug.get(b.slug)!==JSON.stringify(b)).map(b=>b.slug);
  return {version, liveVersion, submitted:[...submittedBySlug.keys()], live:live?.map(b=>b.slug) ?? null, changed};
}

async function requestBuild(token) {
  try {
    const response = await fetch("https://api.github.com/repos/fxleyu/fxleyu.github.io/actions/workflows/pages.yml/dispatches", {
      method:"POST", redirect:"error", signal:AbortSignal.timeout(5000),
      headers:{"User-Agent":"fxleyu-library-admin","Content-Type":"application/json",Accept:"application/vnd.github+json",
        Authorization:"Bearer "+token},
      body:JSON.stringify({ref:"master"})
    });
    return response.ok ? "requested" : "unconfirmed";
  } catch { return "unconfirmed"; }
}

async function release(env, body, rollback = false) {
  const current = await env.PUBLIC_DB.prepare("SELECT version,json FROM publication WHERE id=1").first();
  const pending = new Map();
  const rows = await records(env.DB,"books");
  let next;
  if (rollback) {
    const previous = await env.PUBLIC_DB.prepare("SELECT version,json FROM previous_publication WHERE id=1").first();
    if (!previous) fail("\u76EE\u524D\u6CA1\u6709\u53EF\u6062\u590D\u7684\u516C\u5F00\u7248\u672C\u3002", 404);
    next = JSON.parse(previous.json);
    if (!current || next.version !== previous.version || await hash(JSON.stringify(next.books)) !== next.version)
      fail("\u4E0A\u4E2A\u7248\u672C\u6821\u9A8C\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u6062\u590D\u3002", 409);
  } else next = await snapshot(rows, await records(env.DB, "notes"), env.PUBLIC_DB, pending);
  const sourcePrivate = new Set(rows.filter(b=>b.wereadSync?.sourcePrivate).map(b=>b.slug));
  const copies=releaseCopies(next.books);
  const plan=planCovers(pending);
  const conflicts = copies.filter(b=>sourcePrivate.has(b.slug)).map(b=>b.slug);
  if (!body) {
    const before = new Map((current ? releaseCopies(JSON.parse(current.json).books) : []).map(b=>[b.slug,b]));
    const changes = [];
    const diff = {added:0,changed:0,removed:0};
    for (const b of copies) {
      const old = before.get(b.slug);
      before.delete(b.slug);
      if (!old) {
        diff.added++;
        changes.push({kind:"added",slug:b.slug});
        continue;
      }
      const fields = [...new Set([...Object.keys(old),...Object.keys(b)])].filter(k=>JSON.stringify(b[k])!==JSON.stringify(old[k]));
      if (fields.length) {
        diff.changed++;
        changes.push({kind:"changed",slug:b.slug,fields,old:Object.fromEntries(fields.map(k=>[k,old[k] ?? null]))});
      }
    }
    for (const old of before.values()) { diff.removed++; changes.push({kind:"removed",slug:old.slug,old}); }
    return { ...next, books:copies, baseVersion:current?.version || "", diff, changes, conflicts,
      bytes:new TextEncoder().encode(JSON.stringify(next.books)).length, coverPlan:plan.summary };
  }
  if (conflicts.length && JSON.stringify(body.confirmPrivate) !== JSON.stringify(conflicts))
    fail("请重新核对在微信读书中设为私密的书。",409);
  if ((rollback || body.baseVersion !== void 0) && body.baseVersion !== (current?.version || "")) fail("\u5DF2\u6709\u65B0\u7248\u672C\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8\u3002", 409);
  if (body.version !== next.version) fail("\u4E66\u67B6\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8\u3002", 409);
  await storeRelease(env.PUBLIC_DB,current?.version || "",next,plan);
  const build = next.version !== current?.version && env.GITHUB_DISPATCH_TOKEN
    ? await requestBuild(env.GITHUB_DISPATCH_TOKEN) : null;
  return {version:next.version, count:copies.length, ...(build ? {build} : {})};
}
__name(release, "release");

// src/subject.js
var maxBytes = 1024 * 1024;
var validURL = __name((value) => typeof value === "string" && value !== "" && doubanSubject(value) === value, "validURL");
var entities = {
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lt: "<",
  gt: ">",
  middot: "\xB7",
  ldquo: "\u201C",
  rdquo: "\u201D",
  lsquo: "\u2018",
  rsquo: "\u2019",
  hellip: "\u2026",
  mdash: "\u2014",
  ndash: "\u2013"
};
var unavailable = /登录豆瓣|豆瓣登录|登录验证|身份验证|安全验证|访问验证|验证码|异常请求|请求异常|访问异常|访问受限|禁止访问|请求过于频繁|页面不存在|条目不存在|captcha|access denied|forbidden/i;
function plain(value = "") {
  return value.replace(/<[^>]+>/g, "").replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (raw, name) => {
    if (name[0] !== "#") return entities[name.toLowerCase()] ?? raw;
    const code = Number(name[1].toLowerCase() === "x" ? "0x" + name.slice(2) : name.slice(1));
    return code > 0 && code <= 1114111 && !(code >= 55296 && code <= 57343) ? String.fromCodePoint(code) : "";
  }).replace(/\s+/g, " ").trim();
}
__name(plain, "plain");
function attributes(tag) {
  const values2 = Object.create(null);
  for (const attr of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/g)) {
    values2[attr[1].toLowerCase()] = plain(attr[2] ?? attr[3] ?? attr[4]);
  }
  return values2;
}
__name(attributes, "attributes");
var cover = __name((value) => isDoubanCover(value) ? value : "", "cover");
function introText(value) {
  if (typeof value !== "string") return "";
  const text3 = value.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "").replace(/<a\b[^>]*>\s*[（(]?\s*(?:展开|收起|显示全部|更多)\s*[）)]?\s*<\/a\s*>/gi, "").split(/<br\b[^>]*>|<\/(?:p|div)\s*>|\r?\n/gi).map((line) => plain(line).replace(/[\u0000-\u001f\u200b\uFEFF]/g, "")).filter(Boolean).join("\n");
  if (/^(?:[.·…\s-]+|暂无(?:相关)?(?:内容)?(?:简介|介绍|信息|资料)?|未提供(?:简介)?)[。！!]*$/.test(text3)) return "";
  return text3.slice(0, 6e3).replace(/[\ud800-\udbff]$/, "").trim();
}
__name(introText, "introText");
function innerDiv(html, start) {
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 1, match;
  while (match = tags.exec(html)) {
    depth += match[0][1] === "/" ? -1 : 1;
    if (!depth) return html.slice(start, match.index);
  }
  return "";
}
__name(innerDiv, "innerDiv");
function contentIntro(page) {
  const heading = /<h([2-4])\b[^>]*>([\s\S]{0,500}?)<\/h\1\s*>/gi;
  let found = false;
  for (const match of page.matchAll(heading)) {
    if (plain(match[2]).replace(/[\s·•.：:]/g, "") !== "\u5185\u5BB9\u7B80\u4ECB") continue;
    page = page.slice(match.index + match[0].length).split(/<h[1-6]\b/i, 1)[0];
    found = true;
    break;
  }
  const root = /<div\b[^>]*\bid\s*=\s*["']link-report["'][^>]*>/i.exec(page);
  if (root) {
    if (!found && /<h[2-4]\b/i.test(page.slice(0, root.index))) return "";
    page = innerDiv(page, root.index + root[0].length);
  } else if (!found) return "";
  let expanded = false, first2 = "";
  for (const match of page.matchAll(/<(span|div)\b[^>]*>/gi)) {
    const classes = (attributes(match[0]).class || "").split(/\s+/);
    if (match[1].toLowerCase() === "span") {
      if (classes.includes("all")) expanded = true;
      continue;
    }
    if (!classes.includes("intro") || !expanded && first2) continue;
    const text3 = introText(innerDiv(page, match.index + match[0].length));
    if (expanded && text3) return text3;
    if (!first2) first2 = text3;
  }
  return first2;
}
__name(contentIntro, "contentIntro");
function parseRating(value) {
  return /^(?:[0-9](?:\.\d)?|10(?:\.0)?)$/.test(value) ? Number(value) : null;
}
function structuredBook(html, url, title, isbn) {
  const result = {};
  for (const [, literal] of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    if (literal.length > 12e4) continue;
    let data;
    try {
      data = JSON.parse(literal);
    } catch {
      continue;
    }
    for (const book2 of Array.isArray(data) ? data : [data]) {
      if (book2?.["@type"] !== "Book" || book2.url && doubanSubject(book2.url) !== url) continue;
      const code = normalizeISBN(book2.isbn);
      if (isbn && code && isbn !== code) continue;
      const identified = Boolean(book2.url || isbn && code === isbn);
      if (!identified && book2.name !== title) continue;
      if (identified) result.description ||= introText(book2.description);
      const rating = book2.aggregateRating;
      if (identified && rating?.["@type"] === "AggregateRating" && String(rating.bestRating) === "10" &&
          ["string","number"].includes(typeof rating.ratingValue)) {
        result.rating ??= parseRating(String(rating.ratingValue).trim());
      }
      for (const raw of Array.isArray(book2.image) ? book2.image : [book2.image]) {
        result.coverUrl ||= cover(typeof raw === "string" ? raw : raw?.url);
      }
    }
  }
  return result;
}
__name(structuredBook, "structuredBook");
function parseSubject(html, url) {
  if (!validURL(url) || typeof html !== "string" || html.length > maxBytes) return null;
  const source2 = html.replace(/<!--[\s\S]*?-->/g, "");
  const page = source2.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const heading = plain(page.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  if (unavailable.test(heading) || /^(?:登录|豆瓣\s*[-·]\s*登录)/.test(heading) || /<(?:form|iframe)\b[^>]*(?:captcha|sec\.douban\.com|accounts\.douban\.com\/(?:passport\/)?login)/i.test(page)) return null;
  const meta = Object.create(null);
  let linked = false;
  for (const [tag] of page.matchAll(/<(?:link|meta)\b[^>]*>/gi)) {
    const attr = attributes(tag);
    if (attr["http-equiv"]?.toLowerCase() === "refresh") return null;
    const field2 = (attr.property || attr.name || "").toLowerCase();
    const canonical = attr.rel?.toLowerCase().split(/\s+/).includes("canonical");
    if (canonical || field2 === "og:url") {
      if (doubanSubject(canonical ? attr.href : attr.content) !== url) return null;
      linked = true;
    }
    if (field2 && attr.content && !meta[field2]) meta[field2] = attr.content;
  }
  if (meta["og:type"] && !/^books?(?:\.book)?$/i.test(meta["og:type"])) return null;
  const shown = plain(page.match(/<(?:span|h1)\b[^>]*\bproperty\s*=\s*["']v:itemreviewed["'][^>]*>([\s\S]*?)<\/(?:span|h1)>/i)?.[1]);
  const title = shown || meta["og:title"];
  const info = page.match(/<div\b[^>]*\bid\s*=\s*["']info["'][^>]*>([\s\S]*?)<\/div\s*>/i)?.[1];
  if (!title || unavailable.test(title) || !linked && !(shown && info)) return null;
  const fields = Object.create(null);
  for (const line of (info || "").split(/<br\b[^>]*>/i)) {
    const match = /^([^:：]{1,15})\s*[:：]\s*(.+)$/.exec(plain(line));
    if (match) fields[match[1].replace(/\s/g, "").toLowerCase()] = match[2].trim();
  }
  const identifiers = [fields.isbn, meta["book:isbn"], meta["og:book:isbn"]].filter(Boolean);
  const codes = new Set(identifiers.map(normalizeISBN).filter(Boolean));
  if (codes.size > 1) return null;
  const average = page.match(/<(strong|span)\b[^>]*\bproperty\s*=\s*["']v:average["'][^>]*>([\s\S]*?)<\/\1>/i);
  const score = plain(average?.[2]);
  const mainPic = page.match(/<div\b[^>]*\bid\s*=\s*["']mainpic["'][^>]*>([\s\S]*?)<\/div\s*>/i)?.[1];
  const image2 = mainPic?.match(/<img\b[^>]*>/i)?.[0] || "";
  const isbn = [...codes][0] || "";
  const structured = structuredBook(source2, url, title, isbn);
  const doubanRating = score ? parseRating(score) : structured.rating ?? null;
  const description = contentIntro(page) || structured.description || "";
  return {
    title,
    author: fields["\u4F5C\u8005"] || meta["book:author"] || "",
    publisher: fields["\u51FA\u7248\u793E"] || meta["book:publisher"] || "",
    publishedDate: fields["\u51FA\u7248\u5E74"] || fields["\u51FA\u7248\u65F6\u95F4"] || fields["\u51FA\u7248\u65E5\u671F"] || meta["books:release_date"] || "",
    isbn,
    doubanUrl: url,
    doubanRating,
    ratingUpdatedAt: doubanRating == null ? "" : new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10),
    coverUrl: structured.coverUrl || cover(meta["og:image"]) || cover(attributes(image2).src),
    description,
    ...description ? { descriptionSource: "douban" } : {}
  };
}
__name(parseSubject, "parseSubject");
// Pass only fixed result codes and HTTP status through to private diagnostics.
function catalogError(status, code = [401,403,429].includes(status) ? "limited" :
    status >= 400 ? "http" : "invalid") {
  return Object.assign(new Error("Invalid catalog response"), {catalogCode:code, httpStatus:status});
}
async function readSubject(url, timeout = 8000) {
  if (!validURL(url)) return null;
  let reader;
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
      headers: { Accept: "text/html", "User-Agent": "fxleyu-personal-library/1.0 (+https://fxleyu.github.io/library/)" }
    });
    if (response.status !== 200 || response.redirected || response.url && response.url !== url || !/^text\/html(?:;|$)/i.test(response.headers.get("content-type") || "") || Number(response.headers.get("content-length")) > maxBytes || !response.body) {
      await response.body?.cancel();
      if ([404, 410].includes(response.status)) throw catalogError(response.status, "not_found");
      throw catalogError(response.status);
    }
    reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0, html = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        const book = parseSubject(html + decoder.decode(), url);
        if (!book) throw catalogError(200);
        return book;
      }
      size += value.byteLength;
      if (size > maxBytes) throw catalogError(200);
      html += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader?.cancel().catch(() => {
    });
  }
}
async function subject(url, onBlocked) {
  try { return await readSubject(url); }
  catch (error) { if (error.catalogCode !== "not_found") onBlocked?.(); return null; }
}
__name(subject, "subject");

// src/match.js
var text = __name((value) => typeof value === "string" ? value.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ") : "", "text");
var compact = __name((value) => value.replace(/\.net\b/g, "dotnet").replace(/[^\p{L}\p{N}+#.]/gu, "").replace(/(?<!\d)\.|\.(?!\d)/g, ""), "compact");
function authors(value) {
  const clean = text(value).replace(/^作者\s*:?\s*/, "").replace(/[【〔〖[(](?:美|英|法|德|日|韩|俄|加|澳|意|荷|瑞典|以色列|中国|美国|英国|日本|加拿大|澳大利亚|香港|台湾|usa?|uk)[】〕〗\])]/g, "");
  return clean.split(/\s*(?:[、/;＆&]|\band\b)\s*/u).map((name) => {
    const plain2 = name.trim().replace(/(?:编著|主编|撰写|著|编|等)$/, "").trim();
    const aliases = plain2.split(/[()\[\]【】]/).map((part) => {
      const reversed = part.trim().match(/^([a-z.' -]+),\s*([a-z.' -]+)$/);
      return compact(reversed ? reversed[2] + reversed[1] : part);
    }).filter(Boolean);
    return aliases;
  }).filter((names2) => names2.length);
}
__name(authors, "authors");
function authorMatch(a, b) {
  if (!a.length || !b.length) return 0;
  const smaller = a.length <= b.length ? a : b;
  const rest = [...a.length <= b.length ? b : a];
  for (const names2 of smaller) {
    const i = rest.findIndex((other) => names2.some((name) => other.includes(name)));
    if (i < 0) return -1;
    rest.splice(i, 1);
  }
  return rest.length ? 1 : 2;
}
__name(authorMatch, "authorMatch");
var roman = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
function ordinal(raw) {
  const value = raw.replace(/\s/g, "").replace(/两/g, "\u4E8C").replace(/〇/g, "\u96F6");
  if (roman.includes(value)) return String(roman.indexOf(value) + 1);
  const digits2 = value.replace(/[〇零一二三四五六七八九]/g, (c) => String("\u96F6\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D".indexOf(c)));
  return digits2.replace(/^(\d)?十(\d)?/, (_, a, b) => (a || "1") + (b || "0")).replace(/^0+(?=\d)/, "");
}
__name(ordinal, "ordinal");
function titleParts(value) {
  const markers = { volume: [], edition: [], format: [] };
  const mark = __name((key2, n) => {
    markers[key2].push(ordinal(n));
    return " ";
  }, "mark");
  const cleaned = text(value).replace(/[《》]/g, "").replace(
    /(?:原书|原著)?\s*第?\s*([0-9]+[a-z]?|[ivx]+|[〇零一二两三四五六七八九十]+)\s*(版|卷|册|部|辑|集)/g,
    (_, n, unit) => mark(unit === "\u7248" ? "edition" : "volume", n)
  ).replace(/(?:卷|册|\bvol(?:ume)?\.?|\bpart)\s*([0-9]+[a-z]?|[ivx]+\b|[〇零一二两三四五六七八九十]+)/g, (_, n) => mark("volume", n)).replace(/\b(\d+)(?:st|nd|rd|th)?\s*(?:ed\.?|edition)\b/g, (_, n) => mark("edition", n)).replace(/([上中下])(?:册|卷|部)|\((上|中|下|续|续篇|前传|后传)\)/g, (_, a, b) => mark("volume", a || b)).replace(/(?:修订|增订|珍藏|精装|平装|纪念|英文|中文|中译|简体|繁体|插图|典藏|全彩)版/g, (word) => mark("format", word)).replace(/\(\s*\)/g, "").trim().replace(/[\s(·-]+([ivx]+|\d+[a-z]?)\)?(?=\s*(?:$|[:—–]))/g, (_, n) => mark("volume", n)).replace(/(\p{Script=Han})([ivx]+|\d+[a-z]?)(?=\s*(?:$|[:—–]))/gu, (_, last, n) => last + mark("volume", n)).replace(/([a-z])(\d+)(?=\s*(?:$|[:—–]))/g, (_, last, n) => last + mark("volume", n)).replace(/^(\p{Script=Han}{4,})[ -]+(?=\p{Script=Han})/u, "$1:").trim();
  const parts = cleaned.split(/[:—–(]|\s+-\s+/).map(compact).filter(Boolean);
  return { full: compact(cleaned), main: parts[0] || "", markers };
}
__name(titleParts, "titleParts");
function compareTitles(a, b, partial) {
  if (!a.full || !b.full) return null;
  let missing = false;
  for (const key2 of Object.keys(a.markers)) {
    const first2 = a.markers[key2].join("/");
    const second = b.markers[key2].join("/");
    if (first2 && second && first2 !== second) return null;
    if (first2 !== second) missing = true;
  }
  const same = a.full === b.full;
  const main = a.main === b.main && (a.main === a.full || b.main === b.full);
  if (!same && !main && !(partial && b.full.includes(a.full))) return null;
  return { missing, rank: same ? 3 : main ? 2 : 1 };
}
__name(compareTitles, "compareTitles");
function parseQuery(value) {
  if (typeof value !== "string") return value || {};
  const input = text(value);
  if (input.includes("://")) return { doubanUrl: input };
  if (/^isbn[- :\d]|^[\d\s‐‑–-]{9,}[\dx]$/i.test(input)) return { isbn: input };
  return { title: input };
}
__name(parseQuery, "parseQuery");
function rank(query2, candidates, partial) {
  const q = parseQuery(query2);
  const isbn = normalizeISBN(q.isbn);
  const subject2 = doubanSubject(q.doubanUrl);
  if (q.isbn != null && typeof q.isbn !== "string" || q.doubanUrl != null && typeof q.doubanUrl !== "string") return [];
  if (text(q.isbn) && !isbn || text(q.doubanUrl) && !subject2 || !Array.isArray(candidates)) return [];
  const identified = Boolean(isbn || subject2);
  const title = titleParts(q.title);
  const byline = authors(q.author);
  if (!identified && !title.full) return [];
  const short = Array.from(title.main).length < 4;
  const result = [];
  for (const book2 of candidates) {
    if (!book2 || !text(book2.title)) continue;
    if (isbn && isbn !== normalizeISBN(book2.isbn) || subject2 && subject2 !== doubanSubject(book2.doubanUrl)) continue;
    const match = title.full ? compareTitles(title, titleParts(book2.title), partial) : { rank: 3, missing: false };
    if (!match) continue;
    const author = authorMatch(byline, authors(book2.author));
    if (author < 0) continue;
    const score = (match.rank === 1 ? 0 : 20 + match.rank) + author * 3 + (match.missing ? 0 : 8);
    result.push({ book: book2, score, identified, author, short, missing: match.missing });
  }
  return result.sort((a, b) => b.score - a.score);
}
__name(rank, "rank");
function findBooks(query2, candidates, limit = 8) {
  const count2 = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 8;
  return rank(query2, candidates, true).slice(0, count2).map((row) => row.book);
}
__name(findBooks, "findBooks");
function matchBook(query2, candidates) {
  const matches = rank(query2, candidates, false);
  const best = matches[0];
  if (!best) return null;
  const { book: book2, identified, author, short, missing } = best;
  if (matches.length > 1) {
    return { book: book2, confidence: "ambiguous", notice: "\u6709\u591A\u4E2A\u5019\u9009\u7248\u672C\uFF0C\u8BF7\u6838\u5BF9 ISBN \u6216\u8C46\u74E3\u6761\u76EE\u3002" };
  }
  if (identified) return { book: book2, confidence: "exact" };
  if (!short && author === 2 && !missing) return { book: book2, confidence: "likely" };
  const notice = missing ? "\u5377\u518C\u6216\u7248\u6B21\u4FE1\u606F\u4E0D\u5168\uFF0C\u8BF7\u6838\u5BF9\u7248\u672C\u3002" : short ? "\u4E66\u540D\u8F83\u77ED\uFF0C\u8BF7\u6838\u5BF9\u4F5C\u8005\u548C\u7248\u672C\u3002" : "\u4F5C\u8005\u4FE1\u606F\u4E0D\u5168\uFF0C\u8BF7\u6838\u5BF9\u4F5C\u8005\u548C\u7248\u672C\u3002";
  return { book: book2, confidence: "ambiguous", notice };
}
__name(matchBook, "matchBook");

// src/sources.js
var agent = "fxleyu-personal-library/1.0 (+https://fxleyu.github.io/library/)";
async function byISBN(isbn, timeout = 10000) {
  const r = await fetch("https://book.douban.com/isbn/" + isbn + "/", {
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
    headers: { "User-Agent": agent }
  });
  await r.body?.cancel();
  if ([404, 410].includes(r.status)) return [];
  const location = r.headers.get("location") || "";
  const url = doubanSubject(location.startsWith("/subject/") ? "https://book.douban.com" + location : location);
  if (![301, 302, 303, 307, 308].includes(r.status) || !url) throw catalogError(r.status);
  return [{ doubanUrl: url }];
}
__name(byISBN, "byISBN");
async function suggestions(q, timeout = 4800) {
  const url = new URL("https://book.douban.com/j/subject_suggest");
  url.searchParams.set("q", q.isbn || q.title);
  const res = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
    headers: { Accept: "application/json", "User-Agent": agent }
  });
  if (!res.ok || Number(res.headers.get("content-length")) > 12e4) {
    await res.body?.cancel();
    throw catalogError(res.status);
  }
  const data = await res.json().catch(error => {
    if (error instanceof SyntaxError) throw catalogError(res.status);
    throw error;
  });
  if (!Array.isArray(data)) throw catalogError(res.status);
  const seen = new Set(), choices = [];
  for (const item of data.slice(0, 10)) {
    const title = typeof item?.title === "string" ? item.title.trim() : "";
    if (!/^[1-9][0-9]{0,16}$/.test(item?.id) || !title || title.length > 400 || /[\x00-\x1f<>]|:\/\//.test(title)) continue;
    const doubanUrl = "https://book.douban.com/subject/" + item.id + "/";
    if (seen.has(doubanUrl)) continue;
    seen.add(doubanUrl);
    choices.push({ title, doubanUrl, coverUrl: isDoubanCover(item.pic) ? item.pic : "" });
  }
  return choices;
}
__name(suggestions, "suggestions");
function compatible(a, b) {
  if (a.isbn && b.isbn && a.isbn !== b.isbn || a.doubanUrl && b.doubanUrl && a.doubanUrl !== b.doubanUrl) return false;
  if (!matchBook({ title: a.title, author: a.author }, [b])) return false;
  if (!a.isbn || !b.isbn) {
    if (a.publisher && b.publisher && a.publisher.trim() !== b.publisher.trim()) return false;
    const year = __name((book2) => book2.publishedDate?.match(/\d{4}/)?.[0], "year");
    if (year(a) && year(b) && year(a) !== year(b)) return false;
  }
  return true;
}
__name(compatible, "compatible");
function precise(q, b) {
  if (b.suggestion) return false;
  if (q.isbn || q.doubanUrl) return (!q.isbn || q.isbn === b.isbn) && (!q.doubanUrl || q.doubanUrl === b.doubanUrl);
  return Boolean((!q.author || b.author) && matchBook(q, [b]));
}
__name(precise, "precise");
function publicSource() {
  let stopped = false;
  const memo = new Map();
  const conflicts = new Set();
  async function detail(url) {
    if (!memo.has(url)) {
      if (stopped) return null;
      memo.set(url, subject(url, () => {
        stopped = true;
      }));
    }
    const book2 = await memo.get(url);
    if (!book2) return null;
    return { ...book2, verified: true, provider: "\u8C46\u74E3", sources: [{ url, title: "\u8C46\u74E3\u56FE\u4E66\u6761\u76EE" }] };
  }
  __name(detail, "detail");
  return {
    conflicts,
    get unavailable() { return stopped; },
    async search(q, manual) {
      if (q.doubanUrl) {
        const book2 = await detail(q.doubanUrl);
        if (q.isbn && book2?.isbn && book2.isbn !== q.isbn) conflicts.add(q);
        return book2 && (!q.isbn || book2.isbn === q.isbn) ? [book2] : [];
      }
      if (stopped) return [];
      let choices;
      try {
        choices = await suggestions(q);
      } catch {
        stopped = true;
        return [];
      }
      if (!q.isbn) {
        let ranked = findBooks({ title: q.title }, choices);
        if (!ranked.length) {
          const main = q.title.split(/[（(：:—]|\s+-\s+/)[0].trim();
          if (main !== q.title && main.length >= 3) {
            try {
              ranked = findBooks({ title: q.title }, await suggestions({ title: main }));
            } catch {
              stopped = true;
              return [];
            }
          }
        }
        choices = ranked;
      }
      const selected = [], suggested = [], exact = new Set();
      for (const choice2 of choices.slice(0, manual ? 5 : q.author ? 2 : 1)) {
        const book2 = await detail(choice2.doubanUrl);
        if (book2 && (q.isbn ? book2.isbn === q.isbn : findBooks({ title: q.title }, [book2]).length)) {
          selected.push({ ...book2, coverUrl: book2.coverUrl || (compatible(book2, choice2) ? choice2.coverUrl : "") });
          if (precise(q, book2)) exact.add(book2.isbn || book2.doubanUrl);
        } else if (!book2 && !q.isbn && choice2.coverUrl) {
          suggested.push({
            ...choice2,
            provider: "\u8C46\u74E3",
            verified: false,
            suggestion: true,
            doubanRating: null,
            ratingUpdatedAt: "",
            sources: [{ title: "\u8C46\u74E3\u4E66\u76EE\u5EFA\u8BAE", url: choice2.doubanUrl }]
          });
        }
        if (q.isbn && selected.length || !manual && matchBook(q, selected) || exact.size >= 5) break;
      }
      if (q.isbn && !selected.length && !stopped) {
        try {
          const [entry] = await byISBN(q.isbn);
          const book2 = entry && await detail(entry.doubanUrl);
          if (book2?.isbn === q.isbn) selected.push(book2);
        } catch {
          stopped = true;
        }
      }
      return [...selected, ...suggested];
    },
    async check(b, q) {
      const draft = typeof b.description === "string" ? b.description.trim().slice(0, 600) : "";
      b = { ...b, description: draft, descriptionSource: draft ? "ai" : "" };
      const item = b.doubanUrl ? await detail(b.doubanUrl) : null;
      if (!item) {
        if (q.isbn && b.isbn !== q.isbn || q.doubanUrl && q.doubanUrl !== b.doubanUrl) return null;
        if (!q.isbn && !q.doubanUrl && !findBooks({ title: q.title }, [b]).length) return null;
        return { ...b, coverUrl: isDoubanCover(b.coverUrl) ? b.coverUrl : "", doubanRating: null, ratingUpdatedAt: "", verified: false, provider: "OpenAI \u8054\u7F51" };
      }
      if (q.isbn && q.isbn !== item.isbn || q.doubanUrl && q.doubanUrl !== item.doubanUrl) return null;
      if (!q.isbn && !q.doubanUrl && !findBooks({ title: q.title }, [item]).length) return null;
      if (!compatible(item, b)) return item;
      return {
        ...item,
        category: item.category || b.category,
        description: item.description || b.description,
        descriptionSource: item.description ? item.descriptionSource : b.descriptionSource,
        coverUrl: item.coverUrl || (isDoubanCover(b.coverUrl) ? b.coverUrl : ""),
        sources: b.sources?.length ? b.sources : item.sources
      };
    }
  };
}
__name(publicSource, "publicSource");

// WeRead Skill 1.0.7, search.md and book.md. Search groups may report scope 17 for ebooks.
function weReadDate(value) {
  const raw = label(value);
  if (/^\d{10}$/.test(raw)) return new Date((Number(raw) + 8 * 3600) * 1000).toISOString().slice(0, 10);
  return raw.match(/^\d{4}(?:-\d{1,2}){0,2}(?=$|[ T])/)?.[0] || "";
}
function weReadCandidate(row, detail) {
  const info = row.bookInfo;
  const field = (k, limit) => (string(detail?.[k]) || string(info[k])).slice(0, limit);
  const description = field("intro", 6000);
  const link = readerLink(detail, info);
  const rating = detail?.newRating ?? row.newRating;
  const reader = link && (link === detail?.readerLink || link === info.readerLink);
  return {
    title: field("title", 400), author: field("author", 500), publisher: field("publisher", 250),
    isbn: normalizeISBN(label(detail?.isbn)), publishedDate: weReadDate(detail?.publishTime),
    category: field("category", 120), description, descriptionSource: description ? "weread" : "",
    coverUrl: weReadCover(detail?.cover) || weReadCover(info.cover),
    doubanUrl: "", doubanRating: null, ratingUpdatedAt: "",
    provider: "微信读书", verified: !!detail, suggestion: !detail,
    wereadRating: Number.isFinite(rating) && rating >= 0 && rating <= 100 ? rating : null,
    wereadReadingCount: Number.isSafeInteger(row.readingCount) && row.readingCount >= 0 ? row.readingCount : null,
    wereadSoldout: info.soldout === 1,
    sources: link ? [{title: reader ? "微信读书 · 打开阅读" : "微信读书 · 查看详情", url: link}] : []
  };
}
function weReadSource(env, notices) {
  const memo = new Map();
  let stopped = false;
  async function request(api, fields) {
    const key = JSON.stringify([api, fields]);
    if (memo.has(key)) return memo.get(key);
    if (stopped) return null;
    const result = call(env, api, fields).catch(err => {
      // Stop querying this gateway for the rest of the request on timeout or error.
      stopped = true;
      notices.add(err.status === 429 ? "微信读书请求受限，请稍后再试。" : "微信读书暂时不可用，请检查连接或稍后重试。");
      return null;
    });
    memo.set(key, result);
    return result;
  }
  return async (q, manual, context) => {
    const keyword = q.isbn || q.title;
    if (!keyword || q.doubanUrl || env.WEREAD_ENABLED !== "true" || !env.WEREAD_API_KEY) return [];
    const data = await request("/store/search", {keyword, scope: 10, context});
    if (!data) return [];
    if (!Array.isArray(data.results)) {
      notices.add("微信读书未返回有效搜索结果。");
      return [];
    }
    // Only inspect a bounded set of relevant editions, with one detail request per book.
    const books = new Map();
    for (const group of data.results) {
      for (const row of list(group?.books)) {
        const info = row?.bookInfo, bookId = id(info?.bookId);
        if (!bookId || !string(info?.title) || books.has(bookId)) continue;
        if (!q.isbn && !findBooks({title:q.title}, [info]).length) continue;
        books.set(bookId, row);
        if (books.size >= (manual ? 5 : 2)) break;
      }
      if (books.size >= (manual ? 5 : 2)) break;
    }
    const candidates = [], ordered = [...books];
    // A single good hit suffices for ISBN and photo lookups. Fetch title variants in pairs.
    const batch = manual && !q.isbn ? 2 : 1;
    for (let start = 0; start < ordered.length; start += batch) {
      const rows = ordered.slice(start, start + batch);
      const details = await Promise.all(rows.map(([bookId]) => request("/book/info", {bookId})));
      for (const [i, [bookId, row]] of rows.entries()) {
        const detail = details[i];
        if (detail && (id(detail.bookId) !== bookId || !string(detail.title))) continue;
        const value = weReadCandidate(row, detail);
        if (q.isbn && value.isbn !== q.isbn) continue;
        if (!q.isbn && !findBooks({title:q.title}, [value]).length) continue;
        candidates.push(value);
        if (q.isbn || !manual && precise(q, value)) return candidates;
      }
      if (stopped && q.isbn) break;
    }
    return candidates;
  };
}

// src/resolve.js
function field(value, limit = 256) {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > limit || /[\x00-\x1f]/.test(value)) fail("\u4E66\u76EE\u4FE1\u606F\u683C\u5F0F\u9519\u8BEF\u3002");
  return value.trim();
}
__name(field, "field");
function query(item, manual) {
  if (!item || typeof item !== "object" || item.source === "weread") fail("\u4EC5\u53EF\u67E5\u8BE2\u4E2A\u4EBA\u4E66\u76EE\u3002");
  const raw = field(manual ? item.q : item.title, 400);
  const doubanUrl = manual ? doubanSubject(raw) : "";
  const number = manual && !doubanUrl ? raw : field(item.isbn, 80);
  const isbn = normalizeISBN(number);
  if (!manual && number && !isbn) return null;
  if (doubanUrl && number && !isbn) fail("\u8BF7\u6838\u5BF9\u539F\u4E66 ISBN\u3002");
  if (!isbn && manual && (/^isbn(?:[-‐‑–— :：]|\d)/i.test(raw.normalize("NFKC")) || /^\d{9,12}[\dX]$/.test(digits(raw)))) fail("请核对 ISBN。");
  const title = (manual && (isbn || doubanUrl) ? field(item.title, 400) : raw).replace(/^《([^《》]+)》$/, "$1").trim();
  const author = field(item.author, 500);
  if ([title, author].some((v) => /:\/\/|^(?:file|javascript|data|mailto|ftp|http|https):|^\/\//i.test(v)))
    fail("\u4EC5\u652F\u6301\u8C46\u74E3\u56FE\u4E66\u6761\u76EE\u94FE\u63A5\u3001\u4E66\u540D\u6216 ISBN\u3002");
  if ([title, author].some((v) => /\b(?:bearer\s+|(?:wrk|sk)-[\w-]{8,}|(?:api[_-]?key|token)\s*[:=])/i.test(v)))
    fail("请只输入书目，不要输入访问凭据。");
  if (!title && !isbn && !doubanUrl) {
    if (manual) fail("\u8BF7\u8F93\u5165\u4E66\u540D\u3001ISBN \u6216\u8C46\u74E3\u56FE\u4E66\u94FE\u63A5\u3002");
    return null;
  }
  return { title, author, isbn, doubanUrl };
}
__name(query, "query");
function referenceBook({ title, author, publisher, publishedDate, isbn, category, description, descriptionSource, coverUrl, doubanUrl, doubanRating, ratingUpdatedAt }) {
  coverUrl = catalogCover(coverUrl);
  const sources = doubanUrl ? [{ title: "\u9986\u5185\u8BB0\u5F55 \xB7 \u8C46\u74E3\u6761\u76EE", url: doubanUrl }] : [];
  return { title, author, publisher, publishedDate, isbn, category, description, descriptionSource, coverUrl, doubanUrl, doubanRating, ratingUpdatedAt, sources, provider: "\u9986\u5185\u8BB0\u5F55" };
}
__name(referenceBook, "referenceBook");
function unique(rows) {
  const result = [], seen = new Map();
  const aliases = new Map();
  for (const b of rows) {
    if (b.isbn && b.doubanUrl && (b.verified === true || b.provider === "\u9986\u5185\u8BB0\u5F55")) {
      aliases.set(b.isbn, b);
      aliases.set(b.doubanUrl, b);
    }
  }
  for (const b of [...rows.filter((b2) => !b2.suggestion), ...rows.filter((b2) => b2.suggestion)]) {
    const keys = [b.isbn, b.doubanUrl].filter(Boolean);
    if (keys.length === 1) {
      const pair = aliases.get(keys[0]);
      if (pair && compatible(pair, b)) keys.push(b.isbn ? pair.doubanUrl : pair.isbn);
    }
    if (!keys.length) keys.push(JSON.stringify([b.title, b.author, b.publisher, b.publishedDate]).normalize("NFKC").toLowerCase().replace(/\s/g, ""));
    const hit = keys.map((k) => seen.get(k)).find(Boolean);
    if (hit) {
      if (!b.isbn && !b.doubanUrl || !compatible(hit, b)) continue;
      if (b.provider !== "\u9986\u5185\u8BB0\u5F55") {
        for (const k of ["category", "coverUrl", "publisher", "publishedDate", "author"]) if (!hit[k] && b[k]) hit[k] = b[k];
        if (b.provider === "微信读书") {
          hit.wereadRating = b.wereadRating;
          hit.wereadReadingCount = b.wereadReadingCount;
          hit.wereadSoldout = b.wereadSoldout;
        }
        if (b.provider === "豆瓣" && b.verified && !hit.doubanUrl) {
          hit.doubanUrl = b.doubanUrl;
          hit.doubanRating = b.doubanRating;
          hit.ratingUpdatedAt = b.ratingUpdatedAt;
        }
        if (hit.provider !== b.provider) hit.providers = [...new Set([...(hit.providers || [hit.provider]), b.provider])];
        if (b.description && (!hit.description || b.descriptionSource === "douban" && hit.descriptionSource !== "douban")) {
          hit.description = b.description;
          hit.descriptionSource = b.descriptionSource;
          if (b.descriptionSource === "douban") hit.doubanUrl = b.doubanUrl;
        }
        hit.sources = [...new Map([...hit.sources || [], ...b.sources || []].map((x) => [x.url, x])).values()];
      }
      continue;
    }
    const record = { ...b };
    result.push(record);
    for (const key2 of keys) seen.set(key2, record);
  }
  return result;
}
__name(unique, "unique");
function rankManual(q, rows) {
  if (q.isbn || q.doubanUrl) return unique(rows).slice(0, 1);
  const exact = [], uncertain = [], other = [];
  for (const provider of ["微信读书", "豆瓣", "馆内记录", "Open Library", "OpenAI 联网"]) {
    const group = rows.filter((b) => b.provider === provider);
    const byTitle = findBooks({ title: q.title }, group, group.length);
    for (const b of byTitle) {
      if (precise(q, b)) exact.push(b);
      else if (matchBook(q, [b])) uncertain.push(b);
      else other.push(b);
    }
  }
  return unique([...exact, ...uncertain, ...other]).slice(0, 5);
}
__name(rankManual, "rankManual");
function draftBook({ title, author, isbn }) {
  return { title, author, isbn, provider: "AI \u7B80\u4ECB\u8349\u7A3F", verified: false };
}
__name(draftBook, "draftBook");
async function fillSynopses(rows, describe, id2, notices) {
  if (!describe) return;
  const missing = rows.filter((b) => b?.title && !b.description?.trim() && !b.suggestion);
  if (!missing.length) return;
  const input = missing.map(({ title, author, isbn }) => ({ title, author: author || "", isbn: normalizeISBN(isbn) }));
  try {
    const res = await describe(id2, input);
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.descriptions) || data.descriptions.length !== missing.length) throw Error();
    for (const [index, book2] of missing.entries()) {
      const value = data.descriptions[index];
      if (typeof value !== "string" || !value.trim() || value.length > 600) continue;
      book2.description = value.trim();
      book2.descriptionSource = "ai";
    }
    if (missing.some((b) => !b.description)) notices.add("\u90E8\u5206\u56FE\u4E66\u7F3A\u5C11\u53EF\u9760\u8D44\u6599\uFF0C\u7B80\u4ECB\u5DF2\u7559\u7A7A\u3002");
  } catch {
    notices.add("AI \u7B80\u4ECB\u6682\u4E0D\u53EF\u7528\uFF0C\u5DF2\u4FDD\u7559\u5176\u4ED6\u4E66\u76EE\u4FE1\u606F\u3002");
  }
}
__name(fillSynopses, "fillSynopses");
function needsFallbackCover(book) {
  return !book.coverUrl && (book.provider === "Open Library" || book.provider === "OpenAI 联网");
}
async function resolveBooks(env, body, manual, online2, describe) {
  const inputs = manual ? [body] : body.books;
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 4) fail("\u8BF7\u6BCF\u6B21\u67E5\u8BE2 1 \u81F3 4 \u672C\u4E66\u3002");
  const items = inputs.map((item) => query(item, manual));
  // ai:true keeps the original batch contract. online:true enables catalog-only lookup.
  const provider = manual ? choice(body.provider, ["auto", "weread", "douban", "local"]) :
    body.ai === true || body.online === true ? "auto" : "local";
  const automatic = provider === "auto";
  const library = automatic || provider === "local" ? (await records(env.DB, "books"))
    .filter(b => b.source !== "weread" && !(manual && body.excludeId && body.excludeId === b.id)).map(referenceBook) : [];
  const local = items.map(q => q ? findBooks(q, library) : []);
  const lists = items.map(() => []);
  const notices = new Set(), pending = [];
  const douban = publicSource(), searchWeRead = weReadSource(env, notices);
  const assisted = automatic && body.ai === true && env.VISION_ENABLED === "true" && env.VISION;
  const supplement = manual && Object.hasOwn(body, "title");
  let draft = assisted ? describe : null;
  for (const [i, q] of items.entries()) {
    if (!q || provider === "local") continue;
    if (provider === "weread" && (env.WEREAD_ENABLED !== "true" || !env.WEREAD_API_KEY))
      fail("微信读书尚未连接，请改用自动查找或豆瓣。", 503);
    if (provider === "weread" && q.doubanUrl) fail("微信读书查找请使用书名或 ISBN。");
    if (!manual) {
      const hit = matchBook(q, local[i]);
      if (hit && hit.book.isbn && hit.book.publisher && hit.book.doubanUrl && hit.book.description && (hit.confidence !== "ambiguous" || hit.book.title === q.title && local[i].length === 1)) continue;
    }
    // Keep the context limited to this query. Never forward the full form or photo.
    const context = manual ? string(body.q) : "拍照录入，补全书目 " + [q.title, q.author, q.isbn].filter(Boolean).join(" ");
    const [subjects, editions] = await Promise.all([
      provider === "weread" ? [] : douban.search(q, manual),
      provider === "douban" ? [] : searchWeRead(q, manual, context)
    ]);
    if (douban.conflicts.has(q)) return { books: [], notice: "豆瓣条目与原 ISBN 不一致，请核对后分别查找。" };
    if (douban.unavailable) notices.add("豆瓣暂时无法核实完整条目。");
    // If the editor started with a Douban link, only enrich the verified edition by its ISBN.
    const [entry] = subjects;
    if (automatic && supplement && q.doubanUrl && entry?.isbn && (!entry.description || !entry.coverUrl)) {
      editions.push(...await searchWeRead({isbn:entry.isbn}, true, "按 ISBN 补全书目 " + entry.isbn));
    }
    lists[i] = unique([...subjects, ...editions]);
    const resolved = () => [...lists[i], ...local[i]].some(b => precise(q,b));
    if (!automatic || resolved()) continue;
    // Do not broaden a specific Douban link into a title or ISBN search.
    if (!q.doubanUrl && (q.isbn || q.title.length <= 256)) {
      try {
        const res = await lookup(q.isbn || q.title, env);
        const books = findBooks(q.isbn ? {isbn:q.isbn} : {title:q.title}, res.books);
        lists[i].push(...books.map(b => ({ ...b, description: "", descriptionSource: "", provider: "Open Library" })));
      } catch (err) {
        if (err.status === 400) throw err;
        notices.add("备用书目服务暂不可用。");
      }
    }
    if (!resolved()) pending.push(i);
  }
  if (assisted && pending.length) {
    try {
      const res = await online2(body.requestId, pending.map((i) => items[i]));
      const data = await res.json();
      if (res.ok && Array.isArray(data.results)) {
        for (const [pos, i] of pending.entries()) {
          const rows = [];
          for (const b of (data.results[pos] || []).slice(0, 5)) {
            const book2 = await douban.check(b, items[i]);
            if (book2) rows.push(book2);
          }
          lists[i] = unique([...lists[i], ...rows]);
        }
      } else {
        draft = null;
        notices.add(data.error || "\u8054\u7F51\u67E5\u4E66\u6682\u4E0D\u53EF\u7528\u3002");
      }
    } catch (err) {
      draft = null;
      if (err.status === 400 || err.status === 429 && !lists.some((rows) => rows.length) && !local.some((rows) => rows.length)) throw err;
      notices.add("OpenAI \u67E5\u8BE2\u672A\u5B8C\u6210\uFF0C\u5DF2\u4FDD\u7559\u5176\u4ED6\u6765\u6E90\u7684\u7ED3\u679C\u3002");
    }
  }
  if (manual) {
    const q = items[0];
    const books = rankManual(q, [...lists[0], ...local[0]]);
    if (automatic && !q.doubanUrl && !books.length && supplement && q.isbn && q.title) {
      const coverOnly = { title: q.title, author: q.author, isbn: q.isbn, provider: "Google Books" };
      await supplementCovers([coverOnly]);
      if (coverOnly.coverUrl) books.push(coverOnly);
    } else if (automatic) await supplementCovers(books.filter(needsFallbackCover));
    if (!books.length && q.title && !q.doubanUrl && draft) {
      const original = draftBook(q);
      await fillSynopses([original], draft, body.requestId, notices);
      if (original.description) books.push(original);
    } else await fillSynopses(books, draft, body.requestId, notices);
    if (books.some(b => b.descriptionSource === "ai")) notices.add("AI 生成的简介请核对后采用。");
    if (!books.length && q.doubanUrl) return { books, doubanUrl: q.doubanUrl, notice: "\u65E0\u6CD5\u6838\u5B9E\u8BE5\u7248\uFF0C\u8BF7\u6253\u5F00\u8C46\u74E3\u6761\u76EE\u6838\u5BF9\u3002" };
    notices.add(books.length ? "\u627E\u5230 " + books.length + " \u4E2A\u5019\u9009\u3002" : "\u6CA1\u6709\u53EF\u6838\u5B9E\u7684\u4E66\u76EE\uFF0C\u8BF7\u5C1D\u8BD5 ISBN \u6216\u8C46\u74E3\u6761\u76EE\u94FE\u63A5\u3002");
    if (books.some(b => b.suggestion)) notices.add("部分候选只有搜索摘要，请核对版本。");
    if (books.some((b) => b.verified === false)) notices.add("\u8054\u7F51\u7ED3\u679C\u8BF7\u6838\u5BF9\u6765\u6E90\uFF0C\u672A\u6838\u5B9E\u7684\u8C46\u74E3\u8BC4\u5206\u7559\u7A7A\u3002");
    return { books, notice: [...notices].join(" ") };
  }
  for (const [i, rows] of lists.entries()) lists[i] = unique([...rows, ...local[i]]);
  const matches = items.map((q, i) => {
    if (!q) return null;
    const hit = matchBook(q, lists[i]);
    if (hit?.book.verified === false) return { ...hit, confidence: "ambiguous", notice: "\u68C0\u7D22\u5230\u76F8\u5173\u6765\u6E90\uFF0C\u5C1A\u672A\u786E\u8BA4\u7248\u672C\uFF0C\u8BF7\u6253\u5F00\u6838\u5BF9\u3002" };
    if (hit) return hit;
    if (q.isbn) {
      const same = lists[i].find((b) => b.isbn === q.isbn);
      if (same) return { book: same, confidence: "ambiguous", notice: "ISBN \u76F8\u540C\uFF0C\u4E66\u540D\u6216\u4F5C\u8005\u4E0E\u7167\u7247\u4E0D\u540C\u3002\u8BF7\u6838\u5BF9\u539F\u56FE\u3002" };
      return null;
    }
    if (q.title && q.author && !q.isbn) {
      const partial2 = matchBook({ ...q, author: "" }, lists[i]);
      if (partial2) return { ...partial2, confidence: "ambiguous", notice: "\u4E66\u540D\u76F8\u4F3C\uFF0C\u4F46\u4F5C\u8005\u6709\u5DEE\u5F02\u3002" };
    }
    const partial = findBooks({ title: q.title }, lists[i], 1)[0];
    if (partial) return { book: partial, confidence: "ambiguous", notice: "\u4EC5\u90E8\u5206\u4E66\u540D\u76F8\u540C\uFF0C\u8BF7\u786E\u8BA4\u4E66\u540D\u3001\u518C\u6570\u548C\u4F5C\u8005\u3002" };
    return null;
  });
  if (automatic) {
    const selected = matches.map((m) => m?.book).filter(Boolean);
    const extra = items.map((q, i) => draft && !matches[i] && !lists[i].length && q?.title && (q.author || q.isbn) ? draftBook(q) : null);
    const candidates = [...selected, ...extra.filter(Boolean)];
    await Promise.all([supplementCovers(selected.filter(needsFallbackCover)), fillSynopses(candidates, draft, body.requestId, notices)]);
    for (const [i, book2] of extra.entries()) {
      if (book2?.description) matches[i] = { book: book2, confidence: "ambiguous", notice: "\u672A\u627E\u5230\u53EF\u6838\u5B9E\u7684\u7248\u672C\uFF0C\u4EC5\u63D0\u4F9B AI \u7B80\u4ECB\u8349\u7A3F\u3002" };
    }
    if (candidates.some((b) => b.descriptionSource === "ai")) notices.add("\u90E8\u5206\u7B80\u4ECB\u7531 AI \u751F\u6210\uFF0C\u8BF7\u6838\u5BF9\u540E\u91C7\u7528\u3002");
  }
  return { matches, notice: [...notices].join(" ") };
}
__name(resolveBooks, "resolveBooks");

// src/weread.js
var gateway = "https://i.weread.qq.com/api/agent/gateway";
var version = "1.0.7";
var message = "\u5FAE\u4FE1\u8BFB\u4E66\u54CD\u5E94\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u7A0D\u540E\u91CD\u65B0\u8BFB\u53D6\u3002";
var failure2 = __name((message2, status = 502) => Object.assign(new Error(message2), { status }), "failure");
var text2 = __name((value) => typeof value === "string" ? value.trim() : "", "text");
var id = __name((value) => Number.isSafeInteger(value) ? String(value) : text2(value), "id");
var count = __name((value) => Number.isSafeInteger(value) && value > 0 ? value : 0, "count");
function entries(value) {
  if (!Array.isArray(value) || value.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
    throw failure2(message);
  }
  return value;
}
__name(entries, "entries");
function readerLink(...sources) {
  for (const field2 of ["readerLink", "deepLink"]) {
    for (const item of sources) {
      const link2 = text2(item?.[field2]);
      if (/^(?:https:\/\/(?:[a-z\d-]+\.)*weread\.qq\.com\/|weread:\/\/)[^\s\\]+$/i.test(link2)) return link2;
    }
  }
  return "";
}
__name(readerLink, "readerLink");
async function call(env, api_name, fields = {}) {
  let response;
  try {
    response = await fetch(gateway, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(12e3),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.WEREAD_API_KEY },
      body: JSON.stringify({ api_name, skill_version: version, ...fields })
    });
  } catch {
    throw failure2("\u6682\u65F6\u65E0\u6CD5\u8FDE\u63A5\u5FAE\u4FE1\u8BFB\u4E66\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  }
  if (response.status === 429) throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u8BF7\u6C42\u53D7\u9650\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002", 429);
  if (response.status === 401 || response.status === 403) {
    throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u6388\u6743\u65E0\u6548\u6216\u5DF2\u64A4\u9500\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002", 503);
  }
  if (!response.ok) throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u670D\u52A1\u6682\u4E0D\u53EF\u7528\u3002");
  const result = await response.json().catch(() => null);
  if (!result || typeof result !== "object") throw failure2(message);
  if (result.errcode != null && Number(result.errcode) !== 0) {
    throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u672A\u80FD\u5B8C\u6210\u8BFB\u53D6\uFF0C\u8BF7\u68C0\u67E5\u6388\u6743\u6216\u7A0D\u540E\u91CD\u8BD5\u3002");
  }
  const body = result.data ?? result;
  if (!body || typeof body !== "object") throw failure2(message);
  if (body.errcode != null && Number(body.errcode) !== 0) throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u6388\u6743\u3002");
  return body;
}
__name(call, "call");
async function pages(env, api, key2, initial, cursor, nextValue, maxPages = 35) {
  const rows = [];
  const seen = new Set();
  let params = initial;
  for (let page = 0; page < maxPages; page++) {
    const result = await call(env, api, params);
    if (initial.bookid && !matchesBookId(result,initial.bookid)) throw failure2(message);
    rows.push(...entries(result[key2]));
    if (result.hasMore == null || Number(result.hasMore) === 0) return rows;
    if (Number(result.hasMore) !== 1) throw failure2(message);
    const next = Number(nextValue(result));
    if (!Number.isSafeInteger(next) || next <= 0 || seen.has(next) || !result[key2].length) {
      throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u5206\u9875\u4E2D\u65AD\uFF0C\u672A\u53D6\u5F97\u5B8C\u6574\u8BB0\u5F55\u3002");
    }
    seen.add(next);
    params = { ...initial, [cursor]: next };
  }
  throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u8FD4\u56DE\u5185\u5BB9\u8FC7\u591A\uFF0C\u672C\u6B21\u672A\u53D6\u5168\u3002\u8BF7\u7F29\u5C0F\u8BFB\u53D6\u8303\u56F4\u3002");
}
__name(pages, "pages");
function book(item, medium, externalId, status) {
  return {
    title: text2(item.title || item.name),
    author: text2(item.author || item.authorName),
    publisher: text2(item.publisher),
    publishedDate: weReadDate(item.publishTime),
    isbn: normalizeISBN(label(item.isbn)),
    category: text2(item.category),
    status,
    description: text2(item.intro),
    coverUrl: /^https:\/\//.test(item.cover) ? item.cover : "",
    doubanUrl: "",
    doubanRating: null,
    ratingUpdatedAt: "",
    sourceUrl: readerLink(item),
    externalId,
    medium,
    source: "weread"
  };
}
__name(book, "book");
async function shelf(env) {
  const result = await call(env, "/shelf/sync");
  if (result.books == null && result.albums == null && !result.mp) throw failure2(message);
  const books = entries(result.books ?? []).map((item) => ({
    secret: Number(item.secret) === 1, lastReadAt: metric(item.readUpdateTime) || null,
    ...book(item, "ebook", id(item.bookId),
      Number(item.finishReading) === 1 ? "finished" : "unread")
  }));
  const albums = entries(result.albums ?? []).map((row) => {
    const item = row.albumInfo || {};
    const albumId = id(item.albumId);
    return {
      secret: Number(row.albumInfoExtra?.secret) === 1,
      lastReadAt: metric(row.albumInfoExtra?.lectureReadUpdateTime) || null,
      ...book(item, "audio", albumId ? "album:" + albumId : "", "unread")
    };
  });
  const hasArticles = Boolean(result.mp && Object.keys(result.mp).length);
  return {
    books: [...books, ...albums],
    ebookCount: books.length,
    albumCount: albums.length,
    hasArticles,
    total: books.length + albums.length + Number(hasArticles)
  };
}
__name(shelf, "shelf");
async function notebooks(env) {
  const rows = await pages(
    env,
    "/user/notebooks",
    "books",
    { count: 100 },
    "lastSort",
    (result) => result.books.at(-1)?.sort
  );
  const books = [], seen = new Set();
  for (const row of rows) {
    const value = row.book || {};
    const bookId = id(row.bookId) || id(value.bookId);
    if (bookId && seen.has(bookId)) continue;
    if (bookId) seen.add(bookId);
    const highlightCount = count(row.noteCount);
    const reviewCount = count(row.reviewCount);
    const bookmarkCount = count(row.bookmarkCount);
    books.push({
      ...book(value, "ebook", bookId, Number(row.markedStatus) === 1 ? "finished" : "reading"),
      sourceUrl: readerLink(row, value),
      highlightCount,
      reviewCount,
      bookmarkCount,
      totalNoteCount: highlightCount + reviewCount + bookmarkCount
    });
  }
  return { books, total: books.length };
}
__name(notebooks, "notebooks");
function mine(env, bookId, limit) {
  return pages(env, "/review/list/mine", "reviews", {bookid:bookId, count:100},
    "synckey", result => result.synckey, limit);
}
function matchesBookId(row, bookId) {
  return [row.bookId, row.bookid, row.book?.bookId].every(value => value == null || id(value) === bookId);
}
function hiddenEntry(row) {
  return ["secret","isSecret","private","isPrivate","deleted","isDeleted","hidden","isHidden"]
    .some(k => row[k] != null && ![0,"0",false].includes(row[k]));
}
function isReply(row) {
  return ["parentReviewId","replyToReviewId"].some(k => ![undefined,null,0,"0",""].includes(row[k]));
}
function hasChapter(entry) {
  return ["chapterUid","chapterIdx","chapterId"].some(k => ![undefined,null,0,"0",""].includes(entry[k])) ||
    ["chapterName","abstract","range","markText"].some(k => entry[k] != null && String(entry[k]).trim());
}
async function bookmarks(env, bookId) {
  const marks = await call(env, "/book/bookmarklist", {bookId});
  if (!matchesBookId(marks, bookId)) throw failure2(message);
  // This endpoint has no supported cursor. Never export or persist a partial page.
  if (marks.hasMore != null && ![false,0,"0"].includes(marks.hasMore))
    throw failure2("微信读书划线未取全，请稍后重试。");
  entries(marks.updated);
  entries(marks.chapters ?? []);
  return marks;
}
async function notes(env, bookId) {
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(bookId)) throw failure2("\u8BF7\u9009\u62E9\u4E00\u672C\u5FAE\u4FE1\u8BFB\u4E66\u7535\u5B50\u4E66\u3002", 400);
  const [marks, reviews] = await Promise.all([
    bookmarks(env, bookId),
    mine(env, bookId)
  ]);
  return {notes: collectNotes(bookId, marks, reviews)};
}
__name(notes, "notes");
function collectNotes(bookId, marks, reviews, forShelf = false) {
  // Only consume the owner's highlights and "mine" reviews for this request.
  // Never flatten comments, quoted reviews or other users' popular highlights.
  const matchesBook = row => matchesBookId(row, bookId);
  if (!matchesBook(marks)) throw failure2(message);
  const chapters = new Map();
  for (const [index,row] of entries(marks.chapters ?? []).entries()) {
    const uid = id(row.chapterUid);
    if (uid && matchesBook(row)) chapters.set(uid, {row, index:metric(row.chapterIdx) ?? index});
  }
  const ordered = [], known = new Set();
  function add(item, kind, remoteId, content, quote) {
    const star = kind === "thought" ? metric(item.star, 5) : null;
    if (!content && !quote && star === null) return;
    const externalId = remoteId ? [bookId, kind, remoteId].join(":") : "";
    const chapter = chapters.get(id(item.chapterUid));
    const chapterName = text2(item.chapterName) || text2(chapter?.row.title);
    const timestamp = metric(item.createTime, 253402300799);
    const chapterIdx = metric(item.chapterIdx) ?? chapter?.index ?? Number.MAX_SAFE_INTEGER;
    const start = metric(text2(item.range).match(/^(\d+)(?:-|$)/)?.[1]) ?? Number.MAX_SAFE_INTEGER;
    // A missing chapter lookup on retry must not change a deletion key.
    const key = externalId || JSON.stringify([bookId, kind, item.chapterUid, item.chapterIdx, item.chapterName, item.range, timestamp, content, quote, star]);
    if (known.has(key)) return;
    known.add(key);
    const createdAt = timestamp ? new Date(timestamp * 1000).toISOString() : "";
    if (forShelf) {
      // Never copy the abstract into a thought: hiding/deleting a highlight
      // must also remove its text if the owner keeps the accompanying thought.
      ordered.push({chapterIdx, start, note:{key, kind, chapter:optional(chapterName,400),
        content:optional(content,60000), quote:optional(quote,30000), createdAt}});
      return;
    }
    const note = {
      title: text2(marks.book?.title),
      content,
      quote,
      chapter: chapterName,
      createdAt,
      star,
      tags: [],
      externalId,
      sourceUrl: readerLink(item, chapter?.row, marks.book),
      kind,
      source: "weread"
    };
    ordered.push({chapterIdx, start, note});
  }
  __name(add, "add");
  for (const entry of entries(marks.updated)) {
    if (Number(entry.type ?? 1) !== 1 || !matchesBook(entry)) continue;
    if (forShelf && hiddenEntry(entry)) continue;
    add(entry, "highlight", id(entry.bookmarkId), "", text2(entry.markText));
  }
  for (const row of reviews) {
    if (!matchesBook(row)) continue;
    const entry = row.review;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw failure2(message);
    if (!matchesBook(entry)) continue;
    if (forShelf && (hiddenEntry(row) || hiddenEntry(entry) || isReply(row) || isReply(entry) ||
        !hasChapter(entry) || !text2(entry.content))) continue;
    add(entry, "thought", id(entry.reviewId), text2(entry.content), forShelf ? "" : text2(entry.abstract));
  }
  ordered.sort((a,b) => a.chapterIdx - b.chapterIdx || a.start - b.start);
  return ordered.map(row => row.note);
}
const statPeriods = ["weekly", "monthly", "annually", "overall"];
const shelfId = /^(?:album:)?[a-zA-Z0-9_-]{1,160}$/;

// The gateway omits some fields. Preserve the distinction between unavailable and zero.
function metric(value, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;
}
async function storedStats(db) {
  if (!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='weread_stats'").first()) return {};
  const { results } = await db.prepare("SELECT mode,payload FROM weread_stats").all();
  return Object.fromEntries(results.filter(row => statPeriods.includes(row.mode)).map(row => [row.mode, JSON.parse(row.payload)]));
}
async function syncStats(env, mode = "monthly") {
  if (!statPeriods.includes(mode)) fail("请选择有效的统计周期。");
  const data = await call(env, "/readdata/detail", { mode, baseTime: 0 });
  function summary(name, unit) {
    const row = Array.isArray(data.readStat) && data.readStat.find(item => item?.stat === name);
    const value = text2(row?.counts).replaceAll(",", "");
    return value.endsWith(unit) ? metric(value.slice(0, -1).trim()) : null;
  }
  const values = {
    totalReadTime: metric(data.totalReadTime),
    dayAverageReadTime: metric(data.dayAverageReadTime),
    readDays: metric(data.readDays) ?? summary("阅读", "天"),
    readCount: metric(data.shareInfo?.hadReadingCount) ?? summary("读过", "本"),
    finishedCount: metric(data.shareInfo?.finishReadingCount) ?? summary("读完", "本")
  };
  if (Object.values(values).every(v => v === null)) throw failure2(message);
  const stats = {mode, baseTime: metric(data.baseTime), ...values, syncedAt: new Date().toISOString()};
  // Existing dashboard deployments can upgrade on their first successful sync.
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS weread_stats (mode TEXT PRIMARY KEY CHECK (mode IN ('weekly','monthly','annually','overall')), payload TEXT NOT NULL CHECK (json_valid(payload)))"),
    env.DB.prepare("INSERT INTO weread_stats(mode,payload) VALUES(?,?) ON CONFLICT(mode) DO UPDATE SET payload=excluded.payload")
      .bind(mode, JSON.stringify(stats))
  ]);
  return {stats};
}

function shelfFields(row, metadata) {
  const description = text2(metadata.intro || row.description).slice(0, 6000);
  return {
    author: (row.author || text2(metadata.author)).slice(0, 500),
    publisher: (text2(metadata.publisher) || row.publisher).slice(0, 250),
    publishedDate: weReadDate(metadata.publishTime) || row.publishedDate,
    isbn: normalizeISBN(label(metadata.isbn)) || row.isbn,
    category: (row.category || text2(metadata.category)).slice(0, 120),
    description, descriptionSource: "weread",
    coverUrl: weReadCover(row.coverUrl) || weReadCover(metadata.cover)
  };
}

const shelfYear = value => string(value).match(/^\d{4}/)?.[0];
function matchesShelfEdition(item, entry) {
  if (authorMatch(authors(item.author), authors(entry.author)) !== 2) return false;
  const title = compareTitles(titleParts(item.title), titleParts(entry.title), false);
  if (!title || title.missing || title.rank !== 3) return false;
  const publishers = item.publisher && entry.publisher;
  const year = shelfYear(item.publishedDate), other = shelfYear(entry.publishedDate);
  if (publishers && text(item.publisher) !== text(entry.publisher)) return false;
  if (year && other && year !== other) return false;
  return Boolean(publishers || (year && other));
}

// Limit extra work per batch. A transient failure affects only the matching
// request. An explicit refusal or rate limit stops further network requests.
function shelfCatalog(notices) {
  const memo = new Map(), checks = new Map();
  let remaining = 20, limited = false;
  async function fetchEntry(load) {
    for (let n = 1; ; n++) {
      if (limited || !remaining) return {code:limited ? "limited" : "budget", attempts:n-1};
      remaining--;
      try {
        return {value:await load(), attempts:n};
      } catch (error) {
        const status = error.httpStatus;
        const code = error.catalogCode || (["TimeoutError","AbortError"].includes(error.name) ? "timeout" : "network");
        if (code === "limited") limited = true;
        if (n === 1 && (code === "timeout" || code === "network" || status >= 500)) continue;
        return {code, status, attempts:n};
      }
    }
  }
  async function lookup(item, row) {
    const start = Date.now();
    const check = {bookId:item.id, stage:"match", code:"not_found", status:null, attempts:0};
    function finish(code, entry = null) {
      if (item.doubanRating == null) {
        check.code = code;
        check.checkedAt = new Date().toISOString();
        check.elapsedMs = Date.now() - start;
        checks.set(item.id, check);
      }
      return entry;
    }
    function verified(entry) {
      check.stage = "detail";
      check.status = 200;
      return finish(entry.doubanRating == null ? "unrated" : "rated", entry);
    }
    async function request(stage, key, load) {
      check.stage = stage;
      const cached = memo.has(key);
      if (!cached) memo.set(key, fetchEntry(load));
      const result = await memo.get(key);
      if (!cached) check.attempts += result.attempts;
      check.status = result.status ?? null;
      if (result.code) {
        check.code = result.code;
        return null;
      }
      return result.value;
    }
    const detail = url => request("detail", url, () => readSubject(url, 12000));
    if (item.doubanUrl || item.isbn) {
      let choices = [{doubanUrl:item.doubanUrl}];
      if (!item.doubanUrl) {
        const isbn = item.isbn;
        choices = await request("isbn", "isbn:" + isbn, () => byISBN(isbn));
        if (choices && !choices.length) choices = await request("suggest", "suggest:" + isbn, () => suggestions({isbn}, 10000));
      }
      if (!choices) return finish(check.code);
      for (const hit of choices.slice(0, 2)) {
        const entry = await detail(hit.doubanUrl);
        if (!entry) {
          if (check.code !== "not_found") return finish(check.code);
          continue;
        }
        if (!item.isbn || entry.isbn === item.isbn) return verified(entry);
        check.code = "mismatch";
        check.status = 200;
      }
      return finish(check.code);
    }
    if (!row || row.secret || row.medium !== "ebook" || !item.author ||
        !(item.publisher || shelfYear(item.publishedDate)) || row.title.length > 256 ||
        /[\x00-\x1f]|:\/\//.test(row.title)) return finish("insufficient");
    const choices = await request("suggest", "title:" + row.title, () => suggestions({title:row.title}, 10000));
    if (!choices) return finish(check.code);
    const titles = choices.filter(hit => {
      const match = compareTitles(titleParts(item.title), titleParts(hit.title), false);
      return match && !match.missing && match.rank === 3;
    });
    // Verify every plausible candidate before picking a single edition.
    if (!titles.length) return finish("not_found");
    if (titles.length > 3) return finish("ambiguous");
    let matched = null;
    for (const hit of titles) {
      const entry = await detail(hit.doubanUrl);
      if (!entry) return finish(check.code);
      if (!matchesShelfEdition(item, entry)) continue;
      if (matched) return finish("ambiguous");
      matched = entry;
    }
    return matched ? verified(matched) : finish("mismatch");
  }
  async function saveChecks(db, conflicts) {
    if (!checks.size) return;
    const rows = [...checks.values()];
    for (const check of rows) {
      if (conflicts.has(check.bookId)) check.code = "conflict";
    }
    if (limited) notices.add("豆瓣访问受限，请稍后重试。");
    if (rows.some(c => c.code !== "rated")) notices.add("部分评分未补齐，可查看「豆瓣查询记录」。");
    // A diagnostics failure must not turn a committed import into an API error.
    try {
      await db.batch([
        db.prepare("CREATE TABLE IF NOT EXISTS rating_checks (book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, payload TEXT NOT NULL CHECK(json_valid(payload)))"),
        db.prepare("INSERT INTO rating_checks(book_id,payload) SELECT b.id,j.value FROM json_each(?) j JOIN books b ON b.id=json_extract(j.value,'$.bookId')")
          .bind(JSON.stringify(rows)),
        db.prepare("DELETE FROM rating_checks WHERE rowid NOT IN (SELECT rowid FROM rating_checks ORDER BY json_extract(payload,'$.checkedAt') DESC, rowid DESC LIMIT 50)")
      ]);
    } catch {
      notices.add("未能保存本批豆瓣查询记录。");
    }
  }
  return {lookup, saveChecks, get limited() { return limited; }};
}

async function storedChecks(db) {
  if (!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rating_checks'").first()) return [];
  const {results} = await db.prepare("SELECT payload FROM rating_checks ORDER BY json_extract(payload,'$.checkedAt') DESC, rowid DESC LIMIT 50").all();
  return results.map(row => JSON.parse(row.payload));
}

async function selectedShelf(db, ids) {
  const {results} = await db.prepare(readCopies+" WHERE b.identity IN (SELECT 'weread:' || value FROM json_each(?)) AND json_extract(b.payload,'$.source')='weread-shelf'")
    .bind(JSON.stringify(ids)).all();
  return new Map(results.map(row => {
    const item = hydrateCopy(row);
    return [item.externalId, {item, payload:row.payload}];
  }));
}

async function fillRatings(db, ids, library = false) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 3 ||
      ids.some(key => typeof key !== "string" || !(library ? /^[a-z0-9_-]{1,100}$/i : shelfId).test(key)))
    fail("请每批选择 1 至 3 本已入库的书。");
  const current = library ? new Map() : await selectedShelf(db, ids);
  if (library) {
    const {results} = await db.prepare(readCopies+" WHERE b.id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(ids)).all();
    for (const row of results) {
      const item = hydrateCopy(row);
      if (item.source !== "weread") current.set(item.id, {item,payload:row.payload});
    }
  }
  const notices = new Set(), conflicts = new Set(), catalog = shelfCatalog(notices);
  const candidates = [...current.values()].filter(({item}) => item.doubanRating == null && (item.isbn || item.doubanUrl));
  const updates = (await Promise.all(candidates.map(async ({item,payload}) => {
    const entry = await catalog.lookup(item);
    if (entry?.doubanRating == null) return null;
    const {doubanUrl, doubanRating, ratingUpdatedAt} = entry;
    const next = {...item, doubanUrl, doubanRating, ratingUpdatedAt, updatedAt:new Date().toISOString()};
    return {id:item.id, statement:db.prepare("UPDATE books SET payload=? WHERE id=? AND payload=?")
      .bind(JSON.stringify(next), item.id, payload)};
  }))).filter(Boolean);
  if (updates.length) {
    const results = await db.batch(updates.map(row => row.statement));
    results.forEach((result, i) => { if (!result.meta.changes) conflicts.add(updates[i].id); });
  }
  await catalog.saveChecks(db, conflicts);
  const rated = updates.length - conflicts.size;
  return {rated, skipped:ids.length - rated, notice:[...notices].join(" "), limited:catalog.limited};
}

function fillShelfFields(item, fields) {
  const extra = {};
  for (const [key, limit] of Object.entries({author:500, publisher:250, publishedDate:80, category:120,
    isbn:13, description:6000, coverUrl:1200, doubanUrl:250})) {
    const value = string(fields[key]);
    if (!item[key] && value && !value.includes("\0")) extra[key] = value.slice(0, limit);
  }
  if (extra.description) extra.descriptionSource = fields.descriptionSource;
  if (item.doubanRating == null && fields.doubanRating != null && fields.doubanUrl && fields.ratingUpdatedAt) {
    extra.doubanRating = fields.doubanRating;
    extra.ratingUpdatedAt = fields.ratingUpdatedAt;
  }
  return Object.keys(extra).length ? {...item, ...extra} : item;
}

// The owner's endpoint also returns chapter thoughts, excerpts and replies.
// A book review needs a positive signal, not just an empty chapter name.
function personalBookReviews(rows, bookId) {
  const reviews = new Map();
  for (const row of rows) {
    const entry = row.review;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw failure2(message);
    if (!matchesBookId(row,bookId) || !matchesBookId(entry,bookId) || hiddenEntry(row) || hiddenEntry(entry) ||
        isReply(row) || isReply(entry) || hasChapter(entry)) continue;
    const star = metric(entry.star,5);
    const finished = [false,true,"0","1",0,1].includes(entry.isFinish);
    const content = text2(entry.content);
    if (star === null && !(finished && content)) continue;
    const time = metric(entry.createTime, 253402300799) || 0;
    const header = [
      star === null ? "" : star + " / 5 星",
      finished ? (Number(entry.isFinish) ? "已读完" : "未读完") : "",
      time ? new Date((time+28800)*1000).toISOString().slice(0,10) : ""
    ].filter(Boolean).join(" · ");
    const text = [header,content].filter(Boolean).join("\n");
    const key = id(entry.reviewId) || text;
    if (!reviews.has(key) || time > reviews.get(key).time) reviews.set(key, {text,time});
  }
  const value = [...reviews.values()].sort((a,b) => b.time-a.time).map(r => r.text).join("\n\n");
  if (value.length > 12000 || value.includes("\0")) throw failure2(message);
  return {value, count:reviews.size};
}

// Whitelist aggregate numbers. Never copy other readers' text, identities,
// friends, response links or HTML into the library.
function readerRatings(info, summary) {
  const parts = [], lines = [];
  const n = metric(info.newRatingCount);
  const score = typeof info.newRating === "string" && /^\d{1,3}(?:\.\d+)?$/.test(info.newRating)
    ? Number(info.newRating) : info.newRating;
  if (Number.isFinite(score) && score >= 0 && score <= 100 && n !== 0) parts.push(score + " / 100");
  if (n != null) parts.push(n + " 人评分");
  const total = metric(summary?.reviewsCnt), recent = metric(summary?.recentTotalCnt);
  if (total != null) parts.push(total + " 条点评");
  if (recent != null) parts.push("近期 " + recent + " 条点评");
  if (parts.length) lines.push(parts.join(" · "));
  const detail = info.newRatingDetail;
  if (detail && n) {
    const counts = ["good","fair","poor"].map(key => metric(detail[key]?.count ?? detail[key]));
    if (counts.every(count => count != null) && counts.reduce((a,b) => a+b,0) === n) {
      lines.push("推荐 " + counts[0] + " 人 · 一般 " + counts[1] + " 人 · 不行 " + counts[2] + " 人");
    }
  }
  const members = metric(summary?.deepVUniqueCount), ratio = metric(summary?.deepVRecommendValue,1000);
  if (members) lines.push(members + " 位资深会员点评" + (ratio == null ? "" : " · 推荐率 " + ratio/10 + "%"));
  return lines.join("\n");
}

async function shelfAnnotations(bookId, marks, rows, old, notices, failures) {
  const previous = old?.wereadNotes || [];
  const removed = new Set(old?.wereadRemoved);
  if (!marks && !rows) return null;
  try {
    const notes = collectNotes(bookId, marks || {updated:[]}, rows || [], true);
    const result = [];
    const chapters = new Map(previous.map(n => [n.key,n.chapter]));
    for (const note of notes) {
      const key = await hash(note.key);
      if (removed.has(key)) continue;
      if (!marks && !note.chapter) note.chapter = chapters.get(key) || "";
      result.push({...note, key});
    }
    // An unavailable endpoint is different from a successful empty list.
    if (!marks) result.push(...previous.filter(n => n.kind === "highlight"));
    if (!rows) result.push(...previous.filter(n => n.kind === "thought"));
    // Leave space in the D1 row for the rest of the book and future edits.
    if (new TextEncoder().encode(JSON.stringify([result,old?.wereadRemoved])).length > 1_200_000)
      throw failure2(message);
    return result;
  } catch {
    // A malformed or oversized entry need not block the other kind of note.
    if (marks && rows) {
      const first = await shelfAnnotations(bookId, marks, null, old, notices, failures);
      const previousBook = first ? {...old,wereadNotes:first} : old;
      return await shelfAnnotations(bookId, null, rows, previousBook, notices, failures) ?? first;
    }
    failures[marks ? "highlights" : "thoughts"] = "笔记过长或格式异常";
    notices.add("部分微信读书笔记过长或格式异常，已保留原有笔记。");
    return null;
  }
}

// Only fixed messages reach storage. Never include a gateway response, URL or reader ID.
function syncFailure(failures, keys, reason) {
  return error => {
    const safe = error?.status === 429 ? "请求受限，请稍后重试" :
      error?.status === 503 ? "微信读书授权失效" : reason;
    for (const key of keys) if (key) failures[key] = safe;
    return null;
  };
}

async function fetchBookReading(env, bookId, old, notices, wanted, failures, maxPages) {
  const wantPersonal = wanted.reviews && !old?.wereadReviewEdited;
  // Chapter thoughts and whole-book reviews use the same paginated owner feed.
  const [rows, marks, summary] = await Promise.all([
    wanted.thoughts || wantPersonal ? mine(env, bookId, maxPages).catch(syncFailure(failures,
      [wanted.thoughts && "thoughts", wantPersonal && "reviews"], "个人评价和章节想法未取全")) : null,
    wanted.highlights ? bookmarks(env, bookId)
      .catch(syncFailure(failures, ["highlights"], "划线未取全")) : null,
    !wanted.reviews || old?.wereadRatingInfoEdited ? null : call(env,"/review/list",{bookId,count:1})
      .then(data => {
        if (!matchesBookId(data,bookId)) throw failure2(message);
        return data;
      }).catch(syncFailure(failures, ["reviews"], "点评统计暂不可用"))
  ]);
  if (wanted.reviews && !old?.wereadRatingInfoEdited && !summary)
    notices.add("部分微信读书点评统计暂不可用。");
  let personal = null;
  if (wantPersonal) {
    try {
      if (rows) personal = personalBookReviews(rows, bookId);
    } catch { failures.reviews = "整书评价过长或格式异常"; }
    if (personal === null) notices.add("部分整书评价未能完整读取，已保留原有评价。可单独勾选该书重试。");
  }
  if (wanted.highlights && !marks) notices.add("部分划线未能完整读取，已保留原有划线。");
  if (wanted.thoughts && !rows) notices.add("部分章节想法未能完整读取，已保留原有想法。可单独勾选该书重试。");
  return {
    reviews: wanted.reviews ? {personal:personal?.value, count:personal?.count, summary} : null,
    annotations: await shelfAnnotations(bookId, marks, wanted.thoughts ? rows : null, old, notices, failures)
  };
}

function applyBookReviews(item, info, reviews) {
  if (!reviews) return item;
  const {personal,summary} = reviews;
  const next = {};
  if (personal != null && personal !== (item.wereadReview || "")) next.wereadReview = personal;
  if (!item.wereadRatingInfoEdited && (!item.wereadRatingInfo || (info.bookId && summary))) {
    const ratings = readerRatings(info,summary);
    if (ratings && ratings !== item.wereadRatingInfo) next.wereadRatingInfo = ratings;
  }
  return Object.keys(next).length ? {...item,...next} : item;
}

async function syncShelfBook(env, row, old, notices, catalog, options) {
  const {publishNew, publishExisting, includeReviews, sharing, syncReading, retryFailed} = options;
  const audio = row.medium === "audio";
  const bookId = row.externalId;
  const sync = {...old?.wereadSync, sourcePrivate:row.secret};
  const failures = {};
  const requested = (key, normal) => retryFailed ? sync[key]?.status === "failed" : syncReading || Boolean(normal);
  const wanted = {
    highlights: !audio && requested("highlights", sharing),
    thoughts: !audio && requested("thoughts", sharing),
    reviews: !audio && requested("reviews", includeReviews),
    progress: requested("progress", true)
  };
  if (!Object.values(wanted).some(Boolean) && old?.wereadSync?.sourcePrivate === row.secret) return null;
  const progressFailed = syncFailure(failures, ["progress"], "未能获取阅读进度");
  let detail, reading, metadata = {};
  if (audio && wanted.progress) {
    const albumId = bookId.slice(6);
    const album = await call(env, "/album/info", {albumId}).catch(progressFailed);
    if (album?.albumInfoExtra && [album.albumId,album.albumInfo?.albumId,album.albumInfoExtra.albumId]
        .every(value => value == null || id(value) === albumId)) {
      detail = album.albumInfoExtra;
      metadata = album.albumInfo || {};
    }
  } else if (!audio) {
    const needRatings = wanted.reviews && !old?.wereadRatingInfoEdited;
    const needInfo = !old || catalog || needRatings;
    const [progress, info, fetched] = await Promise.all([
      wanted.progress ? call(env, "/book/getprogress", {bookId}).catch(progressFailed) : null,
      needInfo ? call(env, "/book/info", {bookId})
        .catch(syncFailure(failures, [needRatings && "reviews"], "微信读书评分暂不可用")) : null,
      wanted.highlights || wanted.thoughts || wanted.reviews
        ? fetchBookReading(env,bookId,old,notices,wanted,failures,options.maxPages) : null
    ]);
    reading = fetched;
    if (progress?.book && matchesBookId(progress,bookId) && matchesBookId(progress.book,bookId)) detail = progress.book;
    if (needInfo) {
      if (info && id(info.bookId) === bookId) metadata = info;
      else {
        if (needRatings) failures.reviews ||= "微信读书评分暂不可用";
        notices.add("部分出版信息或评分未能获取，已保留书架资料。");
      }
    }
  }
  const fields = shelfFields(row, metadata);
  let item = old;
  if (!old) {
    const book = asBook({...fields, title:row.title.slice(0, 400), medium:row.medium, status:row.status,
      public:publishNew && !row.secret});
    item = {...book, source:"weread-shelf", externalId:row.externalId};
  } else if (catalog && !old.doubanUrl && !(old.isbn && fields.isbn && old.isbn !== fields.isbn)) {
    item = fillShelfFields(old, fields);
  }
  const beforeDouban = item;
  if (catalog && (item.doubanRating == null || !item.isbn || !item.author || !item.publisher ||
      !item.publishedDate || !item.coverUrl || !item.description)) {
    const entry = await catalog.lookup(item, row);
    if (entry) item = fillShelfFields(item, entry);
  }
  const rated = beforeDouban.doubanRating == null && item.doubanRating != null;
  // An existing Douban link pins an edition, even if the owner left ISBN blank.
  if (catalog && old?.doubanUrl && item.isbn && item.isbn === fields.isbn) item = fillShelfFields(item, fields);
  const enriched = item !== (old || beforeDouban);
  const beforeReviews = item;
  item = applyBookReviews(item, metadata, reading?.reviews);
  const reviewed = item !== beforeReviews;
  if (sharing) {
    // A shelf-wide default cannot undo the owner's earlier per-book opt-out.
    const settings = {...old?.wereadSharing};
    for (const key of ["highlights","thoughts","stats"]) settings[key] = sharing[key] && settings[key] !== false;
    if (JSON.stringify(settings) !== JSON.stringify(old?.wereadSharing)) item = {...item,wereadSharing:settings};
  }
  if (reading?.annotations && JSON.stringify(reading.annotations) !== JSON.stringify(old?.wereadNotes))
    item = {...item,wereadNotes:reading.annotations};
  if (old && publishExisting && !row.secret && !old.public) item = {...item,public:true};
  const now = new Date().toISOString();
  if (wanted.progress) {
    const progress = audio ? null : metric(detail?.progress, 100);
    const readTime = metric(audio ? detail?.listenTime : detail?.recordReadingTime);
    if (progress === null && readTime === null) {
      failures.progress ||= "未返回有效的进度或阅读时长";
      notices.add("部分进度暂不可用，已有进度未覆盖。");
    } else {
      const previous = old?.readingStats;
      const readingStats = {
        progress: progress ?? previous?.progress ?? null,
        readTime: readTime ?? previous?.readTime ?? null,
        lastReadAt: metric(detail?.updateTime) || row.lastReadAt || previous?.lastReadAt || null,
        syncedAt: now
      };
      // Opening a book sets readUpdateTime. Only activity or completion changes its status.
      // trackProgress describes an episode, and albumInfo.finish describes the series.
      const finished = !audio && (row.status === "finished" || readingStats.progress === 100);
      const started = readingStats.progress > 0 || readingStats.readTime > 0;
      const manual = old?.statusManual ?? (old?.status === "paused");
      const status = manual ? old.status :
        finished ? "finished" : started ? "reading" : row.status;
      item = {...item, status};
      if (!item.wereadSharing?.statsDeleted) item.readingStats = readingStats;
    }
  }
  function record(key, count) {
    if (!wanted[key]) return;
    const previous = sync[key];
    const reason = failures[key] || "";
    const lastSuccess = previous?.lastSuccessAt || (key === "progress" && old?.readingStats?.syncedAt) || "";
    sync[key] = {status:reason ? "failed" : "ok", attemptedAt:now,
      lastSuccessAt:reason ? lastSuccess : now, count:count ?? null, reason};
  }
  record("highlights", item.wereadNotes?.filter(n => n.kind === "highlight").length);
  record("thoughts", item.wereadNotes?.filter(n => n.kind === "thought").length);
  record("reviews", reading?.reviews?.count ?? sync.reviews?.count);
  record("progress", item.readingStats ? 1 : 0);
  // Persist diagnostics even on failure without bumping the content's modification time.
  const skipped = item === old && (wanted.progress ? Boolean(failures.progress) :
    !Object.keys(wanted).some(key => wanted[key] && !failures[key]));
  return {item:{...item, wereadSync:sync, updatedAt:skipped ? item.updatedAt : now}, skipped, enriched, rated, reviewed};
}

async function importShelf(env, {ids, updateOnly = false, enrich = !updateOnly,
    publishNew = true, publishExisting = false, includeReviews = !updateOnly,
    shareHighlights, shareThoughts, shareStats, syncReading = false, retryFailed = false}) {
  const flags = [shareHighlights, shareThoughts, shareStats];
  if (flags.some(v => v !== undefined && typeof v !== "boolean")) fail("请检查微信读书公开设置。");
  const sharing = !updateOnly || enrich || flags.some(v => v !== undefined)
    ? {highlights:shareHighlights ?? true, thoughts:shareThoughts ?? true, stats:shareStats ?? true} : null;
  if (!Array.isArray(ids) || !ids.length || ids.length > 10 || typeof updateOnly !== "boolean" || typeof enrich !== "boolean" ||
      typeof publishNew !== "boolean" || typeof publishExisting !== "boolean" || typeof includeReviews !== "boolean" ||
      ids.some(key => typeof key !== "string" || !shelfId.test(key))) fail("请每批选择 1 至 10 本微信读书书目。");
  if (typeof syncReading !== "boolean" || typeof retryFailed !== "boolean" ||
      ((syncReading || retryFailed) && (!updateOnly || ids.length > 3 || (syncReading && retryFailed) ||
        enrich || publishExisting || includeReviews || sharing)))
    fail("同步馆内阅读记录或重试失败项时，每次请选择 1 至 3 本书，不可同时修改导入设置。");
  // Resolve the live shelf's privacy flag server-side. Changing existing visibility is opt-in.
  const [remote, current] = await Promise.all([shelf(env), selectedShelf(env.DB, ids)]);
  const available = new Map(remote.books.filter(b => b.title && b.externalId).map(b => [b.externalId, b]));
  const keys = [...new Set(ids)], notices = new Set(), changes = [];
  const catalog = enrich ? shelfCatalog(notices) : null;
  // Reserve room for the rest of a batch. A single-book retry can use full pagination.
  const options = {publishNew, publishExisting, includeReviews, sharing, syncReading, retryFailed,
    maxPages:keys.length === 1 ? 35 : 5};
  const resolve = async key => {
    const row = available.get(key), previous = current.get(key);
    if (!row || (updateOnly && !previous)) {
      notices.add("部分书目已移出书架或不在馆内，已跳过。");
      return null;
    }
    const change = await syncShelfBook(env, row, previous?.item, notices, catalog, options);
    if (!change) return null;
    const {item, enriched, rated, reviewed} = change;
    const payload = JSON.stringify(item);
    // Compare the original JSON to avoid overwriting a concurrent edit or deletion.
    const statement = previous
      ? env.DB.prepare("UPDATE books SET payload=? WHERE id=? AND payload=?").bind(payload, item.id, previous.payload)
      : env.DB.prepare("INSERT INTO books(id,slug,identity,payload) VALUES(?,?,?,?) ON CONFLICT DO NOTHING")
          .bind(item.id, item.slug, bookKey(item), payload);
    return {statement, id:item.id, skipped:change.skipped, updating:Boolean(previous),
      publish:!previous?.item.public && item.public, enriched, rated, reviewed};
  };
  for (let i = 0; i < keys.length; i += 3) {
    const batch = await Promise.all(keys.slice(i, i + 3).map(resolve));
    changes.push(...batch.filter(Boolean));
  }
  const results = changes.length ? await env.DB.batch(changes.map(c => c.statement)) : [];
  let added = 0, updated = 0, enriched = 0, rated = 0, reviewed = 0, publishCount = 0;
  const conflicts = new Set();
  results.forEach((result, i) => {
    if (!result.meta.changes) {
      conflicts.add(changes[i].id);
      notices.add("部分藏本已变化，或相同 ISBN 和载体已在馆内，已跳过。请刷新后核对。");
      return;
    }
    if (changes[i].skipped) return;
    if (changes[i].enriched) enriched++;
    if (changes[i].rated) rated++;
    if (changes[i].reviewed) reviewed++;
    if (changes[i].publish) publishCount++;
    if (changes[i].updating) updated++;
    else added++;
  });
  if (catalog) await catalog.saveChecks(env.DB, conflicts);
  return {added, updated, enriched, rated, reviewed, publishCount,
    skipped: ids.length - added - updated, notice: [...notices].join(" "), limited:Boolean(catalog?.limited)};
}

async function weread(action, params, env = {}) {
  if (env.WEREAD_ENABLED !== "true" || !env.WEREAD_API_KEY) {
    throw failure2("\u5FAE\u4FE1\u8BFB\u4E66\u5C1A\u672A\u542F\u7528\uFF0C\u8BF7\u5148\u6838\u5B9E\u6388\u6743\u8303\u56F4\u548C\u514D\u8D39\u6761\u4EF6\u5E76\u5B8C\u6210\u8FDE\u63A5\u3002", 503);
  }
  switch (action) {
    case "shelf":
      return shelf(env);
    case "stats":
      return syncStats(env, params.mode);
    case "import":
      return importShelf(env, params);
    case "notebooks":
      return notebooks(env);
    case "notes":
      return notes(env, id(params?.bookId));
    default:
      throw failure2("\u4E0D\u652F\u6301\u8BE5\u5FAE\u4FE1\u8BFB\u4E66\u64CD\u4F5C\u3002", 400);
  }
}
__name(weread, "weread");

// src/admin.js
var liveUrl = "https://fxleyu.github.io/library/";
var json = __name((data, status = 200) => Response.json(data, { status }), "json");
var denied = __name(() => json({ error: "\u8BF7\u4F7F\u7528\u9986\u4E3B\u8D26\u53F7\u767B\u5F55\u3002" }, 401), "denied");
var coverHosts = "https://fxleyu.github.io/img/library/";
var allowedAssets = new Set(["/", "/index.html", "/admin.css", "/admin.js", "/common.js", "/books.js", "/reading.js"]);
var loginPage = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>\u9986\u4E3B\u767B\u5F55 \xB7 FXLEYU</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#fdfcf9;color:#202735;margin:0 auto;padding:18vh 8vw;max-width:40rem;font:16px/1.9 system-ui}h1{font:600 2.15rem/1.5 Songti SC,serif}header{border-bottom:1px solid #ddd;padding-bottom:18px;font-weight:700}a{color:#315eb5;text-decoration:none}p{color:#5e6778}.login{display:inline-block;padding:7px 20px;background:#315eb5;color:#fff;border-radius:5px;margin:12px 0 24px}</style><header><a href="' + liveUrl + '">FXLEYU\u3000/\u3000\u4E2A\u4EBA\u56FE\u4E66\u9986</a></header><main><h1>\u9986\u4E3B\u767B\u5F55</h1><p>\u7BA1\u7406\u85CF\u4E66\u4EC5\u9650\u9986\u4E3B\u3002\u6D4F\u89C8\u516C\u5F00\u4E66\u67B6\u65E0\u9700\u767B\u5F55\u3002</p><a class="login" href="/auth/login">\u4F7F\u7528 GitHub \u767B\u5F55</a><br><a href="' + liveUrl + '">\u524D\u5F80\u516C\u5F00\u4E66\u67B6 \u2192</a></main></html>';
var online = __name(async () => {
  try {
    const r = await fetch(liveUrl + "version.json", { redirect: "manual", signal: AbortSignal.timeout(3e3), cf: { cacheTtl: 0 } });
    const v = r.ok && (await r.json()).version;
    if (typeof v === "string" && /^[a-f0-9]{64}$/.test(v)) return v;
  } catch {
  }
  return "";
}, "online");
async function parse(req, max) {
  if (Number(req.headers.get("content-length")) > max) fail("\u63D0\u4EA4\u5185\u5BB9\u8FC7\u5927\u3002", 413);
  if (!req.body) fail("\u7F3A\u5C11\u8BF7\u6C42\u6B63\u6587\u3002");
  const reader = req.body.getReader(), decoder = new TextDecoder();
  let text3 = "", size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      fail("\u63D0\u4EA4\u5185\u5BB9\u8FC7\u5927\u3002", 413);
    }
    text3 += decoder.decode(value, { stream: true });
  }
  let data;
  try {
    data = JSON.parse(text3 + decoder.decode());
  } catch {
    fail("JSON \u683C\u5F0F\u9519\u8BEF\u3002");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("\u8BF7\u6C42\u683C\u5F0F\u9519\u8BEF\u3002");
  return data;
}
__name(parse, "parse");
async function recognize(env, body) {
  if (env.VISION_ENABLED !== "true" || !env.VISION) fail("\u8BC6\u522B\u5DF2\u6682\u505C\u3002", 503);
  const { requestId, image: image2 } = body;
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId) || typeof image2 !== "string" || !image2.startsWith("data:image/jpeg;base64,/9j/") || image2.length > 2796230) fail("\u8BF7\u91CD\u65B0\u9009\u62E9\u5C0F\u4E8E 2 MiB \u7684 JPEG \u56FE\u7247\u3002");
  return paidCall(env, requestId, "recognize", { image: image2 });
}
__name(recognize, "recognize");
async function paidCall(env, requestId, kind, input) {
  if (typeof requestId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)) fail("\u65E0\u6548\u7684\u8BF7\u6C42\u6807\u8BC6\u3002");
  const isSearch = kind === "research" || kind === "describe";
  const prefix = kind === "describe" ? "search:description:" : isSearch ? "search:" : "";
  if (kind === "describe") requestId = "description:" + requestId;
  const t = Date.now(), d = new Date(t);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const month = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const row = await env.DB.prepare(
    "INSERT OR IGNORE INTO ai_calls(id,started,status,model) SELECT ?,?,'pending',? WHERE NOT EXISTS(SELECT 1 FROM ai_calls WHERE started>? AND status='pending' AND (model LIKE 'search:%')=?) AND (SELECT count(*) FROM ai_calls WHERE started>? AND (model LIKE 'search:%')=?)<? AND (SELECT count(*) FROM ai_calls WHERE started>=? AND (model LIKE 'search:%')=?)<? AND (SELECT count(*) FROM ai_calls WHERE started>=? AND (model LIKE 'search:%')=?)<? AND (SELECT coalesce(sum(coalesce(tokens_in+tokens_out,?)),0) FROM ai_calls WHERE started>=? AND (model LIKE 'search:%')=?)<=?"
  ).bind(
    requestId,
    t,
    prefix + "pending",
    t - 105e3,
    +isSearch,
    t - 6e4,
    +isSearch,
    isSearch ? 8 : 3,
    day,
    +isSearch,
    isSearch ? 30 : 20,
    month,
    +isSearch,
    100,
    isSearch ? 32e3 : 12e3,
    month,
    +isSearch,
    isSearch ? 1468e3 : 488e3
  ).run();
  if (!row.meta.changes) fail("\u8BF7\u52FF\u91CD\u590D\u63D0\u4EA4\u3002\u8BF7\u7B49\u5F85\u4E0A\u6B21\u8BF7\u6C42\u5B8C\u6210\uFF0C\u6216\u68C0\u67E5\u5F53\u65E5\u548C\u5F53\u6708\u7528\u91CF\u3002", 429);
  let r, data;
  try {
    r = await env.VISION.fetch("https://internal/" + kind, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
    data = await r.json();
  } catch {
    await env.DB.prepare("UPDATE ai_calls SET status='unknown',elapsed=? WHERE id=?").bind(Date.now() - t, requestId).run();
    fail("OpenAI \u670D\u52A1\u672A\u8FD4\u56DE\u7ED3\u679C\uFF0C\u8BF7\u6838\u5BF9\u7528\u91CF\u540E\u518D\u8BD5\u3002", 502);
  }
  await env.DB.prepare("UPDATE ai_calls SET status=?, elapsed=?,tokens_in=?,tokens_out=?,model=? WHERE id=?").bind(
    r.ok ? "ok" : r.status === 504 ? "unknown" : "failed",
    Date.now() - t,
    data.usage?.input_tokens ?? null,
    data.usage?.output_tokens ?? null,
    prefix + (data.model || "unknown"),
    requestId
  ).run();
  return json(data, r.status);
}
__name(paidCall, "paidCall");
async function handle(req, env) {
  const user = await authenticate(req, env);
  if (user instanceof Response) return user;
  const path = new URL(req.url).pathname, method = req.method;
  if (!user) {
    if (path === "/" && method === "GET") return new Response(loginPage, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    return denied();
  }
  if (/^\/api\/(?:books|notes|state|export|restore|publication-status|preview|previous|releases|rollback|ratings|lookup|enrich|weread\/(?:ratings|import))(?:\/|$)/.test(path))
    await ensureEditions(env.DB);
  if (method === "GET") {
    if (path === "/api/cover") return coverResponse(req);
    if (path === "/api/publication-status") return json(await publicationStatus(env));
    if (path === "/api/published-cover") {
      const file = new URL(req.url).searchParams.get("path");
      if (!/^\/library\/covers\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(file)) return new Response(null,{status:404});
      const cover = await env.PUBLIC_DB.prepare("SELECT bytes FROM publication_covers WHERE path=?").bind(file).first();
      if (!cover) return new Response(null,{status:404});
      const bytes = new Uint8Array(cover.bytes);
      return new Response(bytes,{headers:{"Content-Type":mime(bytes),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
    }
    if (allowedAssets.has(path)) return env.ASSETS.fetch(req);
    if (path === "/api/state" || path === "/api/export") {
      const [books, notes2] = await Promise.all([records(env.DB, "books"), records(env.DB, "notes")]);
      if (path === "/api/export") {
        const full = new URL(req.url).searchParams.get("full") === "1";
        const backupBooks = books.map(({readingStats, wereadNotes, wereadSync, ...record}) => {
          if (full) restoreReading(record, {readingStats, wereadNotes, wereadSync});
          else if (wereadSync?.sourcePrivate) record.wereadSync = {sourcePrivate:true};
          return record;
        });
        const payload = { ...(full ? {format:2} : {}), books:backupBooks, notes:notes2 };
        return json({format:1, createdAt:new Date().toISOString(), ...payload,
          checksum:await hash(JSON.stringify(payload))});
      }
      for (const copies of workGroups(books)) {
        const workId=copies.find(b=>b.workId)?.workId;
        if (workId) for (const b of copies) b.workId=workId;
      }
      const enabled = Boolean(env.WEREAD_API_KEY) && env.WEREAD_ENABLED === "true";
      const [current, liveVersion, wereadStats, ratingChecks] = await Promise.all([
        env.PUBLIC_DB.prepare("SELECT version FROM publication WHERE id=1").first(),
        new URL(req.url).searchParams.get("deferLive") === "1" ? "" : online(),
        enabled ? storedStats(env.DB) : {}, storedChecks(env.DB)
      ]);
      return json({
        ...user,
        books,
        notes: notes2,
        liveUrl,
        liveVersion,
        version: current?.version || "",
        ai: !!env.VISION && env.VISION_ENABLED === "true",
        weread: enabled, wereadStats, ratingChecks
      });
    }
    if (path === "/api/preview") return json(await release(env));
    if (path === "/api/previous") return json(await release(env, null, true));
  }
  if (method === "POST") {
    const body = await parse(req, path.startsWith("/api/restore") ? 20 * 1024 * 1024 : path === "/api/recognize" ? 28e5 : 4e6);
    if (path === "/api/books") return json(await insert(env.DB, body.books, [], false, {includeId:body.includeId === true}));
    if (path === "/api/books/link" || path === "/api/books/unlink")
      return json(await groupBooks(env.DB, body, path.endsWith("/unlink")));
    if (path === "/api/books/include") return json(await includeBooks(env.DB, body));
    if (path === "/api/notes") return json(await insert(env.DB, [], body.notes));
    if (path === "/api/releases") return json(await release(env, body));
    if (path === "/api/rollback") return json(await release(env, body, true));
    if (path === "/api/restore" || path === "/api/restore/preview") {
      const { format=1, books, notes, checksum } = body;
      const full = format === 2;
      if (format !== 1 && !full) fail("无法识别备份版本。");
      const payload = { ...(full ? {format:2} : {}), books, notes };
      if ((checksum || full) && checksum !== await hash(JSON.stringify(payload))) fail("备份校验失败，未写入。");
      return json(await insert(env.DB, books, notes, true, {preview:path.endsWith("/preview"), full}));
    }
    if (path === "/api/ratings") return json(await fillRatings(env.DB, body?.ids, true));
    if (path === "/api/lookup" || path === "/api/enrich") {
      return json(await resolveBooks(
        env,
        body,
        path === "/api/lookup",
        (id2, queries) => paidCall(env, id2, "research", { queries }),
        (id2, books) => paidCall(env, id2, "describe", { books })
      ));
    }
    if (path === "/api/recognize") return recognize(env, body);
    if (path === "/api/weread/ratings") return json(await fillRatings(env.DB, body?.ids));
    const match = path.match(/^\/api\/weread\/(shelf|notebooks|notes|stats|import)$/);
    if (match) return json(await weread(match[1], body, env));
  }
  const item = path.match(/^\/api\/(books|notes)\/([a-z0-9_-]{1,100})$/i);
  if (item && (method === "PUT" || method === "DELETE")) {
    const table = item[1].toLowerCase();
    return json(await change(env.DB, table, item[2], method === "PUT" ? await parse(req, 4e5) : null, method));
  }
  return json({ error: "\u9875\u9762\u6216\u63A5\u53E3\u4E0D\u5B58\u5728\u3002" }, 404);
}
__name(handle, "handle");
var admin_default = {
  async fetch(req, env) {
    let res;
    try {
      res = await handle(req, env);
    } catch (e) {
      if (Number.isInteger(e.status) && e.status >= 400 && e.status <= 599) res = json({ error: e.message }, e.status);
      else if (/FOREIGN KEY/.test(e.message)) res = json({ error: "\u8BF7\u5148\u89E3\u9664\u5173\u8054\u7B14\u8BB0\u6216\u6838\u5BF9\u6240\u9009\u85CF\u4E66\u3002" }, 409);
      else if (/UNIQUE constraint/.test(e.message)) res = json({ error: "\u8BE5\u4E66\u6216\u7B14\u8BB0\u5DF2\u5B58\u5728\uFF0C\u8BF7\u52FF\u91CD\u590D\u5F55\u5165\u3002" }, 409);
      else res = json({ error: "\u6682\u65F6\u65E0\u6CD5\u5B8C\u6210\u8BF7\u6C42\uFF0C\u8BF7\u5237\u65B0\u540E\u6838\u5BF9\u6570\u636E\u3002" }, 503);
    }
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "private, no-store");
    out.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    out.headers.set("Referrer-Policy", "no-referrer");
    out.headers.set("X-Content-Type-Options", "nosniff");
    out.headers.set("X-Frame-Options", "DENY");
    out.headers.set("Permissions-Policy", "microphone=(), geolocation=()");
    out.headers.set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: " + coverHosts + "; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    return out;
  }
};
export {
  admin_default as default,
  recognize
};
