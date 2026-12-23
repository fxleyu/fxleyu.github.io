import test from 'node:test';
import assert from 'node:assert/strict';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';
import {coverPreview} from './public/books.js';

const title='架构整洁之道', author='Robert C. Martin';
const isbn='9787121347962', other='9787111213826';
const gateway='https://i.weread.qq.com/api/agent/gateway';
const douban='https://book.douban.com/subject/123/';
const cover='https://weread-1258476243.file.myqcloud.com/weread/cover/1/example/s_example';
const readerLink='https://weread.qq.com/web/reader/example';
const row=bookId=>({bookInfo:{title,author,bookId,cover,readerLink},readingCount:800,newRating:91.2});
const search=(...books)=>({results:[{scope:20},{scope:17,books}]});
const info=bookId=>({bookId,title,author,isbn,publisher:'测试出版社',publishTime:'2018-09-01 00:00:00',intro:'微信读书简介'});

function setup(t) {
  const DB=database('private');
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const requests=[], calls=[], unexpected=[], paid=[];
  const settings={
    search:search(row('a'),row('a')), info, doubanIsbn:isbn, suggestions:[{id:'123',title}]
  };
  const env={DB,ORIGIN:site,WEREAD_ENABLED:'true',WEREAD_API_KEY:crypto.randomUUID(),VISION_ENABLED:'true',
    VISION:{fetch:async (url,options)=>{
      const path=new URL(url).pathname;
      paid.push({path,body:JSON.parse(options.body)});
      return Response.json(path==='/research'?{results:[[]]}:{descriptions:['AI 简介']});
    }}};
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const req=new Request(url,options), u=new URL(req.url);
    requests.push(u.hostname+u.pathname);
    const auth=req.headers.get('Authorization');
    if (req.url===gateway && req.method==='POST' && req.redirect==='manual' && auth==='Bearer '+env.WEREAD_API_KEY) {
      const body=await req.json();
      calls.push(body);
      if (body.api_name==='/store/search') {
        if (settings.status) return new Response(null,{status:settings.status});
        return Response.json({errcode:0,data:settings.search});
      }
      if (body.api_name==='/book/info') return Response.json(settings.info(body.bookId));
    }
    if (!auth && u.origin==='https://book.douban.com') {
      if (u.pathname==='/j/subject_suggest') return Response.json(settings.suggestions);
      if (u.pathname.startsWith('/isbn/')) return new Response(null,{status:404});
      if (req.url===douban) return new Response(
        '<meta property="og:url" content="'+douban+'"><meta property="og:title" content="'+title+'">'+
        '<div id="info">作者: '+author+'<br>ISBN: '+settings.doubanIsbn+'</div>'+
        '<strong property="v:average">8.6</strong>',{headers:{'Content-Type':'text/html'}});
    }
    if (!auth && u.origin==='https://openlibrary.org') return Response.json({docs:[]});
    unexpected.push(u.hostname+u.pathname);
    throw Error('Unexpected request');
  });
  t.after(()=>{DB.raw.close();assert.deepEqual(unexpected,[])});
  async function api(path,body,status=200) {
    const req=new Request(site+'/api/'+path,{method:'POST',headers:{
      Origin:site,'Content-Type':'application/json','X-Library':'1','X-CSRF-Token':hash('csrf:'+actor),
      Cookie:'__Host-library-session='+actor
    },body:JSON.stringify({requestId:crypto.randomUUID(),...body})});
    const res=await admin.fetch(req,env), data=await res.json();
    assert.equal(res.status,status,path+' '+(data.error||''));
    return data;
  }
  return {api,env,requests,calls,settings,paid};
}

