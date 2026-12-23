import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

function setup(t) {
  const DB = database('private'), PUBLIC_DB = database('public');
  const env = {DB, PUBLIC_DB, ORIGIN:site, WEREAD_ENABLED:'true', WEREAD_API_KEY:crypto.randomUUID()};
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const calls = [], unexpected = [];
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
  return {DB,env,calls,replies,api};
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

test('no gateway call for invalid selection, invalid period, anonymous, disabled or unconfigured requests',async t=>{
  const {api,calls,env}=setup(t);
  for(const ids of [[],[''],['../a'],['a',{}],Array(11).fill('a')]) await api('weread/import',{ids},400);
  await api('weread/stats',{mode:'daily'},400);
  await api('books',{books:[{title:'Unverified',source:'weread-shelf',externalId:'a'}]},400);
  for(const path of ['weread/stats','weread/import']) await api(path,{},401,'POST',false);
  env.WEREAD_ENABLED='false';
  await api('weread/stats',{},503);
  env.WEREAD_ENABLED='true';
  delete env.WEREAD_API_KEY;
  await api('weread/import',{ids:['a']},503);
  assert.deepEqual(calls,[]);
});
