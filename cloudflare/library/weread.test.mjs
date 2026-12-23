import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

const isbn='9780306406157', otherIsbn='9787121347962';
const title='书架整理手册', author='陈小雨', publisher='测试出版社';
const cover='https://img1.doubanio.com/view/subject/l/public/s123.jpg';
const entry={id:'123',title,author,publisher,isbn,date:'2020-5',score:'8.6'};
const subject=id=>'https://book.douban.com/subject/'+id+'/';
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);

function doubanResponse(req, catalog) {
  const url=new URL(req.url);
  catalog.requests.push(url.pathname+url.search);
  if (catalog.intercept) {
    const response=catalog.intercept(url);
    if (response) return response;
  }
  if (catalog.status!==200) return new Response(null,{status:catalog.status});
  if (url.pathname==='/j/subject_suggest') {
    const choices=catalog.entries.map(({id,title})=>({id,title,pic:cover}));
    return Response.json(choices);
  }
  const number=url.pathname.match(/^\/isbn\/(\d{13})\/$/)?.[1];
  if (number) {
    const hit=catalog.redirect&&catalog.entries.find(v=>v.isbn===number);
    return hit ? new Response(null,{status:302,headers:{Location:subject(hit.id)}}) : new Response(null,{status:404});
  }
  const hit=catalog.entries.find(v=>req.url===subject(v.id));
  if (!hit) return new Response(null,{status:404});
  const rating=hit.structured
    ? '<script type="application/ld+json">'+JSON.stringify(hit.structured)+'</script>'
    : '<strong property="v:average">'+hit.score+'</strong>';
  return new Response(
    '<meta property="og:url" content="'+req.url+'"><meta property="og:title" content="'+hit.title+'">'+
    '<meta property="og:image" content="'+cover+'"><div id="info">作者: '+hit.author+
    '<br>出版社: '+hit.publisher+'<br>出版年: '+hit.date+'<br>ISBN: '+hit.isbn+'</div>'+
    rating+
    '<h2>内容简介</h2><div class="intro"><p>来自豆瓣的简介。</p></div>',
    {headers:{'Content-Type':'text/html'}});
}

function setup(t) {
  const DB = database('private'), PUBLIC_DB = database('public');
  const env = {DB, PUBLIC_DB, ORIGIN:site, WEREAD_ENABLED:'true', WEREAD_API_KEY:crypto.randomUUID()};
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const calls = [], unexpected = [];
  const catalog={entries:[],requests:[],status:200,redirect:true};
  const replies = {
    '/shelf/sync': {
      books:[{bookId:'a',title:'Book A',author:'Author',secret:1},{bookId:'b',title:'Other'}],
      albums:[{albumInfo:{albumId:'a',name:'Audio A',finish:1},albumInfoExtra:{lectureReadUpdateTime:1700000000}}],
      mp:{name:'Articles'}
    },
    '/book/info': {bookId:'a',publisher:'Press',intro:'Intro',isbn:'9780306406157'},
    '/book/getprogress': {bookId:'a',book:{progress:1,recordReadingTime:68,updateTime:1700000001}},
    '/book/bookmarklist': {updated:[]},
    '/review/list/mine': {reviews:[]},
    '/review/list': {},
    '/album/info': {albumInfo:{albumId:'a',finish:1},albumInfoExtra:{trackProgress:100,listenTime:803}},
    '/readdata/detail': {baseTime:1700000000,totalReadTime:3625,dayAverageReadTime:67,readDays:3,
      shareInfo:{hadReadingCount:9,finishReadingCount:2,hadReadingBookIds:['not-for-export']},readTimes:{1:123}}
  };
  t.mock.method(globalThis,'fetch',async (url, init) => {
    const req = new Request(url, init);
    const target=new URL(req.url);
    if (target.origin==='https://book.douban.com') {
      // Assert outside the worker too. Import is allowed to recover from a failed fetch.
      const headers=[...req.headers];
      const query=[...target.searchParams.keys()];
      const route=target.pathname==='/j/subject_suggest' ? query.length===1&&query[0]==='q' :
        /^\/(?:isbn\/\d{13}|subject\/\d+)\/$/.test(target.pathname)&&!target.search;
      if (!route || req.method!=='GET' || req.body || req.redirect!=='manual' || target.hash ||
          headers.some(([key])=>!['accept','user-agent'].includes(key)) ||
          [env.WEREAD_API_KEY,actor,hash('csrf:'+actor),'UNSELECTED','PRIVATE'].filter(Boolean)
            .some(value=>(decodeURIComponent(req.url)+JSON.stringify(headers)).includes(value))) {
        unexpected.push('unsafe catalog request');
        throw Error('Unsafe request');
      }
      return doubanResponse(req,catalog);
    }
    if(req.url.startsWith('https://fxleyu.github.io/library/version.json') && !req.headers.has('Authorization')) {
      return Response.json({version:''});
    }
    if(req.url==='https://i.weread.qq.com/api/agent/gateway' && req.method==='POST' &&
       req.headers.get('Authorization')==='Bearer '+env.WEREAD_API_KEY && req.redirect==='manual') {
      const body=await req.json();
      if(body.skill_version==='1.0.7' && !body.params && Object.hasOwn(replies,body.api_name)) {
        calls.push(body);
        const reply=replies[body.api_name];
        return Response.json({data:typeof reply==='function'?reply(body):reply});
      }
    }
    unexpected.push(new URL(req.url).pathname);
    throw Error('Offline test');
  });
  t.after(()=>{DB.raw.close();PUBLIC_DB.raw.close();assert.deepEqual(unexpected,[])});
  async function api(path, body, status=200, method=body?'POST':'GET', auth=true) {
    const headers=auth?{Cookie:'__Host-library-session='+actor,Origin:site,'X-Library':'1',
      'Content-Type':'application/json','X-CSRF-Token':hash('csrf:'+actor)}:{};
    const res=await admin.fetch(new Request(site+'/api/'+path,{method,headers,body:JSON.stringify(body)}),env);
    assert.equal(res.status,status,path);
    const data=await res.json();
    assert.ok(!JSON.stringify(data).includes(env.WEREAD_API_KEY));
    return data;
  }
  return {DB,env,calls,replies,api,catalog};
}

function selected(t,info={isbn}) {
  const fixture=setup(t);
  fixture.catalog.entries=[{...entry}];
  const {replies}=fixture;
  replies['/shelf/sync'].books=[
    {bookId:'a',title,author,readerLink:'https://weread.qq.com/web/reader/PRIVATE'},
    {bookId:'b',title:'UNSELECTED',author:'UNSELECTED',isbn:otherIsbn}
  ];
  replies['/book/info']={bookId:'a',title,author,...info};
  return fixture;
}

function checkLog(log,bookId,code) {
  assert.deepEqual(Object.keys(log).sort(),['attempts','bookId','checkedAt','code','elapsedMs','stage','status']);
  assert.equal(log.bookId,bookId);
  assert.equal(log.code,code);
  assert.match(log.stage,/^(isbn|detail|suggest|match|library)$/);
  assert.ok(log.status===null || Number.isInteger(log.status));
  assert.equal(new Date(log.checkedAt).toISOString(),log.checkedAt);
  assert.ok(Number.isFinite(log.elapsedMs) && log.elapsedMs>=0);
  assert.ok(Number.isInteger(log.attempts) && log.attempts>=0);
}

const reviewCalls=calls=>calls.filter(c=>c.api_name.startsWith('/review/'));
function checkReviewCalls(calls,bookId) {
  assert.deepEqual(reviewCalls(calls).sort((a,b)=>a.api_name.localeCompare(b.api_name)),[
    {api_name:'/review/list',skill_version:'1.0.7',bookId,count:1},
    {api_name:'/review/list/mine',skill_version:'1.0.7',bookid:bookId,count:100}
  ]);
  assert.deepEqual(calls.filter(c=>c.api_name==='/book/info').map(c=>c.bookId),[bookId]);
}

