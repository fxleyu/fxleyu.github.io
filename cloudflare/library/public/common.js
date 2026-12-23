export const $ = (selector, root = document) => root.querySelector(selector);
export const all = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
export const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim();
export const matches = (values, q) => values.some(v => normalize(v).includes(normalize(q)));
export const join = values => values.filter(v => v !== '' && v != null).map(esc).join(' · ');
export const statuses = {reading:'在读', unread:'想读', finished:'已读', paused:'暂停', unknown:'未标记'};
export function statusLabel(book) {
  return book.status==='unread' && /^douban-\d+$/.test(book.slug) ? '未读' : statuses[book.status] || '未标记';
}
export const kinds = {note:'笔记', highlight:'划线', thought:'想法'};
export const media = {paper:'纸书', ebook:'电子书', audio:'有声书'};
export const sourceNames = {manual:'手动', history:'旧文', photo:'照片', weread:'微信读书', 'weread-shelf':'微信读书', file:'文件'};
export const state = {};
export const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
export function day(value) {
  return value ? String(value).slice(0,10) : '';
}
export function safeLink(value, reader = false) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.username || url.password) return '';
    if (url.protocol === 'https:' || (reader && url.protocol === 'weread:' && ['reading','bestbookmark'].includes(url.hostname))) return url.href;
  } catch {}
  return '';
}
export const field = (label, key, value, attrs = '', span = '') =>
  `<label class="field ${span}">${label}<input name="${key}" value="${esc(value)}" ${attrs}></label>`;
export const area = (label, key, value, rows = 3) =>
  `<label class="field wide">${label}<textarea name="${key}" rows="${rows}">${esc(value)}</textarea></label>`;
export function select(label, key, values, selected) {
  return `<label class="field">${label}<select name="${key}">${Object.entries(values).map(([k,v]) =>
    `<option value="${esc(k)}" ${k===selected?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
}
export function bookPicker(selected, list = state.books) {
  return select('关联藏书','bookId', Object.fromEntries([['','不关联'],...list.map(b=>[b.id,[b.title,b.author,b.isbn||b.publisher].filter(Boolean).join(' · ')])]), selected);
}
let timer;
export function notify(message) {
  clearTimeout(timer);
  $('#result').textContent = message;
  $('#result').hidden = false;
  timer = setTimeout(() => { $('#result').hidden = true; }, 5000);
}
export function report(root, message) {
  const el = $('.error',root);
  if (!el) {
    if (message) notify(message);
    return;
  }
  el.textContent = message;
  el.hidden = !message;
  if (message) el.scrollIntoView({block:'nearest'});
}

export async function api(path, body, method = body === undefined ? 'GET' : 'POST', signal) {
  const response = await fetch(path, {
    method, signal, cache:'no-store', credentials:'same-origin', redirect:'error',
    headers:{Accept:'application/json', ...(method==='GET' ? {} : {'Content-Type':'application/json','X-Library':'1','X-CSRF-Token':state.csrf})},
    body:body === undefined ? undefined : JSON.stringify(body)
  }).catch(() => { throw Error('未收到服务响应，请检查网络和登录状态。提交后若结果不明，请先刷新核对。'); });
  if (response.status === 401) {
    for (const modal of all('dialog')) modal.close();
    $('#workspace').hidden = true;
    $('#loading').hidden = false;
    $('#loading').innerHTML='登录已过期。重新登录后请先核对刚才的操作是否已保存。 <a href="/auth/login">重新登录</a>　<a href="https://fxleyu.github.io/library/">返回公开书架</a>';
    throw Error('登录已过期。重新登录后请核对保存结果。');
  }
  if (response.status === 204 || (path === '/auth/logout' && response.ok)) return {};
  const data = await response.json().catch(() => { throw Error('无法读取服务响应，请重新登录或稍后重试。'); });
  if (!response.ok) throw Error(data.error || '请求未完成，请稍后重试。');
  return data;
}

export async function refresh() {
  const data = await api('/api/state?deferLive=1');
  if (!data.user || !Array.isArray(data.books) || !Array.isArray(data.notes)) throw Error('未能验证馆主身份。');
  Object.assign(state,data,{publication:null});
  window.dispatchEvent(new Event('librarychange'));
}
export async function saved(message) {
  try { await refresh(); notify(message); }
  catch (e) { notify(`${message}，但未能刷新列表。请重新加载。`); }
}
export function formDialog(title, body, primary, action, {side='',wide=false} = {}) {
  const d = document.createElement('dialog');
  d.setAttribute('aria-label',title);
  if (wide) d.className = 'large';
  d.innerHTML = `<form autocomplete="off">
    <div class="modal-title"><h2>${esc(title)}</h2><button class="link" type="button" data-close aria-label="关闭">×</button></div>
    <div class="body">${body}</div>
    <div class="error" role="alert" hidden></div>
    <div class="bar">${side}<span class="spacer"></span>
      <button type="button" data-close>取消</button><button class="primary" type="submit">${primary}</button>
    </div></form>`;
  const form = $('form',d);
  const submit = $('[type=submit]',d);
  for (const b of all('[data-close]',d)) b.onclick = () => d.close();
  d.oncancel = e => { if (d.hasAttribute('aria-busy')) e.preventDefault(); };
  d.onclose = () => d.remove();
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled || d.hasAttribute('aria-busy')) return;
    const original = submit.textContent;
    const values = Object.fromEntries(new FormData(form));
    report(d,'');
    d.setAttribute('aria-busy','true');
    submit.textContent = '处理中…';
    const enabled = all('button:enabled,input:enabled,select:enabled,textarea:enabled',form);
    for (const el of enabled) el.disabled = true;
    try {
      const result = await action(values,d,form);
      if (result !== false) d.close();
    } catch (err) { report(d,err.message); }
    finally {
      for (const el of enabled) el.disabled = false;
      d.removeAttribute('aria-busy');
      submit.textContent = original;
    }
  };
  document.body.append(d);
  d.showModal();
  return d;
}

export function bindDelete(d, path, message) {
  $('[data-delete]',d).onclick = async () => {
    if (!confirm(message)) return;
    const controls = all('button:enabled',d);
    controls.forEach(el=>el.disabled=true);
    try { await api(path,{},'DELETE'); d.close(); await saved('已删除'); }
    catch (e) { report(d,e.message); }
    finally { controls.forEach(el=>el.disabled=false); }
  };
}
export function bindTask(root, selector, task, busyLabel = '加载中…') {
  const button = $(selector,root);
  button.onclick = async () => {
    report(root,'');
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busyLabel;
    try { await task(button); }
    catch (e) { report(root,e.message); }
    finally { button.disabled = false; button.textContent = label; }
  };
}

export async function addRows(path, rows) {
  let added = 0, skipped = 0;
  if (!rows.length) throw Error('请至少勾选一条。');
  for (let i=0; i<rows.length; i+=100) {
    try {
      const result = await api('/api/'+path,{[path]:rows.slice(i,i+100)});
      added += result.added;
      skipped += result.skipped;
    } catch (e) {
      if (i) { await saved(`已新增 ${added} 条`); throw Error(`已新增 ${added} 条，可核对后重试。${e.message}`); }
      throw e;
    }
  }
  const hint=path==='books'&&added&&rows.some(b=>b.public===true)?'。请到「发布」核对并确认，公开书架才会更新。':'';
  await saved(`已新增 ${added} 条${skipped ? '，跳过重复 '+skipped+' 条' : ''}${hint}`);
}
