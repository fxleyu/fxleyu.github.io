import assert from 'node:assert/strict';
import test from 'node:test';
import {collectNotebooks, exportCounts, formatWeReadNotes, groupNotes, libraryNotes,
  sharingPreview, readingStatus, readingInfo, ratingResult, parseNotes} from './public/reading.js';

const note={
  kind:'highlight', chapter:'第一章', quote:'摘录第一行\n摘录第二行', content:'',
  createdAt:'2026-01-02T03:04:05.000Z', sourceUrl:'weread://reading?bookId=12&chapterUid=3',
  externalId:'private-id', extra:'private-field'
};
const book={
  title:'书名', author:'作者甲', externalId:'private-id', bookmarkCount:2, csrf:'private-field',
  sourceUrl:'https://weread.qq.com/web/reader/abc?token=demo#private-fragment',
  notes:[note,{kind:'thought',chapter:'第一章',quote:'引用',content:'我的想法'},
    {kind:'thought',chapter:'第二章',content:'另一段想法'}, {kind:'thought',star:0}]
};

test('the notes tab includes private and unshared WeRead annotations linked to their local books',()=>{
  const notes=[{id:'manual',kind:'note',content:'馆内笔记',bookId:'a',source:'manual'}];
  const line={key:'line',kind:'highlight',chapter:'序言',quote:'划线内容',content:'',createdAt:note.createdAt};
  const idea={key:'idea',kind:'thought',chapter:'第二章',quote:'',content:'个人想法',createdAt:''};
  const books=[
    {id:'a',externalId:'remote-a',source:'weread-shelf',public:false,wereadNotes:[line]},
    {id:'b',externalId:'remote-b',source:'weread-shelf',public:true,wereadSharing:{thoughts:false},wereadNotes:[idea]}
  ];
  const original=structuredClone({books,notes});
  const expected=[notes[0],{...line,bookId:'a',source:'weread-shelf'},{...idea,bookId:'b',source:'weread-shelf'}];
  const rows=libraryNotes(books,notes);
  assert.deepEqual(rows,expected);
  assert.deepEqual(libraryNotes(books,notes),rows);
  assert.deepEqual({books,notes},original);
});

test('legacy imports, reading statistics, book reviews and unrelated records add no notes',()=>{
  const books=[
    {id:'legacy',source:'weread-shelf',readingStats:{progress:35},wereadReview:'整书评价'},
    {id:'empty',source:'weread-shelf',wereadNotes:[]},
    {id:'other',source:'manual',wereadNotes:[note]}
  ];
  assert.deepEqual(libraryNotes(books,[]),[]);
});

test('note groups distinguish editions, combine sources and sort books by their latest note',()=>{
  const paper={id:'paper',title:'同名书',medium:'paper'};
  const ebook={id:'ebook',title:'同名书',medium:'ebook',source:'weread-shelf'};
  const catalog=new Map([[paper.id,paper],[ebook.id,ebook]]);
  const rows=[
    {id:'unlinked',source:'manual',content:'随记',createdAt:'2026-05-01T00:00:00Z'},
    {id:'paper-note',bookId:paper.id,source:'manual',chapter:'附录',content:'纸书笔记',createdAt:'2026-03-01T00:00:00Z'},
    {id:'my-note',bookId:ebook.id,source:'manual',chapter:'附录',content:'电子书笔记',createdAt:'2026-01-01T00:00:00Z'},
    {id:'orphan',bookId:'gone',source:'file',chapter:'',content:'失联笔记',createdAt:''},
    {...note,bookId:ebook.id,source:'weread-shelf',chapter:'第一章'},
    {...note,bookId:ebook.id,source:'weread-shelf',chapter:'附录',createdAt:'2026-04-01T00:00:00Z'},
    {bookId:ebook.id,source:'weread-shelf',kind:'thought',chapter:'第一章',content:'想法',createdAt:''}
  ];
  const original=structuredClone(rows);
  const groups=groupNotes(rows,catalog);
  assert.deepEqual(groups.map(g=>g.count),[4,1,2]);
  assert.deepEqual(groups[0].kindCounts,{note:1,highlight:2,thought:1});
  assert.deepEqual(groups[2].kindCounts,{note:2,highlight:0,thought:0});
  assert.deepEqual(groups.map(g=>g.hasCopies),[true,false,false]);
  assert.equal(groups[0].book,ebook);
  assert.equal(groups[1].book,paper);
  assert.equal(groups[2].book,undefined);
  assert.ok(groups.every(g=>g.chapters instanceof Map));
  assert.deepEqual([...groups[0].chapters],[['附录',[2,5]],['第一章',[4,6]]]);
  assert.deepEqual([...groups[1].chapters],[['附录',[1]]]);
  assert.deepEqual([...groups[2].chapters],[['',[0,3]]]);
  assert.deepEqual(rows,original);
});

