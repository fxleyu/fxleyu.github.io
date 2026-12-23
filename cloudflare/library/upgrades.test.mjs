import assert from 'node:assert/strict';
import test from 'node:test';
import {inspect} from 'node:util';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

const liveUrl='https://fxleyu.github.io/library/version.json';
const dispatchUrl='https://api.github.com/repos/fxleyu/fxleyu.github.io/actions/workflows/pages.yml/dispatches';
const isbn='9780306406157', subject='https://book.douban.com/subject/123/';
const state='state?deferLive=1';

// All requests stay in memory. A worker may swallow upstream errors, so assert
// on observed requests outside fetch as well as on the returned result.
function setup(t) {
  const DB=database('private'), PUBLIC_DB=database('public');
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const env={DB,PUBLIC_DB,ORIGIN:site,WEREAD_API_KEY:crypto.randomUUID()};
  const remote={live:'',dispatch:204};
  const calls=[], unexpected=[];
  function safe(value) {
    const serialized=JSON.stringify(value);
    for (const token of [env.GITHUB_DISPATCH_TOKEN,env.WEREAD_API_KEY]) {
      if (token) assert.ok(!serialized.includes(token),'unexpected secret in response or storage');
    }
  }
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const req=new Request(url,init);
    const auth=req.headers.get('authorization');
    const body=req.body?await req.text():'';
    if(req.url===dispatchUrl && req.method==='POST' && req.redirect==='error' &&
        env.GITHUB_DISPATCH_TOKEN && auth==='Bearer '+env.GITHUB_DISPATCH_TOKEN &&
        body===JSON.stringify({ref:'master'}) && !req.headers.has('cookie')) {
      calls.push('dispatch');
      if(remote.dispatch==='error') throw Error(env.GITHUB_DISPATCH_TOKEN);
      return new Response(remote.dispatch===204?null:env.GITHUB_DISPATCH_TOKEN,{status:remote.dispatch});
    }
    if(req.method==='GET' && !body && !auth && !req.headers.has('cookie') && req.redirect==='manual') {
      if(req.url===liveUrl) {
        calls.push('version');
        return Response.json({version:remote.live});
      }
      if(remote.catalog && [subject,'https://book.douban.com/isbn/'+isbn+'/'].includes(req.url)) {
        calls.push(req.url);
        return remote.catalog(req);
      }
    }
    unexpected.push('unexpected request, method, credentials or redirection');
    throw Error('Offline test');
  });
  const saved=()=>PUBLIC_DB.raw.prepare('SELECT json FROM publication').get()?.json;
  t.after(()=>{
    DB.raw.close();
    PUBLIC_DB.raw.close();
    assert.deepEqual(unexpected,[]);
  });
  async function api(path,body,status=200,method=body?'POST':'GET',authenticated=true) {
    const req=new Request(site+'/api/'+path,{method,body:JSON.stringify(body),headers:authenticated?{
      Origin:site,'Content-Type':'application/json','X-Library':'1','X-CSRF-Token':hash('csrf:'+actor),
      Cookie:'__Host-library-session='+actor
    }:{}});
    const res=await admin.fetch(req,env);
    const data=await res.json();
    safe([data,[...res.headers]]);
    assert.match(res.headers.get('cache-control'),/no-store/);
    assert.equal(res.status,status,path);
    return data;
  }
  return {api,env,remote,calls,saved,safe};
}

