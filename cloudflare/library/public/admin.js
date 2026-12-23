import { $, all, esc, join, state, statuses, statusLabel, media, kinds, sourceNames, safeLink, day, bindTask,
  matches, notify, api, refresh, saved, formDialog, bookMatches, workKey, groupCopies, suggestedWorks,
  candidateLookup, copyLabel, confirmCopies, editionKey } from './common.js';
import { editBook, openPhoto, coverPreview, addCopy } from './books.js';
import { editNote, importNotes, libraryNotes, groupNotes, weread, backup, readingInfo, importShelf, openShelf, syncReading, retryReading, readingStatus, fillRatings, ratingHistory, ratingResult } from './reading.js';

const main=$('#main');
const tabs={books:'我的藏书', notes:'阅读笔记', weread:'微信读书', backup:'数据备份', publish:'发布书架'};
let tab, q, quality, filter, category, medium, relationship, visibility, noteSource, limit, sort='recent', mode='list';
const noteExpansion=new Map();
const camera=`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 8a2 2 0 0 1 2-2h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z"/>
  <circle cx="12" cy="13" r="4"/></svg>`;
function render() {
  if (!state.user) return;
  const key=location.hash.slice(1);
  const next=Object.hasOwn(tabs,key)?key:'books';
  const statsMode=next===tab && next==='weread' ? $('#stats-mode',main)?.value : undefined;
  if (next!==tab) {
    if (next==='publish'||next==='books') state.publication=null;
    noteExpansion.clear();
    q=quality=filter=category=medium=relationship=visibility=noteSource='';limit=48;tab=next;
    window.scrollTo(0,0);
  }
  document.title=tabs[tab]+' · 个人图书馆 | FXLEYU';
  for (const link of all('nav a')) {
    if (link.hash==='#'+tab) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  $('#user').textContent=state.user;
  $('#live').href=safeLink(state.liveUrl)||'https://fxleyu.github.io/library/';
  main.innerHTML=`<div class="heading"><div><div class="kicker">个人图书馆　/　馆主管理</div>
    <h1>${tabs[tab]}</h1></div><div class="actions"></div></div>`;
  if (tab==='books'||tab==='notes') library(tab==='books');
  else if (tab==='weread') weread(main,statsMode);
  else if (tab==='backup') backup(main);
  else publish();
  if ((tab==='books'||tab==='publish')&&!state.publication) checkPublication();
}
function library(books) {
  const actions=$('.heading .actions',main);
  if (books) {
    actions.innerHTML=`${state.weread?'<button id="quick-shelf">从微信读书导入</button>':''}<button id="manual">＋ 手动录入</button><button id="photo-add" class="primary">${camera} 拍照录入</button>`;
    if (state.weread) bindTask(main,'#quick-shelf',openShelf,'正在读取…');
    $('#manual').onclick=()=>editBook();
    $('#photo-add').onclick=()=>state.ai?openPhoto():notify('拍照识别尚未启用，请先配置识别服务或使用手动录入。');
  } else {
    actions.innerHTML='<button id="import">从文件或文本导入</button><button class="primary" id="new-note">＋ 新建笔记</button>';
    $('#import').onclick=importNotes;
    $('#new-note').onclick=()=>editNote();
  }
  const data=books?state.books:libraryNotes(state.books,state.notes);
  const hasCopies=!books&&data.length>state.notes.length;
  if (!hasCopies) noteSource='';
  const pending=books?[]:state.books.filter(b=>b.source==='weread-shelf'&&b.externalId&&
    !b.externalId.startsWith('album:')&&b.medium!=='audio'&&
    ['highlights','thoughts'].some(key=>b.wereadSync?.[key]?.status!=='ok'));
  const labels=books?{...statuses,unread:'未读 / 想读'}:kinds;
  const missing=books?state.books.filter(b=>b.source!=='weread'&&b.doubanRating==null):[];
  const eligible=missing.filter(b=>b.isbn||b.doubanUrl);
  const gaps={rating:['缺豆瓣评分',b=>b.doubanRating==null],cover:['缺封面',b=>!b.coverUrl],
    description:['缺简介',b=>!b.description],category:['未分类',b=>!b.category]};
  const categories=[...new Set(state.books.map(b=>b.category).filter(Boolean))];
  if (!categories.includes(category)) category='';
  const predicate=(b,key)=>!key||(books?b.status||'unknown':b.kind||'note')===key;
  const filters=[['',books?'全部藏书':'全部笔记'],...Object.entries(labels)].filter(([key])=>
    !['paused','unknown'].includes(key)||key===filter||data.some(row=>predicate(row,key)));
  const catalog=new Map(state.books.map(b=>[b.id,b]));
  const works=groupCopies(state.books);
  const suggestions=books?suggestedWorks(state.books):new Set();
  const linkedCount=[...works.values()].filter(group=>group.length>1).length;
  if (relationship==='linked'&&!linkedCount||relationship==='suggested'&&!suggestions.size) relationship='';
  const bookNotes=new Map();
  if (books) for (const n of state.notes) {
    if (!bookNotes.has(n.bookId)) bookNotes.set(n.bookId,[]);
    bookNotes.get(n.bookId).push(n);
  }
  main.insertAdjacentHTML('beforeend',`<div class="layout ${data.length?'':'is-empty'}"><aside>
    <div class="legend">${books?'阅读状态':'笔记类型'}</div>
    <div class="filters">${filters.map(([k,v])=>`<button data-filter="${k}" aria-pressed="${filter===k}">
      ${v}<span>${data.filter(b=>predicate(b,k)).length}</span></button>`).join('')}</div>
    ${books?`<div class="options">
      <select aria-label="分类" id="category"><option value="">全部分类</option>
        ${categories.map(c=>`<option ${c===category?'selected':''}>${esc(c)}</option>`).join('')}</select>
      <select aria-label="载体" id="medium"><option value="">全部载体</option>
        ${Object.entries(media).map(([key,label])=>`<option value="${key}">${label}（${data.filter(b=>b.medium===key).length}）</option>`).join('')}</select>
      <select aria-label="公开范围" id="visibility"><option value="">全部公开设置</option><option value="own">下次发布不包含（${data.filter(b=>b.public!==true).length}）</option><option value="share">列入下次发布（${data.filter(b=>b.public===true).length}）</option></select>
      <select aria-label="资料完整度" id="quality"><option value="">全部资料</option>
        ${Object.entries(gaps).map(([key,[label,predicate]])=>`<option value="${key}">${label}（${data.filter(predicate).length}）</option>`).join('')}</select>
      ${linkedCount||suggestions.size?`<select aria-label="藏本关联" id="relationship"><option value="">全部关联状态</option>
        ${suggestions.size?`<option value="suggested">可能是同一本书（${suggestions.size} 项）</option>`:''}
        ${linkedCount?`<option value="linked">有多个藏本（${linkedCount} 种）</option>`:''}</select>`:''}
      ${missing.length?`<button class="link" id="check-ratings">核对豆瓣评分（${missing.length} 本缺分）</button>`:''}</div>
      <div class="aside-note"><p>${state.books.filter(b=>b.public===true).length} 本列入下次发布</p><a href="#publish">预览公开书架 →</a></div>`:
      '<p class="aside-note">笔记按书归类，最近有笔记的书排在前面。可在<a href="#weread">微信读书</a>导出原始笔记。</p>'}
    </aside>
    <section>
      <div class="toolbar">
        <input type="search" aria-label="搜索" placeholder="${books?'搜书名、作者、ISBN、载体或笔记':'搜索书名、正文、书摘、章节或标签'}" value="${esc(q)}">
        ${hasCopies?`<select id="note-source" aria-label="笔记来源"><option value="">全部来源</option>
          <option value="local">馆内笔记</option><option value="weread">微信读书</option></select>`:''}
        ${books?`<select id="sort" aria-label="排序"><option value="recent">最近收录</option><option value="rating">豆瓣评分从高到低</option><option value="title">按书名</option></select>
        <button id="mode">${mode==='list'?'网格':'列表'}</button>`:''}
      </div>
      ${pending.length?`<details class="sync-hint"><summary>还有 ${pending.length} 本书的微信笔记待核对 <small>查看书目</small></summary>
        ${pending.map((b,i)=>`<label class="check"><input type="checkbox" data-pending="${i}" checked>
          <span>${esc(b.title)}<small>划线 · ${esc(readingStatus(b,'highlights'))}</small>
          <small>想法 · ${esc(readingStatus(b,'thoughts'))}</small></span></label>`).join('')}
        ${state.weread?`<div class="actions"><button data-sync>同步所选</button><button data-retry>只重试失败项</button></div>
          <small>同步所选会更新进度、状态、评价和笔记，保留分享设置。</small>`:'<small>请先启用微信读书连接。</small>'}
        <div class="error" role="alert" hidden></div></details>`:''}
      <div id="summary" aria-live="polite"></div><div id="rows"></div>
      <button id="more" hidden>加载更多</button>
    </section></div>`);

  if (pending.length&&state.weread) {
    const hint=$('.sync-hint',main);
    const selected=()=>all('[data-pending]:checked',hint).map(el=>pending[el.dataset.pending]);
    const failed=b=>['highlights','thoughts'].some(k=>b.wereadSync?.[k]?.status==='failed');
    function syncCount() {
      const list=selected();
      $('[data-sync]',hint).textContent=`同步这 ${list.length} 本`;
      $('[data-sync]',hint).disabled=!list.length;
      $('[data-retry]',hint).hidden=!list.some(failed);
    }
    hint.onchange=syncCount;
    syncCount();
    for (const retry of [false,true]) bindTask(hint,retry?'[data-retry]':'[data-sync]',async button=>{
      const books=selected().filter(b=>!retry||failed(b));
      const controls=all('button:enabled,input:enabled',hint);
      controls.forEach(el=>el.disabled=true);
      try {
        await (retry?retryReading:syncReading)(books.map(b=>b.externalId),(done,total)=>{button.textContent=`已处理 ${done} / ${total} 本`;});
      } finally { controls.forEach(el=>el.disabled=false); }
    },'正在同步…');
  }
  if ($('#check-ratings',main)) $('#check-ratings',main).onclick=()=>checkRatings(missing,eligible);
  const noteFields=n=>[n.title,n.content,n.quote,n.chapter,...(n.tags||[])];
  function update() {
    const matchesSearch=data.filter(item=>{
      if (!books&&noteSource&&(noteSource==='weread')!==(item.source==='weread-shelf')) return false;
      if (books&&quality&&!gaps[quality][1](item)) return false;
      if (books&&category&&category!==item.category) return false;
      if (books&&medium&&medium!==item.medium) return false;
      if (books&&relationship==='linked'&&works.get(workKey(item)).length<2) return false;
      if (books&&relationship==='suggested'&&!suggestions.has(workKey(item))) return false;
      if (books&&visibility&&(visibility==='share')!==(item.public===true)) return false;
      if (!q) return true;
      if (!books) return matches([...noteFields(item),catalog.get(item.bookId)?.title],q);
      const fields=[item.title,item.author,item.isbn,item.publisher,item.description,item.category,item.location,
        sourceNames[item.source],
        item.review,item.wereadRatingInfo,item.wereadReview,...(item.wereadNotes||[]).flatMap(noteFields),
        ...(bookNotes.get(item.id)||[]).flatMap(noteFields)];
      return bookMatches(item,fields,q);
    });
    for (const button of all('[data-filter]',main)) {
      $('span',button).textContent=matchesSearch.filter(n=>predicate(n,button.dataset.filter)).length;
    }
    const rows=filter?matchesSearch.filter(item=>predicate(item,filter)):matchesSearch;
    if (books&&sort==='recent') rows.sort((a,b)=>a.source==='history'?(b.source==='history'?0:1):b.source==='history'?-1:(b.createdAt||'').localeCompare(a.createdAt||''));
    if (books&&sort==='rating') rows.sort((a,b)=>(b.doubanRating??-1)-(a.doubanRating??-1));
    if (books&&sort==='title') rows.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'));
    const groups=books?[...groupCopies(rows).values()]:groupNotes(rows,catalog);
    const linked=books?0:groups.filter(g=>g.book).length;
    const heading=books?`共 ${groups.length} 种书 · ${rows.length} 个藏本`:`${linked?linked+' 本书 · ':''}共 ${rows.length} 条`;
    $('#summary').textContent=heading+(data.length!==rows.length?'　/　全部 '+data.length:'');
    if (books) showBatchAction($('#summary'),rows,bookNotes);
    const box=$('#rows');
    box.className=(books&&mode==='grid'&&rows.length)?'grid':'';
    const page=groups.slice(0,limit);
    const cards=books?page.map(group=>group[0]):[];
    if (!rows.length) box.innerHTML=data.length
      ?'<div class="empty"><h2>没有匹配项</h2><button id="clear">重置筛选</button></div>':empty(books);
    else if (books) box.innerHTML=page.map((group,i)=>{
      const key=workKey(group[0]);
      return bookCard(group,i,works.get(key).length,suggestions.has(key),bookNotes);
    }).join('');
    else showNoteGroups(box,groups,rows,catalog);
    if ($('#clear')) $('#clear').onclick=()=>{q=category=medium=relationship=filter=visibility=quality=noteSource='';noteExpansion.clear();render();};
    if ($('#start')) $('#start').onclick=()=>books?editBook():editNote();
    for (const img of all('.cover img',box)) {
      img.onerror=()=>img.remove();
      img.src=img.dataset.src;
    }
    $('#more').hidden=limit>=groups.length;
    if (!books) return;
    for (const b of all('[data-copies]',box)) b.onclick=()=>manageCopies(cards[b.dataset.copies],works);
    for (const b of all('[data-edit]',box)) b.onclick=()=>editBook(cards[b.dataset.edit]);
    for (const b of all('[data-add-note]',box)) b.onclick=()=>editNote({bookId:cards[b.dataset.addNote].id});
    for (const b of all('[data-progress]',box)) {
      const id=cards[b.dataset.progress].externalId;
      bindTask(b.closest('.book'),'[data-progress]',()=>importShelf([id],true),'更新中…');
    }
  }
  function refilter() {
    limit=48;
    noteExpansion.clear();
    update();
  }
  for (const el of all('[data-filter]')) el.onclick=()=>{
    filter=el.dataset.filter;
    for (const button of all('[data-filter]')) button.setAttribute('aria-pressed',String(button===el));
    refilter();
  };
  $('input[type=search]',main).oninput=e=>{q=e.target.value;refilter();};
  if (hasCopies) {
    $('#note-source').value=noteSource;
    $('#note-source').onchange=e=>{noteSource=e.target.value;refilter();};
  }
  if (books) {
    for (const [selector,value,change] of [['#medium',medium,v=>medium=v],['#relationship',relationship,v=>relationship=v]]) {
      const control=$(selector,main);
      if (!control) continue;
      control.value=value;
      control.onchange=()=>{change(control.value);refilter();};
    }
    $('#quality').value=quality;
    $('#quality').onchange=e=>{quality=e.target.value;refilter();};
    $('#visibility').value=visibility;
    $('#visibility').onchange=e=>{visibility=e.target.value;limit=48;update();};
    $('#category').onchange=e=>{category=e.target.value;limit=48;update();};
    $('#sort').value=sort;
    $('#sort').onchange=e=>{sort=e.target.value;limit=48;update();};
    $('#mode').onclick=()=>{mode=mode==='grid'?'list':'grid';render();};
  }
  $('#more').onclick=()=>{limit+=48;update();};
  update();
}
// Use the entire filtered set, not the current page of 48 cards.
function showBatchAction(summary,rows,bookNotes) {
  const excluded=rows.filter(b=>b.public!==true&&b.source!=='weread');
  if (!excluded.length) return;
  const available=excluded.filter(b=>!b.wereadSync?.sourcePrivate);
  const privateCount=excluded.length-available.length;
  const button=document.createElement('button');
  button.className='link';
  button.id='batch-include';
  button.textContent=available.length?`批量加入发布（${available.length} 本）`:'微信私密书请逐本编辑';
  button.disabled=!available.length;
  button.onclick=()=>includeBooks(available,privateCount,bookNotes);
  summary.append(button);
}

function includeBooks(books,privateCount,bookNotes) {
  const paperCount=books.filter(b=>b.medium==='paper').length;
  const list=books.map((b,i)=>{
    const notes=(bookNotes.get(b.id)||[]).filter(n=>n.source!=='weread').length;
    const copies=(b.wereadNotes||[]).filter(n=>b.wereadSharing?.[n.kind==='highlight'?'highlights':'thoughts']).length;
    const fields=join([b.location?'藏本位置':'',notes?`馆内笔记 ${notes} 条`:'',
      copies?`微信笔记 ${copies} 条`:'',b.readingStats&&b.wereadSharing?.stats?'单书统计':'',
      b.review||b.wereadReview||b.wereadRatingInfo?'评价':'']);
    return `<label class="batch-book">
      <input type="checkbox" data-include="${i}">
      <span><strong>${esc(b.title)}</strong>
        <small>${join([media[b.medium],b.author,b.publisher,b.publishedDate,b.isbn])}</small>
        ${fields?`<small class="warning">随书公开 · ${fields}</small>`:''}
      </span>
    </label>`;
  }).join('');
  const d=formDialog('批量加入下次发布',`
    <p class="batch-help">这里列出当前筛选结果中还未加入发布的书，包含尚未加载的书目。勾选后先预览，确认发布后读者才能看到。</p>
    ${privateCount?`<p class="warning">已跳过 ${privateCount} 本微信私密书。如需公开，请逐本编辑。</p>`:''}
    <div class="batch-options">
      <label class="check"><input type="checkbox" data-all-books>全选这 ${books.length} 本</label>
      ${paperCount&&paperCount<books.length?`<button type="button" class="link" data-paper>只选实体书（${paperCount} 本）</button>`:''}
    </div>
    ${list}`,'加入并预览',async()=>{
      const ids=selected().map(b=>b.id);
      if (!ids.length||ids.length>5000) throw Error('请一次选择 1 至 5000 本。');
      const {added,skipped}=await api('/api/books/include',{ids});
      const message=`已将 ${added} 本书加入下次发布${skipped?`，跳过 ${skipped} 本`:''}。`;
      try { await refresh(); }
      catch {
        notify(message+'请刷新后到「发布」核对，当前未提交发布。');
        return;
      }
      notify(message+(added?'请核对完整预览后确认发布。':'书目或公开设置已变动，请重新核对。'));
      if (added) location.hash='publish';
    },{side:'<small data-include-count role="status"></small>'});
  d.classList.add('batch-dialog');
  const boxes=all('[data-include]',d);
  const toggle=$('[data-all-books]',d);
  const submit=$('[type=submit]',d);
  const selected=()=>boxes.filter(el=>el.checked).map(el=>books[el.dataset.include]);
  function count() {
    const n=selected().length;
    toggle.checked=n===boxes.length;
    toggle.indeterminate=n>0&&!toggle.checked;
    submit.disabled=!n||n>5000;
    $('[data-include-count]',d).textContent=n>5000?'单次最多 5000 本，请缩小筛选范围':`已选 ${n} 本`;
  }
  d.onchange=e=>{
    if (e.target===toggle) for (const el of boxes) el.checked=toggle.checked;
    count();
  };
  const paper=$('[data-paper]',d);
  if (paper) paper.onclick=()=>{
    for (const el of boxes) el.checked=books[el.dataset.include].medium==='paper';
    count();
  };
  count();
}

function bookCover(b) {
  const cover=coverPreview(b.coverUrl);
  const image=cover?`<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-src="${esc(cover)}">`:'';
  return `<span class="cover c${(b.title?.codePointAt(0)||0)%5}" aria-hidden="true"><span>${esc(b.title)}</span>${image}</span>`;
}
function bookCard(group,i,total,suggested,bookNotes) {
  const b=group[0], multi=total>1;
  const notes=group.reduce((n,item)=>n+(bookNotes.get(item.id)?.length||0)+(item.wereadNotes?.length||0),0);
  const primary=multi?`data-copies="${i}" aria-label="管理《${esc(b.title)}》的 ${total} 个藏本"`:
    `data-edit="${i}" aria-label="编辑 ${esc(b.title)}"`;
  const tags=[...new Set(group.map(item=>item.medium))].map(m=>
    `<span class="medium-tag ${esc(m)}">${esc(media[m])}</span>`).join(' ');
  return `<article class="book">
    <button ${primary} class="open">
      ${bookCover(b)}
      <span class="info"><strong>${esc(b.title)}</strong> ${tags}
        ${multi?`<small>${join([b.author,group.length<total?`匹配 ${group.length} / ${total} 个藏本`:`${total} 个藏本`,notes?notes+' 条笔记':''])}</small>`:
          `<span class="reading-label">${statusLabel(b)}</span>
          <small>${join([b.author,b.publisher,b.publishedDate])}</small>
          <small>${join([b.category,b.location,notes?notes+' 条笔记':''])}</small>`}
        ${group.map(item=>`${multi?`<small>${join([media[item.medium],statusLabel(item),item.doubanRating!=null?'豆瓣 '+item.doubanRating:'',item.location||item.publisher])} · <span data-publication="${esc(item.slug)}">${visibilityLabel(item)}</span></small>`:''}
          ${item.wereadSync?.sourcePrivate&&item.public?'<small class="warning">微信已设为私密，仍列入下次发布</small>':''}
          ${readingInfo(item)}`).join('')}
      </span>
    </button>
    ${multi?'':`<div class="book-options">
      <div>${b.doubanRating!=null?'豆瓣 '+Number(b.doubanRating).toFixed(1):'暂无豆瓣评分'}</div>
      <small data-publication="${esc(b.slug)}">${visibilityLabel(b)}</small>
    </div>`}
    <div class="book-actions">${multi?'':`<button class="link" data-edit="${i}">编辑</button>
      <button class="link" data-add-note="${i}">记笔记</button>
      ${state.weread && b.source==='weread-shelf' && b.externalId
        ?`<button class="link" data-progress="${i}" aria-label="更新《${esc(b.title)}》的微信读书进度">更新进度</button>`:''}`}
      ${b.source!=='weread'?`<button class="link" data-copies="${i}">${multi?'管理藏本':suggested?'关联藏本':'新增藏本'}${suggested?'（有匹配）':''}</button>`:''}
    </div>
    </article>`;
}
function manageCopies(book,works) {
  const key=workKey(book), current=works.get(key);
  const editions=new Set(current.map(editionKey));
  const lookup=candidateLookup(state.books);
  const suggested=new Set(current.flatMap(lookup).map(workKey));
  const choices=[...works.values()].filter(group=>workKey(group[0])!==key&&group[0].source!=='weread');
  const selected=new Set();
  const d=formDialog('管理藏本',`
    ${editions.size<current.length?'<p class="batch-help">同一 ISBN 共用一条书目。每个藏本的进度、笔记和公开设置独立保存。</p>':''}
    ${current.map((b,i)=>`<div class="copy-record">${copyLabel(b)}${readingInfo(b)}
      <div class="actions">
        <button type="button" class="link" data-edit-copy="${i}">编辑</button>
        <button type="button" class="link" data-note-copy="${i}">记笔记</button>
        ${state.weread&&b.source==='weread-shelf'&&b.externalId?`<button type="button" class="link" data-sync-copy="${i}">更新进度</button>`:''}
        ${editions.size>1?`<button type="button" class="link" data-separate="${i}">解除书目关联</button>`:''}
      </div></div>`).join('')}
    <button type="button" data-new-copy>＋ 新增其他载体</button>
    <h3>关联其他书目</h3>
    <p class="batch-help">相同 ISBN 已自动归入同一书目。其他版本可按豆瓣条目或书名查找，核对后再关联。</p>
    <input type="search" aria-label="查找已有藏本" placeholder="搜索全馆书名、作者或 ISBN">
    <div data-candidates></div>`,'核对关联',()=>{
      if (!selected.size) return false;
      confirmCopies([...current,...[...selected].flat()]);
    },{side:'<small role="status"></small>'});
  d.classList.add('copy-dialog');
  const search=$('input[type=search]',d), list=$('[data-candidates]',d);
  const choose=fn=>{d.close();fn();};
  $('[data-new-copy]',d).onclick=()=>choose(()=>addCopy(book));
  current.forEach((b,i)=>{
    $(`[data-edit-copy="${i}"]`,d).onclick=()=>choose(()=>editBook(b));
    $(`[data-note-copy="${i}"]`,d).onclick=()=>choose(()=>editNote({bookId:b.id}));
    if (editions.size>1) $(`[data-separate="${i}"]`,d).onclick=()=>choose(()=>confirmCopies([b,...current.filter(item=>item!==b)],true));
    const sync=`[data-sync-copy="${i}"]`;
    if ($(sync,d)) bindTask(d,sync,async()=>{await importShelf([b.externalId],true); d.close();},'更新中…');
  });
  function count() {
    const n=[...selected].reduce((count,group)=>count+group.length,0);
    $('[type=submit]',d).disabled=!n;
    $('[role=status]',d).textContent=n?'另选 '+n+' 本':'';
  }
  function renderChoices() {
    const q=search.value.trim();
    const groups=choices.filter(group=>selected.has(group)||(q?group.some(b=>
      bookMatches(b,[b.title,b.author,b.isbn,b.publisher],q)):suggested.has(workKey(group[0]))));
    list.innerHTML=groups.slice(0,50).map((group,i)=>`<label class="batch-book">
      <input type="checkbox" data-choice="${i}" ${selected.has(group)?'checked':''}>
      <span>${group.map(b=>`<span class="copy-choice">${copyLabel(b)}</span>`).join('')}</span></label>`).join('')||
      `<p class="muted">${q?'未找到其他藏本。':'暂无匹配，可搜索其他书名或新增藏本。'}</p>`;
    if (groups.length>50) list.insertAdjacentHTML('beforeend','<small>仅显示前 50 项，请缩小搜索范围。</small>');
    list.onchange=e=>{
      const group=groups[e.target.dataset.choice];
      if (e.target.checked) selected.add(group);
      else selected.delete(group);
      count();
    };
  }
  search.oninput=renderChoices;
  renderChoices();
  count();
}
function showNoteGroups(box,groups,rows,catalog) {
  // Page by book, not by entry. Only render the chapters of expanded books.
  box.innerHTML=groups.slice(0,limit).map(({book,count,sharing,owners,kindCounts},i)=>`
    <section class="note-book">
      <div class="note-heading">
        <h2><button class="note-toggle" aria-controls="chapters-${i}">
          ${book?bookCover(book):''}
          <span class="note-title"><strong>${esc(book?.title||'未关联图书')}</strong>
            ${book?`<small>${join([book.author,...new Set([...owners].map(b=>media[b.medium])),owners.size>1?owners.size+' 个藏本':book.publisher])}</small>`:''}
            <small>${join([`划线 ${kindCounts.highlight}`,`想法 ${kindCounts.thought}`,`手记 ${kindCounts.note}`])}</small>
          </span><span class="note-count">${count} 条</span>
        </button></h2>
        ${[...sharing].map((b,j)=>`<button class="link" data-manage-sharing="${j}">微信笔记分享设置${sharing.size>1?' · '+esc(b.title):''}</button>`).join('')}
      </div>
      <div id="chapters-${i}" class="note-chapters" hidden></div>
    </section>`).join('');
  const toggles=all('.note-book',box).map((section,i)=>{
    const {book,chapters,sharing}=groups[i];
    const toggle=$('.note-toggle',section), body=$('.note-chapters',section);
    function expand(open) {
      toggle.setAttribute('aria-expanded',String(open));
      body.hidden=!open;
      if (!open||body.childElementCount) return;
      body.innerHTML=[...chapters].map(([chapter,indices])=>`
        ${chapter||chapters.size>1?`<h3>${esc(chapter||'未标注章节')}<small>${indices.length} 条</small></h3>`:''}
        ${indices.map(index=>noteCard(rows[index],index,catalog.get(rows[index].bookId))).join('')}`).join('');
    }
    function setOpen(open) {
      noteExpansion.set(book&&workKey(book),open);
      expand(open);
    }
    section.onclick=e=>{
      const button=e.target.closest('button');
      if (!button) return;
      if (button===toggle) { setOpen(body.hidden); updateAll(); }
      else if (button.hasAttribute('data-manage-sharing')) editBook([...sharing][button.dataset.manageSharing],null,{focusSharing:true});
      else if (button.hasAttribute('data-edit')) editNote(rows[button.dataset.edit]);
      else if (button.hasAttribute('data-manage-copy'))
        editBook(catalog.get(rows[button.dataset.manageCopy].bookId),null,{noteKey:rows[button.dataset.manageCopy].key});
    };
    expand(noteExpansion.get(book&&workKey(book))??(groups.length===1||!!q));
    return {body,setOpen};
  });
  const summary=$('#summary');
  function updateAll() {
    const button=$('#toggle-notes',summary);
    if (!button) return;
    const open=toggles.some(item=>item.body.hidden);
    button.textContent=open?'全部展开':'全部收起';
    button.onclick=()=>{toggles.forEach(item=>item.setOpen(open));updateAll();};
  }
  if (toggles.length>1) {
    summary.insertAdjacentHTML('beforeend','<button id="toggle-notes" class="link"></button>');
    updateAll();
  }
}
function noteCard(n,i,book) {
  const url=safeLink(n.sourceUrl,true);
  const synced=n.source==='weread-shelf';
  const visible=book?.public&&(!synced||book.wereadSharing?.[n.kind==='highlight'?'highlights':'thoughts']);
  return `<article class="note">
    ${n.title&&n.title!==book?.title?`<strong>${esc(n.title)}</strong>`:''}
    <div class="split">
      <small>${join([kinds[n.kind],media[book?.medium],sourceNames[n.source],day(n.createdAt),
        book?(visible?'列入下次发布':'下次发布不包含'):'未关联 · 仅自己可见'])}</small>
      ${synced?`<button class="link" data-manage-copy="${i}" title="在藏书中定位这条微信笔记">查看馆内副本</button>`:
        `<button class="link" data-edit="${i}">编辑</button>`}
    </div>
    ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:''}${n.content?`<p class="prose">${esc(n.content)}</p>`:''}
    ${n.tags?.length||url?`<div class="split"><small>${(n.tags||[]).map(t=>'#'+esc(t)).join('　')}</small>
    ${url?`<a href="${esc(url)}" target="_blank" rel="noreferrer">查看原文 ↗</a>`:''}</div>`:''}</article>`;
}
function empty(books) {
  return `<div class="empty">
    <svg width="204" height="112" viewBox="0 0 204 112" fill="none" stroke="#273448" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M7 97Q107 95 196 97M24 103h52m44 0h57" stroke="#858d9a"/>
      <rect x="20" y="35" width="18" height="60" rx="2" fill="#d1e0f7"/>
      <rect x="38" y="22" width="21" height="73" rx="2" fill="#fdfcf9"/>
      <path d="M60 34l16-5 20 61-16 5Z" fill="#eaca95"/>
      <path d="M24 44h10m-10 4h10m-10 37h10m10-55h9m-9 4h9m-5 10v20m-4 21h9m13-45 8-3m4 13 9 30"/>
      <path d="M100 70h74v12h-74q-8-6 0-12Z" fill="#8faee2"/>
      <path d="M101 83h76q7 7 0 12h-76Z" fill="#fff"/>
      <path d="M171 87h-65m43-11h24"/>
      <path d="M111 47l3-22 14 10q7-2 17 0l14-10 2 23q8 21-21 21h-11q-29-1-18-22Z" fill="#fff"/>
      <path d="M118 49q4 6 9 0m17 0q4 6 9 0m-19 6h3l-1 2Zm-20 3-11-3m10 7-11 1m52-5 10-3m-10 7 11 1"/>
      <path d="M169 19l7-2-5 9 7-2m2-16 10-2-7 11 9-2" stroke="#315eb5"/>
    </svg>
    <h2>${books?'书架还是空的':'还没有阅读笔记'}</h2>
    <p>${books?'从一本书开始，或拍下一整排书脊。':'写下阅读时的想法，或导入已有笔记。'}</p>
    <button id="start" class="link">${books?'添加第一本书':'写第一条笔记'} →</button></div>`;
}

function checkRatings(missing,eligible) {
  const checks=new Map([...(state.ratingChecks||[])].sort((a,b)=>Date.parse(a.checkedAt)-Date.parse(b.checkedAt)).map(row=>[row.bookId,row.code]));
  const d=formDialog('核对豆瓣评分',`<p>${missing.length} 本缺少豆瓣评分，${eligible.length} 本可核对。只补缺失评分，不改已有评分。请先确认版本。</p>
    ${missing.map(b=>`<label class="check"><input type="checkbox" value="${esc(b.id)}" ${eligible.includes(b)?'checked':'disabled'}>
      <span>${esc(b.title)}<small>${join([media[b.medium],b.publisher,b.publishedDate,b.isbn])}</small>
      ${b.doubanUrl?`<a href="${esc(safeLink(b.doubanUrl))}" target="_blank" rel="noreferrer">查看豆瓣条目 ↗</a>`:''}
      <small>${!eligible.includes(b)?'请先补充 ISBN 或豆瓣链接':checks.has(b.id)?'上次核对 · '+ratingResult(checks.get(b.id)):'尚未核对'}</small></span></label>`).join('')}
    ${ratingHistory()}`,'核对所选',async()=>{
      const ids=all('input:checked',d).map(el=>el.value);
      if (!ids.length) throw Error('请至少选择一本有 ISBN 或豆瓣链接的书。');
      await fillRatings(ids,$('[type=submit]',d),'/api/ratings');
    });
  $('[type=submit]',d).disabled=!eligible.length;
}

function visibilityLabel(book) {
  if (book.source==='weread') return '仅馆内可见';
  const p=state.publication;
  const scope=book.public?'下次发布包含':'下次发布不包含';
  if (!p?.live) return scope+(p?' · 线上待核实':'');
  const live=p.live.includes(book.slug), submitted=p.submitted.includes(book.slug);
  if (live&&!book.public) return submitted?'待撤下 · 仍公开':'撤下已提交 · 仍公开';
  if (!live&&!book.public) return submitted?'已提交公开 · 待撤下':'仅自己可见';
  if (!submitted) return live?'已提交撤下 · 待重新发布':'待公开';
  if (!live) return p.changed.includes(book.slug)?'已提交 · 另有修改':'已提交 · 等待上线';
  if (p.changed.includes(book.slug)) return '已公开 · 有修改';
  return p.liveVersion===p.version?'已公开':'已公开 · 新版待核实';
}

let checking, pollTimer, polls=0, submittedMessage='';
function updateStatus() {
  const p=state.publication;
  const catalog=new Map(state.books.map(b=>[b.slug,b]));
  for (const node of all('[data-publication]',main)) {
    const book=catalog.get(node.dataset.publication);
    if (book) node.textContent=visibilityLabel(book);
  }
  const root=$('[data-preview]',main);
  if (!root||!$('#live-status',root)) return;
  const status=!p?'正在核对公开书架…':!p.liveVersion?'暂时无法核实线上版本。':
    p.liveVersion===p.version?'上次提交已上线。':!p.version?'尚无提交记录。':'尚未确认上线，公开书架仍是其他版本。';
  const stale=!!p?.version&&root.dataset.base!==p.version;
  $('#live-status',root).textContent=status+(stale?' 已有新提交，请重新预览。':'');
  $('#submitted-version',root).textContent=p?.version||state.version||'暂无';
  $('#live-version',root).textContent=p?.liveVersion||'暂未核实';
  $('#confirm',root).disabled=!!stale||root.dataset.base===root.dataset.version;
  $('#reload-preview',root).hidden=!stale;
  const online=p?.liveVersion&&p.liveVersion===p.version;
  if (online) { polls=0; submittedMessage=''; }
  $('#submitted-message',root).textContent=submittedMessage;
  clearTimeout(pollTimer);
  if (p&&polls&&!online) pollTimer=setTimeout(()=>{
    if (root.isConnected) { polls--; checkPublication(); }
  },15000);
}
async function checkPublication() {
  const books=state.books;
  if (checking?.books===books) return checking.request;
  const request=api('/api/publication-status').catch(()=>({live:null,liveVersion:''})).then(p=>{
    if (state.books!==books) return;
    state.publication=p;
    checking=null;
    updateStatus();
  });
  checking={books,request};
  await request;
}

const releaseLabels={title:'书名',location:'藏本位置',notes:'笔记与统计',slug:'网址标识',author:'作者',publisher:'出版社',publishedDate:'出版日期',isbn:'ISBN',description:'简介',
  coverUrl:'封面',category:'分类',doubanUrl:'豆瓣链接',doubanRating:'豆瓣评分',ratingUpdatedAt:'核对日期',review:'评价与短评',
  articleUrl:'关联文章',medium:'载体',workSlug:'藏本关联',status:'状态',createdAt:'收录日期',ratingSource:'评分来源'};

function noteTotals(notes=[]) {
  const parts={'馆内笔记':0,'微信划线':0,'章节想法':0,'单书统计':0};
  for (const n of notes) {
    const type=n.title==='微信读书划线'?'微信划线':n.title==='微信读书想法'?'章节想法':n.title==='微信读书阅读统计'?'单书统计':'馆内笔记';
    parts[type]++;
  }
  return join(Object.entries(parts).filter(([,n])=>n).map(([label,n])=>label+' '+n+' 条'));
}
function previewCover(book,source) {
  const path=book.coverUrl;
  if (!path) return '';
  const src=coverPreview(path)||(source&&coverPreview(source.coverUrl))||'/api/published-cover?path='+encodeURIComponent(path);
  return `<img loading="lazy" class="preview-cover" src="${esc(src)}" alt="${esc(book.title)}封面" referrerpolicy="no-referrer">`;
}
function previewValue(book,key,source) {
  const value=book[key];
  if (value==null||value==='') return '无';
  if (key==='coverUrl') return previewCover(book,source);
  if (key==='status') return esc(statusLabel(book));
  if (key==='medium') return esc(media[value]||value);
  if (key==='workSlug') {
    const target=state.books.find(item=>item.slug===value);
    return target?`与《${esc(target.title)}》同组（${esc(media[target.medium])}）`:'已关联';
  }
  if (key==='notes') return value.length?`<strong>${noteTotals(value)}</strong>${value.map(n=>
    `<p>${join([n.title||kinds[n.kind],n.chapter,n.tags?.join('、')])}<br>${esc([n.quote,n.content].filter(Boolean).join('\n'))}</p>`).join('')}`:'无';
  return esc(value);
}

function previewRow(book,change,source) {
  const {kind,fields,old}=change||{};
  const label={added:'新增',changed:'修改',removed:'撤下'}[kind];
  const before=fields?{...book,...old}:null;
  const keys=fields||Object.keys(book).filter(k=>k!=='slug'&&k!=='title'&&book[k]!=null&&book[k]!==''&&
    (k!=='notes'||book.notes.length));
  return `<details class="preview-book"><summary>${previewCover(book,source)}
    <span>${label?`<span class="reading-label">${label}</span> `:''}${esc(book.title)} ${book.medium?`<span class="medium-tag ${esc(book.medium)}">${esc(media[book.medium])}</span>`:''}
    <small>${fields?join(fields.map(k=>releaseLabels[k]||k)):join([book.author,book.isbn,book.location?'含位置':'',book.review?'含评价':''])}</small>
    ${book.notes?.length?`<small>${noteTotals(book.notes)}</small>`:''}</span></summary>
    <dl>${keys.map(key=>`<dt>${esc(releaseLabels[key]||key)}</dt><dd>${before?`<div class="old-value"><small>上次提交</small>${previewValue(before,key)}</div><small>本次预览</small>`:''}${previewValue(book,key,source)}</dd>`).join('')}</dl></details>`;
}

async function publish(previous=false) {
  main.querySelector('[data-preview]')?.remove();
  const root=document.createElement('section');
  root.dataset.preview='';
  main.append(root);
  root.innerHTML='<p>正在准备公开预览…</p>';
  try {
    const {version,books,baseVersion,diff,changes,conflicts,bytes,coverPlan}=await api(previous?'/api/previous':'/api/preview');
    if (!root.isConnected) return;
    const action=previous?'恢复上一版公开书架':'确认发布';
    const source=new Map(state.books.map(b=>[b.slug,b]));
    const catalog=new Map(books.map(b=>[b.slug,b]));
    const notes=noteTotals(books.flatMap(b=>b.notes||[]));
    const distinct=new Set(books.map(b=>b.workSlug||b.slug)).size;
    const coverInfo=coverPlan?.count
      ? '本次需写入 '+coverPlan.count+' 张新封面，合计 '+(coverPlan.bytes/1000000).toFixed(2)+' MB，分 '+coverPlan.batches+' 批处理。所有封面就绪后才会切换书架版本。'
      : '';
    const summary=`共 ${distinct} 种书、${books.length} 个藏本，${books.filter(b=>b.coverUrl).length} 本有封面，${books.filter(b=>b.review).length} 本有评价，${books.filter(b=>b.location).length} 本含藏本位置。${notes}`;
    root.dataset.base=baseVersion;
    root.dataset.version=version;
    root.innerHTML=`<div class="split"><h2>${previous?'恢复前核对':'本次发布预览'}</h2><div class="actions">
        <button id="toggle-version">${previous?'返回当前预览':'查看上一版'}</button>
        <button class="primary" id="confirm" disabled>${action}</button></div></div>
      <div class="callout"><strong id="live-status" role="status"></strong> <button id="check-live" class="link">刷新上线状态</button>
        <button id="reload-preview" class="link" hidden>重新预览</button>
        <small id="submitted-message"></small>
        <small>GitHub 计划每小时第 17 分钟检查更新。<a href="https://github.com/fxleyu/fxleyu.github.io/actions/workflows/pages.yml" target="_blank" rel="noreferrer">前往 GitHub 手动更新书架 ↗</a></small></div>
      ${previous?'<p class="warning">恢复会重新公开上一版的书、评价、位置和笔记，不会更改馆内记录。请逐本核对新增和修改。</p>':''}
      ${conflicts.length?`<div class="private-warning"><h3>以下图书在微信已设为私密，仍在本次公开范围内</h3>
        ${conflicts.map((slug,i)=>`<div class="split"><strong>${esc(catalog.get(slug).title)}</strong>
          ${previous?'请返回当前预览调整范围':source.has(slug)?`<button class="link" data-withdraw="${i}">下次撤下</button>`:'请刷新后核对'}</div>`).join('')}
          <small>如需保留馆内设置，请在提交时单独确认。</small></div>`:''}
      <p>${summary}</p><small class="${bytes>=1440000?'warning':''}">书目与笔记已用 ${(bytes/1000000).toFixed(2)} / 1.80 MB，封面另存。</small>
      ${coverInfo?`<small> ${esc(coverInfo)}</small>`:''}
      <h3>新增 ${diff.added} 本　修改 ${diff.changed} 本　撤下 ${diff.removed} 本</h3>
      ${changes.map(c=>previewRow(catalog.get(c.slug)||c.old,c,previous||c.kind==='removed'?null:source.get(c.slug))).join('')||
        `<p class="muted">${version===baseVersion?'本次内容与上次提交一致，无需重复提交。':'仅排列顺序或书架版本变化。'}</p>`}
      <details id="all-books"><summary>查看本次完整书架 · ${books.length} 本</summary></details>
      <details><summary>技术详情</summary><dl>
        <dt>线上版本</dt><dd id="live-version"></dd>
        <dt>已提交版本</dt><dd id="submitted-version"></dd>
        <dt>预览版本</dt><dd>${esc(version)}</dd></dl></details>`;
    $('#all-books',root).ontoggle=e=>{
      const d=e.currentTarget;
      if (d.open&&d.childElementCount===1)
        d.insertAdjacentHTML('beforeend',books.map(b=>previewRow(b,null,previous?null:source.get(b.slug))).join(''));
    };
    for (const button of all('[data-withdraw]',root)) {
      button.onclick=()=>editBook(source.get(conflicts[button.dataset.withdraw]),null,{withdraw:true});
    }
    $('#toggle-version',root).onclick=()=>publish(!previous);
    bindTask(root,'#reload-preview',refresh,'正在刷新…');
    bindTask(root,'#check-live',checkPublication,'核对中…');
    updateStatus();
    $('#confirm',root).onclick=()=>{
      formDialog(action,`<p>微信读书评价、原创短评、藏本位置和关联笔记会随书公开。任何人都能看到预览中的划线、章节想法、阅读进度、时长和上次阅读时间。</p>
        <p>${summary}</p>${coverInfo?`<p>${esc(coverInfo)}</p>`:''}<p>本次撤下 ${diff.removed} 本。${previous?'确认后会重新公开上一版内容，馆内记录不变。':''}</p>
        ${conflicts.length?`<label class="check warning"><input type="checkbox" required>保留馆内设置，确认公开微信私密图书《${conflicts.map(slug=>esc(catalog.get(slug).title)).join('》《')}》及预览中的关联内容</label>`:''}
        <label class="check"><input type="checkbox" required>已核对本次公开内容</label>`,previous?'确认恢复':'提交发布',async()=>{
        const result=await api(previous?'/api/rollback':'/api/releases',{version,baseVersion,confirmPrivate:conflicts});
        submittedMessage=`已提交 ${result.count} 本，公开书架尚未确认更新。`+
          (result.build==='requested'?'已请求 GitHub 更新。':result.build==='unconfirmed'?'未确认即时更新请求，请检查 GitHub Actions 或等待定时检查。':'');
        polls=8;
        await saved(submittedMessage);
      });
    };
  } catch(e) {
    root.innerHTML=`<p class="error" role="alert">${esc(e.message)}</p><button>返回发布预览</button>`;
    $('button',root).onclick=render;
  }
}

window.addEventListener('librarychange',render);
window.addEventListener('hashchange',render);
window.addEventListener('pageshow',e=>{if(e.persisted) location.reload();});
bindTask(document,'#logout',async()=>{
  await api('/auth/logout',{});
  $('#workspace').hidden=true;
  location.replace('/');
});
refresh().then(()=>{
  $('#workspace').hidden=false;
  $('#loading').hidden=true;
}).catch(e=>{ $('#loading').firstChild.textContent=e.message+' '; });
