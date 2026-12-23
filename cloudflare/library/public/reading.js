import { $, all, esc, join, area, field, select, bookPicker, formDialog, kinds, media, statuses, state,
  safeLink, bindTask, bindDelete, addRows, api, saved, matches, report, notify } from './common.js';

const parseTags = text=>[...new Set(text.split(/[,，、\s]+/).filter(Boolean))];

export function editNote(note = {}) {
  const path = '/api/notes/'+encodeURIComponent(note.id);
  const d = formDialog(note.id?'编辑笔记':'新建笔记',`
    <div class="fields">
      ${bookPicker(note.bookId)}
      ${select('类型','kind',kinds,note.kind)}
      ${field('标题','title',note.title)}
      ${field('章节','chapter',note.chapter)}
      ${area('划线 / 书摘','quote',note.quote)}
      ${area('想法 / 正文','content',note.content,5)}
      ${field('标签','tags',note.tags?.join('，'),'placeholder="用逗号分隔"','wide')}
      ${field('原文链接','sourceUrl',note.sourceUrl,'placeholder="https://…"','wide')}
    </div><p class="muted">关联已选公开图书的笔记将在确认发布时随书公开，含书摘和标签。未关联的笔记不会公开。</p>`,
    '保存笔记', async values => {
      if (!values.content.trim()&&!values.quote.trim()) throw Error('请填写正文或书摘。');
      const data={...note,...values,tags:parseTags(values.tags),source:note.source||'manual'};
      if (note.id) { await api(path,data,'PUT'); await saved('笔记已保存'); }
      else await addRows('notes',[data]);
    },{side:note.id?'<button type="button" class="link danger" data-delete>删除笔记</button>':''});
  if (note.id) bindDelete(d,path,'确定删除这条笔记？');
}