test('only selected items from the live shelf are imported, including separate audio editions',async t=>{
  const {api,calls}=setup(t);
  const list=await api('weread/shelf',{});
  assert.equal(list.total,4);
  assert.equal(list.books[0].secret,true);
  assert.deepEqual(list.books.map(b=>b.externalId),['a','b','album:a']);
  const result=await api('weread/import',{ids:['a','a','album:a','removed'],public:true,books:[{title:'ignored'}]});
  assert.equal(result.added,2);
  assert.equal(result.skipped,2);
  checkReviewCalls(calls,'a');
  assert.deepEqual(calls.filter(c=>c.api_name==='/book/bookmarklist').map(c=>c.bookId),['a']);
  assert.deepEqual(calls.filter(c=>c.api_name==='/book/getprogress').map(c=>c.bookId),['a']);
  assert.equal(calls.find(c=>c.albumId).albumId,'a');
  const {books}=await api('state');
  assert.equal(books.length,2);
  const [book,audio]=books;
  assert.equal(book.publisher,'Press');
  assert.equal(book.descriptionSource,'weread');
  assert.equal(book.readingStats.progress,1);
  assert.equal(book.status,'reading');
  assert.equal(audio.status,'reading');
  assert.equal(audio.readingStats.progress,null);
  assert.equal(audio.readingStats.readTime,803);
  assert.ok(books.every(b=>b.source==='weread-shelf'));
  assert.equal(book.public,false);
  assert.equal(audio.public,true);
  const preview=await api('preview');
  assert.deepEqual(preview.books.map(b=>b.slug),[audio.slug]);
  assert.deepEqual(preview.books[0].notes.map(n=>n.title),['微信读书阅读统计']);
  assert.doesNotMatch(preview.books[0].notes[0].content,/%|null/);
});

test('ordinary ebooks enter the next preview while private audio stays out of the confirmed release',async t=>{
  const {api,env,replies}=setup(t);
  const shelf=replies['/shelf/sync'];
  shelf.books[0].secret=0;
  shelf.albums[0].albumInfoExtra.secret=1;
  const result=await api('weread/import',{ids:['a','album:a'],publishNew:true});
  assert.equal(result.added,2);
  const {books:[ebook,audio]}=await api('state');
  assert.equal(ebook.public,true);
  assert.equal(audio.public,false);
  const preview=await api('preview');
  assert.deepEqual(preview.books.map(b=>b.slug),[ebook.slug]);
  assert.equal(preview.diff.added,1);
  const publication=()=>env.PUBLIC_DB.raw.prepare('SELECT json FROM publication WHERE id=1').get();
  assert.equal(publication(),undefined);
  const {version,baseVersion}=preview;
  assert.deepEqual(await api('releases',{version,baseVersion}),{version,count:1});
  assert.deepEqual(JSON.parse(publication().json),{version,books:preview.books});
  assert.doesNotMatch(publication().json,/Audio A|externalId|readingStats|ratingChecks/);
});

test('publishNew only sets the initial visibility and review requests can be controlled separately',async t=>{
  const {api,calls,replies}=setup(t);
  replies['/shelf/sync'].books[0].secret=0;
  const ids=['a','album:a'];
  const imported=await api('weread/import',{ids,publishNew:false,includeReviews:false});
  assert.equal(imported.reviewed,0);
  assert.deepEqual(reviewCalls(calls).map(c=>c.api_name),['/review/list/mine']);
  const {books:[ebook,audio]}=await api('state');
  assert.equal(ebook.public,false);
  assert.equal(audio.public,false);
  assert.deepEqual((await api('preview')).books,[]);
  await api('books/'+audio.id,{...audio,public:true},200,'PUT');
  calls.length=0;
  replies['/book/info'].newRating=85;
  replies['/book/info'].newRatingCount=123;
  replies['/review/list/mine'].reviews=[{review:{bookId:'a',reviewId:'mine',star:4,isFinish:1,content:'读后评价'}}];
  const updated=await api('weread/import',{ids,updateOnly:true,includeReviews:true,publishNew:false});
  assert.equal(updated.reviewed,1);
  checkReviewCalls(calls,'a');
  const current=(await api('state')).books;
  assert.deepEqual(current.map(b=>b.public),[false,true]);
  await api('books/'+audio.id,{...current[1],public:false},200,'PUT');
  await api('weread/import',{ids,publishNew:true});
  assert.deepEqual((await api('state')).books.map(b=>b.public),[false,false]);
});

test('including older imports is explicit, limited to selected non-secret books and still needs confirmation',async t=>{
  const {api,replies}=setup(t);
  const ids=['a','b','album:a'];
  const first=await api('weread/import',{ids,publishNew:false,enrich:false});
  assert.equal(first.publishCount,0);
  replies['/book/getprogress']={errcode:4};
  const ordinary=await api('weread/import',{ids,updateOnly:true,enrich:true});
  assert.equal(ordinary.publishCount,0);
  const selected=await api('weread/import',{ids:['a','b'],updateOnly:true,enrich:true,publishExisting:true});
  assert.equal(selected.publishCount,1);
  assert.deepEqual((await api('preview')).books.map(b=>b.title),['Other']);
  assert.equal((await api('weread/import',{ids:['b'],publishExisting:true})).publishCount,0);
});

test('publish only verified whole-book opinions and numeric community aggregates for a selected ebook',async t=>{
  const {api,replies,env,calls}=selected(t);
  Object.assign(replies['/book/info'],{newRating:91,newRatingCount:112,
    newRatingDetail:{good:101,fair:8,poor:3,extra:'EXCLUDED'}});
  const one={reviewId:'one',bookId:'a',isFinish:0,star:4,content:'读到一半，节奏很好。',
    createTime:1700000000,author:{name:'EXCLUDED'},readerLink:'https://example.com/EXCLUDED'};
  replies['/review/list/mine']=body=>body.synckey===37 ? {reviews:[
    {review:one},{review:{reviewId:'two',star:-1,isFinish:true,content:'结尾很精彩。',createTime:1700100000}},
    {review:{reviewId:'zero',star:0}},{review:{reviewId:'stars-only',star:5}},
    {review:{reviewId:'unknown',star:-1,content:'EXCLUDED'}},
    {bookId:'other',review:{isFinish:1,content:'EXCLUDED'}}
  ]} : {hasMore:1,synckey:37,reviews:[
    {review:one,comments:[{content:'EXCLUDED'}]},
    ...[{chapterName:'chapter'},{chapterUid:3},{chapterIdx:1},{range:'2-7'},{abstract:'quote'},
      {secret:1},{isPrivate:1},{deleted:true},{bookId:'b'},{parentReviewId:'parent'}]
      .map((extra,i)=>({review:{...one,reviewId:'skip'+i,content:'EXCLUDED',...extra}}))
  ]};
  replies['/review/list']={reviewsCnt:90,recentTotalCnt:10,deepVUniqueCount:20,deepVRecommendValue:850,
    friendCommentUsers:[{name:'EXCLUDED'}],reviews:[{review:{review:{content:'EXCLUDED'}}}]};
  const result=await api('weread/import',{ids:['a'],enrich:false,shareThoughts:false});
  assert.equal(result.publishCount,1);
  assert.equal(result.reviewed,1);
  assert.deepEqual(calls.filter(c=>c.api_name==='/review/list/mine').map(c=>c.synckey),[undefined,37]);
  const {books:[book]}=await api('state');
  assert.match(book.wereadRatingInfo,/91 \/ 100 · 112 人评分 · 90 条点评 · 近期 10 条点评/);
  assert.match(book.wereadRatingInfo,/推荐 101 人 · 一般 8 人 · 不行 3 人/);
  assert.match(book.wereadRatingInfo,/20 位资深会员点评 · 推荐率 85%/);
  assert.equal(book.wereadReview.match(/读到一半/g).length,1);
  assert.match(book.wereadReview,/已读完 · 2023-11-16\n结尾很精彩。/);
  assert.match(book.wereadReview,/4 \/ 5 星 · 未读完 · 2023-11-15/);
  assert.match(book.wereadReview,/0 \/ 5 星/);
  assert.match(book.wereadReview,/5 \/ 5 星/);
  const preview=await api('preview');
  assert.equal(preview.books[0].review,'微信读书评分\n'+book.wereadRatingInfo+'\n\n我的微信读书评价\n'+book.wereadReview);
  await api('releases',{version:preview.version,baseVersion:preview.baseVersion});
  const published=env.PUBLIC_DB.raw.prepare('SELECT json FROM publication').get().json;
  assert.match(published,/结尾很精彩/);
  assert.doesNotMatch(published,/EXCLUDED|externalId|wereadReview|readingStats|reviewId|readerLink/);
  assert.doesNotMatch(JSON.stringify(await api('export')),/EXCLUDED/);
});