function full(books,notes=[]) {
  const payload={format:2,books,notes};
  return {...payload,checksum:hash(JSON.stringify(payload))};
}
const date='2025-01-02T00:12:13.000Z';
function shelfBook() {
  return {
    id:'digital',slug:'shelf-digital',title:'馆藏电子书',medium:'ebook',source:'weread-shelf',
    externalId:'reader-copy',status:'paused',statusManual:true,public:true,
    wereadSharing:{stats:true,highlights:true,thoughts:false},
    wereadSync:{sourcePrivate:true,thoughts:{reason:'EXCLUDED'}},
    wereadRemoved:[hash('deleted')],
    wereadNotes:[
      {key:hash('quote'),kind:'highlight',chapter:'第一章',quote:'我的划线',content:'',createdAt:date},
      {key:hash('thought'),kind:'thought',chapter:'第二章',quote:'',content:'私密想法',createdAt:''}
    ],
    readingStats:{progress:12,readTime:154,lastReadAt:1700000001,syncedAt:date}
  };
}
const paper={id:'paper',slug:'paper',title:'纸书',public:true};
const confirm=({baseVersion,version})=>({baseVersion,version});

test('full backup restores local reading copies and visibility while a regular backup omits them',async t=>{
  const {api,env,calls}=setup(t);
  const book=shelfBook();
  const note={id:'local',bookId:book.id,content:'本地笔记'};
  const input=full([book],[note]);
  const plan={books:1,notes:1,duplicates:0,conflicts:[],copies:2,stats:1};
  assert.deepEqual(await api('restore/preview',input),plan);
  assert.deepEqual((await api(state)).books,[]);
  assert.deepEqual((await api(state)).notes,[]);
  assert.deepEqual(await api('restore',input),{added:2,skipped:0});
  const regular=await api('export');
  assert.equal(regular.format,1);
  assert.deepEqual(regular.books[0].wereadSync,{sourcePrivate:true});
  assert.doesNotMatch(JSON.stringify(regular),/wereadNotes|readingStats|我的划线|私密想法|EXCLUDED/);
  const backup=await api('export?full=1');
  assert.equal(backup.format,2);
  assert.equal(backup.checksum,full(backup.books,backup.notes).checksum);
  assert.deepEqual(backup.books[0].wereadNotes,book.wereadNotes);
  assert.deepEqual(backup.books[0].readingStats,book.readingStats);
  assert.equal(backup.books[0].wereadSync.sourcePrivate,true);
  assert.doesNotMatch(JSON.stringify(backup),/EXCLUDED|WEREAD_API_KEY|sessions/);
  assert.deepEqual(await api('restore/preview',backup),{books:0,notes:0,duplicates:2,conflicts:[],copies:0,stats:0});
  env.DB.raw.exec('DELETE FROM notes; DELETE FROM books');
  assert.deepEqual(await api('restore/preview',backup),plan);
  assert.deepEqual(await api('restore',backup),{added:2,skipped:0});
  const restored=await api(state);
  for(const field of ['wereadNotes','wereadRemoved','readingStats','statusManual','wereadSharing'])
    assert.deepEqual(restored.books[0][field],book[field]);
  assert.equal(restored.notes[0].bookId,book.id);
  const preview=await api('preview');
  assert.deepEqual(preview.conflicts,[book.slug]);
  assert.match(JSON.stringify(preview.books),/我的划线/);
  assert.doesNotMatch(JSON.stringify(preview.books),/私密想法|EXCLUDED|syncedAt|reader-copy/);
  assert.deepEqual(calls,[]);
});

test('restore preview and commit reject the same corrupt backups before writing any records',async t=>{
  const {api}=setup(t);
  const book=shelfBook(), original=full([book]);
  const rejected=[
    {...original,checksum:undefined}, {...original,format:3}, {...original,notes:[{content:'篡改内容'}]},
    full([paper,{...book,wereadNotes:[book.wereadNotes[0],book.wereadNotes[0]]}]),
    full([paper,{...book,wereadRemoved:[book.wereadNotes[0].key]}]),
    full([paper,{...book,wereadNotes:[{...book.wereadNotes[0],key:'not-a-key'}]}]),
    full([paper,{...book,readingStats:{...book.readingStats,progress:101}}]),
    full([paper,{...book,readingStats:{...book.readingStats,readTime:1.5}}]),
    full([paper,{...book,readingStats:{...book.readingStats,syncedAt:'invalid'}}])
  ];
  for(const data of rejected) {
    await api('restore/preview',data,400);
    await api('restore',data,400);
  }
  assert.deepEqual((await api(state)).books,[]);
  assert.deepEqual((await api(state)).notes,[]);
});