test('WeRead Skill and Douban resolve a shared edition before any third party or AI',async t=>{
  const {api,env,requests,calls,paid}=setup(t);
  const {books}=await api('lookup',{q:title,author,ai:true,location:'private',review:'private'});
  assert.equal(books.length,1);
  const [book]=books;
  assert.deepEqual(calls,[
    {api_name:'/store/search',skill_version:'1.0.7',scope:10,context:title,keyword:title},
    {api_name:'/book/info',skill_version:'1.0.7',bookId:'a'}
  ]);
  assert.equal(requests.length,4);
  assert.deepEqual(paid,[]);
  assert.deepEqual(book.providers,['豆瓣','微信读书']);
  assert.equal(book.isbn,isbn);
  assert.equal(book.doubanRating,8.6);
  assert.equal(book.wereadRating,91.2);
  assert.equal(book.wereadReadingCount,800);
  assert.equal(book.publisher,'测试出版社');
  assert.equal(book.publishedDate,'2018-09-01');
  assert.equal(book.descriptionSource,'weread');
  assert.equal(book.coverUrl,cover);
  assert.deepEqual(book.sources.map(v=>v.url),[douban,readerLink]);
  assert.equal(coverPreview(book.coverUrl),'/api/cover?url='+encodeURIComponent(cover));
  assert.equal(coverPreview(cover.replace('.com/','.com.example.org/')),'');
  await api('books',{books});
  const stored=JSON.parse(env.DB.raw.prepare('SELECT payload FROM books').get().payload);
  assert.equal(stored.source,'manual');
  assert.equal(stored.descriptionSource,'weread');
  assert.equal(stored.coverUrl,cover);
  assert.ok(!Object.hasOwn(stored,'wereadRating'));
});

test('official WeRead CDN cover paths work in lookup and preview without accepting unrelated URLs',async t=>{
  const {api,settings}=setup(t);
  const cdn='https://cdn.weread.qq.com/weread/cover/48/yuewen_123/t6_yuewen_123.jpg';
  settings.info=bookId=>({...info(bookId),cover:cdn});
  const {books}=await api('lookup',{q:title,provider:'weread'});
  assert.equal(books[0].coverUrl,cdn);
  assert.equal(coverPreview(cdn),'/api/cover?url='+encodeURIComponent(cdn));
  for (const invalid of [cdn+'?q=1',cdn.replace('/cover/','/other/'),cdn.replace('.com/','.com.example.org/')]) {
    settings.info=bookId=>({...info(bookId),cover:invalid});
    assert.equal(coverPreview(invalid),'');
    assert.equal((await api('lookup',{q:title,provider:'weread'})).books[0].coverUrl,cover);
  }
});

test('different ISBNs stay separate even with identical titles and authors',async t=>{
  const {api,settings,requests,paid}=setup(t);
  settings.doubanIsbn=other;
  const {books}=await api('lookup',{q:title});
  assert.deepEqual(books.map(b=>[b.provider,b.isbn,b.doubanRating]),[['微信读书',isbn,null],['豆瓣',other,8.6]]);
  assert.equal(books[0].doubanUrl,'');
  assert.equal(books[1].coverUrl,'');
  assert.equal(requests.length,4);
  assert.deepEqual(paid,[]);
});

test('WeRead only uses normalized ISBN, validates detail identity, and never supplies a Douban score',async t=>{
  const {api,settings,calls,requests,paid}=setup(t);
  settings.search=search(row('a'),row('b'),row('c'),row('d'));
  settings.info=id=>id==='a'?{...info(id),isbn:other}:id==='b'?info('unrelated'):info(id);
  const {books}=await api('lookup',{q:'ISBN 978-7-121-34796-2',provider:'weread',ai:true});
  assert.equal(calls[0].keyword,isbn);
  assert.deepEqual(calls.slice(1).map(c=>c.bookId),['a','b','c']);
  assert.equal(requests.length,4);
  assert.equal(books.length,1);
  assert.equal(books[0].isbn,isbn);
  assert.equal(books[0].doubanRating,null);
  assert.deepEqual(paid,[]);
});