function annotated(t) {
  const fixture=selected(t);
  const {api,replies}=fixture;
  const line={bookId:'a',type:1,bookmarkId:'mark-1',chapterUid:5,markText:'喜欢的句子',createTime:1700000001};
  const thought={bookId:'a',reviewId:'idea-1',chapterUid:5,content:'读到这里有感',abstract:'EXCLUDED 摘录',
    createTime:1700000002,readerLink:'https://weread.qq.com/web/reader/EXCLUDED'};
  replies['/book/bookmarklist']={chapters:[{chapterUid:5,title:'第五章'}],updated:[line]};
  replies['/review/list/mine']={reviews:[{review:thought}]};
  const sync=(options={})=>api('weread/import',{ids:['a'],enrich:false,...options});
  const current=async()=> (await api('state')).books[0];
  const edit=async(fields,status=200)=>{
    const {wereadNotes,wereadRemoved,readingStats,...book}=await current();
    await api('books/'+book.id,{...book,...fields},status,'PUT');
  };
  const visible=async()=> (await api('preview')).books[0].notes;
  return {...fixture,sync,current,edit,visible,line,thought};
}

test('selected ebooks default to sharing owner annotations and per-book statistics after confirmation',async t=>{
  const {api,calls,replies,env,sync,current,line,thought}=annotated(t);
  const marks=replies['/book/bookmarklist'];
  marks.popular=[{markText:'EXCLUDED popular'}];
  marks.updated.push(line,...[{type:0},{secret:1},{deleted:1},{bookId:'b'}].map((extra,i)=>
    ({...line,markText:'EXCLUDED',bookmarkId:'x'+i,...extra})));
  replies['/review/list/mine'].reviews.push({review:thought,comments:[{content:'EXCLUDED'}]},
    {review:{bookId:'a',reviewId:'overall',star:5,content:'很喜欢这本书'}},
    {isPrivate:1,review:{...thought,reviewId:'hidden',content:'EXCLUDED'}},
    ...[{secret:1},{deleted:true},{parentReviewId:'reply'},{bookId:'b'}].map((extra,i)=>
      ({review:{...thought,reviewId:'y'+i,content:'EXCLUDED',...extra}})));
  replies['/book/getprogress'].book={progress:0,recordReadingTime:0,updateTime:1700000001};
  await api('weread/stats',{mode:'overall'});
  await sync();
  checkReviewCalls(calls,'a');
  const book=await current();
  assert.equal(book.wereadNotes.length,2);
  assert.equal(new Set(book.wereadNotes.map(n=>n.key)).size,2);
  assert.ok(book.wereadSharing.highlights && book.wereadSharing.thoughts && book.wereadSharing.stats);
  const {books:[preview],version,baseVersion}=await api('preview');
  assert.equal(preview.notes.length,3);
  const highlight=preview.notes.find(n=>n.kind==='highlight');
  assert.equal(highlight.title,'微信读书划线');
  assert.equal(highlight.chapter,'第五章');
  assert.equal(highlight.quote,line.markText);
  const idea=preview.notes.find(n=>n.kind==='thought');
  assert.equal(idea.title,'微信读书想法');
  assert.equal(idea.content,thought.content);
  assert.equal(idea.quote,'');
  assert.match(preview.notes.find(n=>n.kind==='note').content,/0%.*0\s*秒.*2023-11-15/);
  assert.match(preview.review,/很喜欢这本书/);
  assert.doesNotMatch(preview.review,/读到这里有感/);
  for (const note of preview.notes)
    assert.deepEqual(Object.keys(note).sort(),['chapter','content','kind','quote','tags','title']);
  const publication=()=>env.PUBLIC_DB.raw.prepare('SELECT json FROM publication WHERE id=1').get();
  assert.equal(publication(),undefined);
  await api('releases',{version,baseVersion});
  assert.deepEqual(JSON.parse(publication().json).books,[preview]);
  assert.doesNotMatch(publication().json,/EXCLUDED|mark-1|idea-1|readerLink|weread|readingStats|syncedAt|totalReadTime|overall/i);
  assert.doesNotMatch(JSON.stringify(await api('export')),/喜欢的句子|读到这里有感|wereadNotes|readingStats|EXCLUDED/);
});

test('sharing choices are independent, keep local data and survive both reimport and progress-only refresh',async t=>{
  const {api,sync,current,visible,edit,calls}=annotated(t);
  await sync({shareHighlights:false,shareStats:false,includeReviews:false});
  assert.deepEqual((await visible()).map(n=>n.kind),['thought']);
  const first=await current();
  assert.equal(first.wereadNotes.length,2);
  assert.equal(first.readingStats.progress,1);
  const stale=await api('preview');
  await edit({wereadSharing:{highlights:true,thoughts:false,stats:false}});
  await api('releases',{version:stale.version,baseVersion:stale.baseVersion},409);
  await sync({shareHighlights:true,shareThoughts:true,shareStats:true});
  assert.deepEqual((await visible()).map(n=>n.kind),['highlight']);
  calls.length=0;
  await sync({updateOnly:true});
  assert.deepEqual(calls.map(c=>c.api_name),['/shelf/sync','/book/getprogress']);
  assert.deepEqual((await current()).wereadNotes,first.wereadNotes);
  assert.deepEqual((await visible()).map(n=>n.kind),['highlight']);
  await sync({shareHighlights:false});
  assert.deepEqual(await visible(),[]);
  await edit({wereadSharing:{highlights:true,thoughts:true,stats:true}});
  assert.equal((await visible()).length,3);
  await edit({public:false});
  assert.deepEqual((await api('preview')).books,[]);
});

test('deleting a local copy survives reimport and restore, and statistics resume only after explicit opt-in',async t=>{
  const {api,DB,sync,current,visible,edit,line}=annotated(t);
  await sync();
  const first=await current();
  const mark=first.wereadNotes.find(n=>n.kind==='highlight');
  const idea=first.wereadNotes.find(n=>n.kind==='thought');
  await edit({removeWereadNotes:[mark.key],deleteReadingStats:true});
  const deleted=await current();
  assert.equal(deleted.readingStats,undefined);
  assert.equal(deleted.wereadSharing.statsDeleted,true);
  assert.deepEqual(deleted.wereadNotes,[idea]);
  assert.doesNotMatch(JSON.stringify(deleted),/喜欢的句子/);
  assert.deepEqual((await visible()).map(n=>n.kind),['thought']);
  line.markText='同一条划线修改后';
  await sync({shareHighlights:true,shareStats:true});
  assert.deepEqual((await current()).wereadNotes,[idea]);
  assert.equal((await current()).readingStats,undefined);
  await edit({removeWereadNotes:[idea.key]});
  const backup=await api('export');
  DB.raw.exec('DELETE FROM books');
  await api('restore',backup);
  await sync();
  assert.deepEqual(await visible(),[]);
  assert.equal((await current()).readingStats,undefined);
  assert.doesNotMatch(JSON.stringify(await current()),/同一条划线修改后|读到这里有感/);
  await edit({wereadSharing:{highlights:true,thoughts:true,stats:true}});
  await sync({updateOnly:true});
  assert.deepEqual((await visible()).map(n=>n.title),['微信读书阅读统计']);
});

test('annotations without remote IDs stay deleted across chapter lookups but do not block new entries',async t=>{
  const {sync,current,edit,visible,line,thought,replies}=annotated(t);
  delete line.bookmarkId;
  delete thought.reviewId;
  await sync();
  const removeWereadNotes=(await current()).wereadNotes.map(n=>n.key);
  assert.equal(removeWereadNotes.length,2);
  assert.ok(removeWereadNotes.every(k=>/^[a-f0-9]{64}$/.test(k)));
  await edit({removeWereadNotes});
  const marks=replies['/book/bookmarklist'];
  marks.chapters=[];
  marks.updated.push({...line,markText:'新的划线',createTime:1700000300});
  await sync();
  assert.deepEqual((await current()).wereadNotes.map(n=>n.quote),['新的划线']);
  assert.doesNotMatch(JSON.stringify(await visible()),/喜欢的句子|读到这里有感/);
});

test('bad edits cannot delete unknown items, forge local copies or change sharing with non-booleans',async t=>{
  const {sync,current,edit,visible}=annotated(t);
  await sync();
  const first=await current();
  await edit({removeWereadNotes:['d'.repeat(64)]},400);
  await edit({deleteReadingStats:'false'},400);
  await edit({wereadSharing:{highlights:'true',thoughts:false,stats:false}},400);
  assert.deepEqual(await current(),first);
  await edit({wereadNotes:[{...first.wereadNotes[0],quote:'FORGED'}],readingStats:{progress:80}});
  assert.deepEqual((await current()).wereadNotes,first.wereadNotes);
  assert.doesNotMatch(JSON.stringify(await visible()),/FORGED|80%/);
});