test('restore reports conflicting links without exposing private notes through an unrelated existing book',async t=>{
  const {api}=setup(t);
  await api('restore',{books:[paper],notes:[{id:'old',content:'原有笔记'}]});
  const data={books:[{...paper,public:false,title:'私人记录'},{id:'another',title:'另一本'}],
    notes:[{id:'linked',bookId:'paper',content:'不应公开的笔记'},{id:'old',content:'同标识不同内容'},
      {id:'ok',bookId:'another',content:'正常关联'}]};
  const plan=await api('restore/preview',data);
  assert.equal(plan.books,1);
  assert.equal(plan.notes,1);
  assert.equal(plan.conflicts.length,3);
  assert.equal((await api(state)).notes.length,1);
  assert.deepEqual(await api('restore',data),{added:2,skipped:3});
  assert.deepEqual((await api(state)).notes.map(n=>n.content),['原有笔记','正常关联']);
  assert.deepEqual((await api('preview')).books[0].notes,[]);
});

test('restore preview remaps a renamed edition by ISBN and detects duplicate linked notes',async t=>{
  const {api}=setup(t);
  await api('restore',{books:[{...paper,isbn}],notes:[{bookId:'paper',content:'已有笔记'}]});
  const data={books:[{id:'alias',title:'另一个标题',public:true,isbn}],
    notes:[{bookId:'alias',content:'已有笔记'},{bookId:'alias',content:'新增笔记'}]};
  assert.deepEqual(await api('restore/preview',data),
    {books:0,notes:1,duplicates:2,conflicts:[],copies:0,stats:0});
  assert.deepEqual(await api('restore',data),{added:1,skipped:2});
  assert.deepEqual((await api(state)).notes.map(n=>n.bookId),['paper','paper']);
});

test('per-book publication status distinguishes the draft, submitted version, prior live build and unknown builds',async t=>{
  const {api,calls,remote,saved}=setup(t);
  const second={id:'two',slug:'two',title:'上次公开的书',public:true};
  await api('restore',{books:[paper,second],notes:[]});
  assert.equal((await api(state)).liveVersion,'');
  assert.deepEqual(calls,[]);
  const first=await api('preview');
  assert.equal(first.bytes,Buffer.byteLength(JSON.stringify(first.books)));
  assert.deepEqual(first.diff,{added:2,changed:0,removed:0});
  assert.deepEqual(first.changes,first.books.map(b=>({kind:'added',slug:b.slug})));
  assert.equal(saved(),undefined);
  assert.deepEqual(await api('releases',confirm(first)),{version:first.version,count:2});
  remote.live=first.version;
  const slugs=first.books.map(b=>b.slug);
  assert.deepEqual(await api('publication-status'),
    {version:first.version,liveVersion:first.version,submitted:slugs,live:slugs,changed:[]});
  const controls=await api(state);
  const [a,b]=controls.books;
  await api('books/'+a.id,{...a,location:'一楼'},200,'PUT');
  await api('books/'+b.id,{...b,public:false},200,'PUT');
  await api('restore',{books:[{id:'three',slug:'three',title:'新书',public:true}],
    notes:[{bookId:a.id,content:'关联笔记'}]});
  const draft=await api('publication-status');
  assert.deepEqual(draft.changed.sort(),['paper','three']);
  assert.deepEqual(draft.submitted,slugs);
  const next=await api('preview');
  assert.deepEqual(next.diff,{added:1,changed:1,removed:1});
  assert.deepEqual(next.changes.find(c=>c.kind==='changed'),
    {kind:'changed',slug:'paper',fields:['location','notes'],old:{location:'',notes:[]}});
  assert.deepEqual(next.changes.find(c=>c.kind==='removed'),{kind:'removed',slug:'two',old:first.books.find(b=>b.slug==='two')});
  assert.deepEqual(next.changes.find(c=>c.kind==='added'),{kind:'added',slug:'three'});
  await api('releases',confirm(next));
  assert.deepEqual(await api('publication-status'),{version:next.version,liveVersion:first.version,
    submitted:next.books.map(b=>b.slug),live:slugs,changed:[]});
  remote.live=hash('expired');
  assert.equal((await api('publication-status')).live,null);
  remote.live='invalid';
  const unknown=await api('publication-status');
  assert.equal(unknown.live,null);
  assert.equal(unknown.liveVersion,'');
  assert.ok(calls.every(c=>c==='version'));
  assert.deepEqual(Object.keys(JSON.parse(saved())).sort(),['books','version']);
});

