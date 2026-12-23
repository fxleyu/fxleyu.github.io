import { $, all, esc, join, area, field, select, bookPicker, formDialog, kinds, media, statuses, state, workKey,
  safeLink, bindTask, bindDelete, addRows, api, saved, matches, report, notify, candidateLookup, mediumTerms,
  validIsbn, isbnCopies, isbnCopyHint } from './common.js';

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
    const id=book&&workKey(book);
    if (!groups.has(id)) groups.set(id,{book,count:0,kindCounts:{note:0,highlight:0,thought:0},chapters:new Map(),
      latest:'',hasCopies:false,owners:new Set(),sharing:new Set()});
    const group=groups.get(id);
    if (book) group.owners.add(book);
    const chapter=(note.chapter||'').trim();
    if (!group.chapters.has(chapter)) group.chapters.set(chapter,[]);
    group.chapters.get(chapter).push(index);
    group.count++;
    group.kindCounts[Object.hasOwn(kinds,note.kind)?note.kind:'note']++;
    if (note.createdAt>group.latest) group.latest=note.createdAt;
    if (book&&note.source==='weread-shelf') {
      group.hasCopies=true;
      group.sharing.add(book);
    }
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
    </div><p class="muted">发布这本书时，笔记正文、书摘和标签会一同公开。未关联图书的笔记仅自己可见。</p>`,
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
    if (data?.format==='weread-notes-v1') throw Error('这是微信笔记导出文件。请在「微信读书」选书同步划线和想法。');
    const list=Array.isArray(data)?data:data?.notes;
    if (!Array.isArray(list)) throw Error('请选择 JSON 数组或包含 notes 数组的文件。');
    return list.map(n=>{
      if (typeof n==='string') n={content:n};
      if (n?.source==='weread') throw Error('请在「微信读书」选书同步微信笔记。');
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
    <p class="muted">所选笔记会关联到同一本书，发布这本书时一同公开。留空则仅自己可见。</p>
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
  const d = formDialog('从文件或文本导入',`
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
  const time=stats.readTime>0?duration(stats.readTime):'', last=timestamp(stats.lastReadAt), synced=timestamp(stats.syncedAt);
  const summary=join([
    !audio&&Number.isFinite(stats.progress)?'进度 '+stats.progress+'%':'',
    time?(audio?'收听 ':'阅读 ')+time:stats.readTime==null?'时长未获取':'',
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

export function ratingResult(code) {
  const results={
    rated:'已补齐评分',timeout:'查询超时',network:'连接失败',limited:'访问受限',http:'请求失败',
    invalid:'无法读取条目',unrated:'豆瓣尚无评分',mismatch:'版本不符',ambiguous:'多个版本待确认',
    not_found:'未找到条目',insufficient:'缺少核对依据',budget:'本批查询次数已用完',conflict:'藏书有变动，请重试'
  };
  return Object.hasOwn(results,code)?results[code]:'未核实评分';
}

export function ratingHistory() {
  const stages={isbn:'ISBN 查询',detail:'豆瓣详情',suggest:'豆瓣搜索',match:'版本核对',library:'馆内记录'};
  const titles=new Map(state.books.map(b=>[b.id,b.title]));
  const checks=[...(state.ratingChecks||[])].sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt)).slice(0,50);
  return `<details class="plain rating-history">
    <summary>豆瓣查询记录 <small>${checks.length?'最近 '+checks.length+' 条':'暂无记录'}</small></summary>
    ${checks.map(c=>{
      const info=join([timestamp(c.checkedAt),stages[c.stage],c.status?'HTTP '+c.status:'',
        Number.isFinite(c.elapsedMs)?c.elapsedMs+' 毫秒':'',Number.isFinite(c.attempts)?'请求 '+c.attempts+' 次':'']);
      return `<p><strong>${esc(titles.get(c.bookId)||'已移除的图书')}</strong> · ${esc(ratingResult(c.code))}
        <small>${info}</small></p>`;
    }).join('')||'<p class="muted">导入图书或补齐评分后，可在这里查看查询结果。</p>'}
  </details>`;
}

