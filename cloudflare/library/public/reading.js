import { $, all, esc, join, area, field, select, bookPicker, formDialog, kinds, media, statuses, state,
  safeLink, bindTask, bindDelete, addRows, api, saved, matches, report, notify } from './common.js';

const parseTags = text=>[...new Set(text.split(/[,，、\s]+/).filter(Boolean))];

// Book-owned copies are listed alongside standalone notes. Keep them out of
// state.notes so editing, backup and publication still use the original owner.
export function libraryNotes(books, notes) {
  const result=notes.slice();
  for (const book of books) {
    if (book.source!=='weread-shelf') continue;
    for (const note of book.wereadNotes||[]) {
      if (note.kind==='highlight'||note.kind==='thought')
        result.push({...note,source:'weread-shelf',bookId:book.id});
    }
  }
  return result;
}

// Keep the original row indices for edit actions. The shelf importer has
// already ordered WeRead annotations by chapter and position in the book.
export function groupNotes(rows, catalog) {
  const groups=new Map();
  rows.forEach((note,index)=>{
    const book=catalog.get(note.bookId);
    const id=book?.id;
    if (!groups.has(id)) groups.set(id,{book,count:0,chapters:new Map(),latest:'',hasCopies:false});
    const group=groups.get(id);
    const chapter=(note.chapter||'').trim();
    if (!group.chapters.has(chapter)) group.chapters.set(chapter,[]);
    group.chapters.get(chapter).push(index);
    group.count++;
    if (note.createdAt>group.latest) group.latest=note.createdAt;
    if (book&&note.source==='weread-shelf') group.hasCopies=true;
  });
  return [...groups.values()].sort((a,b)=>
    Number(!!b.book)-Number(!!a.book)||b.latest.localeCompare(a.latest));
}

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
      if (n?.source==='weread') throw Error('微信读书笔记文件仅供导出，请从文件中移除。整书评价可从微信书架导入。');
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
  if (book.wereadSharing?.statsDeleted) return '<small>微信读书 · 已删除本书统计，停止同步统计</small>';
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

function ratingHistory() {
  const stages={isbn:'ISBN 查询',detail:'豆瓣详情',suggest:'豆瓣搜索',match:'版本核对',library:'馆内记录'};
  const results={
    rated:'已补齐评分',timeout:'查询超时',network:'连接失败',limited:'访问受限',http:'请求失败',
    invalid:'无法读取条目',unrated:'豆瓣尚无评分',mismatch:'版本不符',ambiguous:'多个版本待确认',
    not_found:'未找到条目',insufficient:'缺少核对依据',budget:'本批查询次数已用完',conflict:'藏书有变动，请重试'
  };
  const titles=new Map(state.books.map(b=>[b.id,b.title]));
  const checks=[...(state.ratingChecks||[])].sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt)).slice(0,50);
  return `<details class="plain rating-history">
    <summary>豆瓣查询记录 <small>${checks.length?'最近 '+checks.length+' 条':'暂无记录'}</small></summary>
    ${checks.map(c=>{
      const info=join([timestamp(c.checkedAt),stages[c.stage],c.status?'HTTP '+c.status:'',
        Number.isFinite(c.elapsedMs)?c.elapsedMs+' 毫秒':'',Number.isFinite(c.attempts)?'请求 '+c.attempts+' 次':'']);
      return `<p><strong>${esc(titles.get(c.bookId)||'已移除的图书')}</strong> · ${esc(results[c.code]||'未核实评分')}
        <small>${info}</small></p>`;
    }).join('')||'<p class="muted">导入图书或补齐评分后，可在这里查看查询结果。</p>'}
  </details>`;
}

async function fillRatings(ids,button) {
  let done=0, rated=0, skipped=0;
  const notices=new Set();
  try {
    while (done<ids.length) {
      const batch=ids.slice(done,done+3);
      button.textContent=`核对评分 ${done} / ${ids.length}`;
      const result=await api('/api/weread/ratings',{ids:batch});
      done+=batch.length;
      rated+=result.rated;
      skipped+=result.skipped;
      if (result.notice) notices.add(result.notice);
      if (result.limited) {
        if (!result.notice) notices.add('查询受限，请稍后重试。');
        if (done<ids.length) notices.add(`剩余 ${ids.length-done} 本已暂停。`);
        break;
      }
    }
  } catch(e) {
    if (!done) throw e;
    notices.add('已暂停。'+e.message);
  }
  const summary=`已处理 ${done} / ${ids.length} 本，补齐评分 ${rated} 本`+(skipped?`，跳过 ${skipped} 本`:'');
  await saved([summary+'。',...notices].join(' '));
}