test('failed imports and broken review pagination do not replace complete local annotations',async t=>{
  const {sync,current,visible,replies}=annotated(t);
  await sync();
  const original=await current();
  replies['/book/bookmarklist']={errcode:4};
  replies['/review/list/mine']={reviews:[{review:{chapterUid:5,content:'partial'}}],hasMore:1};
  const result=await sync();
  assert.ok(result.notice);
  assert.deepEqual((await current()).wereadNotes,original.wereadNotes);
  assert.doesNotMatch(JSON.stringify(await visible()),/partial/);
  replies['/book/bookmarklist']={updated:[]};
  replies['/review/list/mine']={reviews:[]};
  await sync();
  assert.deepEqual((await visible()).map(n=>n.kind),['note']);
});

test('a mismatched review page or an unavailable bookmark feed preserves only the affected local content',async t=>{
  const {sync,current,visible,replies,line,thought}=annotated(t);
  await sync();
  replies['/review/list/mine']={bookId:'b',reviews:[{review:{chapterUid:1,content:'EXCLUDED'}}]};
  line.markText='更新后的划线';
  await sync();
  assert.deepEqual((await current()).wereadNotes.map(n=>n.quote||n.content),[line.markText,thought.content]);
  replies['/book/bookmarklist']={bookId:'b',updated:[{type:1,markText:'EXCLUDED'}]};
  replies['/review/list/mine']={reviews:[{review:{...thought,content:'更新的想法'}}]};
  await sync();
  const annotations=(await visible()).filter(n=>n.kind!=='note');
  assert.deepEqual(annotations.map(n=>n.quote||n.content).sort(),['更新的想法',line.markText].sort());
  assert.ok(annotations.every(n=>n.chapter==='第五章'));
});

test('partial bookmarks preserve successful copies and retry just the failed kind',async t=>{
  const {sync,current,replies,calls,line,api,catalog}=annotated(t);
  await sync({shareHighlights:false,shareStats:false});
  const first=await current();
  assert.equal(first.wereadSync.sourcePrivate,false);
  for (const [key,n] of Object.entries({highlights:1,thoughts:1,reviews:0,progress:1})) {
    const item=first.wereadSync[key];
    assert.equal(item.status,'ok');
    assert.equal(item.count,n);
    assert.equal(item.lastSuccessAt,item.attemptedAt);
    assert.ok(Number.isFinite(Date.parse(item.lastSuccessAt)));
    assert.equal(item.reason,'');
  }
  replies['/shelf/sync'].books[0].secret=1;
  replies['/book/bookmarklist']={updated:[{...line,markText:'EXCLUDED'}],hasMore:'1'};
  await sync({updateOnly:true,syncReading:true});
  const partial=await current();
  assert.equal(partial.public,true);
  assert.equal(partial.wereadSync.sourcePrivate,true);
  assert.equal(partial.wereadSync.highlights.status,'failed');
  assert.equal(partial.wereadSync.highlights.count,1);
  assert.equal(partial.wereadSync.highlights.lastSuccessAt,first.wereadSync.highlights.lastSuccessAt);
  assert.match(partial.wereadSync.highlights.reason,/划线/);
  assert.doesNotMatch(JSON.stringify(partial),/EXCLUDED/);
  assert.doesNotMatch(JSON.stringify(await api('preview')),/wereadSync|sourcePrivate|lastSuccessAt|划线未取全|mark-1/);
  assert.deepEqual(partial.wereadSharing,first.wereadSharing);
  await sync({updateOnly:true});
  const before=await current();
  assert.deepEqual(before.wereadSync.highlights,partial.wereadSync.highlights);
  replies['/book/bookmarklist']={updated:[]};
  calls.length=0;
  await sync({updateOnly:true,retryFailed:true});
  assert.deepEqual(calls.map(c=>c.api_name),['/shelf/sync','/book/bookmarklist']);
  assert.deepEqual(catalog.requests,[]);
  const after=await current();
  assert.deepEqual(after.wereadNotes,before.wereadNotes.filter(n=>n.kind==='thought'));
  assert.deepEqual(after.readingStats,before.readingStats);
  assert.deepEqual(after.wereadSharing,before.wereadSharing);
  for (const key of ['thoughts','progress','reviews']) assert.deepEqual(after.wereadSync[key],before.wereadSync[key]);
  assert.equal(after.wereadSync.highlights.status,'ok');
  assert.equal(after.wereadSync.highlights.count,0);
  calls.length=0;
  assert.equal((await sync({updateOnly:true,retryFailed:true})).skipped,1);
  assert.deepEqual(calls.map(c=>c.api_name),['/shelf/sync']);
  assert.deepEqual(await current(),after);
});

test('failed owner feed does not turn missing notes into zero successful notes, or refresh disabled reviews',async t=>{
  const {sync,current,replies,calls,thought}=annotated(t);
  replies['/review/list/mine']={errcode:4,errmsg:'EXCLUDED'};
  replies['/book/bookmarklist']={errcode:4};
  await sync({includeReviews:false,publishNew:false});
  const first=await current();
  assert.equal(first.wereadSync.reviews,undefined);
  assert.equal(first.wereadNotes,undefined);
  assert.equal(first.wereadSync.thoughts.status,'failed');
  assert.equal(first.wereadSync.thoughts.lastSuccessAt,'');
  assert.equal(first.wereadSync.thoughts.count,null);
  assert.doesNotMatch(JSON.stringify(first),/EXCLUDED/);
  replies['/review/list/mine']={reviews:[{review:thought},{review:{star:4,content:'EXCLUDED'}}]};
  replies['/book/bookmarklist']={updated:[]};
  calls.length=0;
  await sync({updateOnly:true,retryFailed:true});
  assert.deepEqual(calls.map(c=>c.api_name).sort(),['/book/bookmarklist','/review/list/mine','/shelf/sync']);
  const recovered=await current();
  assert.equal(recovered.wereadSync.thoughts.count,1);
  assert.equal(recovered.wereadSync.thoughts.status,'ok');
  assert.equal(recovered.wereadSync.reviews,undefined);
  assert.equal(recovered.public,false);
  assert.doesNotMatch(JSON.stringify(recovered),/EXCLUDED/);
});

test('a malformed thought does not roll back a valid highlight and can be retried in isolation',async t=>{
  const {sync,current,replies,calls,thought,line}=annotated(t);
  await sync({includeReviews:false});
  replies['/review/list/mine']={reviews:[{review:{...thought,content:'a'.repeat(60001)}}]};
  line.markText='新的划线';
  await sync({includeReviews:false});
  const partial=await current();
  assert.equal(partial.wereadSync.thoughts.status,'failed');
  assert.equal(partial.wereadSync.highlights.status,'ok');
  assert.deepEqual(partial.wereadNotes.map(n=>n.quote||n.content),[line.markText,thought.content]);
  replies['/review/list/mine']={reviews:[]};
  calls.length=0;
  await sync({updateOnly:true,retryFailed:true});
  assert.deepEqual(calls.map(c=>c.api_name),['/shelf/sync','/review/list/mine']);
  const after=await current();
  assert.equal(after.wereadSync.thoughts.status,'ok');
  assert.deepEqual(after.wereadNotes.map(n=>n.quote),[line.markText]);
});

test('retrying only reviews does not reuse the shared feed to replace successful thoughts',async t=>{
  const {sync,current,replies,calls}=annotated(t);
  replies['/review/list']={errcode:4};
  await sync();
  const before=await current();
  assert.equal(before.wereadSync.reviews.status,'failed');
  assert.equal(before.wereadSync.thoughts.status,'ok');
  replies['/review/list']={reviewsCnt:12};
  replies['/review/list/mine']={reviews:[{review:{star:4,content:'评价'}}]};
  calls.length=0;
  await sync({updateOnly:true,retryFailed:true});
  assert.deepEqual(calls.map(c=>c.api_name).sort(),['/book/info','/review/list','/review/list/mine','/shelf/sync']);
  const after=await current();
  assert.deepEqual(after.wereadNotes,before.wereadNotes);
  assert.deepEqual(after.wereadSync.thoughts,before.wereadSync.thoughts);
  assert.equal(after.wereadSync.reviews.status,'ok');
  assert.equal(after.wereadSync.reviews.count,1);
  assert.match(after.wereadRatingInfo,/12 条点评/);
  assert.match(after.wereadReview,/评价/);
});

