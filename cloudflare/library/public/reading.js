import { $, all, esc, join, area, field, select, bookPicker, formDialog, kinds, media, state,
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

export function weread(root) {
  root.insertAdjacentHTML('beforeend',`<section class="plain">
    <h2>书架与个人笔记</h2>
    <p>${state.weread?'按需读取电子书、有声书、划线和想法。仅在当前窗口查看，关闭后清除。':'连接未启用。请先核对微信读书授权并在管理服务配置连接。仍可从「笔记」导入本地文件。'}</p>
    <div class="actions"><button id="shelf" ${state.weread?'':'disabled'}>读取书架</button>
    <button id="notebooks" ${state.weread?'':'disabled'}>读取笔记本</button></div>
    <p class="muted">通过 weread-skills 访问。微信读书内容不写入书库，不公开、不备份、不导出。</p>
    <div class="error" role="alert" hidden></div>
    </section>`);
  for (const path of ['shelf','notebooks']) bindTask(root,'#'+path,async()=>{
    const data=await api('/api/weread/'+path,{});
    if (root.contains($('#'+path))) chooseRemote(data,path==='shelf');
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
    <p>JSON 用于恢复自有藏书与笔记。Markdown 便于阅读和整理笔记。授权读取的微信读书记录不导出，请妥善保存含有私人信息的文件。</p>
    <div class="actions"><button id="export">下载 JSON 备份</button><button id="markdown">导出 Markdown 笔记</button></div>
    <div class="error" role="alert" hidden></div>
    </section>
    <section class="plain"><h2>从备份恢复</h2>
    <p>选择 JSON 文件预览，确认后合并到当前书库。恢复不会直接更新公开网站。</p>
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
      if (books.length>1000 || notes.length>1000) throw Error('单次恢复最多 1000 本书及 1000 条笔记。');
      const repeats=books.filter(b=>state.books.some(x=>x.id===b.id||(x.isbn&&x.isbn===b.isbn))).length;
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

function chooseRemote(data,shelf) {
  const summary=shelf
    ?`共 ${Number(data.total)} 个入口 · 电子书 ${Number(data.ebookCount)} · 有声书 ${Number(data.albumCount)}${data.hasArticles?' · 文章收藏 1':''}`
    :`共 ${data.books.length} 本，书签仅统计数量。`;
  const d=remoteWindow(shelf?'微信读书书架':'我的笔记本',summary,data.books,b=>[b.title,b.author,b.category],(b,i)=>{
    const label=shelf?join([media[b.medium],b.author]):join(['划线 '+b.highlightCount,'想法 '+b.reviewCount,'书签 '+b.bookmarkCount]);
    return `<div class="choice">
      <div class="spacer"><strong>${esc(b.title||'未提供书名')}</strong><small>${label}</small>
      ${remoteLink(b.sourceUrl)}</div>
      ${shelf?'':`<button type="button" data-read="${i}" ${b.externalId?'':'disabled'}>查看笔记</button>`}</div>`;
  });
  if (!shelf) $('[data-remote]',d).onclick=async e=>{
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