export function weread(root,mode='monthly') {
  const imported=state.books.filter(b=>b.source==='weread-shelf'&&b.externalId);
  const missing=[...new Set(imported.filter(b=>b.doubanRating==null&&(b.isbn||b.doubanUrl)).map(b=>b.externalId))];
  const disabled=state.weread?'':'disabled';
  root.insertAdjacentHTML('beforeend',`<section class="plain weread-stats">
    <div class="split"><h2>阅读统计</h2>
      <div class="inline"><select id="stats-mode" aria-label="统计周期">${Object.entries(periods).map(([k,v])=>
        `<option value="${k}" ${k===mode?'selected':''}>${v}</option>`).join('')}</select>
        <button id="refresh-stats">刷新统计</button></div>
    </div>
    <dl data-stats></dl>
    <small data-stats-time aria-live="polite"></small>
    <small>这里的账号汇总仅自己可见。导入图书时，单本的进度、阅读或收听时长、上次阅读或收听时间默认随书公开。</small>
    <div class="error" role="alert" hidden></div>
  </section>
  <section class="plain weread-shelf">
    <h2>微信书架</h2>
    <p>${state.weread?'勾选电子书或有声书，补充书目、豆瓣评分和微信读书评价。新书默认列入下次公开发布，私密阅读除外。请到<a href="#publish">发布书架</a>核对并确认后再公开。':'连接未启用。请先核对微信读书授权并在管理服务配置连接。'}</p>
    <div class="actions">
      <button class="primary" id="shelf" ${disabled}>读取书架</button>
      ${imported.length?`<button id="sync-books" ${disabled}>更新全部进度（${imported.length} 本）</button>`:''}
      <button id="fill-ratings" ${missing.length?'':'disabled'}>补齐豆瓣评分（${missing.length} 本）</button>
    </div>
    <small>重新勾选已导入的书可同步资料、评价、划线和章节想法。在「我的藏书」编辑单本书，可关闭分享或删除馆内副本。「更新全部进度」保留原分享设置。</small>
    <small>补齐评分按 ISBN 或豆瓣链接核对已导入的书，只补充豆瓣评分、链接和核对日期。未补齐的原因可在下方「豆瓣查询记录」查看。</small>
    <div class="error" role="alert" hidden></div>
  </section>
  <section class="plain weread-notes">
    <h2>微信笔记本</h2>
    <p>按书查看微信读书原始划线、想法和点评，或勾选多本导出为 Markdown 或 JSON。书签仅提供数量。导出只下载到本机，不会修改馆内副本或公开书架。</p>
    <button id="notebooks" ${disabled}>读取笔记本</button>
    <div class="error" role="alert" hidden></div>
  </section>
  ${ratingHistory()}`);
  statsView($('.weread-stats',root));
  const shelf=$('.weread-shelf',root);
  function shelfTask(selector,task) {
    bindTask(shelf,selector,async button=>{
      const others=all('button:enabled',shelf);
      for (const b of others) b.disabled=true;
      try { await task(button); }
      finally { for (const b of others) b.disabled=false; }
    });
  }
  shelfTask('#shelf',async button=>{
    const data=await api('/api/weread/shelf',{});
    if (button.isConnected) chooseShelf(data);
  });
  if (missing.length) shelfTask('#fill-ratings',button=>fillRatings(missing,button));
  if (imported.length) shelfTask('#sync-books',async button=>{
    await importShelf(imported.map(b=>b.externalId),true,(n,total)=>{button.textContent=`更新进度 ${n} / ${total}`;});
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
    <p>JSON 备份包含藏书、馆内笔记，以及微信书目、来源标识、评价、分享设置和删除标记。Markdown 只导出馆内笔记。两者均不含微信读书划线、章节想法和个人阅读统计。请到<a href="#weread">微信读书</a>单独导出微信笔记。</p>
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

function remoteLink(value) {
  const url=safeLink(value,true);
  return url?`<a href="${esc(url)}" target="_blank" rel="noreferrer">打开原文 ↗</a>`:'';
}

// Send only the explicitly selected IDs. Completed batches must not be repeated on retry.
export async function importShelf(selection, updateOnly, progress=()=>{}, enrich=!updateOnly,
  {publishNew=true,publishExisting=false,includeReviews=enrich,shareHighlights=true,shareThoughts=true,shareStats=true}={}) {
  const ids=[...new Set(selection)];
  if (!ids.length) throw Error('请先勾选图书。');
  let added=0, updated=0, enriched=0, rated=0, skipped=0, done=0, limited=false;
  let reviewed=0, publishCount=0;
  const batchSize=includeReviews||enrich?3:10;
  const notices=new Set();
  function summary() {
    const counts=[updateOnly?'':`新增 ${added} 本`,`更新 ${updated} 本`,
      enrich?`补充资料 ${enriched} 本，新增豆瓣评分 ${rated} 本`:'',
      includeReviews?`更新微信读书评价 ${reviewed} 本`:'',skipped?`跳过 ${skipped} 本`:''];
    const pending=publishCount?`${publishCount} 本书已列入下次发布，请到「发布」核对并确认。`:'';
    return [counts.filter(Boolean).join('，')+'。',pending,...notices].filter(Boolean).join(' ');
  }
  try {
    while (done<ids.length) {
      const batch=ids.slice(done,done+batchSize);
      const result=await api('/api/weread/import',{ids:batch,updateOnly,enrich:enrich&&!limited,
        ...(enrich?{publishNew,publishExisting,includeReviews,shareHighlights,shareThoughts,shareStats}:{})});
      added+=result.added;
      updated+=result.updated;
      enriched+=result.enriched??0;
      rated+=result.rated??0;
      reviewed+=result.reviewed??0;
      publishCount+=result.publishCount??0;
      skipped+=result.skipped;
      if (result.notice) notices.add(result.notice);
      done+=batch.length;
      if (result.limited && done<ids.length) {
        limited=true;
        notices.add('本次后续批次继续同步微信读书，暂停查询豆瓣。');
      }
      progress(done,ids.length,batch);
    }
  } catch(e) {
    if (!done) throw e;
    const message=`已处理 ${done} / ${ids.length} 本，${summary()} ${e.message}`;
    await saved(message);
    throw Error(message);
  }
  await saved(summary());
}

function chooseShelf({books,ebookCount,albumCount,hasArticles}) {
  const selectable=b=>b.title&&typeof b.externalId==='string'&&/^(?:album:)?[a-zA-Z0-9_-]{1,160}$/.test(b.externalId);
  const selected=new Set();
  const localBooks=()=>new Map(state.books.filter(b=>b.source==='weread-shelf'&&b.externalId).map(b=>[b.externalId,b]));
  let imported=localBooks(), visible=[];
  const canPublishExisting=books.some(b=>!b.secret && imported.get(b.externalId)?.public===false);
  const d=formDialog('微信读书书架',`
    <p>电子书 ${Number(ebookCount)} 本 · 有声书 ${Number(albumCount)} 本${hasArticles?' · 文章收藏不参与导入':''}</p>
    <div class="shelf-options">
      <label class="check"><input type="checkbox" name="publishNew" checked>新书列入下次公开发布</label>
      <small>到「发布」确认后才会对所有人可见。私密阅读的新书仅自己可见。</small>
      ${canPublishExisting?`<label class="check"><input type="checkbox" name="publishExisting">将选中的已有藏书也列入下次发布</label>
        <small>默认保留原公开范围。勾选后会公开所选书的藏本位置和馆内关联笔记，跳过私密阅读的书。</small>`:''}
      <label class="check"><input type="checkbox" name="includeReviews" checked>导入微信读书评价</label>
      <small>电子书的全站评分和我的整书评价随书公开，保留原创短评和手动修改或清空的栏目。</small>
      <div class="share-options">
        <label class="check"><input type="checkbox" name="shareHighlights" checked>公开划线</label>
        <label class="check"><input type="checkbox" name="shareThoughts" checked>公开章节想法</label>
        <label class="check"><input type="checkbox" name="shareStats" checked>公开单本阅读统计</label>
      </div>
      <small>统计含进度、时长及上次阅读或收听时间。划线和想法仅限电子书。取消勾选会关闭所选书的对应分享，馆内仍同步。已关闭或删除的内容不会自动重新公开。</small>
    </div>
    <p class="muted">同步进度和阅读状态，补充缺少的资料。查询豆瓣时只发送 ISBN 或条目标识。非私密电子书缺少 ISBN 时会尝试用书名查询。</p>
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
    <div data-remote></div>`,'导入或更新',async values=>{
      const ids=[...selected];
      try {
        await importShelf(ids,ids.every(id=>imported.has(id)),(done,total,batch)=>{
          batch.forEach(id=>selected.delete(id));
          submit.textContent=`处理中 ${done} / ${total}`;
        },true,{publishNew:!!values.publishNew,publishExisting:!!values.publishExisting,includeReviews:!!values.includeReviews,
          shareHighlights:!!values.shareHighlights,shareThoughts:!!values.shareThoughts,shareStats:!!values.shareStats});
      } catch(e) {
        imported=localBooks();
        filter();
        throw e;
      }
    },{side:'<small data-selected aria-live="polite"></small>',wide:true});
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
          ${local?`<span class="imported">已导入 · ${local.public?'列入下次发布':'仅自己可见'}</span>`:''}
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

// Keep reading anchors, discard tracking, authentication parameters and unrelated URLs.
function readingLink(value) {
  const link=safeLink(value,true);
  if (!link) return '';
  const url=new URL(link);
  if (url.port || !/^\/?[\w/-]*$/.test(url.pathname)) return '';
  if (url.protocol==='https:' && !/^(?:[\w-]+\.)*weread\.qq\.com$/.test(url.hostname)) return '';
  url.hash='';
  for (const [key,v] of [...url.searchParams]) {
    if (!/^(?:b|c|bookId|chapterUid|chapterId|reviewId|bookmarkId|range|offset|position)$/i.test(key) ||
        !/^[\w,.-]{1,200}$/.test(v)) url.searchParams.delete(key);
  }
  if (url.protocol==='weread:'&&!url.search&&(!url.pathname||url.pathname==='/')) return '';
  return url.href;
}

const noteText=value=>typeof value==='string'?value:'';
function notebookData(book,notes) {
  if (!Array.isArray(notes)) throw Error('笔记列表不完整，请重试。');
  return {
    title:noteText(book.title)||noteText(notes[0]?.title)||'未提供书名',
    author:noteText(book.author),
    sourceUrl:readingLink(book.sourceUrl),
    bookmarkCount:Number.isSafeInteger(book.bookmarkCount)&&book.bookmarkCount>0?book.bookmarkCount:0,
    notes:notes.map(n=>{
      if (!['highlight','thought'].includes(n?.kind)) throw Error('无法识别笔记类型，请重试。');
      return {
        kind:n.kind,chapter:noteText(n.chapter),quote:noteText(n.quote),content:noteText(n.content),
        star:n.kind==='thought'&&Number.isFinite(n.star)&&n.star>=0&&n.star<=5?n.star:null,
        createdAt:typeof n.createdAt==='string'&&Number.isFinite(Date.parse(n.createdAt))?new Date(n.createdAt).toISOString():'',
        sourceUrl:readingLink(n.sourceUrl)
      };
    })
  };
}

function markdownText(text) {
  return text.replace(/\r\n?/g,'\n').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/([\\\x60*_[\]{}()#+.!|~^$=:-])/g,'\\$1');
}

export function formatWeReadNotes(records,format) {
  const books=records.map(b=>notebookData(b,b.notes));
  if (!books.some(b=>b.notes.length||b.bookmarkCount)) throw Error('没有可导出的划线、想法或书签。');
  if (format==='json') return JSON.stringify({format:'weread-notes-v1',books},null,2);
  if (format!=='markdown') throw Error('请选择 Markdown 或 JSON。');
  const lines=['# 微信读书笔记'];
  const heading=text=>markdownText(text.replace(/\s+/g,' '));
  for (const b of books) {
    lines.push('## '+heading(b.title));
    if (b.author) lines.push('作者　'+heading(b.author));
    lines.push(`笔记 ${b.notes.length} 条 · 书签 ${b.bookmarkCount} 个（仅计数）`);
    if (b.sourceUrl) lines.push(`[打开原书](${b.sourceUrl})`);
    // WeRead returns the notes in reading order. Do not reorder by date or chapter title.
    let chapter;
    for (const n of b.notes) {
      if (chapter!==n.chapter) {
        chapter=n.chapter;
        lines.push('### '+(heading(chapter)||'未标注章节'));
      }
      lines.push('#### '+[kinds[n.kind],n.star!=null?`${n.star} / 5 星`:'',timestamp(n.createdAt)].filter(Boolean).join(' · '));
      if (n.quote) lines.push('> '+markdownText(n.quote).replaceAll('\n','\n> '));
      if (n.content) lines.push(markdownText(n.content).replaceAll('\n','  \n'));
      if (n.sourceUrl) lines.push(`[查看原文](${n.sourceUrl})`);
    }
  }
  return lines.join('\n\n')+'\n';
}

// Cache only within the open dialog so a failed batch can resume without a partial download.
export async function collectNotebooks(books,{signal,cache,load,progress=()=>{}}) {
  const result=[];
  for (const book of books) {
    signal.throwIfAborted();
    const id=book.externalId;
    try {
      if (!cache.has(id)) {
        const {notes}=await load(id,signal);
        signal.throwIfAborted();
        cache.set(id,notebookData(book,notes));
      }
      result.push(cache.get(id));
      progress(result.length,books.length);
    } catch(e) {
      signal.throwIfAborted();
      throw Error(`读取《${book.title||'未提供书名'}》失败，已读取 ${result.length} / ${books.length} 本。${e.message} 暂未下载，请重试。`);
    }
  }
  return result;
}

function notebookWindow(title,subtitle,books,preview=null) {
  const d=document.createElement('dialog');
  const controller=new AbortController();
  const {signal}=controller;
  const cache=new Map(), selected=new Set();
  d.className='large notebook';
  d.setAttribute('aria-label',title);
  d.innerHTML=`<div class="modal-title"><h2>${esc(title)}</h2><button class="link" type="button" data-close aria-label="关闭">×</button></div>
    <div class="body">
      <p>${esc(subtitle)}</p>
      <input type="search" aria-label="筛选当前列表" placeholder="${preview?'搜索章节、划线或想法':'搜索书名或作者'}">
      ${preview?'':`<div class="split">
        <label class="check"><input type="checkbox" data-all>全选当前结果</label>
        <button class="link" data-clear>清空选择</button>
      </div>`}
      <div data-remote></div>
    </div>
    <div class="error" role="alert" hidden></div>
    <div class="bar">
      <small role="status" class="spacer"></small>
      <select aria-label="导出格式"><option value="markdown">Markdown</option><option value="json">JSON</option></select>
      <button data-close>关闭</button>
      <button class="primary" data-download>${preview?'导出本书':'导出所选'}</button>
    </div>`;
  const input=$('[type=search]',d), list=$('[data-remote]',d);
  const action=$('[data-download]',d), status=$('[role=status]',d);
  const toggle=$('[data-all]',d), clear=$('[data-clear]',d);
  const valid=b=>typeof b.externalId==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(b.externalId);
  let visible=[];
  function counts() {
    if (preview) {
      action.disabled=!preview.notes.length&&!preview.bookmarkCount;
      status.textContent='导出本书全部笔记';
      return;
    }
    const checked=visible.filter(i=>selected.has(i)).length;
    toggle.disabled=!visible.length;
    toggle.checked=visible.length>0&&checked===visible.length;
    toggle.indeterminate=checked>0&&checked<visible.length;
    action.disabled=clear.disabled=!selected.size;
    status.textContent=`已选 ${selected.size} 本${selected.size>checked?`（筛选外 ${selected.size-checked} 本）`:''}`;
  }
  function filter() {
    visible=[];
    if (preview) {
      list.innerHTML=preview.notes.filter(n=>matches([n.chapter,n.content,n.quote],input.value)).map(n=>
        `<article class="note"><small>${join([kinds[n.kind],n.chapter,n.star!=null?n.star+' / 5 星':'',timestamp(n.createdAt)])}</small>
          ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:''}
          <p class="prose">${esc(n.content)}</p>${remoteLink(n.sourceUrl)}</article>`).join('');
    } else {
      list.innerHTML=books.map((b,i)=>{
        if (!matches([b.title,b.author,b.category],input.value)) return '';
        const disabled=valid(b)?'':'disabled';
        if (!disabled) visible.push(i);
        return `<div class="choice shelf-row">
          <label><input type="checkbox" data-notebook="${i}" ${selected.has(i)?'checked':''} ${disabled}>
            <span><strong>${esc(b.title||'未提供书名')}</strong>
            <small>${join([b.author,'划线 '+b.highlightCount,'想法 '+b.reviewCount,'书签 '+b.bookmarkCount])}</small>
            ${disabled?'<small>缺少有效书目标识，无法读取。</small>':''}</span>
          </label>${remoteLink(readingLink(b.sourceUrl))}
          <button type="button" data-read="${i}" ${disabled}>查看笔记</button>
        </div>`;
      }).join('');
    }
    if (!list.childElementCount) list.innerHTML=`<p class="muted">${input.value?'暂无匹配记录':preview?'暂无划线或想法':'暂无笔记本'}</p>`;
    counts();
  }
  async function task(work) {
    if (list.hasAttribute('aria-busy')) return;
    report(d,'');
    list.setAttribute('aria-busy','true');
    const enabled=all('button:enabled:not([data-close]),input:enabled,select:enabled',d);
    for (const el of enabled) el.disabled=true;
    try { await work(); }
    catch(e) { if (d.open) report(d,e.message); }
    finally {
      for (const el of enabled) el.disabled=false;
      list.removeAttribute('aria-busy');
      counts();
    }
  }
  const read=items=>collectNotebooks(items,{
    signal,cache,load:(bookId,signal)=>api('/api/weread/notes',{bookId},'POST',signal),
    progress:(done,total)=>{status.textContent=`已读取 ${done} / ${total} 本`;}
  });
  if (!preview) {
    const select=(i,on)=>on?selected.add(i):selected.delete(i);
    list.onchange=e=>{ select(Number(e.target.dataset.notebook),e.target.checked); counts(); };
    toggle.onchange=()=>{ for (const i of visible) select(i,toggle.checked); filter(); };
    clear.onclick=()=>{ selected.clear(); filter(); };
    list.onclick=e=>{
      const button=e.target.closest('[data-read]');
      if (!button||button.disabled) return;
      task(async()=>{
        status.textContent='正在读取笔记…';
        const [book]=await read([books[button.dataset.read]]);
        if (d.open) notebookWindow(book.title, [book.author,`笔记 ${book.notes.length} 条，书签 ${book.bookmarkCount} 个（仅计数）`].filter(Boolean).join(' · '),[],book);
      });
    };
  }
  action.onclick=()=>task(async()=>{
    const format=$('select',d).value;
    const chosen=books.filter((_,i)=>selected.has(i));
    status.textContent=`正在读取 0 / ${chosen.length} 本`;
    const data=preview?[preview]:await read(chosen);
    if (!d.open) return;
    const text=formatWeReadNotes(data,format);
    const json=format==='json';
    download(`weread-notes-${new Date().toISOString().slice(0,10)}.${json?'json':'md'}`,text,
      json?'application/json;charset=utf-8':'text/markdown;charset=utf-8');
  });
  input.oninput=filter;
  for (const close of all('[data-close]',d)) close.onclick=()=>{controller.abort();d.close();};
  d.oncancel=()=>controller.abort();
  d.onclose=()=>{controller.abort();cache.clear();d.remove();};
  filter();
  document.body.append(d);
  d.showModal();
}

function chooseNotebooks({books}) {
  notebookWindow('我的笔记本',`共 ${books.length} 本。按书导出全部划线和想法，书签只统计数量。关闭窗口可停止读取。`,books);
}