test('direct Douban link cannot silently switch editions or expand to a title query',async t=>{
  const {api,settings,requests,paid}=setup(t);
  settings.doubanIsbn=other;
  const result=await api('lookup',{q:douban+'?from=test',title,isbn,ai:true});
  assert.deepEqual(result.books,[]);
  assert.match(result.notice,/ISBN 不一致/);
  const {books}=await api('lookup',{q:douban,provider:'douban',ai:true});
  assert.equal(books[0].isbn,other);
  assert.deepEqual(requests,Array(2).fill('book.douban.com/subject/123/'));
  assert.deepEqual(paid,[]);
});

test('supplementing a saved Douban link only fills missing fields from a matching WeRead ISBN',async t=>{
  const {api,calls,settings,paid}=setup(t);
  const {books}=await api('lookup',{q:douban,title,isbn});
  assert.equal(books[0].descriptionSource,'weread');
  assert.equal(books[0].doubanRating,8.6);
  assert.equal(calls[0].keyword,isbn);
  settings.info=id=>({...info(id),isbn:other});
  const result=await api('lookup',{q:douban,title,isbn});
  assert.equal(result.books[0].description,'');
  assert.deepEqual(paid,[]);
});

test('WeRead gateway failure preserves Douban and prevents repeated calls in one batch',async t=>{
  const {api,settings,calls,paid}=setup(t);
  settings.status=429;
  const result=await api('enrich',{books:[{title,isbn},{title}],online:true});
  assert.equal(calls.length,1);
  assert.equal(result.matches[0].confidence,'exact');
  assert.equal(result.matches[1].book.provider,'豆瓣');
  assert.match(result.notice,/微信读书请求受限/);
  assert.deepEqual(paid,[]);
});

test('WeRead detail outage keeps only unverified suggestions and bounds pending requests',async t=>{
  const {api,settings,calls}=setup(t);
  settings.search=search(...['1','2','3','4','5','6'].map(row));
  settings.info=()=>{throw Error('offline')};
  const {books}=await api('lookup',{q:title,provider:'weread'});
  assert.equal(calls.length,3);
  assert.ok(books.length>0 && books.every(b=>b.suggestion&&!b.verified&&!b.isbn));
  assert.deepEqual((await api('lookup',{q:isbn,provider:'weread'})).books,[]);
});

test('local lookup and legacy batch matching stay offline, online batch requires no AI',async t=>{
  const {api,requests,paid,env}=setup(t);
  const books=[{title,isbn}];
  await api('books',{books});
  assert.equal((await api('lookup',{q:title,provider:'local',ai:true})).books[0].provider,'馆内记录');
  for (const body of [{books},{books,ai:false}]) {
    const {matches}=await api('enrich',body);
    assert.equal(matches[0].book.provider,'馆内记录');
  }
  assert.deepEqual(requests,[]);
  env.VISION_ENABLED='false';
  const {matches}=await api('enrich',{books,online:true,ai:false});
  assert.equal(matches[0].confidence,'exact');
  assert.equal(matches[0].book.descriptionSource,'weread');
  assert.equal(requests.length,4);
  assert.deepEqual(paid,[]);
});

test('disabled provider and invalid queries fail locally, and AI fallback requires opt-in',async t=>{
  const {api,env,settings,requests,paid}=setup(t);
  env.WEREAD_ENABLED='false';
  await api('lookup',{q:title,provider:'weread'},503);
  for (const q of ['https://example.org/subject/123/','9787121347961','９７８７１２１３４７９６１','Bearer example']) {
    await api('lookup',{q},400);
  }
  assert.deepEqual(requests,[]);
  const result=await api('lookup',{q:title});
  assert.equal(result.books[0].provider,'豆瓣');
  settings.suggestions=[];
  assert.deepEqual((await api('lookup',{q:title})).books,[]);
  assert.equal(requests.at(-1),'openlibrary.org/search.json');
  assert.deepEqual(paid,[]);
  const draft=await api('lookup',{q:title,ai:true});
  assert.equal(draft.books[0].descriptionSource,'ai');
  assert.deepEqual(paid.map(v=>v.path),['/research','/describe']);
});