test('book and audio opening timestamps alone do not count as reading, and manual status wins over progress',async t=>{
  const {api,replies,current,sync,edit}=annotated(t);
  replies['/shelf/sync'].books[0].readUpdateTime=1700000001;
  replies['/book/getprogress'].book={progress:0,recordReadingTime:0,updateTime:1700000001};
  replies['/album/info'].albumInfoExtra.listenTime=0;
  await sync({ids:['a','album:a']});
  const {books}=await api('state');
  assert.deepEqual(books.map(b=>b.status),['unread','unread']);
  assert.deepEqual(Object.keys(books[1].wereadSync).sort(),['progress','sourcePrivate']);
  await edit({status:'finished'});
  replies['/book/getprogress'].book.progress=18;
  await sync({updateOnly:true});
  assert.equal((await current()).status,'finished');
  assert.equal((await current()).readingStats.progress,18);
  await edit({status:'paused'});
  replies['/book/getprogress'].book.progress=100;
  await sync({updateOnly:true,syncReading:true});
  assert.equal((await current()).status,'paused');
  assert.equal((await current()).readingStats.progress,100);
  await edit({statusManual:false});
  await sync({updateOnly:true});
  assert.equal((await current()).status,'finished');
  const preview=(await api('preview')).books.find(b=>b.slug===books[0].slug);
  assert.match(preview.notes.find(n=>n.kind==='note').content,/100%/);
  assert.doesNotMatch(JSON.stringify(preview),/0 秒/);
});

test('reading refresh respects deleted copies, edited reviews and hidden sharing, and does not enrich or add books',async t=>{
  const {api,sync,current,replies,edit,catalog,calls}=annotated(t);
  await sync({publishNew:false,shareThoughts:false});
  const before=await current();
  const mark=before.wereadNotes.find(n=>n.kind==='highlight');
  await edit({removeWereadNotes:[mark.key],deleteReadingStats:true,wereadReview:'我写的评价',wereadRatingInfo:'已核对'});
  const edited=await current();
  replies['/review/list/mine'].reviews.push({review:{star:4,content:'EXCLUDED'}});
  calls.length=0;
  const result=await sync({ids:['a','b'],updateOnly:true,syncReading:true});
  assert.equal(result.added,0);
  assert.equal(result.skipped,1);
  assert.equal((await api('state')).books.length,1);
  assert.deepEqual(catalog.requests,[]);
  const after=await current();
  for (const key of ['public','wereadNotes','wereadSharing','wereadRemoved','wereadReview','wereadRatingInfo'])
    assert.deepEqual(after[key],edited[key]);
  assert.equal(after.readingStats,undefined);
  assert.doesNotMatch(JSON.stringify(after),/EXCLUDED/);
  assert.equal(calls.some(c=>c.api_name==='/book/info'||c.api_name==='/review/list'),false);
});

test('progress returned for another book cannot replace or publish this book’s statistics',async t=>{
  const {sync,current,visible,replies}=annotated(t);
  await sync();
  const {readingStats}=await current();
  replies['/book/getprogress']={book:{bookId:'b',progress:94,recordReadingTime:7801}};
  await sync({updateOnly:true});
  assert.deepEqual((await current()).readingStats,readingStats);
  assert.doesNotMatch(JSON.stringify(await visible()),/94%/);
});

test('progress-only refresh of an older import does not make its private data public',async t=>{
  const {api,visible,sync,catalog}=annotated(t);
  catalog.entries=[];
  await api('restore',{books:[{title,source:'weread-shelf',externalId:'a',public:true,medium:'ebook'}],notes:[]});
  await sync({updateOnly:true});
  assert.deepEqual(await visible(),[]);
  await sync({updateOnly:true,enrich:true});
  assert.equal((await visible()).length,3);
});

test('reimport refreshes untouched reviews and respects edited or cleared fields even after a restore',async t=>{
  const {api,replies,calls,DB}=selected(t);
  const sync=()=>api('weread/import',{ids:['a'],enrich:false});
  const entry={star:3,content:'初读'};
  replies['/review/list/mine']={reviews:[{review:entry}]};
  replies['/book/info'].newRating=70;
  await sync();
  assert.equal((await sync()).reviewed,0);
  const [first]=(await api('state')).books;
  await api('books/'+first.id,{...first,review:'原创短评',wereadRatingInfo:'手动核对',public:false},200,'PUT');
  entry.content='重读';
  replies['/book/info'].newRating=80;
  const next=await sync();
  assert.equal(next.publishCount,0);
  assert.equal(next.reviewed,1);
  const [updated]=(await api('state')).books;
  assert.match(updated.wereadReview,/重读/);
  assert.equal(updated.wereadRatingInfo,'手动核对');
  assert.deepEqual((await api('preview')).books,[]);
  await api('books/'+updated.id,{...updated,wereadReview:'',public:true},200,'PUT');
  const backup=await api('export');
  DB.raw.exec('DELETE FROM books');
  await api('restore',backup);
  calls.length=0;
  assert.equal((await sync()).reviewed,0);
  assert.deepEqual(reviewCalls(calls).map(c=>c.api_name),['/review/list/mine']);
  assert.equal((await api('preview')).books[0].review,'原创短评\n\n微信读书评分\n手动核对');
});

test('failed, partial or oversized review responses do not replace an existing review or block the book',async t=>{
  const {api,replies}=selected(t);
  const sync=()=>api('weread/import',{ids:['a'],enrich:false});
  replies['/review/list/mine']={reviews:[{review:{star:4,content:'kept'}}]};
  replies['/review/list']={reviewsCnt:35};
  await sync();
  replies['/review/list']={errcode:5};
  for(const bad of [{errcode:5},{reviews:[{review:{star:4,content:'partial'}}],hasMore:1},
    {reviews:[{review:{isFinish:1,content:'长'.repeat(12001)}}]}]){
    replies['/review/list/mine']=bad;
    const result=await sync();
    assert.equal(result.updated,1);
    assert.match(result.notice,/整书评价/);
    const [book]=(await api('state')).books;
    assert.match(book.wereadReview,/kept/);
    assert.match(book.wereadRatingInfo,/35 条点评/);
  }
  replies['/review/list/mine']={reviews:[]};
  assert.equal((await sync()).reviewed,1);
  assert.doesNotMatch((await api('preview')).books[0].review,/kept/);
});

test('selected WeRead ISBN resolves through the official Douban redirect without sending shelf details',async t=>{
  const {api,catalog,calls}=selected(t,{isbn:'0-306-40615-2',category:'分类'});
  const start=today();
  const result=await api('weread/import',{ids:['a'],books:[{title:'UNSELECTED',isbn:otherIsbn}],public:true});
  assert.equal(result.added,1);
  assert.equal(result.enriched,1);
  assert.equal(result.rated,1);
  assert.deepEqual(catalog.requests,['/isbn/'+isbn+'/','/subject/123/']);
  checkReviewCalls(calls,'a');
  const {books,ratingChecks}=await api('state');
  assert.equal(books.length,1);
  const [book]=books;
  assert.equal(ratingChecks.length,1);
  checkLog(ratingChecks[0],book.id,'rated');
  assert.equal(book.isbn,isbn);
  assert.equal(book.doubanUrl,subject('123'));
  assert.equal(book.doubanRating,8.6);
  assert.ok([start,today()].includes(book.ratingUpdatedAt));
  assert.equal(book.publisher,publisher);
  assert.equal(book.publishedDate,entry.date);
  assert.equal(book.category,'分类');
  assert.equal(book.coverUrl,cover);
  assert.equal(book.description,'来自豆瓣的简介。');
  assert.equal(book.descriptionSource,'douban');
  assert.equal(book.readingStats.progress,1);
  assert.equal(book.public,true);
  assert.equal(book.source,'weread-shelf');
  assert.equal(book.externalId,'a');
});

test('ISBN lookup falls back to validated suggestions and leaves missing scores unset',async t=>{
  const {api,catalog}=selected(t,{isbn,intro:'原始简介'});
  catalog.redirect=false;
  catalog.entries[0].score='暂无评分';
  const result=await api('weread/import',{ids:['a']});
  assert.deepEqual(catalog.requests,['/isbn/'+isbn+'/','/j/subject_suggest?q='+isbn,'/subject/123/']);
  assert.equal(result.enriched,1);
  assert.equal(result.rated,0);
  const {books:[book],ratingChecks}=await api('state');
  checkLog(ratingChecks[0],book.id,'unrated');
  assert.equal(book.doubanUrl,subject('123'));
  assert.equal(book.doubanRating,null);
  assert.equal(book.ratingUpdatedAt,'');
  assert.equal(book.description,'原始简介');
  assert.equal(book.descriptionSource,'weread');
});