test('checking draft status never downloads pending covers or sends publication data to Pages',async t=>{
  const {api,calls}=setup(t);
  await api('restore',{books:[{...paper,coverUrl:'https://img1.doubanio.com/view/subject/l/public/s100.jpg'}],notes:[]});
  assert.deepEqual((await api('publication-status')).changed,['paper']);
  assert.deepEqual(calls,['version']);
});

test('private-source confirmation binds to the exact public books for both release and rollback',async t=>{
  const {api,calls,saved}=setup(t);
  const book=shelfBook();
  await api('restore',full([book,paper]));
  const p=await api('preview');
  assert.deepEqual(p.conflicts,[book.slug]);
  for(const confirmPrivate of [undefined,true,[],['paper'],[book.slug,'paper']])
    await api('releases',{...confirm(p),confirmPrivate},409);
  assert.equal(saved(),undefined);
  await api('releases',{...confirm(p),confirmPrivate:p.conflicts});
  assert.doesNotMatch(saved(),/sourcePrivate|wereadSync|lastSuccessAt|confirmPrivate|EXCLUDED|reader-copy|私密想法/);
  const [current]=(await api(state)).books;
  await api('books/'+current.id,{...current,public:false,wereadSync:{sourcePrivate:false}},200,'PUT');
  const next=await api('preview');
  assert.deepEqual(next.conflicts,[]);
  await api('releases',confirm(next));
  const rollback=await api('previous');
  assert.deepEqual(rollback.conflicts,[book.slug]);
  await api('rollback',confirm(rollback),409);
  assert.equal(JSON.parse(saved()).version,next.version);
  await api('rollback',{...confirm(rollback),confirmPrivate:rollback.conflicts});
  assert.equal(JSON.parse(saved()).version,p.version);
  assert.equal((await api(state)).books[0].public,false);
  assert.deepEqual(calls,[]);
});

test('optional GitHub build is requested only for a new confirmed version and never exposes its secret',async t=>{
  const {api,env,calls,remote,saved,safe}=setup(t);
  env.GITHUB_DISPATCH_TOKEN=crypto.randomUUID();
  const logs=[];
  for(const method of ['log','warn','error','info','debug'])
    t.mock.method(console,method,(...args)=>logs.push(inspect(args,{depth:null})));
  await api('restore',{books:[paper],notes:[]});
  const p=await api('preview');
  await api('releases',{...confirm(p),version:'stale'},409);
  assert.deepEqual(calls,[]);
  assert.equal((await api('releases',confirm(p))).build,'requested');
  assert.equal((await api('releases',confirm(await api('preview')))).build,undefined);
  assert.deepEqual(calls,['dispatch']);
  for(const outcome of [403,'error']) {
    remote.dispatch=outcome;
    const [book]=(await api(state)).books;
    await api('books/'+book.id,{...book,location:String(outcome)},200,'PUT');
    const next=await api('preview');
    const result=await api('releases',confirm(next));
    assert.equal(result.build,'unconfirmed');
    assert.equal(JSON.parse(saved()).version,next.version);
    safe(saved());
    safe(await api('export?full=1'));
  }
  remote.dispatch=204;
  const previous=await api('previous');
  assert.equal((await api('rollback',confirm(previous))).build,'requested');
  assert.deepEqual(calls,Array(4).fill('dispatch'));
  safe(logs);
});

