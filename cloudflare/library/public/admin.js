import { $, all, esc, join, state, statuses, media, kinds, sourceNames, safeLink, day, bindTask,
  matches, notify, api, refresh, saved, formDialog } from './common.js';
import { editBook, openPhoto, coverPreview } from './books.js';
import { editNote, importNotes, libraryNotes, groupNotes, weread, backup, readingInfo, importShelf } from './reading.js';

const main=$('#main');
const tabs={books:'我的藏书', notes:'阅读笔记', weread:'微信读书', backup:'数据备份', publish:'发布书架'};
let tab, q, filter, category, visibility, noteSource, limit, sort='recent', mode='list';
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
    noteExpansion.clear();
    q='';filter='';category='';visibility='';noteSource='';limit=48;tab=next;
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
}
function library(books) {
  const actions=$('.heading .actions',main);
  if (books) {
    actions.innerHTML=`<button id="manual">＋ 手动录入</button><button id="photo-add" class="primary">${camera} 拍照录入</button>`;
    $('#manual').onclick=()=>editBook();
    $('#photo-add').onclick=()=>state.ai?openPhoto():notify('拍照识别尚未启用，请先配置识别服务或使用手动录入。');
  } else {
    actions.innerHTML='<button id="import">导入笔记</button><button class="primary" id="new-note">＋ 新建笔记</button>';
    $('#import').onclick=importNotes;
    $('#new-note').onclick=()=>editNote();
  }
  const data=books?state.books:libraryNotes(state.books,state.notes);
  const hasCopies=!books&&data.length>state.notes.length;
  if (!hasCopies) noteSource='';
  const pending=books?0:state.books.filter(b=>b.source==='weread-shelf'&&
    !b.externalId?.startsWith('album:')&&!Array.isArray(b.wereadNotes)).length;
  const labels=books?statuses:kinds;
  const categories=[...new Set(state.books.map(b=>b.category).filter(Boolean))];
  if (!categories.includes(category)) category='';
  const predicate=(b,key)=>!key||(books?b.status||'unknown':b.kind||'note')===key;
  const filters=[['',books?'全部藏书':'全部笔记'],...Object.entries(labels)].filter(([key])=>
    !['paused','unknown'].includes(key)||key===filter||data.some(row=>predicate(row,key)));
  const catalog=new Map(state.books.map(b=>[b.id,b]));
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
      <select aria-label="公开范围" id="visibility"><option value="">全部范围</option><option value="own">仅自己可见</option><option value="share">列入下次发布</option></select></div>
      <div class="aside-note"><p>${state.books.filter(b=>b.public).length} 本列入下次发布</p><a href="#publish">预览公开书架 →</a></div>`:
      '<p class="aside-note">笔记按书归类，最近有笔记的书排在前面。可在<a href="#weread">微信读书</a>导出原始笔记。</p>'}
    </aside>
    <section>
      <div class="toolbar">
        <input type="search" aria-label="搜索" placeholder="${books?'搜索书名、作者、ISBN、位置、评价或笔记':'搜索书名、正文、书摘、章节或标签'}" value="${esc(q)}">
        ${hasCopies?`<select id="note-source" aria-label="笔记来源"><option value="">全部来源</option>
          <option value="local">馆内笔记</option><option value="weread">微信读书</option></select>`:''}
        ${books?`<select id="sort" aria-label="排序"><option value="recent">最近收录</option><option value="rating">豆瓣评分</option><option value="title">按书名</option></select>
        <button id="mode">${mode==='list'?'网格':'列表'}</button>`:''}
      </div>
      ${pending?`<small class="sync-hint">${pending} 本微信读书藏书尚未同步笔记。请在<a href="#weread">微信读书 → 读取书架</a>重新勾选这些书，点击「导入或更新」。</small>`:''}
      <div id="summary" aria-live="polite"></div><div id="rows"></div>
      <button id="more" hidden>加载更多</button>
    </section></div>`);

  const noteFields=n=>[n.title,n.content,n.quote,n.chapter,...(n.tags||[])];
  function update() {
    const matchesSearch=data.filter(item=>{
      if (!books&&noteSource&&(noteSource==='weread')!==(item.source==='weread-shelf')) return false;
      if (books&&category&&category!==item.category) return false;
      if (books&&visibility&&(visibility==='share')!==Boolean(item.public)) return false;
      if (!q) return true;
      if (!books) return matches([...noteFields(item),catalog.get(item.bookId)?.title],q);
      return matches([item.title,item.author,item.isbn,item.publisher,item.description,item.category,item.location,
        item.review,item.wereadRatingInfo,item.wereadReview,...(item.wereadNotes||[]).flatMap(noteFields),
        ...(bookNotes.get(item.id)||[]).flatMap(noteFields)],q);
    });
    if (!books) for (const button of all('[data-filter]',main)) {
      $('span',button).textContent=matchesSearch.filter(n=>predicate(n,button.dataset.filter)).length;
    }
    const rows=filter?matchesSearch.filter(item=>predicate(item,filter)):matchesSearch;
    if (books&&sort==='recent') rows.sort((a,b)=>a.source==='history'?(b.source==='history'?0:1):b.source==='history'?-1:(b.createdAt||'').localeCompare(a.createdAt||''));
    if (books&&sort==='rating') rows.sort((a,b)=>(b.doubanRating??-1)-(a.doubanRating??-1));
    if (books&&sort==='title') rows.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'));
    const groups=books?null:groupNotes(rows,catalog);
    const linked=groups?.filter(g=>g.book).length;
    const heading=linked?`${linked} 本书 · `:'';
    $('#summary').textContent=`${heading}共 ${rows.length} ${books?'本':'条'}${data.length!==rows.length?'　/　全部 '+data.length:''}`;
    const box=$('#rows');
    box.className=(books&&mode==='grid'&&rows.length)?'grid':'';
    if (!rows.length) box.innerHTML=data.length
      ?'<div class="empty"><h2>没有匹配项</h2><button id="clear">重置筛选</button></div>':empty(books);
    else if (books) box.innerHTML=rows.slice(0,limit).map(bookCard).join('');
    else showNoteGroups(box,groups,rows);
    if ($('#clear')) $('#clear').onclick=()=>{q=category=filter=visibility=noteSource='';noteExpansion.clear();render();};
    if ($('#start')) $('#start').onclick=()=>books?editBook():editNote();
    for (const img of all('.cover img',box)) {
      img.onerror=()=>img.remove();
      img.src=img.dataset.src;
    }
    $('#more').hidden=limit>=(groups||rows).length;
    if (!books) return;
    for (const b of all('[data-edit]',box)) b.onclick=()=>editBook(rows[b.dataset.edit]);
    for (const b of all('[data-add-note]',box)) b.onclick=()=>editNote({bookId:rows[b.dataset.addNote].id});
    for (const b of all('[data-progress]',box)) {
      const id=rows[b.dataset.progress].externalId;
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
function bookCover(b) {
  const cover=coverPreview(b.coverUrl);
  const image=cover?`<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-src="${esc(cover)}">`:'';
  return `<span class="cover c${(b.title?.codePointAt(0)||0)%5}" aria-hidden="true"><span>${esc(b.title)}</span>${image}</span>`;
}
function bookCard(b,i) {
  return `<article class="book">
    <button data-edit="${i}" class="open" aria-label="编辑 ${esc(b.title)}">
      ${bookCover(b)}
      <span class="info"><strong>${esc(b.title)}</strong>
        <small>${join([b.author,b.publisher,b.publishedDate])}</small>
        <small>${join([statuses[b.status],b.category,media[b.medium],b.location,
          b.wereadRatingInfo?'微信读书评分':'',b.wereadReview?'我的整书评价':'',b.review?'原创短评':'',
          b.wereadNotes?.length?'微信笔记 '+b.wereadNotes.length+' 条':''])}</small>
        ${readingInfo(b)}
      </span>
    </button>
    <div class="book-options">
      <div>${b.doubanRating!=null?'豆瓣 '+Number(b.doubanRating).toFixed(1):'暂无评分'}</div>
      <small>${b.source==='weread'?'微信读书 · 私有':b.public?'列入下次发布':'仅自己可见'}</small>
    </div>
    <div class="book-actions"><button class="link" data-edit="${i}">编辑</button>
      <button class="link" data-add-note="${i}">记笔记</button>
      ${state.weread && b.source==='weread-shelf' && b.externalId
        ?`<button class="link" data-progress="${i}" aria-label="更新《${esc(b.title)}》的微信读书进度">更新进度</button>`:''}</div>
    </article>`;
}
function showNoteGroups(box,groups,rows) {
  // Page by book, not by entry. Only render the chapters of expanded books.
  box.innerHTML=groups.slice(0,limit).map(({book,count,hasCopies},i)=>`
    <section class="note-book">
      <div class="note-heading">
        <h2><button class="note-toggle" aria-controls="chapters-${i}">
          ${book?bookCover(book):''}
          <span class="note-title"><strong>${esc(book?.title||'未关联图书')}</strong>
            ${book?`<small>${join([book.author,media[book.medium],book.publisher])}</small>`:''}
          </span><span class="note-count">${count} 条</span>
        </button></h2>
        ${hasCopies?'<button class="link" data-manage-sharing>管理微信笔记</button>':''}
      </div>
      <div id="chapters-${i}" class="note-chapters" hidden></div>
    </section>`).join('');
  const toggles=all('.note-book',box).map((section,i)=>{
    const {book,chapters}=groups[i];
    const toggle=$('.note-toggle',section), body=$('.note-chapters',section);
    function expand(open) {
      toggle.setAttribute('aria-expanded',String(open));
      body.hidden=!open;
      if (!open||body.childElementCount) return;
      body.innerHTML=[...chapters].map(([chapter,indices])=>`
        ${chapter||chapters.size>1?`<h3>${esc(chapter||'未标注章节')}<small>${indices.length} 条</small></h3>`:''}
        ${indices.map(index=>noteCard(rows[index],index,book)).join('')}`).join('');
    }
    function setOpen(open) {
      noteExpansion.set(book?.id,open);
      expand(open);
    }
    section.onclick=e=>{
      const button=e.target.closest('button');
      if (!button) return;
      if (button===toggle) { setOpen(body.hidden); updateAll(); }
      else if (button.hasAttribute('data-manage-sharing')) editBook(book,null,{focusSharing:true});
      else if (button.hasAttribute('data-edit')) editNote(rows[button.dataset.edit]);
      else if (button.hasAttribute('data-manage-copy'))
        editBook(book,null,{noteKey:rows[button.dataset.manageCopy].key});
    };
    expand(noteExpansion.get(book?.id)??(groups.length===1||!!q));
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
  const visible=book?.public&&book.wereadSharing?.[n.kind==='highlight'?'highlights':'thoughts'];
  return `<article class="note">
    ${n.title&&n.title!==book?.title?`<strong>${esc(n.title)}</strong>`:''}
    <div class="split">
      <small>${join([kinds[n.kind],sourceNames[n.source],day(n.createdAt),
        synced?(visible?'列入下次发布':'仅自己可见'):''])}</small>
      ${synced?`<button class="link" data-manage-copy="${i}" title="在藏书中定位这条微信笔记">定位</button>`:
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

async function publish(previous=false) {
  main.querySelector('[data-preview]')?.remove();
  const root=document.createElement('section');
  root.dataset.preview='';
  main.append(root);
  root.innerHTML='<p>正在准备公开预览…</p>';
  try {
    const {version,books,baseVersion,diff={}}=await api(previous?'/api/previous':'/api/preview');
    const action=previous?'恢复上一版':'确认发布';
    if (!root.isConnected) return;
    const notes=books.flatMap(b=>b.notes||[]);
    const count=(kind,title)=>notes.filter(n=>n.kind===kind&&n.title===title).length;
    const summary=`共 ${books.filter(b=>b.coverUrl).length} 本有书封，${books.filter(b=>b.review).length} 本有评价或短评，${books.filter(b=>b.location).length} 本有藏本位置。笔记与统计共 ${notes.length} 条，其中微信读书划线 ${count('highlight','微信读书划线')} 条、章节想法 ${count('thought','微信读书想法')} 条、单本阅读统计 ${count('note','微信读书阅读统计')} 条。`;
    const labels={location:'藏本位置',notes:'笔记与统计',slug:'网址标识',author:'作者',publisher:'出版社',publishedDate:'出版日期',isbn:'ISBN',description:'简介',
      coverUrl:'封面',category:'分类',doubanUrl:'豆瓣链接',doubanRating:'豆瓣评分',ratingUpdatedAt:'核对时间',review:'评价与短评',
      articleUrl:'关联文章',medium:'载体',status:'状态',createdAt:'收录日期',ratingSource:'评分来源'};
    root.innerHTML=`<div class="split"><h2>${previous?'上次发布':'公开预览'} · ${books.length} 本</h2><div class="actions"><button id="toggle-version">${previous?'返回当前预览':'查看上一版'}</button><button class="primary" id="confirm">${action}</button></div></div>
      <p>新增 ${Number(diff.added||0)} 本　修改 ${Number(diff.changed||0)} 本　撤下 ${Number(diff.removed||0)} 本</p>
      <p class="callout">${!state.liveVersion?'未读取到线上版本。':state.liveVersion===state.version?'提交版本已上线。':'线上与提交版本不同，请检查主页构建进度。'}${summary}${previous?'恢复可能重新公开已撤下的书、评价、笔记和统计，私人书库不变。':'请展开核对评价、笔记和统计后再发布。'}确认后每小时第 17 分钟检查更新，或<a href="https://github.com/fxleyu/fxleyu.github.io/actions/workflows/pages.yml" target="_blank" rel="noreferrer">手动运行主页构建</a>。</p>
      <p class="muted">线上版本　${esc(state.liveVersion||'暂未核实')}<br>已提交版本　${esc(state.version||'暂无')}<br>预览版本　${esc(version)}</p>
      ${books.map(b=>`<details><summary>${esc(b.title)}　<small>${join([b.author,b.isbn,b.review?'含评价或短评':'',b.notes?.length?'笔记与统计 '+b.notes.length+' 条':''])}</small></summary>
        <dl>${Object.entries(b).filter(([k,v])=>k!=='title'&&(k!=='notes'||v.length)&&v!=null&&v!=='').map(([k,v])=>
          `<dt>${esc(labels[k]||k)}</dt><dd>${esc(k==='notes'?v.map(n=>[kinds[n.kind],n.title,n.chapter,n.quote,n.content,n.tags.join('、')].filter(Boolean).join(' · ')).join('\n\n'):k==='status'?statuses[v]||v:k==='medium'?media[v]||v:v)}</dd>`).join('')}</dl>
        </details>`).join('')}`;
    $('#toggle-version',root).onclick=()=>publish(!previous);
    $('#confirm',root).onclick=()=>{
      formDialog(action,`<p>微信读书评价、原创短评、藏本位置和关联笔记会随书公开。任何人都能看到预览中的划线、章节想法、阅读进度、时长和上次阅读时间。</p><p>${summary}</p><p>本次公开 ${books.length} 本，撤下 ${Number(diff.removed||0)} 本。请确认书目、封面、评分和原创内容均可公开。</p>
        <label class="check"><input type="checkbox" required>已核对本次公开内容</label>`,'提交发布',async()=>{
        const result=await api(previous?'/api/rollback':'/api/releases',{version,baseVersion});
        await saved(`已提交 ${result.count} 本，等待主页构建。`);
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