test('reselection fills gaps on existing books, but progress-only sync skips the catalog',async t=>{
  const {api,replies,catalog,calls}=selected(t);
  catalog.status=503;
  const result=await api('weread/import',{ids:['a']});
  assert.equal(result.added,1);
  assert.equal(result.rated,0);
  const {books:[first],ratingChecks}=await api('state');
  assert.equal(ratingChecks.length,1);
  assert.equal(first.readingStats.progress,1);
  assert.equal(first.doubanUrl,'');
  const owner={description:'自写简介',descriptionSource:'manual',category:'自选分类',location:'PRIVATE',
    review:'PRIVATE',public:true,coverUrl:'/img/library/owner.jpg'};
  await api('books/'+first.id,{...first,...owner},200,'PUT');
  await api('notes',{notes:[{bookId:first.id,content:'PRIVATE'}]});
  replies['/book/getprogress'].book.progress=41;
  catalog.requests.length=0;
  calls.length=0;
  catalog.status=200;
  const progress=await api('weread/import',{ids:['a'],updateOnly:true});
  assert.equal(progress.updated,1);
  assert.equal(progress.reviewed,0);
  assert.deepEqual(reviewCalls(calls),[]);
  assert.deepEqual(catalog.requests,[]);
  const {books:[synced],ratingChecks:afterSync}=await api('state');
  assert.deepEqual(afterSync,ratingChecks);
  assert.equal(synced.doubanUrl,'');
  assert.equal(synced.readingStats.progress,41);
  replies['/book/getprogress'].book.progress=82;
  const next=await api('weread/import',{ids:['a','b'],updateOnly:true,enrich:true});
  assert.equal(next.updated,1);
  assert.equal(next.added,0);
  assert.equal(next.skipped,1);
  assert.equal(next.enriched,1);
  assert.equal(next.rated,1);
  assert.deepEqual(reviewCalls(calls).map(c=>c.api_name),['/review/list/mine']);
  assert.ok(calls.every(c=>!c.bookId||c.bookId==='a'));
  assert.deepEqual(catalog.requests,['/isbn/'+isbn+'/','/subject/123/']);
  const {books,notes}=await api('state');
  assert.equal(books.length,1);
  const [filled]=books;
  for(const [key,value] of Object.entries(owner)) assert.equal(filled[key],value,key);
  assert.equal(filled.id,first.id);
  assert.equal(filled.doubanRating,8.6);
  assert.equal(filled.readingStats.progress,82);
  assert.equal(notes[0].bookId,first.id);

  const edits={...filled,doubanRating:7.5,ratingUpdatedAt:'2021-01-01',publishedDate:''};
  await api('books/'+first.id,edits,200,'PUT');
  replies['/book/getprogress'].book.progress=100;
  const again=await api('weread/import',{ids:['a']});
  assert.equal(again.updated,1);
  assert.equal(again.enriched,1);
  assert.equal(again.rated,0);
  const [current]=(await api('state')).books;
  assert.equal(current.publishedDate,entry.date);
  assert.equal(current.doubanRating,7.5);
  assert.equal(current.ratingUpdatedAt,'2021-01-01');
  assert.equal(current.status,'finished');
});

test('failed progress refresh can still add a verified rating without changing prior stats or edits',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {api,catalog,replies}=selected(t);
  await api('weread/import',{ids:['a'],enrich:false});
  assert.deepEqual(catalog.requests,[]);
  const [first]=(await api('state')).books;
  const edits={title:'自订书名',status:'paused',description:'自写简介',descriptionSource:'manual',
    location:'PRIVATE',doubanUrl:subject('123')};
  await api('books/'+first.id,{...first,...edits},200,'PUT');
  replies['/book/getprogress']={errcode:4};
  t.mock.timers.tick(1000);
  const result=await api('weread/import',{ids:['a'],updateOnly:true,enrich:true});
  assert.equal(result.updated,1);
  assert.equal(result.enriched,1);
  assert.equal(result.rated,1);
  assert.deepEqual(catalog.requests,['/subject/123/']);
  const [current]=(await api('state')).books;
  assert.equal(current.doubanRating,8.6);
  assert.equal(current.ratingUpdatedAt,today());
  assert.ok(first.readingStats.syncedAt);
  assert.deepEqual(current.readingStats,first.readingStats);
  for (const [key,value] of Object.entries(edits)) assert.equal(current[key],value,key);
});

test('filling a missing field from WeRead is counted even without a Douban match',async t=>{
  const {api,replies,catalog}=selected(t,{});
  catalog.entries=[];
  await api('weread/import',{ids:['a']});
  replies['/book/info'].publisher=publisher;
  const result=await api('weread/import',{ids:['a'],updateOnly:true,enrich:true});
  assert.equal(result.enriched,1);
  assert.equal(result.rated,0);
  assert.equal((await api('state')).books[0].publisher,publisher);
});

test('an owner-selected Douban edition takes precedence over a different WeRead ISBN',async t=>{
  const {api,replies,catalog}=selected(t,{});
  await api('weread/import',{ids:['a']});
  const [first]=(await api('state')).books;
  await api('books/'+first.id,{...first,doubanUrl:subject('123')},200,'PUT');
  replies['/book/info']={bookId:'a',isbn:otherIsbn,publisher:'另一版出版社',intro:'另一版简介'};
  const result=await api('weread/import',{ids:['a'],updateOnly:true,enrich:true});
  assert.deepEqual(catalog.requests,['/subject/123/']);
  assert.equal(result.rated,1);
  const [filled]=(await api('state')).books;
  assert.equal(filled.isbn,isbn);
  assert.equal(filled.publisher,publisher);
  assert.equal(filled.descriptionSource,'douban');
  assert.equal(filled.doubanUrl,subject('123'));
});

test('mismatched ISBN and unavailable catalog never discard a selection or its next progress',async t=>{
  const {api,replies,catalog}=selected(t);
  catalog.entries[0].isbn=otherIsbn;
  const initial=await api('weread/import',{ids:['a']});
  assert.equal(initial.added,1);
  assert.equal(initial.enriched,0);
  assert.equal(initial.rated,0);
  assert.ok(catalog.requests.includes('/subject/123/'));
  replies['/book/getprogress'].book={progress:56,recordReadingTime:240};
  catalog.status=429;
  const result=await api('weread/import',{ids:['a'],updateOnly:true,enrich:true});
  assert.equal(result.updated,1);
  const [book]=(await api('state')).books;
  assert.equal(book.isbn,isbn);
  assert.equal(book.doubanUrl,'');
  assert.equal(book.doubanRating,null);
  assert.equal(book.coverUrl,'');
  assert.equal(book.description,'');
  assert.equal(book.readingStats.progress,56);
  assert.equal(book.readingStats.readTime,240);
});

for(const info of [{publisher},{publishTime:'2020-05-01'}]) {
  test('a unique public ebook without ISBN can be verified by author, title and '+Object.keys(info)[0],async t=>{
    const {api,catalog}=selected(t,info);
    const result=await api('weread/import',{ids:['a']});
    assert.equal(result.rated,1);
    assert.deepEqual(catalog.requests,['/j/subject_suggest?q='+encodeURIComponent(title),'/subject/123/']);
    const [book]=(await api('state')).books;
    assert.equal(book.isbn,isbn);
    assert.equal(book.doubanRating,8.6);
    assert.equal(book.public,true);
  });
}

test('without ISBN, secret titles and audio stay on WeRead',async t=>{
  const {api,replies,catalog}=selected(t,{publisher});
  const shelf=replies['/shelf/sync'];
  shelf.books[0].secret=1;
  Object.assign(shelf.albums[0].albumInfo,{name:title,author});
  Object.assign(replies['/album/info'].albumInfo,{publisher,author});
  await api('weread/import',{ids:['a','album:a']});
  assert.deepEqual(catalog.requests,[]);
});

for(const info of [{},{publisher,author:''}]) {
  test('no title query without '+(info.publisher?'an author':'publisher or year'),async t=>{
    const {api,replies,catalog}=selected(t,info);
    if (info.author==='') replies['/shelf/sync'].books[0].author='';
    const result=await api('weread/import',{ids:['a']});
    assert.equal(result.added,1);
    assert.deepEqual(catalog.requests,[]);
  });
}

for(const [name,change] of [
  ['ambiguous edition',({catalog})=>catalog.entries.push({...entry,id:'456',isbn:otherIsbn})],
  ['incomplete author',({catalog})=>{catalog.entries[0].author=author+' / 另一位作者'}],
  ['different edition',({catalog})=>{catalog.entries[0].title=title+'（第2版）'}],
  ['other publisher',({catalog})=>{catalog.entries[0].publisher='其他出版社'}]
]) {
  test('title search refuses '+name+' without ISBN',async t=>{
    const fixture=selected(t,{publisher});
    change(fixture);
    const {api,catalog}=fixture;
    const result=await api('weread/import',{ids:['a']});
    assert.equal(result.added,1);
    assert.equal(result.enriched,0);
    assert.equal(result.rated,0);
    assert.ok(catalog.requests.includes('/j/subject_suggest?q='+encodeURIComponent(title)));
    const [book]=(await api('state')).books;
    assert.equal(book.doubanUrl,'');
    assert.equal(book.isbn,'');
    assert.equal(book.readingStats.progress,1);
  });
}