test('library rating lookup is restricted to selected stored editions without requiring a WeRead key',async t=>{
  const {api,env,calls,remote}=setup(t);
  delete env.WEREAD_API_KEY;
  const selected={...paper,isbn,location:'PRIVATE',description:'保留书介',review:'我的短评'};
  await api('restore',{books:[selected,{id:'other',title:'另一册',doubanUrl:'https://book.douban.com/subject/456/'},
    {id:'no-id',title:'缺少版本信息'}],notes:[]});
  const initial=await api(state);
  remote.catalog=req=>{
    if(req.url!==subject) return new Response(null,{status:302,headers:{Location:subject}});
    return new Response('<meta property="og:url" content="'+subject+'"><meta property="og:title" content="网络标题">'+
      '<div id="info">作者: 网络作者<br>ISBN: '+isbn+'</div><strong property="v:average">8.9</strong>',
      {headers:{'Content-Type':'text/html'}});
  };
  const result=await api('ratings',{ids:['paper','missing','no-id'],doubanUrl:'https://example.invalid/ignored'});
  assert.equal(result.rated,1);
  assert.equal(result.skipped,2);
  const {books,ratingChecks}=await api(state);
  assert.deepEqual(books[0],{...initial.books[0],doubanUrl:subject,doubanRating:8.9,
    ratingUpdatedAt:new Date(Date.now()+8*3600000).toISOString().slice(0,10),updatedAt:books[0].updatedAt});
  assert.deepEqual(books.slice(1),initial.books.slice(1));
  assert.equal(ratingChecks.length,1);
  assert.equal(ratingChecks[0].bookId,'paper');
  assert.equal(ratingChecks[0].code,'rated');
  assert.doesNotMatch(JSON.stringify(ratingChecks),/PRIVATE|网络标题|我的短评|9780306406157/);
  assert.equal((await api('ratings',{ids:['paper']})).skipped,1);
  assert.deepEqual(calls,['https://book.douban.com/isbn/'+isbn+'/',subject]);
});

test('a pinned library edition is never replaced by a mismatched ISBN or a conflicting concurrent edit',async t=>{
  const {api,env,calls,remote}=setup(t);
  const book={...paper,isbn,doubanUrl:subject};
  await api('restore',{books:[book],notes:[]});
  const [before]=(await api(state)).books;
  let mismatch=true;
  remote.catalog=()=>{
    if(!mismatch) env.DB.raw.prepare('UPDATE books SET payload=? WHERE id=?')
      .run(JSON.stringify({...before,title:'编辑后的书名'}),book.id);
    return new Response('<meta property="og:url" content="'+subject+'"><meta property="og:title" content="纸书">'+
      '<div id="info">ISBN: '+(mismatch?'9787121347962':isbn)+'</div><strong property="v:average">9.1</strong>',
      {headers:{'Content-Type':'text/html'}});
  };
  for(const code of ['mismatch','conflict']) {
    assert.equal((await api('ratings',{ids:[paper.id]})).rated,0);
    const {books,ratingChecks}=await api(state);
    assert.equal(ratingChecks[0].code,code);
    assert.deepEqual(books[0],mismatch?before:{...before,title:'编辑后的书名'});
    mismatch=false;
  }
  assert.deepEqual(calls,[subject,subject]);
});

test('new routes reject anonymous access and invalid rating selections before contacting any provider',async t=>{
  const {api,calls}=setup(t);
  for (const path of ['export?full=1','publication-status']) await api(path,undefined,401,'GET',false);
  for (const path of ['restore/preview','ratings']) await api(path,{},401,'POST',false);
  for (const ids of [[],[{}],['../paper'],['album:a'],['a','b','c','d']]) await api('ratings',{ids},400);
  assert.deepEqual(calls,[]);
});