export async function fillRatings(ids,button,path='/api/weread/ratings') {
  let done=0, rated=0, skipped=0;
  const notices=new Set();
  try {
    while (done<ids.length) {
      const batch=ids.slice(done,done+3);
      button.textContent=`核对评分 ${done} / ${ids.length}`;
      const result=await api(path,{ids:batch});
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

const syncLabels={highlights:'划线',thoughts:'章节想法',reviews:'我的整书评价',progress:'阅读进度'};
function syncKeys(book) {
  return book.medium==='audio'||book.externalId?.startsWith('album:')?['progress']:Object.keys(syncLabels);
}
function failedReading(book) {
  return syncKeys(book).some(key=>book.wereadSync?.[key]?.status==='failed');
}
export function readingStatus(book,key) {
  const status=book.wereadSync?.[key];
  if (status?.status!=='failed'&&key==='progress'&&book.wereadSharing?.statsDeleted) return '统计已删除，停止同步统计';
  if (status?.status!=='failed'&&key==='reviews'&&book.wereadReviewEdited) return '保留手动修改的评价';
  const current=key==='progress'?!!book.readingStats:key==='reviews'?!!book.wereadReview:
    (book.wereadNotes||[]).filter(n=>n.kind===(key==='highlights'?'highlight':'thought')).length;
  if (!status) {
    if (current) return typeof current==='number'?`已有 ${current} 条，尚未核对`:'已有记录，尚未核对';
    return '未同步';
  }
  const success=timestamp(status.lastSuccessAt);
  const count=Number.isInteger(status.count)?(key==='progress'?(status.count?'已获取':'暂无数据'):status.count+' 条'):'';
  if (status.status==='failed') {
    const previous=success?['沿用上次结果',count,success]:[current?'保留已有记录':'尚无成功记录'];
    return ['读取失败',timestamp(status.attemptedAt),status.reason,...previous].filter(Boolean).join(' · ');
  }
  return ['已同步',count,success].filter(Boolean).join(' · ');
}

function syncHistory(imported,failed) {
  if (!imported.length) return '';
  const sorted=[...imported].sort((a,b)=>Number(failedReading(b))-Number(failedReading(a)));
  return `<details class="sync-history">
    <summary>逐书同步结果 <small>共 ${imported.length} 本${failed.length?`，${failed.length} 本有失败项`:''}</small></summary>
    ${sorted.map(b=>`<div>
      <strong>${esc(b.title)}</strong> <small>${join([media[b.medium],b.author])}</small>
      ${b.wereadSync?.sourcePrivate&&b.public?'<small class="warning">微信已设为私密，本书仍在公开范围内。请到<a href="#publish">发布</a>核对。</small>':''}
      <dl>${syncKeys(b).map(key=>`<dt>${syncLabels[key]}</dt>
        <dd class="${b.wereadSync?.[key]?.status==='failed'?'warning':''}">${esc(readingStatus(b,key))}</dd>`).join('')}</dl>
    </div>`).join('')}
  </details>`;
}

export async function openShelf() {
  if (!state.weread) throw Error('请先在管理服务中启用微信读书。');
  const origin=$('.heading');
  const data=await api('/api/weread/shelf',{});
  if (!origin||origin.isConnected) chooseShelf(data);
}

export function weread(root,mode='monthly') {
  const imported=state.books.filter(b=>b.source==='weread-shelf'&&b.externalId);
  const failed=imported.filter(failedReading);
  const conflicts=imported.filter(b=>b.public&&b.wereadSync?.sourcePrivate);
  const unrated=imported.filter(b=>b.doubanRating==null);
  const missing=unrated.filter(b=>b.isbn||b.doubanUrl);
  const disabled=state.weread?'':'disabled';
  root.insertAdjacentHTML('beforeend',`<section class="plain weread-shelf">
    <div class="actions">
      <button class="primary" id="shelf" ${disabled}>从微信书架选书</button>
      ${imported.length?`<button id="sync-reading" ${disabled}>同步已有书（${imported.length} 本）</button>`:''}
      <button id="notebooks" ${disabled}>查看与导出微信笔记</button>
    </div>
    ${state.weread?`<small>选书后可补充书目和豆瓣评分。新书默认列入下次发布，私密阅读除外。到<a href="#publish">发布</a>确认后才会公开。</small>
      ${imported.length?'<small>同步已有书会更新阅读进度、状态、评价、划线和章节想法，保留原分享设置。</small>':''}
      <small>导出直接读取微信读书，文件仅下载到本机。馆内副本可在<a href="#notes">阅读笔记</a>查看。</small>`:
      '<p class="warning">连接未启用。请核对微信读书授权并在管理服务中启用连接。</p>'}
    ${conflicts.length?`<p class="warning">${conflicts.length} 本书在微信已设为私密，仍在公开范围内。请到<a href="#publish">发布</a>核对是否撤下。</p>`:''}
    ${failed.length?`<div class="split"><strong class="warning">${failed.length} 本书有内容未同步成功</strong>
      <button id="retry-reading" ${disabled}>只重试失败项</button></div>`:''}
    <div class="error" role="alert" hidden></div>
    ${syncHistory(imported,failed)}
    ${imported.length?`<div class="actions">
      <button id="sync-books" ${disabled}>更新所有书的阅读进度和状态</button>
      ${missing.length?`<button id="fill-ratings">补齐豆瓣评分（${missing.length} 本）</button>`:''}
    </div>
    ${unrated.length?`<details class="rating-missing">
      <summary>微信藏书中 ${unrated.length} 本缺少豆瓣评分 · ${missing.length} 本可核对</summary>
      ${unrated.map(b=>`<small>${esc(b.title)} · ${b.doubanUrl?'按豆瓣链接核对':b.isbn?'按 ISBN 核对':'请先在藏书中填写 ISBN 或豆瓣链接'}</small>`).join('')}
    </details>`:'<small>已导入的微信藏书都有豆瓣评分。</small>'}`:''}
  </section>
  <section class="plain weread-stats">
    <div class="split"><h2>账号阅读统计 <small>仅自己可见</small></h2>
      <div class="inline"><select id="stats-mode" aria-label="统计周期">${Object.entries(periods).map(([k,v])=>
        `<option value="${k}" ${k===mode?'selected':''}>${v}</option>`).join('')}</select>
        <button id="refresh-stats">刷新统计</button></div>
    </div>
    <dl data-stats></dl>
    <small data-stats-time aria-live="polite"></small>
    <small>单本书的进度、时长和最近阅读时间默认随书公开。可在<a href="#books">我的藏书</a>中逐本调整。</small>
    <div class="error" role="alert" hidden></div>
  </section>
  ${ratingHistory()}`);
  statsView($('.weread-stats',root));
  const shelf=$('.weread-shelf',root);
  function shelfTask(selector,task) {
    if (!$(selector,shelf)) return;
    bindTask(shelf,selector,async button=>{
      const others=all('button:enabled',shelf);
      for (const b of others) b.disabled=true;
      try { await task(button); }
      finally { for (const b of others) b.disabled=false; }
    });
  }
  const progress=button=>(n,total)=>{button.textContent=`已处理 ${n} / ${total} 本`;};
  const ids=imported.map(b=>b.externalId);
  shelfTask('#shelf',openShelf);
  shelfTask('#sync-reading',button=>syncReading(ids,progress(button)));
  shelfTask('#retry-reading',button=>retryReading(failed.map(b=>b.externalId),progress(button)));
  shelfTask('#sync-books',button=>importShelf(ids,true,progress(button)));
  shelfTask('#fill-ratings',button=>fillRatings(missing.map(b=>b.externalId),button));
  shelfTask('#notebooks',async button=>{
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
    <h2>备份藏书和馆内笔记</h2>
    <p>基础备份包含藏书、藏本关联、馆内笔记、微信书目标识、评价、分享设置与删除记录。两种 JSON 备份都能恢复，均不含登录信息、服务密钥和账号汇总统计。</p>
    <div class="actions"><button id="export">下载基础备份（JSON）</button><button id="markdown">导出馆内笔记（Markdown）</button></div>
    <h3>完整离线备份</h3>
    <p>额外保存馆内已有的微信划线、章节想法和单书阅读统计，包含未公开的内容。文件未加密，请妥善保管。要获取微信原始笔记，请前往<a href="#weread">微信读书</a>。</p>
    <button id="export-full">下载完整备份（JSON）</button>
    <div class="error" role="alert" hidden></div>
    </section>
    <section class="plain"><h2>从备份补回缺失记录</h2>
    <p>先预览，确认后再合并。只恢复本次新增藏本之间的关联。已有书目及其微信副本保持原样，重复笔记会跳过。恢复不会自动发布。</p>
    <small>支持基础或完整 JSON 备份，最多 5000 本书、5000 条馆内笔记，文件不超过 20 MiB。</small>
    <label class="button">选择备份文件<input type="file" accept=".json" aria-label="选择备份文件"></label>
    </section>`);
  for (const full of [false,true]) bindTask(root,full?'#export-full':'#export',async()=>{
    const data=await api(full?'/api/export?full=1':'/api/export');
    if (full && data.format!==2) throw Error('当前服务尚不支持完整备份。');
    const text=JSON.stringify(data);
    download('library-'+(full?'full-':'')+new Date().toISOString().slice(0,10)+'.json',text,'application/json');
    if (new Blob([text]).size>20*1024*1024 || data.books.length>5000 || data.notes.length>5000)
      notify('已下载。此备份超过单次恢复限制，请妥善保存原文件。');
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
      if (!Array.isArray(data?.books)||!Array.isArray(data.notes)) throw Error('请选择图书馆的 JSON 备份。微信原始笔记导出文件不能直接恢复。');
      const {books,notes}=data;
      if (books.length>5000 || notes.length>5000) throw Error('单次恢复最多 5000 本书及 5000 条笔记。');
      const payload={format:data.format,books,notes,checksum:data.checksum};
      const plan=await api('/api/restore/preview',payload);
      const conflictList=plan.conflicts.map(c=>`<li>${esc(c.title)} → ${esc(c.existing)}</li>`).join('');
      const d=formDialog('恢复预览',`<p>${esc(file.name)} · ${data.format===2?'完整备份':'基础备份'} · ${data.checksum?'校验通过':'旧文件未附校验值'}</p>
        <p>新增 ${plan.books} 本书、${plan.notes} 条馆内笔记。跳过 ${plan.duplicates} 条重复记录和 ${plan.conflicts.length} 条冲突记录。</p>
        ${data.format===2?`<p>随新增图书恢复 ${plan.copies} 条微信笔记、${plan.stats} 份单书统计。</p>`:''}
        ${conflictList?`<details open><summary>冲突记录 · 保留馆内版本</summary><ul>${conflictList}</ul></details>`:''}
        <p class="muted">不会覆盖已有数据或更新公开书架。请在确认前备份当前数据。</p>`,
        '确认恢复',async()=>{
          const result=await api('/api/restore',payload);
          await saved(`已合并备份，新增 ${result.added} 条，跳过 ${result.skipped} 条。`);
        });
      if (!plan.books&&!plan.notes) {
        const button=$('[type=submit]',d);
        button.disabled=true;
        button.textContent='没有缺失记录';
      }
    } catch(err) { notify(err instanceof SyntaxError?'不是有效的 JSON 文件。':err.message); }
  };
}

function remoteLink(value) {
  const url=safeLink(value,true);
  return url?`<a href="${esc(url)}" target="_blank" rel="noreferrer">打开原文 ↗</a>`:'';
}

export function syncReading(ids,progress) {
  return importShelf(ids,true,progress,false,{mode:'syncReading'});
}
export function retryReading(ids,progress) {
  return importShelf(ids,true,progress,false,{mode:'retryFailed'});
}

// Send only the explicitly selected IDs. Completed batches must not be repeated on retry.
export async function importShelf(selection, updateOnly, progress=()=>{}, enrich=!updateOnly,
  {mode,publishNew=true,publishExisting=false,includeReviews=enrich,shareHighlights=true,shareThoughts=true,shareStats=true}={}) {
  const ids=[...new Set(selection)];
  if (!ids.length) throw Error('请先勾选图书。');
  let added=0, updated=0, enriched=0, rated=0, skipped=0, done=0, limited=false;
  let reviewed=0, publishCount=0;
  const sync=mode==='syncReading'||mode==='retryFailed';
  const batchSize=mode==='retryFailed'?1:sync||includeReviews||enrich?3:10;
  const notices=new Set();
  function summary() {
    const counts=[updateOnly?'':`新增 ${added} 本`,`更新 ${updated} 本`,
      enrich?`补充资料 ${enriched} 本，新增豆瓣评分 ${rated} 本`:'',
      includeReviews?`更新微信读书评价 ${reviewed} 本`:'',skipped?`跳过 ${skipped} 本`:''];
    const pending=publishCount?`${publishCount} 本书已列入下次发布，请到「发布」核对并确认。`:'';
    return [counts.filter(Boolean).join('，')+'。',added?'同 ISBN 的不同载体自动归入同一书目。':'',pending,...notices].filter(Boolean).join(' ');
  }
  try {
    while (done<ids.length) {
      const batch=ids.slice(done,done+batchSize);
      const result=await api('/api/weread/import',sync?{ids:batch,updateOnly:true,[mode]:true}:{ids:batch,updateOnly,enrich:enrich&&!limited,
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

export function sharingPreview(book,existing,options) {
  const share=existing?.wereadSharing;
  const publish=!!existing?.public||(!book.secret&&!!(existing?options.publishExisting:options.publishNew));
  const changed=publish&&!existing?.public;
  const scope=publish?(changed?'列入下次发布':'保留公开设置'):'下次发布不包含';
  const closed=[];
  if (book.medium!=='audio') {
    if (!options.shareHighlights||share?.highlights===false) closed.push('划线');
    if (!options.shareThoughts||share?.thoughts===false) closed.push('章节想法');
  }
  if (!options.shareStats||share?.stats===false||share?.statsDeleted) closed.push('单本统计');
  return {scope,publish,changed,closed,conflict:!!(book.secret&&publish)};
}

export function shelfCopyStatus(row,lookup) {
  const book={...row,isbn:validIsbn(row.isbn)};
  const copies=lookup(book).filter(b=>b.source!=='weread-shelf'||b.externalId!==row.externalId);
  const hint=isbnCopyHint(book,copies);
  if (hint) return {hint,duplicate:isbnCopies(book,copies).some(b=>b.medium===book.medium)};
  const forms=[...new Set(copies.map(b=>media[b.medium||'paper']))].join('、');
  return {hint:forms?`馆内可能已有对应的${forms}。导入后可到「我的藏书」中确认关联。`:'',duplicate:false};
}

function chooseShelf({books,ebookCount,albumCount,hasArticles}) {
  const validRow=b=>b.title&&typeof b.externalId==='string'&&/^(?:album:)?[a-zA-Z0-9_-]{1,160}$/.test(b.externalId);
  const selectable=b=>validRow(b)&&!copies.get(b.externalId)?.duplicate;
  const selected=new Set();
  const localBooks=()=>new Map(state.books.filter(b=>b.source==='weread-shelf'&&b.externalId).map(b=>[b.externalId,b]));
  let imported=localBooks(), visible=[];
  const copies=new Map();
  function checkCopies() {
    const lookup=candidateLookup(state.books);
    copies.clear();
    for (const b of books) {
      // Re-importing an existing WeRead item always targets its original ID.
      if (imported.has(b.externalId)) continue;
      const status=shelfCopyStatus(b,lookup);
      copies.set(b.externalId,status);
      if (status.duplicate) selected.delete(b.externalId);
    }
  }
  checkCopies();
  function copyHint(row) {
    const hint=copies.get(row.externalId)?.hint;
    return hint?`<small class="reading-info">${esc(hint)}</small>`:'';
  }
  const remote=new Map(books.map(b=>[b.externalId,b]));
  const d=formDialog('从微信书架选书',`
    <div data-choose>
    <small>电子书 ${Number(ebookCount)} 本 · 有声书 ${Number(albumCount)} 本${hasArticles?' · 不含文章收藏':''}</small>
    <div class="toolbar shelf-tools">
      <input type="search" aria-label="搜索微信书架" placeholder="搜索书名、作者、分类或载体">
      <select aria-label="载体" data-medium><option value="">全部载体</option><option value="ebook">电子书</option><option value="audio">有声书</option></select>
      <select aria-label="导入状态" data-imported><option value="">全部图书</option><option value="new">未导入</option><option value="imported">已导入</option><option value="selected">已选</option></select>
    </div>
    <div class="split">
      <label class="check"><input type="checkbox" data-all>全选当前结果${books.some(b=>b.secret)?'（私密图书需逐本勾选）':''}</label>
      <button type="button" class="link" data-clear>清空选择</button>
    </div>
    <small data-matches></small>
    <div data-remote></div></div>
    <div data-review hidden>
      <strong data-scope aria-live="polite"></strong>
      <small>保存到书库后，还需到「发布」确认。公开书目会包含藏本位置和关联的馆内笔记。</small>
      <div class="shelf-options">
        <label class="check" data-new><input type="checkbox" name="publishNew" checked>新书列入下次发布，私密阅读除外</label>
        <label class="check" data-existing><input type="checkbox" name="publishExisting">将所选非私密旧书也列入下次发布</label>
        <small data-keep>已有书保留原公开范围。</small>
        <div data-reviews>
          <label class="check"><input type="checkbox" name="includeReviews" checked>同步微信读书评分和我的整书评价</label>
          <small>已有评价随书公开。保留手动改过或清空的内容。</small>
        </div>
        <div class="share-options">
          <label class="check"><input type="checkbox" name="shareHighlights" checked>公开划线</label>
          <label class="check"><input type="checkbox" name="shareThoughts" checked>公开章节想法</label>
          <label class="check"><input type="checkbox" name="shareStats" checked>公开单本统计</label>
        </div>
        <small>统计含进度、时长和最近阅读或收听时间。取消勾选会关闭所选书的相应分享，馆内仍同步。已关闭或删除的内容不会自动重新公开。</small>
      </div>
      <p class="muted">同时同步进度和阅读状态，补充缺少的书目资料。按 ISBN 或条目标识查询豆瓣，非私密电子书缺少 ISBN 时会尝试按书名查询。</p>
      <div data-scopes></div>
    </div>`,'确认导入',async values=>{
      if (review.hidden) return false;
      const ids=[...selected];
      try {
        await importShelf(ids,ids.every(id=>imported.has(id)),(done,total,batch)=>{
          batch.forEach(id=>selected.delete(id));
          submit.textContent=`处理中 ${done} / ${total}`;
        },true,{publishNew:!!values.publishNew,publishExisting:!!values.publishExisting,includeReviews:!!values.includeReviews,
          shareHighlights:!!values.shareHighlights,shareThoughts:!!values.shareThoughts,shareStats:!!values.shareStats});
      } catch(e) {
        imported=localBooks();
        checkCopies();
        choose();
        filter();
        throw e;
      }
    },{side:'<small data-selected aria-live="polite"></small><button type="button" data-back hidden>返回选书</button>',wide:true});
  d.classList.add('shelf-dialog');
  const chooser=$('[data-choose]',d), review=$('[data-review]',d), title=$('h2',d);
  const back=$('[data-back]',d), cancel=$('.bar [data-close]',d);

  const search=$('[type=search]',d), medium=$('[data-medium]',d), status=$('[data-imported]',d);
  const target=$('[data-remote]',d), submit=$('[type=submit]',d), checkAll=$('[data-all]',d);
  const clear=$('[data-clear]',d);
  const existing=$('[name=publishExisting]',d);
  submit.insertAdjacentHTML('afterend','<button type="button" class="primary" data-next>核对分享范围</button>');
  const next=$('[data-next]',d);
  title.tabIndex=-1;
  function stage(check) {
    chooser.hidden=next.hidden=cancel.hidden=check;
    review.hidden=back.hidden=submit.hidden=!check;
    submit.disabled=!check;
    title.textContent=check?'核对分享范围':'从微信书架选书';
    d.setAttribute('aria-label',title.textContent);
    d.scrollTop=0;
    title.focus({preventScroll:true});
    report(d,'');
  }
  function choose() {
    existing.checked=false;
    stage(false);
    counts();
  }
  function scopes() {
    const options=Object.fromEntries(all('[name]',review).map(el=>[el.name,el.checked]));
    let publish=0,changed=0;
    $('[data-scopes]',d).innerHTML=[...selected].map(id=>{
      const row=remote.get(id), local=imported.get(id);
      const info=sharingPreview(row,local,options);
      if (info.publish) publish++;
      if (info.changed) changed++;
      return `<div><strong>${esc(row.title)}</strong>
        <small>${join([local?'更新':'导入',media[row.medium],row.secret?'私密阅读':'',info.scope,
          info.closed.length?'已关闭分享的项目有'+info.closed.join('、'):''])}</small>
        ${copyHint(row)}
        ${info.conflict?'<small class="warning">微信已设为私密，本书仍在公开范围内。请到「发布」核对是否撤下。</small>':''}
      </div>`;
    }).join('');
    $('[data-scope]',d).textContent=`下次发布 ${publish} 本（新增 ${changed} 本） · 下次不包含 ${selected.size-publish} 本`;
    $('[data-keep]',d).hidden=existing.checked||[...selected].every(id=>!imported.has(id));
  }
  next.onclick=()=>{
    const ids=[...selected], updated=ids.filter(id=>imported.has(id)).length;
    const added=ids.length-updated;
    const audioOnly=ids.every(id=>remote.get(id).medium==='audio');
    $('[data-new]',d).hidden=!added;
    $('[data-existing]',d).hidden=!ids.some(id=>imported.has(id)&&!imported.get(id).public&&!remote.get(id).secret);
    $('[data-reviews]',d).hidden=audioOnly;
    for (const key of ['shareHighlights','shareThoughts']) $(`[name=${key}]`,d).closest('label').hidden=audioOnly;
    submit.textContent=[added?`导入 ${added} 本`:'',updated?`更新 ${updated} 本`:''].filter(Boolean).join('，');
    scopes();
    stage(true);
  };
  review.onchange=scopes;
  back.onclick=choose;
  function counts() {
    const bulk=visible.filter(b=>selectable(b)&&!b.secret);
    const checked=bulk.filter(b=>selected.has(b.externalId)).length;
    checkAll.disabled=!bulk.length;
    checkAll.checked=bulk.length>0&&checked===bulk.length;
    checkAll.indeterminate=checked>0&&checked<bulk.length;
    const hidden=selected.size-new Set(visible.filter(b=>selected.has(b.externalId)).map(b=>b.externalId)).size;
    $('[data-selected]',d).textContent=`已选 ${selected.size} 本${hidden?`（含筛选外 ${hidden} 本）`:''}`;
    next.disabled=clear.disabled=!selected.size;
  }
  function filter() {
    visible=books.filter(b=>{
      const id=b.externalId;
      return (!medium.value||b.medium===medium.value) &&
        (!status.value||(status.value==='selected'?selected.has(id):imported.has(id)===(status.value==='imported'))) &&
        matches([b.title,b.author,b.category,mediumTerms[b.medium]],search.value);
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
          ${local?`<span class="imported">已导入 · ${local.public?'列入下次发布':'下次发布不包含'}</span>`:''}
          ${b.secret&&local?.public?'<small class="warning">微信已设为私密，本书仍在公开范围内。</small>':''}
          <small>${label}</small>${readingInfo(local||b)}${copyHint(b)}
          ${!validRow(b)?'<small>缺少有效书名或标识，无法导入。</small>':''}</span>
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
  submit.hidden=submit.disabled=true;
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
        const {notes,hasMore}=await load(id,signal);
        if (hasMore!=null&&![false,0,'0'].includes(hasMore)) throw Error('微信笔记未取全。');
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

export function exportCounts(books,cache) {
  let pending=0,notes=0,bookmarks=0;
  for (const book of books) {
    const data=cache.get(book.externalId);
    if (!data) pending++;
    else {
      notes+=data.notes.length;
      bookmarks+=data.bookmarkCount;
    }
  }
  return {pending,notes,bookmarks};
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
      status.textContent=`导出全书 ${preview.notes.length} 条笔记 · 书签 ${preview.bookmarkCount} 个（仅计数）`;
      return;
    }
    const checked=visible.filter(i=>selected.has(i)).length;
    toggle.disabled=!visible.length;
    toggle.checked=visible.length>0&&checked===visible.length;
    toggle.indeterminate=checked>0&&checked<visible.length;
    const {pending,notes,bookmarks}=exportCounts([...selected].map(i=>books[i]),cache);
    action.disabled=!selected.size||(!pending&&!notes&&!bookmarks);
    clear.disabled=!selected.size;
    action.textContent=!selected.size||pending?'核对导出内容':'导出所选';
    const scope=`已选 ${selected.size} 本${selected.size>checked?`（筛选外 ${selected.size-checked} 本）`:''}`;
    status.textContent=[scope,pending?`待核对 ${pending} 本`:'',selected.size>pending?`已读取 ${notes} 条笔记 · 书签 ${bookmarks} 个（仅计数）`:''].filter(Boolean).join(' · ');
    for (const row of all('[data-read-state]',list)) {
      const loaded=cache.get(books[row.dataset.readState].externalId);
      row.textContent=loaded?`已核对 ${loaded.notes.length} 条笔记`:'待核对';
    }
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
            ${disabled?'<small>缺少有效书目标识，无法读取。</small>':`<small data-read-state="${i}"></small>`}</span>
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
    if (!preview&&chosen.some(b=>!cache.has(b.externalId))) {
      status.textContent=`正在读取 0 / ${chosen.length} 本`;
      await read(chosen);
      return;
    }
    if (!d.open) return;
    const data=preview?[preview]:chosen.map(b=>cache.get(b.externalId));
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
  notebookWindow('查看与导出微信笔记',`共 ${books.length} 本。先核对所选书的划线、想法和点评，取全后再下载。书签仅计数。关闭窗口可停止读取。`,books);
}
