import { $, all, esc, join, field, area, select, day, today, state, statuses, statusLabel, media, normalize, api, safeLink,
  bindTask, bindDelete, formDialog, report, saved, addRows, notify, suggestCopyLink, candidateLookup, sameWorkCandidate,
  isbn13, validIsbn, isbnCopies, isbnCopyHint, workKey } from './common.js';
import { readingInfo } from './reading.js';

export {isbn13};
const resetRating = {doubanUrl:'', doubanRating:null, ratingUpdatedAt:''};
const editionFields = ['isbn','title','author','publisher','publishedDate'];
const metadataFields = [...editionFields,'category','coverUrl','description','doubanUrl','doubanRating','ratingUpdatedAt'];
const dependentFields = ['publisher','publishedDate','coverUrl','description'];
const fieldNames = {isbn:'ISBN',title:'书名',author:'作者',publisher:'出版社',publishedDate:'出版日期',
  category:'分类',coverUrl:'封面',description:'简介',doubanUrl:'豆瓣条目',doubanRating:'评分',ratingUpdatedAt:'核对日期'};
const namesOf = keys => keys.map(key=>fieldNames[key]).join('、');
const present = value => value!=null && String(value).trim()!=='';
// Only these fixed, public image paths may load automatically in the private editor.
export function coverPreview(value) {
  const url=typeof value==='string'?value.trim():'';
  if (/^(?:https:\/\/fxleyu\.github\.io)?\/img\/library\/[\w-]+\.(?:svg|webp|png|jpe?g)$/i.test(url))
    return url.startsWith('/')?'https://fxleyu.github.io'+url:url;
  if (/^https:\/\/img\d?\.doubanio\.com\/view\/subject\/[lms]\/public\/s[\da-z_-]{1,50}\.(?:jpe?g|png|webp)$/i.test(url))
    return '/api/cover?url='+encodeURIComponent(url);
  if (url.length<=1200&&/^https:\/\/(?:(?:cdn\.weread\.qq\.com|weread-1258476243\.file\.myqcloud\.com)\/weread\/cover|wfqqreader-1252317822\.image\.myqcloud\.com\/cover|weread\.qq\.com\/cover)\/[\w/-]+(?:\.(?:png|jpe?g|webp))?$/i.test(url))
    return '/api/cover?url='+encodeURIComponent(url);
  if (url.length<=16000&&/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(url)) return url;
  if (
    /^https:\/\/books\.google\.com\/books\/content\?id=[\w-]{6,24}&printsec=frontcover&img=1&zoom=1$/.test(url) ||
    /^https:\/\/covers\.openlibrary\.org\/b\/(?:id|isbn)\/\d{1,13}-[SML]\.jpg(?:\?default=false)?$/.test(url)) return '/api/cover?url='+encodeURIComponent(url);
  return '';
}
// Re-encode locally to remove EXIF before the owner saves a private thumbnail.
async function privateCover(file) {
  if (!file?.type.startsWith('image/')||file.type.includes('svg')||file.size>30*1024*1024)
    throw Error('请选择 30 MB 以内的封面照片。');
  const img=new Image(), uri=URL.createObjectURL(file);
  try {
    img.src=uri;
    await img.decode().catch(()=>{throw Error('无法读取封面，请选择 JPEG、PNG 或 WebP。');});
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    for (const length of [640,480,360,270,200,140]) {
      const ratio=Math.min(1,length/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      for(const quality of [.86,.74,.62]){
        const value=canvas.toDataURL('image/jpeg',quality);
        if(value.startsWith('data:image/jpeg;')&&value.length<=16000)return value;
      }
    }
    throw Error('封面图片过大，请先裁切。');
  } finally { URL.revokeObjectURL(uri); }
}
function bindCoverErrors(d) {
  d.addEventListener('error',({target:img})=>{
    if (img.matches('.cover > img')) {
      img.previousElementSibling.textContent='预览失败';
      img.remove();
    }
  },true);
}
function thumbnail(book) {
  const url=coverPreview(book.coverUrl);
  const link=url.startsWith('data:')?'':url||safeLink(book.coverUrl);
  const text=url?'':link?'查看链接':esc(book.title||'暂无封面');
  const img=url?`<img src="${esc(url)}" alt="${esc(book.title)}封面" referrerpolicy="no-referrer" loading="lazy">`:'';
  const cover=`<span class="cover c${(book.title?.codePointAt(0)||0)%5}"><span>${text}</span>${img}</span>`;
  return link?`<a href="${esc(link)}" aria-label="打开封面链接" target="_blank" rel="noreferrer">${cover}</a>`:cover;
}
function subject(value) {
  const id=String(value||'').trim().match(/^https:\/\/book\.douban\.com\/subject\/([1-9]\d{0,17})\/?(?:[?#][^\s]*)?$/i)?.[1];
  return id?'https://book.douban.com/subject/'+id+'/':'';
}
const descriptionLabels={weread:'微信读书',douban:'豆瓣读书',ai:'OpenAI 生成',manual:'手动编辑','':'来源未标注'};
function descriptionOrigin(b) {
  if (!present(b.description)) return '';
  if (b.descriptionSource==='douban') return b.verified!==false&&subject(b.doubanUrl)?'douban':'';
  return ['weread','ai','manual'].includes(b.descriptionSource)?b.descriptionSource:'';
}
function descriptionCredit(b) {
  const source=descriptionOrigin(b);
  if (source==='douban') return `<a href="${esc(subject(b.doubanUrl))}" target="_blank" rel="noreferrer">豆瓣读书 ↗</a>`;
  return descriptionLabels[source];
}
function descriptionPanel(b) {
  if (!present(b.description)) return '';
  const source=descriptionOrigin(b);
  return `<details class="description-preview"><summary>简介 · ${descriptionLabels[source]}</summary>
    <small>${esc(b.description)}</small>${source==='douban'?descriptionCredit(b):''}</details>`;
}
function descriptionFields(b) {
  return {description:b.description,descriptionSource:descriptionOrigin(b)};
}
function descriptionOnly(base,b) {
  const next={...base,...descriptionFields(b)};
  // Keep the citation with a Douban excerpt. It cannot inherit an unlinked score.
  if (next.descriptionSource==='douban'&&!subject(base.doubanUrl))
    Object.assign(next,resetRating,{doubanUrl:subject(b.doubanUrl)});
  return next;
}
const ratings = b => [
  present(b.doubanRating)?'豆瓣 '+b.doubanRating:'',
  present(b.wereadRating)?'微信读书评分 '+b.wereadRating+'/100':'',
  present(b.wereadReadingCount)?b.wereadReadingCount+' 人在读':'',
  b.wereadSoldout?'微信读书已下架':''
];
const summary = b => join([b.title,b.author,b.publisher,b.publishedDate,b.isbn && 'ISBN '+b.isbn,...ratings(b)]);
const providerLabel = b => esc(b.providers?.join('、')||b.provider||'');
function evidence(book) {
  const sources = new Map();
  if (subject(book.doubanUrl)) sources.set(book.doubanUrl,'豆瓣条目');
  for (const source of Array.isArray(book.sources)?book.sources:[]) {
    const url=safeLink(source?.url,book.provider==='微信读书'||book.providers?.includes('微信读书'));
    if (url&&!sources.has(url)) sources.set(url,source.title||new URL(url).hostname);
  }
  return [...sources].slice(0,6).map(([url,title])=>`<a class="evidence" href="${esc(url)}" target="_blank" rel="noreferrer">${esc(title)} ↗</a>`).join(' ');
}
function isbnKey(value) {
  try { return isbn13(value); } catch { return normalize(value); }
}
function conflicts(a,b) {
  return [...editionFields,'doubanUrl'].filter(key=>{
    const compare=key==='isbn'?isbnKey:key==='doubanUrl'?v=>subject(v)||v:v=>normalize(v).replace(/[\s/《》]+/g,'');
    return present(a[key]) && present(b[key]) && compare(a[key])!==compare(b[key]);
  });
}
function differentEdition(a,b) {
  const differences=conflicts(a,b);
  if (differences.some(k=>k==='isbn'||k==='doubanUrl')) return true;
  if (present(a.isbn)&&present(b.isbn)||subject(a.doubanUrl)&&subject(b.doubanUrl)) return false;
  return differences.length>0;
}
function mergeMetadata(base, candidate, manual=false) {
  const next={...base};
  if (differentEdition(base,candidate)) {
    if (!manual) return next;
    for (const key of ['isbn','author',...dependentFields]) next[key]='';
    Object.assign(next,resetRating,{descriptionSource:''});
  }
  for (const key of metadataFields) {
    if (key==='doubanRating'||key==='ratingUpdatedAt') continue;
    if (!present(candidate[key])||!manual&&present(next[key])) continue;
    if (key==='description') Object.assign(next,descriptionFields(candidate));
    else next[key]=candidate[key];
  }
  // A verified score and its date belong together. Never update one without the other.
  if (candidate.verified!==false && subject(candidate.doubanUrl) && subject(candidate.doubanUrl)===subject(next.doubanUrl)
      && present(candidate.doubanRating) && candidate.ratingUpdatedAt && (manual||!present(next.doubanRating))) {
    next.doubanRating=candidate.doubanRating;
    next.ratingUpdatedAt=day(candidate.ratingUpdatedAt);
  }
  return next;
}
// Text and attribution are one change, including when only the attribution was refreshed.
const changes = (base,next) => metadataFields.filter(k=>String(base[k]??'')!==String(next[k]??'')||
  k==='description'&&descriptionOrigin(base)!==descriptionOrigin(next));
function matchCard(base,b,i) {
  const different=differentEdition(base,b);
  const add=changes(base,mergeMetadata(base,b));
  const update=changes(base,mergeMetadata(base,b,true)).filter(key=>present(base[key]));
  const onlyCover=!different&&b.coverUrl&&base.coverUrl!==b.coverUrl&&update.length+add.length>1;
  const onlyDescription=!different&&present(base.title)&&present(b.description)&&
    (add.includes('description')||update.includes('description'));
  const attachLink=onlyDescription&&descriptionOrigin(b)==='douban'&&!subject(base.doubanUrl);
  const offerFill=add.length&&(!onlyDescription||!add.includes('description')||
    add.some(k=>k!=='description'&&!(attachLink&&k==='doubanUrl')));
  const offerUpdate=update.length&&(!onlyDescription||update.some(k=>k!=='description')||offerFill);
  const details=join([b.publisher,b.publishedDate,b.category,b.isbn&&'ISBN '+b.isbn,...ratings(b)]);
  return `<div class="match">
    ${thumbnail(b)}
    <div class="match-info">
      <div class="match-title">${esc(b.title)} ${b.author?'<span>'+esc(b.author)+'</span>':''}</div>
      ${details?'<small>'+details+'</small>':''}
      ${descriptionPanel(b)}
      <div class="match-source">${providerLabel(b)}${evidence(b)}</div>
      ${different?'<span class="warning">'+namesOf(conflicts(base,b))+'有差异，请核对版本。</span>':''}
    </div>
    <div class="actions">
      ${offerFill?`<button type="button" data-pick="${i}">${metadataFields.some(k=>present(base[k]))?'补全 '+add.length+' 项':'采用此版本'}</button>`:''}
      ${onlyCover?`<button type="button" data-cover-only="${i}">${base.coverUrl?'仅更换封面':'只补封面'}</button>`:''}
      ${onlyDescription?`<button type="button" data-description-only="${i}">${present(base.description)?'仅更新简介':'只补简介'}</button>`:''}
      ${offerUpdate?`<button type="button" class="link" data-update="${i}">${different?'更换版本':update.length===1&&update[0]==='coverUrl'?'更换封面':'覆盖已有字段'}</button>`:''}
      ${!add.length&&!update.length?'<small>此版本没有额外信息。</small>':''}
      ${offerFill?'<small>可补充'+namesOf(add)+'</small>':''}
      ${attachLink?'<small>采用豆瓣简介时会一并补入来源链接。</small>':''}
    </div>
  </div>`;
}
const priority = () => state.weread?'微信读书和豆瓣':'豆瓣';
function aiOption(checked=false) {
  return `<label class="check"><input type="checkbox" data-ai ${checked&&state.ai?'checked':''} ${state.ai?'':'disabled'}>资料不足时用 OpenAI 辅助查找或生成简介</label>
    <small>自动查找优先查询${priority()}，查不到时可尝试 Open Library 和 Google Books。勾选后才会将书名、作者、ISBN 或豆瓣条目发给 OpenAI，消耗 API 额度。</small>`;
}
const comparison = `<details class="reference" open><summary>照片对照 · 点击图片放大</summary>
  <div><button type="button" aria-label="切换照片大小"><img alt="本次识别的书架照片"></button></div></details>`;
function showImage(root,image) {
  if (!image) return;
  $('.reference img',root).src=image;
  $('.reference button',root).onclick=e=>e.currentTarget.classList.toggle('zoom');
}
function sharingControls(book) {
  const sharing=book.wereadSharing;
  const notes=book.wereadNotes||[];
  const audio=book.externalId?.startsWith('album:');
  const toggle=(key,label)=>`<label class="check"><input type="checkbox" data-share="${key}" ${sharing?.[key]?'checked':''}>公开${label}</label>`;
  return `<h3>微信读书 · 随书公开</h3>
    <div class="shelf-options">
      <div class="share-options">
        ${audio?'':toggle('highlights','划线')+toggle('thoughts','章节想法')}
        ${toggle('stats','单本阅读统计')}
      </div>
      ${readingInfo(book)}
      ${!sharing?'<small>此书尚未设置分享范围。重新从微信书架导入时，可选择随书公开的内容。</small>':''}
      ${sharing?.statsDeleted?'<small>如要恢复统计，勾选公开单本阅读统计并保存，再更新进度。</small>':''}
      <small>关闭分享会保留馆内副本。删除仅影响馆内副本，后续同步不会自动恢复。已公开的内容需重新发布才能撤下。</small>
    </div>
    ${book.readingStats?'<label class="check remove-copy"><input type="checkbox" data-remove-stats>删除本书的馆内阅读统计并停止同步统计</label>':''}
    ${notes.length?`<details class="reading-copies">
      <summary>查看和删除划线与章节想法 · ${notes.length} 条</summary>
      <div>${notes.map((n,i)=>`<div class="note">
        <small>${join([n.kind==='highlight'?'划线':'章节想法',n.chapter,day(n.createdAt)])}</small>
        ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:''}
        ${n.content?`<p class="prose">${esc(n.content)}</p>`:''}
        <label class="check remove-copy"><input type="checkbox" data-remove-note="${esc(n.key)}">删除第 ${i+1} 条馆内副本</label>
      </div>`).join('')}</div>
    </details>`:''}`;
}
function applySharingChanges(data,d) {
  // Send only the owner's choices, never the synchronized copies.
  delete data.wereadNotes;
  delete data.wereadRemoved;
  delete data.readingStats;
  const controls=all('[data-share]',d);
  data.removeWereadNotes=all('[data-remove-note]:checked',d).map(el=>el.dataset.removeNote);
  data.deleteReadingStats=!!$('[data-remove-stats]:checked',d);
  if (data.wereadSharing || data.deleteReadingStats || controls.some(el=>el.checked||el.dataset.changed)) {
    const {highlights=false,thoughts=false}=data.wereadSharing||{};
    data.wereadSharing={highlights,thoughts,stats:false};
    for (const el of controls) data.wereadSharing[el.dataset.share]=el.checked;
  }
  const count=data.removeWereadNotes.length;
  if (!count&&!data.deleteReadingStats) return true;
  return confirm(`确认删除${join([count?count+' 条微信读书笔记':'',data.deleteReadingStats?'本书的阅读统计':''])}？仅删除馆内副本，微信读书原始记录不变。`);
}
// A photo draft without a public flag follows the current batch setting.
// A saved book with a missing flag remains private, as it was before editing.
export function entryVisibility(book, publishDefault=true) {
  if (book.source==='weread') return false;
  if (book.public!==undefined) return book.public===true;
  return !book.id && ['manual','photo'].includes(book.source||'manual') && publishDefault;
}

// Carry over bibliographic fields only. A new copy has its own reading history,
// cover, location and sharing preferences, even when the ISBN is identical.
export function copyDraft(book,shelf=[]) {
  const fields=[...editionFields,'category','doubanUrl','doubanRating','ratingUpdatedAt'];
  const taken=new Set([book.medium||'paper']);
  for (const copy of isbnCopies(book,shelf)) taken.add(copy.medium||'paper');
  if (!book.isbn&&book.workId) for (const copy of shelf) if (copy.workId===book.workId) taken.add(copy.medium||'paper');
  const medium=Object.keys(media).find(key=>!taken.has(key));
  return {
    ...Object.fromEntries(fields.filter(k=>present(book[k])).map(k=>[k,book[k]])),
    medium:medium||((book.medium||'paper')==='paper'?'ebook':'paper'), source:'manual',
    public:book.public===true&&!book.wereadSync?.sourcePrivate&&book.source!=='weread'
  };
}
export function addCopy(book) {
  editBook(copyDraft(book,state.books),null,{copyOf:book});
}

function intakeKey(book) {
  return {...book,medium:book.medium||'paper',isbn:isbnKey(book.isbn),doubanUrl:subject(book.doubanUrl)};
}
export function intakeHint(book,matches) {
  if (!matches.length) return '';
  const current=intakeKey(book);
  if (current.isbn&&!validIsbn(current.isbn)) return '';
  const duplicate=matches.some(b=>{
    if (b.source==='weread-shelf'||(b.medium||'paper')!==current.medium) return false;
    if (current.isbn&&b.isbn) return false;
    if (current.doubanUrl||b.doubanUrl) return !!current.doubanUrl&&current.doubanUrl===b.doubanUrl;
    return editionFields.every(key=>normalize(current[key]).replace(/\s/g,'')===normalize(b[key]).replace(/\s/g,''));
  });
  if (duplicate) return `已有相同版本的${media[current.medium]}，重复藏本将跳过。请核对载体和版本。`;
  const byIsbn=isbnCopyHint(current,matches);
  if (byIsbn) return byIsbn;
  const forms=[...new Set(matches.map(b=>media[b.medium||'paper']))].join('、');
  return `可能已有对应的${forms}。新藏本会独立入库，可在「我的藏书」中确认关联。`;
}

async function saveCopy(source,data,d) {
  const result=await api('/api/books',{books:[data],includeId:true});
  if (!result.added) throw Error('已跳过重复藏本，原记录未改动。请核对载体、ISBN 和豆瓣条目。');
  d.close();
  if (isbnCopies(data,[source]).length)
    return saved(`新增的${media[data.medium]}已按 ISBN 自动归入原书目。`);
  await saved('新藏本已入库。确认关联后会与原藏本一起展示。');
  // Never guess the inserted row by title or array position after a concurrent import.
  const added=result.id&&state.books.find(b=>b.id===result.id);
  const current=state.books.find(b=>b.id===source.id);
  if (added&&current&&workKey(added)===workKey(current)) return notify('新藏本已归入原书目。');
  if (!added||!suggestCopyLink(source,added))
    notify('新藏本已入库，尚未关联。请刷新后到「我的藏书」中关联藏本。');
}

export function editBook(book = {}, replace, options = {}) {
  const editing = Boolean(book.id);
  const privateOnly = book.source==='weread';
  const path = '/api/books/'+encodeURIComponent(book.id);
  const source=options.copyOf;
  const alternatives=source&&Object.fromEntries(Object.entries(media).filter(([key])=>key!==(source.medium||'paper')));
  let verifyEdition=false, encodingCover=false, visibilityChanged=false;
  const body = `
    ${source?`<div class="callout">
      ${select('新增藏本的载体','medium',alternatives,book.medium)}
      <small>沿用《${esc(source.title)}》的书目资料，请核对 ISBN。相同 ISBN 自动归入原书目，ISBN 不同或缺失时可在入库后确认关联。</small>
      ${state.weread?'<small>需要同步微信笔记和进度时，请从微信书架导入。</small>':''}
    </div>`:''}
    ${privateOnly?'<p class="callout">微信读书记录仅供个人查看。</p>':`
      ${options.image?comparison:''}
      <div class="lookup">
        ${editing||replace?`<div class="book-lookup">
          <div data-current-cover></div>
          <div><strong data-current-title></strong><small data-current-key></small></div>
          <button type="button" data-complete>补全书籍资料</button>
        </div>`:''}
        <label for="lookup">先查书，核对版本 <span class="muted">· 按书名最多推荐 5 个版本</span></label>
        <div class="inline">
          <input aria-label="书目关键词" placeholder="书名、ISBN 或豆瓣条目链接" value="${esc(book.title || book.isbn)}" id="lookup">
          <button type="button" data-lookup>查找</button>
        </div>
        <label class="field">查找来源
          <select data-provider>
            <option value="auto">自动 · ${priority()}优先</option>
            <option value="weread" ${state.weread?'':'disabled'}>仅微信读书${state.weread?'':'（未连接）'}</option>
            <option value="douban">仅豆瓣</option>
            <option value="local">仅馆内</option>
          </select>
        </label>
        ${aiOption(options.ai)}
        <div id="matches" aria-live="polite"></div>
      </div>`}
    <h3>书籍资料</h3>
    <div class="fields">
      ${field('书名 *','title',book.title,'required maxlength="400"')}
      ${field('作者','author',book.author)}
      ${field('出版社','publisher',book.publisher)}
      ${field('出版日期','publishedDate',book.publishedDate,'placeholder="如 2025-01"')}
      ${field('ISBN','isbn',book.isbn,'placeholder="10 或 13 位"')}
      ${field('分类','category',book.category,'placeholder="如 文学"')}
      ${select('阅读状态','status',{...statuses,unread:statusLabel({...book,status:'unread'})},book.status||'unread')}
      ${source?'':select('载体','medium',media,book.medium||'paper')}
      <small class="wide" data-copy-hint role="status" hidden></small>
      ${book.source==='weread-shelf'?`<label class="check wide"><input type="checkbox" name="statusManual" ${(book.statusManual??book.status==='paused')?'checked':''}>固定阅读状态，更新微信进度时保留我的选择</label>`:''}
      ${field('藏本位置 · 随书公开','location',book.location,'placeholder="如 书房 A 架第 3 层"','wide')}
    </div>
    <details class="book-section"><summary>封面与简介 <small data-cover-label></small></summary>
    <div class="fields">
      ${area('简介','description',book.description)}
      ${privateOnly?'':`<input type="hidden" name="descriptionSource" value="${descriptionOrigin(book)}">
        <small class="wide description-credit" role="status" data-description-source></small>`}
      ${privateOnly?'':`<div class="wide cover-field"><div data-preview-cover></div>
        <div class="cover-controls">
          ${field('封面链接','coverUrl',book.coverUrl,'placeholder="/img/library/cover.svg 或 HTTPS 图片"')}
          <div class="actions"><label class="button">上传封面<input type="file" data-file-cover accept="image/*" aria-label="上传封面"></label>
            <button type="button" class="link" data-remove-cover>移除封面</button></div>
          <small role="status" data-cover-status></small>
        </div></div>`}
    </div></details>
    ${privateOnly?'':`<p class="muted">发布时同步站内书封、上传的缩略图以及微信读书、豆瓣、Open Library、Google Books 支持的书封。请仅使用可公开的图片。其他外链使用排版书封。</p><details class="book-section"><summary>豆瓣评分 <small data-score-label></small></summary><div class="split">
      <a data-douban target="_blank" rel="noreferrer">去豆瓣核对 ↗</a></div>
      <p class="muted">请按版本人工核对。暂无评分时留空。</p>
      <div class="fields">
        ${field('豆瓣条目链接','doubanUrl',book.doubanUrl,'type="url" placeholder="https://book.douban.com/subject/…"','wide')}
        ${field('评分','doubanRating',book.doubanRating,'type="number" min="0" max="10" step="0.1" inputmode="decimal"')}
        ${field('核对日期','ratingUpdatedAt',day(book.ratingUpdatedAt),'type="date" max="'+today()+'"')}
      </div>
      <p class="muted" id="rating-hint" role="status"></p></details>
      <h3>公开范围与评价</h3>
      ${book.wereadSync?.sourcePrivate?'<p class="callout">微信读书中已设为私密。请核对本书在公开书架上的分享范围。</p>':''}
      <label class="check"><input type="checkbox" name="public" ${entryVisibility(book,options.publishDefault)?'checked':''}>列入下次公开发布</label>
      <small data-visibility></small>
      <div class="fields">
        ${book.source==='weread-shelf'?`
          <label class="field wide">微信读书全站评分与统计 · 随书公开
            <textarea name="wereadRatingInfo" maxlength="1000" rows="2">${esc(book.wereadRatingInfo)}</textarea>
          </label>
          <label class="field wide">我的微信读书整书评价 · 随书公开
            <textarea name="wereadReview" maxlength="12000" rows="4" placeholder="星级、日期和评价正文">${esc(book.wereadReview)}</textarea>
          </label>
          <small class="wide">保存手动修改或清空的栏目后，再次导入会保留该栏的内容。微信读书评价与原创短评分开保存。</small>`:''}
        ${area('原创短评','review',book.review)}
        ${field('关联文章','articleUrl',book.articleUrl,'placeholder="主页文章地址"','wide')}
      </div>
      ${book.source==='weread-shelf'?sharingControls(book):''}
      <p class="muted">确认发布后，读者能看到这本书的封面、载体、评价、原创短评、藏本位置、馆内关联笔记及勾选公开的微信读书内容。保存只更新馆内数据。</p>`}`;
  const d = formDialog(editing?'编辑藏书':replace?'核对版本':source?'新增藏本':'手动录入',body,replace?'确定版本':editing?'保存修改':'确认入库',async values => {
    if (encodingCover) throw Error('请等待封面处理完毕。');
    values.title = values.title.trim();
    if (!values.title) throw Error('请填写书名。');
    values.isbn = isbn13(values.isbn);
    const rating = values.doubanRating;
    const data = {...book,...values,source:book.source||'manual',public:!privateOnly && !!values.public};
    if (!privateOnly) {
      data.descriptionSource=descriptionOrigin(data);
      data.doubanRating = rating ? Number(rating) : null;
      if (rating && !values.doubanUrl?.trim()) throw Error('有评分时请填写对应的豆瓣条目链接。');
      data.ratingUpdatedAt = rating ? values.ratingUpdatedAt||today() : '';
      if (verifyEdition && !confirm('书目信息已修改。请确认保留的出版信息、封面和豆瓣条目属于这个版本。继续保存？')) return false;
    }
    if (book.source==='weread-shelf') {
      if (!applySharingChanges(data,d)) return false;
      data.statusManual=!!values.statusManual;
      delete data.wereadSync;
    }
    if (replace) replace(data,visibilityChanged);
    else if (editing) { await api(path,data,'PUT'); await saved('已保存修改'); }
    else if (source) await saveCopy(source,data,d);
    else await addRows('books',[data]);
  },{side:editing?'<button type="button" class="link danger" data-delete>删除藏书</button>':
    privateOnly?'':'<small data-selected role="status"></small>'});
  showImage(d,options.image);
  for (const el of all('.book-section input',d)) el.addEventListener('invalid',()=>{el.closest('details').open=true;});
  if (editing) bindDelete(d,path,`确定从馆内删除《${book.title}》？公开书目还需重新发布才能撤下。`);
  if (privateOnly) return;
  const sharing=$('[name=public]',d);
  function showVisibility() {
    if (!editing) $('[data-selected]',d).textContent=sharing.checked?'列入下次公开发布':'仅自己可见';
    $('[data-visibility]',d).textContent=sharing.checked?
      '保存后请到「发布」预览并确认，公开书架才会更新。':
      editing?'下次发布不包含。已公开的内容需等新版上线后才会撤下。':'入库后仅自己可见，可随时编辑公开范围。';
  }
  sharing.onchange=()=>{ visibilityChanged=true; showVisibility(); };
  if (options.withdraw) {
    sharing.checked=false;
    sharing.focus({preventScroll:true});
    sharing.scrollIntoView({block:'center'});
  }
  showVisibility();
  if (book.source==='weread-shelf') $('[name=status]',d).onchange=()=>{ $('[name=statusManual]',d).checked=true; };
  if (options.focusSharing) {
    const control=$('[data-share]',d);
    control?.focus({preventScroll:true});
    control?.scrollIntoView({block:'center'});
  } else if (options.noteKey) {
    const row=all('[data-remove-note]',d).find(el=>el.dataset.removeNote===options.noteKey)?.closest('.note');
    if (row) {
      row.closest('details').open=true;
      row.tabIndex=-1;
      row.focus({preventScroll:true});
      row.scrollIntoView({block:'center'});
    }
  }
  for (const el of all('[data-share]',d)) el.onchange=()=>{el.dataset.changed='1';};
  const removeStats=$('[data-remove-stats]',d);
  if (removeStats) {
    const stats=$('[data-share=stats]',d);
    let previous=stats.checked;
    removeStats.onchange=()=>{
      if (removeStats.checked) previous=stats.checked;
      stats.disabled=removeStats.checked;
      stats.checked=!removeStats.checked&&previous;
    };
  }
  const f = $('form',d).elements;
  const updateLabels=()=>{
    $('[data-cover-label]',d).textContent=[f.coverUrl.value?'已有封面':'缺少封面',f.description.value?'已有简介':'缺少简介'].join(' · ');
    $('[data-score-label]',d).textContent=f.doubanRating.value||'暂无豆瓣评分';
  };
  for (const section of all('.book-section',d)) section.ontoggle=updateLabels;
  updateLabels();
  const target=$('#matches',d);
  const query=$('#lookup',d);
  const complete=$('[data-complete]',d);
  const lookup=$('[data-lookup]',d);
  const provider=$('[data-provider]',d);
  const allowAI=$('[data-ai]',d);
  provider.onchange=()=>{
    resetResults();
    allowAI.disabled=!state.ai||provider.value!=='auto';
    if (allowAI.disabled) allowAI.checked=false;
    updatePreview();
  };
  const hint=$('#rating-hint',d);
  const formFields=[...metadataFields,'descriptionSource'];
  const read=()=>Object.fromEntries(formFields.map(k=>[k,f[k].value]));
  const copyHint=$('[data-copy-hint]',d);
  const findCopies=candidateLookup(state.books);
  f.medium.onchange=updatePreview;
  let change=0, reference=read();
  let linkedSubject=subject(reference.doubanUrl);
  bindCoverErrors(d);
  let lastPreview='';
  function updateDescription(b) {
    $('[data-description-source]',d).innerHTML=present(b.description)?
      '简介 · '+descriptionCredit(b):'可查找同版书目补充简介，也可直接填写。';
  }
  function updatePreview() {
    const b=read();
    const draft=intakeKey({...b,medium:f.medium.value,id:book.id});
    const candidates=findCopies(draft);
    if (editing) {
      const changed=draft.isbn!==book.isbn||draft.medium!==book.medium;
      const copies=isbnCopies(draft,candidates);
      copyHint.textContent=changed&&copies.length?(copies.some(b=>b.medium===draft.medium)?
        '这个 ISBN 已有相同载体的藏本，请核对。':'保存后将按 ISBN 自动归入已有书目。'):'';
    } else copyHint.textContent=intakeHint(draft,candidates);
    copyHint.hidden=!copyHint.textContent;
    updateDescription(b);
    const uploaded=b.coverUrl.startsWith('data:');
    f.coverUrl.closest('label').hidden=uploaded;
    $('[data-remove-cover]',d).hidden=!b.coverUrl;
    $('[data-cover-status]',d).textContent=uploaded?'已选择封面，发布本书时会公开缩略图。移除后可改用链接。':'';
    const q=b.isbn.trim()||b.title.trim();
    const item=subject(b.doubanUrl);
    const a=$('[data-douban]',d);
    a.href=item||(q?'https://search.douban.com/book/subject_search?search_text='+encodeURIComponent(q):'https://book.douban.com/');
    a.textContent=item?'查看豆瓣条目 ↗':'去豆瓣核对 ↗';
    const previewKey=JSON.stringify([b.coverUrl,b.title]);
    if(lastPreview!==previewKey){
      lastPreview=previewKey;
      const markup=thumbnail(b);
      $('[data-preview-cover]',d).innerHTML=markup;
      if(complete)$('[data-current-cover]',d).innerHTML=markup;
    }
    if (complete) {
      $('[data-current-title]',d).textContent=b.title||'待核对书目';
      $('[data-current-key]',d).textContent='按'+(item&&provider.value!=='weread'?'豆瓣条目':b.isbn.trim()?'ISBN':'书名')+'查询，默认只补空项。';
    }
  }
  function resetResults() {change++;target.replaceChildren();}
  function write(values) {
    for (const key of formFields) f[key].value=values[key]??'';
    linkedSubject=subject(values.doubanUrl);
    updatePreview();
  }
  function checkVersion() {
    const current=read();
    verifyEdition=editionFields.some(k=>present(reference[k])&&current[k]!==reference[k]) &&
      [...dependentFields,'doubanUrl'].some(k=>present(current[k])&&current[k]===reference[k]);
    hint.textContent=verifyEdition?'已保留原有资料，请核对出版信息、封面和豆瓣条目是否仍适用。':'';
  }
  updatePreview();
  query.oninput=resetResults;
  for (const key of editionFields) f[key].oninput=()=>{
    resetResults();
    if (key==='title'||key==='isbn') query.value=f[key].value||f.title.value;
    checkVersion();
    updatePreview();
  };
  f.coverUrl.oninput=updatePreview;
  f.description.oninput=()=>{
    f.descriptionSource.value=present(f.description.value)?'manual':'';
    updateDescription(read());
  };
  const fileCover=$('[data-file-cover]',d);
  $('[data-remove-cover]',d).onclick=()=>{
    f.coverUrl.value='';
    updatePreview();
    f.coverUrl.focus();
  };
  fileCover.onchange=async()=>{
    const file=fileCover.files?.[0];
    fileCover.value='';
    if (!file||encodingCover)return;
    const previous=f.coverUrl.value;
    report(d,'');
    encodingCover=true;
    fileCover.disabled=true;
    $('[data-cover-status]',d).textContent='正在本机压缩封面…';
    try{
      const src=await privateCover(file);
      if(!d.open||previous!==f.coverUrl.value)return;
      f.coverUrl.value=src;
    }catch(error){
      if(d.open)report(d,error.message);
    }finally{
      encodingCover=false;
      fileCover.disabled=false;
      if(d.open)updatePreview();
    }
  };
  f.doubanUrl.oninput=()=>{
    resetResults();
    if (f.descriptionSource.value==='douban'&&subject(f.doubanUrl.value)!==linkedSubject)
      f.descriptionSource.value='';
    if (f.doubanRating.value) {
      f.doubanRating.value=''; f.ratingUpdatedAt.value='';
      hint.textContent='豆瓣条目已修改，请重新核对评分。';
    }
    updatePreview();
  };
  f.doubanRating.oninput=()=>{
    f.ratingUpdatedAt.value=f.doubanRating.value?today():'';
    checkVersion();
  };
  function showResults(candidates,notice) {
    const base=read();
    target.innerHTML=`<p class="muted">${esc(notice)}${candidates.length?' 请选择相符的版本。':''}</p>`+
      candidates.map((b,i)=>matchCard(base,b,i)).join('');
    for (const button of all('[data-pick],[data-update],[data-cover-only],[data-description-only]',target)) button.onclick=()=>{
      const {pick,update,coverOnly,descriptionOnly:brief}=button.dataset;
      const picked=candidates[pick??update??coverOnly??brief];
      const before=read(), oldReference=reference, oldQuery=query.value;
      const merged=coverOnly!=null?{...before,coverUrl:picked.coverUrl}:
        brief!=null?descriptionOnly(before,picked):mergeMetadata(before,picked,update!=null);
      const changed=changes(before,merged);
      if (!changed.length) return showResults(candidates,'没有新的空项可补充。');
      const replace=changed.filter(k=>present(before[k])&&present(merged[k]));
      const clear=changed.filter(k=>present(before[k])&&!present(merged[k]));
      const warnings=[replace.length?'将覆盖'+namesOf(replace)+'。':'',clear.length?'将清空旧版的'+namesOf(clear)+'。':''].join('');
      if (warnings&&!confirm(warnings+'确认采用？')) return;
      write(merged);
      if (changed.some(k=>['coverUrl','description'].includes(k))) f.description.closest('details').open=true;
      if (changed.some(k=>['doubanUrl','doubanRating','ratingUpdatedAt'].includes(k))) f.doubanUrl.closest('details').open=true;
      if (!verifyEdition||update!=null&&differentEdition(before,picked)) reference=read();
      checkVersion();
      query.value=f.title.value||f.isbn.value;
      target.innerHTML=`<div class="callout" role="status">已更新${esc(namesOf(changed))}，尚未保存。
        ${changed.includes('description')&&present(merged.description)?'<small>简介 · '+descriptionCredit(merged)+'</small>':''}
        <div><button type="button" class="link" data-undo>撤销</button>${evidence(picked)}</div></div>`;
      $('[data-undo]',target).onclick=()=>{
        // Revert just the fields we populated. Preserve subsequent typing, notes and reading state.
        const current=read();
        const editedDescription=changes(merged,current).includes('description');
        if (['doubanRating','ratingUpdatedAt'].some(k=>current[k]!==String(merged[k]??'')) &&
          changed.some(k=>k in resetRating)) {
          if (!confirm('撤销本次更新也会还原豆瓣评分及核对日期。确定撤销？')) return;
          for (const key of Object.keys(resetRating)) current[key]=before[key];
        }
        for (const key of changed) {
          if (key==='description') {
            if (!editedDescription) Object.assign(current,descriptionFields(before));
          } else if (current[key]===String(merged[key]??'')) current[key]=before[key];
        }
        reference=oldReference;
        write(current);
        checkVersion();
        query.value=oldQuery;
        showResults(candidates,'已撤销本次更新。');
      };
      target.scrollIntoView({block:'nearest'});
    };
  }
  async function search(supplement) {
    const current=read();
    const title=current.title.trim(), isbn=current.isbn.trim();
    const entry=provider.value==='weread'?'':subject(current.doubanUrl);
    const q=supplement?entry||isbn||title:subject(query.value)||query.value.trim()||title||isbn;
    if (!q) throw Error('输入书名、ISBN 或豆瓣条目链接后查找。');
    resetResults();
    const seq=change;
    const ai=provider.value==='auto'&&allowAI.checked;
    const other=supplement?lookup:complete;
    if (other) other.disabled=true;
    const label={auto:subject(q)?'豆瓣':priority(),weread:'微信读书',douban:'豆瓣',local:'馆内书目'};
    target.textContent='正在查询'+label[provider.value]+'…';
    try {
      const {books=[],notice,doubanUrl}=await api('/api/lookup',{
        q,author:current.author.trim(),requestId:crypto.randomUUID(),ai,provider:provider.value,
        ...(editing?{excludeId:book.id}:{}),...(supplement?{title,isbn,needCategory:!current.category.trim()}:{})
      });
      if (!d.open||seq!==change) return;
      const candidates=books.filter(b=>b.title||b.isbn||b.author||b.coverUrl||b.description||present(b.doubanRating)).slice(0,5);
      if (!candidates.length&&subject(doubanUrl)) {
        target.innerHTML=`<p class="muted">未能核实这个版本，已保留原信息。${evidence({doubanUrl})}</p>`;
        if (subject(f.doubanUrl.value)!==subject(doubanUrl)) {
          target.insertAdjacentHTML('beforeend','<button type="button" data-use-link>仅填入豆瓣链接</button>');
          $('[data-use-link]',target).onclick=()=>{
            if (f.doubanUrl.value&&!confirm('将替换豆瓣链接并清空旧评分。确认修改？')) return;
            f.doubanUrl.value=subject(doubanUrl);
            f.doubanUrl.oninput();
            target.textContent='已填入豆瓣链接，请核对版本和评分。';
          };
        }
        return;
      }
      showResults(candidates,notice||(candidates.length?'':'未找到书目，可尝试其他书名或手动填写。'));
    } catch(e) {
      if (!d.open||seq!==change) return;
      target.textContent=e.message||'无法查询，已保留原信息。';
    } finally {
      if (other) other.disabled=false;
    }
  }
  query.onkeydown=e=>{ if (e.key==='Enter'&&!e.isComposing) {e.preventDefault();lookup.click();} };
  bindTask(d,'[data-lookup]',()=>search(false),'查找中…');
  if (complete) bindTask(d,'[data-complete]',()=>search(true),'查询中…');
}

async function compress(file, crop) {
  if (!file || !file.type.startsWith('image/') || file.type.includes('svg')) throw Error('请选择相机照片或图片文件。');
  if (file.size > 30*1024*1024) throw Error('原图超过 30 MB，请先裁切。');
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode().catch(()=>{throw Error('浏览器无法读取照片，请改用 JPEG、PNG 或 WebP。');});
    const {naturalWidth:w,naturalHeight:h}=image;
    const {x,y,width,height}=crop;
    const [sw,sh] = [w*width,h*height];
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,3000/Math.max(sw,sh));
    canvas.width=Math.max(1,Math.round(sw*scale));
    canvas.height=Math.max(1,Math.round(sh*scale));
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,w*x,h*y,sw,sh,0,0,canvas.width,canvas.height);
    for (const quality of [.92,.88,.84,.8,.75,.7,.65,.6]) {
      const result = canvas.toDataURL('image/jpeg',quality);
      if (result.length*0.75 < 1.97*1024*1024) return result;
    }
    throw Error('压缩后仍超过 2 MB，请先裁切。');
  } finally { URL.revokeObjectURL(url); }
}
const crops = {
  all:{x:0,y:0,width:1,height:1},
  top:{x:0,y:0,width:1,height:.5}, bottom:{x:0,y:.5,width:1,height:.5},
  left:{x:0,y:0,width:.5,height:1}, right:{x:.5,y:0,width:.5,height:1}
};
export function openPhoto() {
  let file, image, generation=0, requestId;
  const d = formDialog('拍照录入', `
    <p class="muted">正对一排书脊或封面。书太密时可分区拍摄。</p>
    <div class="actions files">
      <label class="button">拍照<input type="file" accept="image/*" capture="environment" aria-label="拍照"></label>
      <label class="button">选择照片<input type="file" accept="image/*" aria-label="选择照片"></label>
    </div>
    <div id="photo" hidden>
      <img alt="将要发送的压缩照片">
      ${select('裁切照片','crop',{all:'整张',top:'上半张',bottom:'下半张',left:'左半张',right:'右半张'},'all')}
    </div>
    <p class="callout">点击「开始识别」才会将压缩照片发送至 OpenAI，消耗 API 额度。请先检查画面中的私人信息。识别后需逐本核对并确认入库。</p>
    ${aiOption()}
    <small>勾选辅助查书后，还会自动查找前 12 本书的资料。其余图书可以逐本查找。</small>
    <p role="status" data-processing></p>`,'开始识别',async ()=>{
    if (!image) throw Error('请先选择照片。');
    const text=$('[data-processing]',d);
    text.textContent='正在识别书目，请稍候…';
    try {
      const result=await api('/api/recognize',{image,requestId});
      if (d.open) reviewCandidates(result.books||[],result.notice,image,$('[data-ai]',d).checked);
    } catch(e) {
      text.textContent='本次请求未获得可用结果，未自动重试。请核对额度后重新选择照片或手动录入。';
      image=null;
      throw e;
    }
  });
  const submit = $('[type=submit]',d);
  submit.disabled=true;
  async function preview() {
    if (!file) return;
    const seq=++generation;
    submit.disabled=true; image=null;
    $('[data-processing]',d).textContent='正在处理照片…';
    report(d,'');
    try {
      const value=await compress(file,crops[$('[name=crop]',d).value]);
      if (generation!==seq) return;
      image=value;
      requestId=crypto.randomUUID();
      $('#photo img',d).src=image;
      $('#photo',d).hidden=false;
      $('[data-processing]',d).textContent=`已压缩至 ${Math.ceil(image.length*.75/1024)} KB`;
      submit.disabled=false;
    } catch(e) {
      if (generation!==seq) return;
      $('[data-processing]',d).textContent='';
      $('#photo',d).hidden=true;
      report(d,e.message);
    }
  }
  $('[name=crop]',d).onchange=preview;
  for (const input of all('[type=file]',d)) input.onchange=()=>{
    if (!input.files[0]) return;
    file=input.files[0]; input.value='';
    $('[name=crop]',d).value='all';
    preview();
  };
}

export function selectedPhotoBooks(rows,publishDefault) {
  return rows.filter(row=>row.chosen).map(({book})=>{
    if (!book.title?.trim()) throw Error('请填写所有选中书目的书名。');
    return {...book,isbn:isbn13(book.isbn),public:entryVisibility(book,publishDefault)};
  });
}

function reviewCandidates(books,notice,image,ai) {
  const findCopies=candidateLookup(state.books);
  const rows=books.map(b=>({
    original:b, book:{title:b.title,author:b.author,isbn:b.isbn,source:'photo'},
    chosen:true, pending:true, touched:false
  }));
  let running=false, stopped=false;
  const d=formDialog('核对识别结果',`
    ${comparison}
    <p>${books.length?'已识别 '+books.length+' 条候选，请对照照片核实版本。':'未识别到图书，可手动补充。'} ${esc(notice)}</p>
    <div class="enrich">
      <p class="muted" role="status" data-progress></p>
      <small data-summary></small>
      <small data-notice></small>
      <div class="actions"><button type="button" data-continue></button>
        <button type="button" data-basic>馆内匹配</button>
        <button type="button" data-stop hidden>停止后续补全</button></div>
      <small>联网补全优先按书名、作者和 ISBN 查询${priority()}。${ai?'已启用 OpenAI 辅助，可能消耗 API 额度。':'未启用 OpenAI 辅助。'}馆内匹配不联网。</small>
    </div>
    <div class="split"><label class="check"><input type="checkbox" checked id="check-all">全选入库</label>
      <button type="button" class="link" id="append">＋ 补录遗漏</button></div>
    <div class="shelf-options">
      <label class="check"><input type="checkbox" checked data-publish-batch>本批新书默认列入下次公开发布</label>
      <small>单本设置优先。重复书保留馆内设置。入库后请到「发布」预览并确认，读者才能看到新书。</small>
    </div>
    <div id="candidates"></div>`,'选中入库',async()=>{
    const checked=selectedPhotoBooks(rows,publishBatch.checked);
    const undecided=rows.filter(r=>r.chosen&&r.match&&!r.applied).length;
    const tips=[running?'书目仍在补全，入库将停止后续查询。':'',
      undecided?`还有 ${undecided} 本未点「采用此版本」，候选信息不会写入。`:'',
      available().length&&ai?`还有 ${available().length} 本未完成查询。`:''].filter(Boolean);
    if (tips.length&&!confirm(tips.join('\n')+'\n确定仅保存当前已填写的字段？'))return false;
    stopped=true;
    await addRows('books',checked);
  },{wide:true,side:'<small data-selected role="status"></small>'});
  showImage(d,image);
  bindCoverErrors(d);
  const publishBatch=$('[data-publish-batch]',d);
  publishBatch.onchange=sync;
  const progress=$('[data-progress]',d);
  const more=$('[data-continue]',d), basic=$('[data-basic]',d), stop=$('[data-stop]',d);
  const available=()=>rows.filter(r=>r.chosen&&r.pending&&!r.touched);
  function controls() {
    const current=rows.filter(r=>r.chosen);
    const missing=current.filter(r=>!r.pending&&!r.touched&&!r.match&&r.original).length;
    const undecided=current.filter(r=>r.match&&!r.applied).length;
    const adopted=current.filter(r=>r.applied).length;
    $('[data-summary]',d).textContent=`已采用 ${adopted} 本 · 待确认 ${undecided} 本 · 未匹配 ${missing} 本 · 待查 ${available().length} 本`;
    more.hidden=running||!available().length;
    more.textContent=ai?'继续补全':'联网补全';
    basic.hidden=running||!available().length;
    stop.hidden=!running||stopped;
  }
  function sync() {
    $('#check-all',d).checked=rows.every(r=>r.chosen);
    $('#check-all',d).indeterminate=!$('#check-all',d).checked&&rows.some(r=>r.chosen);
    let chosen=0, publishing=0;
    const earlier=[];
    rows.forEach(({book:b,element,original,touched,chosen:selected})=>{
      const toggle=$('[data-publish]',element);
      toggle.checked=selected&&entryVisibility(b,publishBatch.checked);
      toggle.disabled=!selected;
      $('[data-follow-batch]',element).hidden=!selected||b.public===undefined;
      if (selected) chosen++;
      if (toggle.checked) publishing++;
      const current=intakeKey(b);
      const matches=[...findCopies(current),...earlier.filter(other=>sameWorkCandidate(current,other))];
      if (selected) earlier.push(current);
      const missing=[!b.title&&'书名',!b.author&&'作者',!b.isbn&&'ISBN'].filter(Boolean);
      $('[data-hint]',element).textContent=[
        intakeHint(current,matches),missing.length?'缺少'+missing.join('、'):'',
        original?.needsReview&&!touched?'请核对原图':''
      ].filter(Boolean).join(' · ');
      $('[data-meta]',element).textContent=[media[current.medium],b.publisher,b.publishedDate,b.doubanRating!=null?'豆瓣 '+b.doubanRating:''].filter(Boolean).join(' · ');
    });
    $('[data-selected]',d).textContent=`选中 ${chosen} 本 · 待发布 ${publishing} 本 · 仅自己可见 ${chosen-publishing} 本`;
    $('[type=submit]',d).disabled=!chosen;
    controls();
  }
  function renderMatch(row) {
    const {element,match,book}=row;
    const panel=$('[data-match]',element);
    for (const input of all('input[name]',element)) input.value=book[input.name]??'';
    if (!match) {
      panel.textContent=row.message||'';
      if (row.applied&&book.coverUrl) panel.insertAdjacentHTML('afterbegin',thumbnail(book));
      if (row.applied&&book.description) panel.insertAdjacentHTML('beforeend',descriptionPanel(book));
      return;
    }
    const candidate=match.book;
    const warning=conflicts(book,candidate).length?'版本信息不一致':match.confidence==='likely'?'可能匹配':'有多个版本或线索不足';
    panel.innerHTML=`<p class="${row.applied?'muted':'warning'}">${row.applied?'已采用书目信息':warning+'，请核对'}
      ${esc(match.notice)}</p><div class="photo-suggestion">${thumbnail(candidate)}${row.applied?'<small>'+esc(candidate.title)+'</small>':`<div>${summary(candidate)}</div>
      <button class="link" type="button" data-apply>采用此版本</button>`}</div>
      ${descriptionPanel(row.applied?book:candidate)}<div class="match-source">${providerLabel(candidate)}${evidence(candidate)}</div>`;
    if (!row.applied) $('[data-apply]',panel).onclick=()=>{
      row.book=mergeMetadata(row.book,candidate,true);
      row.applied=true;row.touched=true;
      renderMatch(row);
      sync();
    };
  }
  function append(row,i) {
    const b=row.book;
    const element=document.createElement('div');
    row.element=element;
    element.className='candidate';
    element.innerHTML=`<div class="split"><label><input type="checkbox" data-chosen checked> 第 ${i+1} 本入库</label>
      <button type="button" class="link" data-edition>查找 / 核对版本</button></div>
      ${row.original?`<small>照片识别　${summary(row.original)}</small>`:''}
      <small class="warning" data-hint></small>
      <div class="three">${field('书名','title',b.title)}${field('作者','author',b.author)}${field('ISBN','isbn',b.isbn)}</div>
      <small data-meta></small><div data-match></div>
      <div class="split">
        <label class="check"><input type="checkbox" data-publish aria-label="第 ${i+1} 本列入下次公开发布">列入下次公开发布</label>
        <button type="button" class="link" data-follow-batch hidden>跟随本批设置</button>
      </div>`;
    $('#candidates',d).append(element);
    $('[data-chosen]',element).onchange=e=>{row.chosen=e.target.checked;sync();};
    $('[data-publish]',element).onchange=e=>{row.book.public=e.target.checked;sync();};
    $('[data-follow-batch]',element).onclick=()=>{delete row.book.public;sync();};
    for (const input of all('input[name]',element)) input.oninput=()=>{
      row.touched=true;row.match=null;row.applied=false;row.pending=false;
      const edited=row.book;
      if (edited.doubanUrl||dependentFields.some(key=>edited[key])) {
        for (const name of dependentFields) edited[name]='';
        Object.assign(edited,resetRating,{descriptionSource:''});
        row.message='已清除旧版资料，请重新核对。';
      }
      edited[input.name]=input.value;
      $('[data-match]',element).textContent=row.message||'已手动编辑，自动补全不会覆盖。';
      sync();
    };
    $('[data-edition]',element).onclick=()=>{
      row.touched=true;
      editBook(row.book,(updated,visibilityChanged)=>{
        // Checking an edition alone must not turn the batch default into an override.
        if (!visibilityChanged&&row.book.public===undefined) delete updated.public;
        row.book=updated;row.match=null;row.applied=true;row.pending=false;row.message='已手动核对版本。';
        renderMatch(row);sync();
      },{image,ai,publishDefault:publishBatch.checked});
      controls();
    };
  }
  async function enrich(online) {
    if (running) return;
    running=true;stopped=false;
    // Re-check each row before sending and applying, since editing remains enabled.
    const plan=available().slice(0,online?12:rows.length);
    const notices=new Set();
    const label=online?'联网补全':'馆内匹配';
    const message=$('[data-notice]',d);
    message.textContent='';
    let done=0;
    controls();
    try {
      for (let start=0;start<plan.length;start+=4) {
        if (!d.open||stopped) return;
        const batch=plan.slice(start,start+4).filter(r=>r.chosen&&!r.touched);
        if (!batch.length) continue;
        progress.textContent=`${label}中 · ${done} / ${plan.length}，可同时校对书目`;
        const result=await api('/api/enrich',{
          books:batch.map(({book:b})=>({title:b.title||'',author:b.author||'',isbn:b.isbn||''})),
          online,ai:online&&ai,requestId:crypto.randomUUID()
        });
        if (!d.open||stopped) return;
        if (!Array.isArray(result.matches)||result.matches.length!==batch.length) throw Error('返回的书目数量与选中项不符。');
        if (result.notice) notices.add(result.notice);
        batch.forEach((row,index)=>{
          if (!row.chosen||row.touched) return;
          row.pending=false;
          const m=result.matches[index];
          if (m?.book) {
            row.match=m;
            if (m.confidence==='exact'&&!conflicts(row.book,m.book).length) {
              row.book=mergeMetadata(row.book,m.book);
              row.applied=true;
            }
          } else {
            row.message=online?'暂无匹配书目，点「查找 / 核对版本」可按单本复查。':'馆内暂无记录，可联网查找。';
            if(!online)row.pending=true;
          }
          renderMatch(row);
        });
        done+=batch.length;
        message.textContent=[...notices].join(' ');
        sync();
      }
      progress.textContent=`${label}完成 · 已查询 ${done} 本，另有 ${available().length} 本可继续查询。`;
    } catch (err) {
      if (d.open&&!stopped) progress.textContent=`${label}暂停。${err.message} 已保留识别结果，可继续手动校对。`;
    } finally {
      running=false;
      if (d.open) controls();
    }
  }
  rows.forEach(append);
  $('#check-all',d).onchange=e=>{
    for (const row of rows) {
      row.chosen=e.target.checked;
      $('[data-chosen]',row.element).checked=row.chosen;
    }
    sync();
  };
  $('#append',d).onclick=()=>{
    const row={book:{title:'',source:'photo'},chosen:true,touched:true};
    append(row,rows.length);
    rows.push(row);
    sync();
    $('[name=title]',row.element).focus();
  };
  more.onclick=()=>enrich(true);
  basic.onclick=()=>enrich(false);
  stop.onclick=()=>{stopped=true;progress.textContent='已停止后续补全。'+(ai?'已发出的查询仍可能消耗额度。':'');controls();};
  sync();
  if (ai&&books.length) enrich(true);
}