test('empty results create no groups and a long notebook stays intact across the 48-row boundary',()=>{
  const ebook={id:'long',title:'长篇'};
  const catalog=new Map([[ebook.id,ebook]]);
  assert.deepEqual(groupNotes([],catalog),[]);
  const rows=Array.from({length:105},(_,i)=>({...note,bookId:ebook.id,source:'weread-shelf',key:'line-'+i}));
  const groups=groupNotes(rows,catalog);
  assert.equal(groups.length,1);
  assert.equal(groups[0].count,rows.length);
  assert.deepEqual([...groups[0].chapters],[[note.chapter,[...rows.keys()]]]);
});

test('Markdown preserves the reading order, chapters, quotations, dates and rating-only reviews',()=>{
  const md=formatWeReadNotes([book,{title:'另一本书',bookmarkCount:1,notes:[]}],'markdown');
  assert.match(md,/## 书名[\s\S]+作者甲[\s\S]+书签 2 个（仅计数）/);
  assert.equal(md.match(/### 第一章/g).length,1);
  assert.match(md,/#### 划线 · 2026-01-02 11:04\n\n> 摘录第一行\n> 摘录第二行/);
  assert.match(md,/#### 想法\n\n> 引用\n\n我的想法[\s\S]+### 第二章[\s\S]+另一段想法[\s\S]+0 \/ 5 星[\s\S]+## 另一本书/);
  assert.match(md,/\[查看原文\]\(weread:\/\/reading\?bookId=12&chapterUid=3\)/);
  assert.doesNotMatch(md,/private-|undefined|Invalid Date/);
});

test('JSON exports only the selected notebook fields, not credentials or private source records',()=>{
  const data=JSON.parse(formatWeReadNotes([book],'json'));
  assert.equal(data.format,'weread-notes-v1');
  const [b]=data.books;
  assert.deepEqual(Object.keys(b).sort(),['author','bookmarkCount','notes','sourceUrl','title']);
  assert.equal(b.sourceUrl,'https://weread.qq.com/web/reader/abc');
  assert.deepEqual(b.notes[0],{
    kind:'highlight',chapter:'第一章',content:'',quote:note.quote,star:null,
    createdAt:note.createdAt,sourceUrl:note.sourceUrl
  });
  assert.equal(b.notes.at(-1).star,0);
  assert.doesNotMatch(JSON.stringify(data),/private-/);
});

test('untrusted HTML, Markdown images, unsafe links and credential-bearing URLs stay inert',()=>{
  const text='<img src="bad">\n![remote](https://example.org/image)\n# injected heading';
  const links=['javascript:alert(1)','data:text/html,abc','https://weread.qq.com.evil.test/abc',
    'https://example@weread.qq.com/abc','weread://unknown?b=1','https://other.test/'];
  const books=[{...book,title:text,author:text,notes:links.map(sourceUrl=>({...note,chapter:text,content:text,quote:text,sourceUrl}))}];
  const md=formatWeReadNotes(books,'markdown');
  assert.doesNotMatch(md,/<img|!\[remote\]|\n# injected|\[查看原文\]/);
  assert.match(md,/&lt;img/);
  assert.ok(JSON.parse(formatWeReadNotes(books,'json')).books[0].notes.every(n=>!n.sourceUrl&&n.content===text));
});

test('empty selections do not create a file, bookmark-only entries keep their count',()=>{
  for (const list of [[],[{title:'No notes',notes:[],bookmarkCount:0}]]) {
    assert.throws(()=>formatWeReadNotes(list,'markdown'),/没有可导出/);
  }
  const md=formatWeReadNotes([{title:'书签',notes:[],bookmarkCount:1}],'markdown');
  assert.match(md,/笔记 0 条 · 书签 1 个（仅计数）/);
  assert.throws(()=>formatWeReadNotes([{...book,notes:null}],'json'),/不完整/);
});

test('batch reads run sequentially and retry without rereading successful books',async()=>{
  const books=['a','b','c'].map(externalId=>({externalId,title:externalId}));
  const calls=[];
  const options={cache:new Map(),signal:new AbortController().signal,load:async id=>{
    calls.push(id);
    if (calls.length===2) throw Error('failed');
    return {notes:[note]};
  }};
  await assert.rejects(collectNotebooks(books,options),/《b》.*1 \/ 3.*failed.*暂未下载/);
  assert.deepEqual(calls,['a','b']);
  const result=await collectNotebooks(books,options);
  assert.deepEqual(result.map(b=>b.title),['a','b','c']);
  assert.deepEqual(calls,['a','b','b','c']);
});

test('export counts include only verified books and a partial page is never cached',async()=>{
  const cache=new Map();
  const books=[book,{externalId:'second',title:'第二册'}];
  const load=async id=>({notes:[note],hasMore:id==='second'?'1':'0'});
  await assert.rejects(collectNotebooks(books,{cache,signal:new AbortController().signal,load}),/第二册.*未取全.*暂未下载/);
  assert.equal(cache.has('second'),false);
  assert.deepEqual(exportCounts(books,cache),{pending:1,notes:1,bookmarks:2});
  assert.deepEqual(exportCounts(books.slice(1),cache),{pending:1,notes:0,bookmarks:0});
  assert.throws(()=>parseNotes(formatWeReadNotes([book],'json')),/微信笔记导出文件/);
});

test('sharing review preserves private reading and per-book opt-outs',()=>{
  const defaults={publishNew:true,publishExisting:false,shareHighlights:true,shareThoughts:true,shareStats:true};
  const old={public:false,wereadSharing:{thoughts:false,stats:false,statsDeleted:true}};
  assert.equal(sharingPreview({},null,defaults).publish,true);
  assert.equal(sharingPreview({secret:true},null,defaults).publish,false);
  assert.equal(sharingPreview({},old,defaults).publish,false);
  const optIn={...defaults,publishExisting:true,shareHighlights:false};
  assert.equal(sharingPreview({secret:true},old,optIn).publish,false);
  const result=sharingPreview({},old,optIn);
  assert.equal(result.changed,true);
  assert.deepEqual(result.closed,['划线','章节想法','单本统计']);
  assert.deepEqual(sharingPreview({medium:'audio'},old,optIn).closed,['单本统计']);
  const conflict=sharingPreview({secret:true},{public:true},defaults);
  assert.equal(conflict.publish,true);
  assert.equal(conflict.changed,false);
  assert.equal(conflict.conflict,true);
});

test('sync history distinguishes unverified, empty, failed and previously successful records',()=>{
  const item={wereadNotes:[],wereadSync:{}};
  assert.equal(readingStatus(item,'highlights'),'未同步');
  const status=item.wereadSync.highlights={status:'failed',reason:'网络异常',attemptedAt:note.createdAt};
  assert.match(readingStatus(item,'highlights'),/读取失败.*网络异常.*尚无成功记录/);
  Object.assign(status,{status:'ok',count:0,lastSuccessAt:note.createdAt});
  assert.match(readingStatus(item,'highlights'),/已同步.*0 条.*2026-01-02 11:04/);
  Object.assign(status,{status:'failed',count:2});
  assert.match(readingStatus(item,'highlights'),/读取失败.*沿用上次结果.*2 条/);
  assert.match(readingStatus({wereadNotes:[note]},'highlights'),/已有 1 条.*尚未核对/);
  assert.doesNotMatch(readingInfo({readingStats:{progress:22,readTime:0}}),/0 秒/);
  assert.match(readingInfo({readingStats:{progress:22,readTime:null}}),/进度 22%.*时长未获取/);
  assert.equal(ratingResult('timeout'),'查询超时');
  assert.equal(ratingResult('toString'),'未核实评分');
});

test('closing during a request discards late results and stops further reads',async()=>{
  const controller=new AbortController(), cache=new Map(), calls=[];
  await assert.rejects(collectNotebooks([book,{externalId:'next'}],{
    signal:controller.signal,cache,
    load:async(id,signal)=>{
      assert.equal(signal,controller.signal);
      calls.push(id);
      controller.abort();
      return {notes:[note]};
    }
  }),{name:'AbortError'});
  assert.deepEqual(calls,[book.externalId]);
  assert.equal(cache.size,0);
});