export function parseNotes(text, format = 'auto') {
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if (!text) throw Error('请先选择文件或粘贴笔记。');
  if (format==='json' || (format==='auto'&&/^[\[{]/.test(text))) {
    let data;
    try { data=JSON.parse(text); }
    catch { throw Error('JSON 格式不正确。如需按原文导入，请选择纯文本。'); }
    const list=Array.isArray(data)?data:data?.notes;
    if (!Array.isArray(list)) throw Error('请选择 JSON 数组或包含 notes 数组的文件。');
    return list.map(n=>{
      if (typeof n==='string') n={content:n};
      if (n?.source==='weread') throw Error('微信读书记录仅限按需查看，请从文件中移除。');
      if (!n || ![n.content,n.quote,n.text].some(v=>typeof v==='string'&&v.trim())) throw Error('有记录缺少有效的 content、text 或 quote 字段。');
      return {title:n.title||n.bookTitle||'',chapter:n.chapter||'',kind:Object.hasOwn(kinds,n.kind)?n.kind:'note',
        quote:n.quote||'',content:n.content||n.text||'',tags:Array.isArray(n.tags)?n.tags:[],sourceUrl:n.sourceUrl||'',
        source:'file',externalId:n.externalId||''};
    });
  }
  if (format==='txt') return [{kind:'note',content:text,source:'file'}];
  let title='',chapter='',content=[],quote=[];
  const result=[];
  const flush=()=>{
    const body=content.join('\n').trim(), excerpt=quote.join('\n').trim();
    if (body||excerpt) result.push({title,chapter,content:body,quote:excerpt,source:'file',kind:excerpt?(body?'thought':'highlight'):'note'});
    content=[];quote=[];
  };
  for (const line of text.split('\n')) {
    if (/^#\s+/.test(line)) {flush();title=line.replace(/^#\s+/,'');chapter='';}
    else if (/^#{2,6}\s+/.test(line)) {flush();chapter=line.replace(/^#+\s+/,'');}
    else if (/^---\s*$/.test(line)) flush();
    else if (/^>\s?/.test(line)) quote.push(line.replace(/^>\s?/,''));
    else content.push(line);
  }
  flush();
  return result.length?result:[{kind:'note',content:text,source:'file'}];
}

function previewNotes(notes, id='', title='') {
  if (!notes.length) throw Error('没有可导入的笔记。');
  const d = formDialog('核对笔记',`
    ${title?'《'+esc(title)+'》 · ':''}共 ${notes.length} 条
    ${bookPicker(id)}
    <p class="muted">所选笔记会关联同一本书，留空则不关联。请只导入自有内容。</p>
    <label class="check"><input type="checkbox" data-all checked>全选</label>
    ${notes.map((n,i)=>`<label class="choice">
      <input type="checkbox" data-note="${i}" checked>
      <span><strong>${join([n.title,n.chapter,kinds[n.kind]])}</strong>
      <span class="prose">${esc([n.quote,n.content].filter(Boolean).join('\n'))}</span></span>
      </label>`).join('')}`,'确定导入',async values=>{
      const chosen=all('[data-note]:checked',d).map(el=>{
        const n=notes[el.dataset.note];
        return {...n,bookId:values.bookId,title:n.title||title};
      });
      await addRows('notes',chosen);
    });
  const toggle=$('[data-all]',d);
  toggle.onchange=()=>all('[data-note]',d).forEach(el=>el.checked=toggle.checked);
}

export function importNotes() {
  const d = formDialog('导入笔记',`
    <label class="field">选择文件<input type="file" accept=".txt,.md,.markdown,.json"></label>
    ${select('解析方式','format',{auto:'自动识别',markdown:'Markdown',txt:'纯文本',json:'JSON'},'auto')}
    ${area('或粘贴文字','text','',9)}
    <p class="muted">Markdown 使用一级标题作书名，二级标题作章节，&gt; 标记书摘，--- 分隔笔记。按纯文本导入会完整保留为一条。</p>`,
    '预览笔记',values=>{ previewNotes(parseNotes(values.text,values.format)); });
  $('[type=file]',d).onchange=async e=>{
    const file=e.target.files[0];
    if (!file) return;
    try {
      if (file.size>5*1024*1024) throw Error('请使用 5 MB 以内的文件。');
      const text=await file.text();
      $('[name=text]',d).value=text;
      $('[name=format]',d).value=/\.txt$/i.test(file.name)?'txt':/\.json$/i.test(file.name)?'json':'markdown';
      report(d,'');
    } catch(err) { report(d,err.message); }
  };
}

const periods={weekly:'本周',monthly:'本月',annually:'今年',overall:'全部时间'};
const dateTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit'});
function timestamp(value) {
  if (!value) return '';
  const date=new Date(typeof value==='number'?value*1000:value);
  return Number.isFinite(date.getTime())?dateTime.format(date):'';
}
function duration(seconds) {
  if (!Number.isFinite(seconds)||seconds<0) return '';
  if (seconds<60) return Math.floor(seconds)+' 秒';
  const hours=Math.floor(seconds/3600), minutes=Math.floor(seconds/60)%60;
  return [hours?hours+' 小时':'',minutes?minutes+' 分钟':''].filter(Boolean).join(' ');
}
export function readingInfo(book) {
  const stats=book.readingStats;
  if (!stats) return book.source==='weread-shelf'?'<small class="reading-info">微信读书 · 暂未同步进度</small>':'';
  const audio=book.medium==='audio';
  const time=duration(stats.readTime), last=timestamp(stats.lastReadAt), synced=timestamp(stats.syncedAt);
  const summary=join([
    !audio&&Number.isFinite(stats.progress)?'进度 '+stats.progress+'%':'',
    time?(audio?'收听 ':'阅读 ')+time:'',
    last?'上次'+(audio?'收听 ':'阅读 ')+last:''
  ]);
  return `<small class="reading-info" title="${synced?'同步于 '+esc(synced):''}">微信读书 · ${summary||'暂无进度数据'}</small>`;
}
function statsView(root) {
  const mode=$('#stats-mode',root), button=$('#refresh-stats',root);
  const grid=$('[data-stats]',root), status=$('[data-stats-time]',root);
  const pending=new Set();
  function show() {
    const value=state.wereadStats?.[mode.value];
    const metric=(n,unit)=>Number.isFinite(n)?n+' '+unit:'';
    const values=[
      ['阅读时长',duration(value?.totalReadTime)],['日均阅读',duration(value?.dayAverageReadTime)],
      ['阅读天数',metric(value?.readDays,'天')],['读过',metric(value?.readCount,'本')],
      ['读完',metric(value?.finishedCount,'本')]
    ];
    grid.innerHTML=values.map(([key,v])=>`<div><dt>${key}</dt><dd>${esc(v||'—')}</dd></div>`).join('');
    const synced=timestamp(value?.syncedAt), base=timestamp(value?.baseTime);
    status.textContent=[base?'统计日期 '+base.slice(0,10):'',synced?'上次同步 '+synced:'暂无同步记录'].filter(Boolean).join(' · ');
    button.disabled=!state.weread||pending.has(mode.value);
    button.textContent=pending.has(mode.value)?'同步中…':'刷新统计';
  }
  async function sync() {
    const key=mode.value;
    report(root,'');
    if (!state.weread||pending.has(key)) return show();
    pending.add(key);
    show();
    try {
      const {stats}=await api('/api/weread/stats',{mode:key});
      if (stats?.mode!==key) throw Error('未能核对统计周期，请重试。');
      if (root.isConnected) (state.wereadStats??={})[key]=stats;
    } catch(e) {
      if (root.isConnected&&mode.value===key) report(root,e.message);
    } finally {
      pending.delete(key);
      if (root.isConnected&&mode.value===key) show();
    }
  }
  button.onclick=mode.onchange=sync;
  sync();
}

export function weread(root,mode='monthly') {
  const imported=state.books.filter(b=>b.source==='weread-shelf'&&b.externalId);
  const disabled=state.weread?'':'disabled';
  root.insertAdjacentHTML('beforeend',`<section class="plain weread-stats">
    <div class="split"><h2>阅读统计</h2>
      <div class="inline"><select id="stats-mode" aria-label="统计周期">${Object.entries(periods).map(([k,v])=>
        `<option value="${k}" ${k===mode?'selected':''}>${v}</option>`).join('')}</select>
        <button id="refresh-stats">刷新统计</button></div>
    </div>
    <dl data-stats></dl>
    <small data-stats-time aria-live="polite"></small>
    <small>个人统计、阅读进度和时长仅自己可见，不会发布到公开书架。</small>
    <div class="error" role="alert" hidden></div>
  </section>
  <section class="plain weread-shelf">
    <h2>微信书架</h2>
    <p>${state.weread?'勾选电子书或有声书，导入「我的藏书」。新书默认仅自己可见。':'连接未启用。请先核对微信读书授权并在管理服务配置连接。'}</p>
    <div class="actions">
      <button class="primary" id="shelf" ${disabled}>读取书架</button>
      ${imported.length?`<button id="sync-books" ${disabled}>更新全部进度（${imported.length} 本）</button>`:''}
    </div>
    <small>更新进度仅同步已导入图书的阅读状态和个人统计，保留编辑过的书目信息和笔记。已公开图书的阅读状态会在下次确认发布后更新。</small>
    <div class="error" role="alert" hidden></div>
  </section>
  <section class="plain weread-notes">
    <h2>微信笔记本</h2>
    <p>划线和想法仅限在线查看，不导入、不公开、不备份。</p>
    <button id="notebooks" ${disabled}>读取笔记本</button>
    <div class="error" role="alert" hidden></div>
  </section>`);
  statsView($('.weread-stats',root));
  const shelf=$('.weread-shelf',root);
  bindTask(shelf,'#shelf',async button=>{
    const update=$('#sync-books',shelf);
    if (update) update.disabled=true;
    try {
      const data=await api('/api/weread/shelf',{});
      if (button.isConnected) chooseShelf(data);
    } finally { if (update) update.disabled=false; }
  });
  if (imported.length) bindTask(shelf,'#sync-books',async button=>{
    const read=$('#shelf',shelf);
    read.disabled=true;
    try {
      await importShelf(imported.map(b=>b.externalId),true,(n,total)=>{button.textContent=`更新进度 ${n} / ${total}`;});
    } finally { read.disabled=false; }
  });
  bindTask($('.weread-notes',root),'#notebooks',async button=>{
    const data=await api('/api/weread/notebooks',{});
    if (button.isConnected) chooseNotebooks(data);
  });
}
function download(name,content,type) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type}));
  a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
export function backup(root) {
  root.insertAdjacentHTML('beforeend',`<section class="plain">
    <h2>备份个人数据</h2>
    <p>JSON 用于恢复藏书与个人笔记，包含已导入的微信书目和来源标识。Markdown 用于整理个人笔记。微信读书的在线笔记和个人阅读统计不会导出。</p>
    <div class="actions"><button id="export">下载 JSON 备份</button><button id="markdown">导出 Markdown 笔记</button></div>
    <div class="error" role="alert" hidden></div>
    </section>
    <section class="plain"><h2>从备份恢复</h2>
    <p>选择 JSON 文件预览，确认后合并到当前书库。单次可恢复最多 5000 本书和 5000 条笔记，文件不超过 20 MiB。恢复不会直接更新公开网站。</p>
    <label class="button">选择备份文件<input type="file" accept=".json" aria-label="选择备份文件"></label>
    </section>`);
  bindTask(root,'#export',async()=>{
    const data=await api('/api/export');
    download('library-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(data,null,2),'application/json');
  });
  bindTask(root,'#markdown',async()=>{
    const data=await api('/api/export');
    const books=new Map(data.books.map(b=>[b.id,b]));
    const notes=data.notes.filter(n=>n.source!=='weread' && books.get(n.bookId)?.source!=='weread');
    if (!notes.length) throw Error('没有可导出的个人笔记。');
    const body=notes.map(n=>[
      '# '+(n.title||books.get(n.bookId)?.title||'笔记'),
      n.chapter?'## '+n.chapter:'',
      n.quote?n.quote.split('\n').map(line=>'> '+line).join('\n'):'',
      n.content,n.tags?.map(tag=>'#'+tag).join(' '),safeLink(n.sourceUrl)
    ].filter(Boolean).join('\n\n')).join('\n\n---\n\n');
    download('reading-notes.md',body,'text/markdown;charset=utf-8');
  });
  $('input',root).onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if (!file) return;
    try {
      if (file.size>20*1024*1024) throw Error('文件过大，请检查备份。');
      const data=JSON.parse(await file.text());
      if (!Array.isArray(data?.books)||!Array.isArray(data.notes)) throw Error('备份需含 books 和 notes 两组数据。');
      const {books,notes}=data;
      if (books.length>5000 || notes.length>5000) throw Error('单次恢复最多 5000 本书及 5000 条笔记。');
      const ids=new Set(state.books.map(b=>b.id));
      const shelf=new Set(), isbns=new Set();
      for (const b of state.books) {
        if (b.source==='weread-shelf') shelf.add(b.externalId);
        else if (b.isbn) isbns.add(b.isbn);
      }
      const repeats=books.filter(b=>ids.has(b.id)||
        (b.source==='weread-shelf'?shelf.has(b.externalId):isbns.has(b.isbn))).length;
      formDialog('恢复预览',`<p>${esc(file.name)}</p>
        <p>包含 ${books.length} 本书、${notes.length} 条笔记。按标识或 ISBN 初步匹配到 ${repeats} 本重复图书。</p>
        <p class="muted">确认后由服务端校验并合并，请先备份当前数据。</p>`,
        '确认恢复',async()=>{
          const result=await api('/api/restore',{books,notes,checksum:data.checksum});
          await saved('已合并备份'+(result.added!=null?'，新增 '+result.added+' 条':''));
        });
    } catch(err) { notify(err instanceof SyntaxError?'不是有效的 JSON 文件。':err.message); }
  };
}

function remoteWindow(title, summary, rows, text, render) {
  const d=formDialog(title,`<p>${summary}</p>
    <input type="search" aria-label="筛选当前列表" placeholder="在当前列表中查找">
    <div data-remote></div>`,'完成',()=>{});
  $('.bar [data-close]',d).remove();
  const target=$('[data-remote]',d);
  const input=$('input[type=search]',d);
  function filter() {
    target.innerHTML=rows.map((row,i)=>matches(text(row),input.value)?render(row,i):'').join('')||'<p class="muted">暂无匹配记录</p>';
  }
  input.oninput=filter;
  filter();
  return d;
}

function remoteLink(value) {
  const url=safeLink(value,true);
  return url?`<a href="${esc(url)}" target="_blank" rel="noreferrer">打开原文 ↗</a>`:'';
}

// Send only the explicitly selected IDs. Completed batches must not be repeated on retry.
export async function importShelf(selection, updateOnly, progress=()=>{}) {
  const ids=[...new Set(selection)];
  if (!ids.length) throw Error('请先勾选图书。');
  let added=0, updated=0, skipped=0, done=0;
  const notices=new Set();
  const summary=()=>[updateOnly?'':`新增 ${added} 本`,`更新 ${updated} 本`,skipped?`跳过 ${skipped} 本`:'',...notices].filter(Boolean).join('，');
  try {
    while (done<ids.length) {
      const batch=ids.slice(done,done+10);
      const result=await api('/api/weread/import',updateOnly?{ids:batch,updateOnly:true}:{ids:batch});
      added+=result.added;
      updated+=result.updated;
      skipped+=result.skipped;
      if (result.notice) notices.add(result.notice);
      done+=batch.length;
      progress(done,ids.length,batch);
    }
  } catch(e) {
    if (!done) throw e;
    const message=`已处理 ${done} / ${ids.length} 本，${summary()}。${e.message}`;
    await saved(message);
    throw Error(message);
  }
  await saved(summary());
}

function chooseShelf({books,ebookCount,albumCount,hasArticles}) {
  const selectable=b=>b.title&&typeof b.externalId==='string'&&/^(?:album:)?[a-zA-Z0-9_-]{1,160}$/.test(b.externalId);
  const selected=new Set();
  const d=formDialog('微信读书书架',`
    <p>电子书 ${Number(ebookCount)} 本 · 有声书 ${Number(albumCount)} 本${hasArticles?' · 文章收藏不参与导入':''}</p>
    <p class="muted">新书默认仅自己可见。勾选已导入的书只更新统计和阅读状态，不覆盖书目和笔记。微信笔记仅在线查看。</p>
    <div class="toolbar shelf-tools">
      <input type="search" aria-label="搜索微信书架" placeholder="搜索书名、作者或分类">
      <select aria-label="载体" data-medium><option value="">全部载体</option><option value="ebook">电子书</option><option value="audio">有声书</option></select>
      <select aria-label="导入状态" data-imported><option value="">全部图书</option><option value="new">未导入</option><option value="imported">已导入</option><option value="selected">已选</option></select>
    </div>
    <div class="split">
      <label class="check"><input type="checkbox" data-all>全选当前结果${books.some(b=>b.secret)?'（私密图书需逐本勾选）':''}</label>
      <button type="button" class="link" data-clear>清空选择</button>
    </div>
    <small data-matches></small>
    <div data-remote></div>`,'导入或更新',async()=>{
      const ids=[...selected];
      try {
        await importShelf(ids,ids.every(id=>imported.has(id)),(done,total,batch)=>{
          batch.forEach(id=>selected.delete(id));
          submit.textContent=`处理中 ${done} / ${total}`;
        });
      } catch(e) {
        imported=localBooks();
        filter();
        throw e;
      }
    },{side:'<small data-selected aria-live="polite"></small>',wide:true});
  const localBooks=()=>new Map(state.books.filter(b=>b.source==='weread-shelf'&&b.externalId).map(b=>[b.externalId,b]));
  let imported=localBooks(), visible=[];
  const search=$('[type=search]',d), medium=$('[data-medium]',d), status=$('[data-imported]',d);
  const target=$('[data-remote]',d), submit=$('[type=submit]',d), checkAll=$('[data-all]',d);
  const clear=$('[data-clear]',d);
  function counts() {
    const bulk=visible.filter(b=>selectable(b)&&!b.secret);
    const checked=bulk.filter(b=>selected.has(b.externalId)).length;
    checkAll.disabled=!bulk.length;
    checkAll.checked=bulk.length>0&&checked===bulk.length;
    checkAll.indeterminate=checked>0&&checked<bulk.length;
    const hidden=selected.size-new Set(visible.filter(b=>selected.has(b.externalId)).map(b=>b.externalId)).size;
    $('[data-selected]',d).textContent=`已选 ${selected.size} 本${hidden?`（含筛选外 ${hidden} 本）`:''}`;
    submit.disabled=clear.disabled=!selected.size;
  }
  function filter() {
    visible=books.filter(b=>{
      const id=b.externalId;
      return (!medium.value||b.medium===medium.value) &&
        (!status.value||(status.value==='selected'?selected.has(id):imported.has(id)===(status.value==='imported'))) &&
        matches([b.title,b.author,b.category],search.value);
    });
    $('[data-matches]',d).textContent=`找到 ${visible.length} 本，共 ${books.length} 本`;
    target.innerHTML=visible.map((b,i)=>{
      const local=imported.get(b.externalId);
      const last=local?.readingStats?.lastReadAt?'':timestamp(b.lastReadAt);
      const label=join([media[b.medium],b.author,b.category,statuses[b.status],
        last?(b.medium==='audio'?'上次收听 ':'上次阅读 ')+last:'']);
      return `<div class="choice shelf-row">
        <label><input type="checkbox" data-book="${i}" ${selected.has(b.externalId)?'checked':''} ${selectable(b)?'':'disabled'}>
          <span><strong>${esc(b.title||'未提供书名')}</strong>
          ${b.secret?'<span class="warning">私密阅读</span>':''}
          ${local?'<span class="imported">已导入</span>':''}
          <small>${label}</small>${readingInfo(local||b)}
          ${!selectable(b)?'<small>缺少有效书名或标识，无法导入。</small>':''}</span>
        </label>${remoteLink(b.sourceUrl)}
      </div>`;
    }).join('')||'<p class="muted">暂无匹配图书。</p>';
    counts();
  }
  function toggle(id,checked) {
    if (checked) selected.add(id);
    else selected.delete(id);
  }
  target.onchange=e=>{
    const row=visible[e.target.dataset.book];
    if (!row||!selectable(row)) return;
    toggle(row.externalId,e.target.checked);
    if (status.value==='selected') filter();
    else counts();
  };
  checkAll.onchange=()=>{
    for (const b of visible) if (selectable(b)&&!b.secret) toggle(b.externalId,checkAll.checked);
    filter();
  };
  clear.onclick=()=>{ selected.clear(); filter(); };
  search.onkeydown=e=>{ if (e.key==='Enter'&&!e.isComposing) e.preventDefault(); };
  search.oninput=medium.onchange=status.onchange=filter;
  filter();
}

function chooseNotebooks(data) {
  const summary=`共 ${data.books.length} 本，书签仅统计数量。`;
  const d=remoteWindow('我的笔记本',summary,data.books,b=>[b.title,b.author,b.category],(b,i)=>{
    const label=join(['划线 '+b.highlightCount,'想法 '+b.reviewCount,'书签 '+b.bookmarkCount]);
    return `<div class="choice">
      <div class="spacer"><strong>${esc(b.title||'未提供书名')}</strong><small>${label}</small>
      ${remoteLink(b.sourceUrl)}</div>
      <button type="button" data-read="${i}" ${b.externalId?'':'disabled'}>查看笔记</button></div>`;
  });
  $('[data-remote]',d).onclick=async e=>{
    const button=e.target.closest('[data-read]');
    if (!button || button.disabled) return;
    const book=data.books[button.dataset.read];
    button.disabled=true;
    button.textContent='正在读取…';
    report(d,'');
    try {
      const {notes}=await api('/api/weread/notes',{bookId:book.externalId});
      if (!d.open) return;
      remoteWindow(book.title||'个人笔记',`共 ${notes.length} 条划线与想法，仅供本人查看。`,notes,
        n=>[n.chapter,n.content,n.quote],n=>`<article class="note"><small>${join([kinds[n.kind],n.chapter])}</small>
          ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:''}
          <p class="prose">${esc(n.content)}</p>${remoteLink(n.sourceUrl)}</article>`);
    } catch(e) { report(d,e.message); }
    finally { button.disabled=false;button.textContent='查看笔记'; }
  };
}
