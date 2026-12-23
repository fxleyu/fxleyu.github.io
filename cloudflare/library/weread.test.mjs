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
        return Response.json({data:replies[body.api_name]});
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

test('only selected items from the live shelf are imported, including separate audio editions',async t=>{
  const {api,calls}=setup(t);
  const list=await api('weread/shelf',{});
  assert.equal(list.total,4);
  assert.equal(list.books[0].secret,true);
  assert.deepEqual(list.books.map(b=>b.externalId),['a','b','album:a']);
  const result=await api('weread/import',{ids:['a','a','album:a','removed'],public:true,books:[{title:'ignored'}]});
  assert.equal(result.added,2);
  assert.equal(result.skipped,2);
  assert.deepEqual(calls.filter(c=>c.bookId).map(c=>c.bookId),['a','a']);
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
  assert.ok(books.every(b=>b.source==='weread-shelf' && b.public===false));
  assert.deepEqual((await api('preview')).books,[]);
});

test('selected WeRead ISBN resolves through the official Douban redirect without sending shelf details',async t=>{
  const {api,catalog,calls}=selected(t,{isbn:'0-306-40615-2',category:'分类'});
  const start=today();
  const result=await api('weread/import',{ids:['a'],books:[{title:'UNSELECTED',isbn:otherIsbn}],public:true});
  assert.equal(result.added,1);
  assert.equal(result.enriched,1);
  assert.equal(result.rated,1);
  assert.deepEqual(catalog.requests,['/isbn/'+isbn+'/','/subject/123/']);
  assert.deepEqual(calls.filter(c=>c.bookId).map(c=>c.bookId),['a','a']);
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
  assert.equal(book.public,false);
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
  catalog.status=200;
  const progress=await api('weread/import',{ids:['a'],updateOnly:true});
  assert.equal(progress.updated,1);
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
    assert.equal(book.public,false);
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
  replies['/shelf/sync'].books=ids.map(bookId=>({bookId,title,author,isbn}));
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

test('progress updates preserve edits and links, while private statistics stay out of releases and backups',async t=>{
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
  assert.deepEqual((await api('state')).books[1],current);
  const preview=await api('preview');
  assert.equal(preview.books.length,1);
  assert.equal(preview.books[0].location,'Desk');
  assert.equal(preview.books[0].notes[0].content,'My note');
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
  for(const enrich of ['true','false',1,null,{},[]]) await api('weread/import',{ids:['a'],enrich},400);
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