test('rating retry uses stored ISBN and only fills the three rating fields without refreshing WeRead',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {api,catalog,calls}=selected(t);
  await api('weread/import',{ids:['a'],enrich:false});
  const {books:[first],ratingChecks}=await api('state');
  assert.deepEqual(ratingChecks,[]);
  await api('books/'+first.id,{...first,title:'自订书名',status:'paused',location:'PRIVATE',public:true},200,'PUT');
  const [before]=(await api('state')).books;
  t.mock.timers.tick(1000);
  calls.length=0;
  catalog.intercept=url=>url.pathname==='/isbn/'+isbn+'/' ?
    new Response(null,{status:301,headers:{Location:'/subject/123/'}}) : null;
  const result=await api('weread/ratings',{ids:['a']});
  assert.equal(result.rated,1);
  assert.equal(result.skipped,0);
  assert.equal(result.limited,false);
  assert.equal(typeof result.notice,'string');
  assert.deepEqual(catalog.requests,['/isbn/'+isbn+'/','/subject/123/']);
  const {books:[after],ratingChecks:[log]}=await api('state');
  checkLog(log,before.id,'rated');
  assert.deepEqual(after,{...before,doubanUrl:subject('123'),doubanRating:8.6,
    ratingUpdatedAt:today(),updatedAt:new Date().toISOString()});
  catalog.requests.length=0;
  const again=await api('weread/ratings',{ids:['a','removed']});
  assert.equal(again.rated,0);
  assert.equal(again.skipped,2);
  assert.deepEqual((await api('state')).books,[after]);
  assert.deepEqual(catalog.requests,[]);
  assert.deepEqual(calls,[]);
  for (const path of ['preview','export']) {
    const data=await api(path);
    assert.equal(data.books[0].doubanRating,8.6);
    assert.doesNotMatch(JSON.stringify(data),/ratingChecks|checkedAt|elapsedMs|attempts/);
  }
});

test('a pinned subject can supply a verified ten-point Book rating without changing a missing ISBN',async t=>{
  const {api,calls,catalog}=selected(t,{});
  await api('weread/import',{ids:['a'],enrich:false});
  const [book]=(await api('state')).books;
  await api('books/'+book.id,{...book,doubanUrl:subject('123')},200,'PUT');
  calls.length=0;
  const structured={'@type':'Book',url:subject('123'),isbn,name:title,
    aggregateRating:{'@type':'AggregateRating',ratingValue:'8.7',bestRating:10}};
  catalog.entries[0].structured={...structured,url:subject('456'),isbn:otherIsbn};
  assert.equal((await api('weread/ratings',{ids:['a']})).rated,0);
  assert.equal((await api('state')).books[0].doubanRating,null);
  catalog.entries[0].structured=structured;
  assert.equal((await api('weread/ratings',{ids:['a']})).rated,1);
  const [filled]=(await api('state')).books;
  assert.equal(filled.doubanRating,8.7);
  assert.equal(filled.isbn,'');
  assert.equal(filled.publisher,'');
  assert.deepEqual(catalog.requests,['/subject/123/','/subject/123/']);
  assert.deepEqual(calls,[]);
});

test('a missing pinned edition cannot silently switch to an alternate ISBN match',async t=>{
  const {api,catalog}=selected(t);
  await api('weread/import',{ids:['a'],enrich:false});
  const [book]=(await api('state')).books;
  await api('books/'+book.id,{...book,doubanUrl:subject('404')},200,'PUT');
  const result=await api('weread/ratings',{ids:['a']});
  assert.equal(result.rated,0);
  assert.equal(result.limited,false);
  assert.deepEqual(catalog.requests,['/subject/404/']);
  const {books:[after],ratingChecks:[log]}=await api('state');
  assert.equal(after.doubanUrl,subject('404'));
  assert.equal(after.doubanRating,null);
  checkLog(log,book.id,'not_found');
  assert.equal(log.stage,'detail');
  assert.equal(log.status,404);
});

test('ISBN timeout is retried once during import, with a bounded failure and a later recovery',async t=>{
  const {api,catalog,env,DB}=selected(t);
  let attempts=0;
  catalog.intercept=url=>{
    if (url.pathname.startsWith('/isbn/') && ++attempts<=3) throw new DOMException('PRIVATE','TimeoutError');
  };
  const initial=await api('weread/import',{ids:['a']});
  assert.equal(initial.added,1);
  assert.equal(initial.rated,0);
  assert.match(initial.notice,/豆瓣查询记录/);
  const {books:[book],ratingChecks:[check]}=await api('state');
  checkLog(check,book.id,'timeout');
  assert.equal(check.stage,'isbn');
  assert.equal(check.attempts,2);
  assert.equal(check.status,null);
  assert.equal(attempts,2);
  env.WEREAD_ENABLED='false';
  assert.equal((await api('weread/ratings',{ids:['a']})).rated,1);
  const {ratingChecks:[latest,previous]}=await api('state');
  checkLog(latest,book.id,'rated');
  assert.equal(latest.attempts,3);
  assert.deepEqual(previous,check);
  assert.equal(attempts,4);
  DB.raw.exec('PRAGMA foreign_keys = ON');
  await api('books/'+book.id,undefined,200,'DELETE');
  assert.deepEqual((await api('state')).ratingChecks,[]);
});

test('an edit during a missing-rating check wins and is reported as a conflict',async t=>{
  const {api,catalog,DB}=selected(t);
  await api('weread/import',{ids:['a'],enrich:false});
  const [book]=(await api('state')).books;
  const edited={...book,location:'New shelf'};
  catalog.intercept=url=>{
    if (url.pathname.startsWith('/subject/')) DB.raw.prepare('UPDATE books SET payload=? WHERE id=?')
      .run(JSON.stringify(edited),book.id);
  };
  const result=await api('weread/ratings',{ids:['a']});
  assert.equal(result.rated,0);
  const state=await api('state');
  assert.deepEqual(state.books,[edited]);
  checkLog(state.ratingChecks[0],book.id,'conflict');
});

test('one broken subject does not prevent the other selected books from receiving ratings',async t=>{
  const {api,catalog,calls,replies}=selected(t);
  replies['/shelf/sync'].books=[{bookId:'a',title,author},{bookId:'b',title:'第二本',isbn:otherIsbn},
    {bookId:'c',title:'第三本',isbn:'9787229166922'}];
  catalog.entries.push({...entry,id:'456',title:'第二本',isbn:otherIsbn,score:'9.1'},
    {...entry,id:'789',title:'第三本',isbn:'9787229166922',score:'7.2'});
  const ids=['a','b','c'];
  await api('weread/import',{ids,enrich:false});
  calls.length=0;
  catalog.intercept=url=>url.pathname==='/subject/123/' ? new Response('PRIVATE',{status:500}) : null;
  const result=await api('weread/ratings',{ids});
  assert.equal(result.rated,2);
  assert.equal(result.skipped,1);
  assert.equal(result.limited,false);
  const {books,ratingChecks}=await api('state');
  const scores=Object.fromEntries(books.map(b=>[b.externalId,b.doubanRating]));
  assert.deepEqual(scores,{a:null,b:9.1,c:7.2});
  const id=books.find(b=>b.externalId==='a').id;
  const log=ratingChecks.find(row=>row.bookId===id);
  checkLog(log,id,'http');
  assert.equal(log.stage,'detail');
  assert.equal(log.status,500);
  assert.doesNotMatch(JSON.stringify([result,ratingChecks]),/PRIVATE|第二本|第三本|书架整理手册/);
  assert.deepEqual(calls,[]);
});

for (const status of [403,429]) {
  test('a Douban '+status+' pauses retries and records only safe diagnostics',async t=>{
    const {api,catalog,calls}=selected(t);
    await api('weread/import',{ids:['a'],enrich:false});
    const [book]=(await api('state')).books;
    calls.length=0;
    catalog.status=status;
    const result=await api('weread/ratings',{ids:['a']});
    assert.equal(result.rated,0);
    assert.equal(result.skipped,1);
    assert.equal(result.limited,true);
    const {books,ratingChecks}=await api('state');
    assert.deepEqual(books,[book]);
    checkLog(ratingChecks[0],book.id,'limited');
    assert.equal(ratingChecks[0].status,status);
    assert.equal(ratingChecks[0].stage,'isbn');
    assert.deepEqual(catalog.requests,['/isbn/'+isbn+'/']);
    assert.deepEqual(calls,[]);
  });
}

test('rating retry never sends private titles to Douban or exposes connection errors',async t=>{
  const {api,catalog,calls,env,replies}=selected(t);
  replies['/shelf/sync'].books[1]={bookId:'b',secret:1,title:'PRIVATE',publisher,author};
  await api('weread/import',{ids:['a','b'],enrich:false});
  calls.length=0;
  catalog.intercept=()=>{throw Error('PRIVATE '+env.WEREAD_API_KEY)};
  const result=await api('weread/ratings',{ids:['a','b']});
  assert.equal(result.rated,0);
  assert.equal(result.limited,false);
  const {books,ratingChecks}=await api('state');
  const id=books.find(b=>b.externalId==='a').id;
  checkLog(ratingChecks.find(row=>row.bookId===id),id,'network');
  assert.doesNotMatch(JSON.stringify([result,ratingChecks]),/PRIVATE|书架整理手册|9780306406157/);
  assert.deepEqual(calls,[]);
});

test('rating retry accepts up to three authenticated shelf identifiers, never a client-supplied edition',async t=>{
  const {api,catalog,calls}=selected(t);
  for(const ids of [[],[''],['../a'],['a',{}],['a','b','c','d']]) await api('weread/ratings',{ids},400);
  await api('weread/ratings',{ids:['a']},401,'POST',false);
  await api('books',{books:[{title:'Paper',isbn}]});
  const [paper]=(await api('state')).books;
  const result=await api('weread/ratings',{ids:[paper.id],books:[{externalId:paper.id,isbn}]});
  assert.equal(result.rated,0);
  assert.deepEqual((await api('state')).books,[paper]);
  assert.deepEqual(catalog.requests,[]);
  assert.deepEqual(calls,[]);
});

test('state returns the most recent 50 rating checks without requiring a separate migration',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {api,catalog,replies}=selected(t);
  const ids=Array.from({length:51},(_,i)=>'entry-'+i);
  replies['/shelf/sync'].books=ids.map((bookId,i)=>{
    // Use distinct editions: a second electronic copy of one ISBN is skipped.
    const prefix='9780306406'+String(i).padStart(2,'0');
    const sum=Array.from(prefix).reduce((n,digit,k)=>n+Number(digit)*(k%2?3:1),0);
    return {bookId,title,author,isbn:prefix+((10-sum%10)%10)};
  });
  catalog.entries=[];
  for (let i=0;i<ids.length;i+=3) {
    t.mock.timers.tick(100);
    await api('weread/import',{ids:ids.slice(i,i+3)});
  }
  const {books,ratingChecks}=await api('state');
  assert.equal(books.length,51);
  assert.equal(ratingChecks.length,50);
  assert.equal(new Set(ratingChecks.map(row=>row.bookId)).size,50);
  assert.equal(ratingChecks[0].checkedAt,new Date().toISOString());
  assert.ok(ratingChecks.every((row,i)=>!i||row.checkedAt<=ratingChecks[i-1].checkedAt));
});

test('progress updates preserve edits and links, with only formatted per-book stats after manual notes',async t=>{
  const {api,replies,DB}=setup(t);
  await api('books',{books:[{title:'Paper',isbn:'9780306406157'}]});
  await api('weread/import',{ids:['a']});
  const book=(await api('state')).books[1];
  await api('books/'+book.id,{...book,title:'Edited',location:'Desk',public:true,externalId:'b',readingStats:{}},200,'PUT');
  await api('notes',{notes:[{bookId:book.id,content:'My note'}]});
  replies['/book/getprogress'].book={progress:100,recordReadingTime:7252};
  const sync=await api('weread/import',{ids:['a','b'],updateOnly:true});
  assert.equal(sync.updated,1);
  assert.equal(sync.added,0);
  const current=(await api('state')).books[1];
  assert.equal(current.id,book.id);
  assert.equal(current.externalId,'a');
  assert.equal(current.title,'Edited');
  assert.equal(current.status,'finished');
  assert.equal(current.public,true);
  assert.equal(current.readingStats.readTime,7252);
  replies['/book/getprogress']={errcode:4};
  assert.equal((await api('weread/import',{ids:['a']})).skipped,1);
  const afterFailure=(await api('state')).books[1];
  assert.deepEqual({...afterFailure,wereadSync:current.wereadSync},current);
  assert.equal(afterFailure.wereadSync.progress.status,'failed');
  assert.equal(afterFailure.wereadSync.progress.lastSuccessAt,current.wereadSync.progress.lastSuccessAt);
  const preview=await api('preview');
  assert.equal(preview.books.length,1);
  assert.equal(preview.books[0].location,'Desk');
  assert.equal(preview.books[0].notes[0].content,'My note');
  assert.match(preview.books[0].notes[1].content,/100%/);
  assert.equal(Object.keys(preview.books[0]).length,18);
  assert.ok(!('externalId' in preview.books[0]));
  const backup=await api('export');
  for(const data of [preview,backup]) assert.doesNotMatch(JSON.stringify(data),/readingStats|wereadStats|syncedAt/);
  DB.raw.exec('DELETE FROM notes; DELETE FROM books');
  assert.equal((await api('restore',backup)).added,3);
  assert.equal((await api('state')).books[1].externalId,'a');
});

test('stats use server totals in seconds and distinct periods, preserve zero and retain valid data on errors',async t=>{
  const {DB,api,replies,calls}=setup(t);
  assert.deepEqual((await api('state')).wereadStats,{});
  const {stats}=await api('weread/stats',{mode:'monthly'});
  assert.equal(stats.totalReadTime,3625);
  assert.equal(stats.dayAverageReadTime,67);
  assert.equal(stats.readCount,9);
  assert.equal(stats.finishedCount,2);
  assert.deepEqual(calls[0],{api_name:'/readdata/detail',skill_version:'1.0.7',mode:'monthly',baseTime:0});
  DB.raw.exec(readFileSync(new URL('./migrations/private/0002_weread_stats.sql',import.meta.url),'utf8'));
  replies['/readdata/detail']={totalReadTime:0,readStat:[{stat:'读完',counts:'0本'}]};
  for(const mode of ['weekly','annually','overall']) {
    const {stats:other}=await api('weread/stats',{mode});
    assert.equal(other.totalReadTime,0);
    assert.equal(other.finishedCount,0);
    assert.equal(other.readDays,null);
  }
  replies['/readdata/detail']={};
  await api('weread/stats',{mode:'monthly'},502);
  const state=await api('state');
  assert.deepEqual(state.wereadStats.monthly,stats);
  assert.equal(Object.keys(state.wereadStats).length,4);
  assert.doesNotMatch(JSON.stringify(state),/not-for-export/);
  assert.ok(!('wereadStats' in await api('export')));
});

test('no gateway call for invalid selection, invalid options, anonymous, disabled or unconfigured requests',async t=>{
  const {api,calls,env,catalog}=setup(t);
  for(const ids of [[],[''],['../a'],['a',{}],Array(11).fill('a')]) await api('weread/import',{ids},400);
  for(const key of ['enrich','includeReviews','publishNew','publishExisting','shareHighlights','shareThoughts','shareStats','syncReading','retryFailed']) {
    for(const value of ['true','false',1,null,{},[]]) await api('weread/import',{ids:['a'],[key]:value},400);
  }
  for (const mode of ['syncReading','retryFailed']) {
    for(const fields of [{updateOnly:false},{enrich:true},{includeReviews:true},{shareHighlights:true},{shareStats:false},
      {publishExisting:true},{syncReading:true,retryFailed:true},{ids:['a','b','c','d']}]) {
      await api('weread/import',{ids:['a'],updateOnly:true,[mode]:true,...fields},400);
    }
  }
  await api('weread/stats',{mode:'daily'},400);
  await api('books',{books:[{title:'Unverified',source:'weread-shelf',externalId:'a'}]},400);
  for(const path of ['weread/stats','weread/import']) await api(path,{},401,'POST',false);
  env.WEREAD_ENABLED='false';
  await api('weread/stats',{},503);
  env.WEREAD_ENABLED='true';
  delete env.WEREAD_API_KEY;
  await api('weread/import',{ids:['a']},503);
  assert.deepEqual(calls,[]);
  assert.deepEqual(catalog.requests,[]);
});
