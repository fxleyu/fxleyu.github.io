import test from 'node:test';
import assert from 'node:assert/strict';
import { sign, generateKeyPairSync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import admin from './admin.mjs';
import snapshot from './snapshot.mjs';
import vision from './vision.mjs';
import { pullLibrary } from '../../scripts/pull-library.mjs';

import {database, hash, site, actor, migration} from './test-support.mjs';

const snapshotSite='https://fxleyu-library-snapshot.fxleyu.workers.dev';
const remote='https://img1.doubanio.com/view/subject/l/public/s100.jpg';
const bytes = id => Buffer.from([255,216,255,0,1,id,255,217]);
const jpgPath = id => '/library/covers/'+hash(bytes(id))+'.jpg';
const upload = id=>'data:image/jpeg;base64,'+bytes(id).toString('base64');
const opts={
  ACTIONS_ID_TOKEN_REQUEST_URL:'https://test.actions.githubusercontent.com/oidc',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN:'test-runner',
  GITHUB_REPOSITORY_ID:'82434276',GITHUB_REF:'refs/heads/master',
  GITHUB_WORKFLOW_REF:'fxleyu/fxleyu.github.io/.github/workflows/pages.yml@refs/heads/master',
  GITHUB_EVENT_NAME:'workflow_dispatch'
};
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwks={keys:[{...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'}]};
const encode = x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function job(overrides={}) {
  const now=Math.floor(Date.now()/1000);
  const input=encode({alg:'RS256',kid:'test'})+'.'+encode({
    iss:'https://token.actions.githubusercontent.com',aud:'fxleyu-library',sub:'repo:fixture',
    repository_id:opts.GITHUB_REPOSITORY_ID,ref:opts.GITHUB_REF, workflow_ref:opts.GITHUB_WORKFLOW_REF,
    event_name:opts.GITHUB_EVENT_NAME,iat:now,exp:now+180,nbf:now-1,...overrides});
  return input+'.'+sign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url');
}
function setup(t) {
  const DB=database('private');
  const PUBLIC_DB=database('public');
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const env={DB,PUBLIC_DB,ORIGIN:site};
  const requests=[], unexpected=[];
  const settings={art:bytes(1),images:new Map()};
  const token=job();
  t.mock.method(globalThis,'fetch',async (url, init) => {
    const req=new Request(url, init);
    const u=new URL(req.url);
    const auth=req.headers.get('Authorization');
    requests.push(u.pathname);
    if(req.url==='https://token.actions.githubusercontent.com/.well-known/jwks') return Response.json(jwks);
    if(req.url===opts.ACTIONS_ID_TOKEN_REQUEST_URL+'?audience=fxleyu-library' && auth==='Bearer test-runner') return Response.json({value:token});
    if(u.origin===snapshotSite && auth==='Bearer '+token && req.redirect==='error') return snapshot.fetch(req,{PUBLIC_DB});
    if(req.url===remote && !auth) return new Response(settings.art,{headers:{'Content-Type':'image/jpeg'}});
    if(!auth && settings.images.has(req.url)) return new Response(settings.images.get(req.url),{headers:{'Content-Type':'image/jpeg'}});
    if(u.origin==='https://fxleyu.github.io' && u.pathname==='/library/version.json' && !auth) return Response.json({version:settings.live});
    unexpected.push(u.pathname);
    throw new Error('Offline fixture: unhandled fetch');
  });
  t.after(()=>{ DB.raw.close();PUBLIC_DB.raw.close();assert.deepEqual(unexpected,[]); });
  const api=async (path,body,status=200,method=body?'POST':'GET')=>{
    const req=new Request(site+'/api/'+path,{method,body:body && JSON.stringify(body),headers:{
      Origin:site,'Content-Type':'application/json','X-Library':'1','X-CSRF-Token':hash('csrf:'+actor),
      Cookie:'__Host-library-session='+actor
    }});
    const res=await admin.fetch(req,env);
    const data=await res.json();
    assert.equal(res.status,status,path+': '+(data.error||res.status));
    return data;
  };
  const fetchRelease=(path,auth=token)=>snapshot.fetch(new Request(snapshotSite+'/release/'+path,{headers:auth?{Authorization:'Bearer '+auth}:{}}),{PUBLIC_DB});
  const publish=async(rollback=false)=>{
    const p=await api(rollback?'previous':'preview');
    const r=await api(rollback?'rollback':'releases',{baseVersion:p.baseVersion,version:p.version});
    assert.equal(r.version,p.version);
    const data=await pullLibrary(opts);
    const holdings=data.books.flatMap(({copies,...first})=>[first,...(copies||[]).map(c=>({...c,isbn:first.isbn}))]);
    assert.deepEqual({version:data.version,books:holdings},{version:p.version,books:p.books});
    return data;
  };
  return {api,env,requests,settings,publish,fetchRelease,db:PUBLIC_DB.raw};
}
function seed(db,books) {
  const version=hash(JSON.stringify(books));
  db.prepare("INSERT OR REPLACE INTO publication VALUES(1,?,?)").run(version, JSON.stringify({books,version}));
  return version;
}
const sample = JSON.parse(readFileSync(new URL('../../scripts/fixtures/library-legacy.json',import.meta.url),'utf8')).books;
const book={title:'Test',slug:'a',public:true,id:'a',medium:'audio',location:'Shelf A',coverUrl:remote,externalId:'DO-NOT-SHARE'};
const note={bookId:'a',chapter:'I',content:'text',quote:'quote',tags:['tag'],title:'title',kind:'thought'};
test('one ISBN reaches Pages once with independent covers and notes, excluding unpublished holdings', async t=>{
  const {api,publish,db,fetchRelease}=setup(t);
  const copies=['paper','ebook','audio'].map((medium,i)=>({
    id:medium,slug:medium,medium,title:'同一本书',isbn:i===1?'0-306-40615-2':'9780306406157',public:i!==2,
    coverUrl:upload(i+1),createdAt:'2026-01-0'+(3-i)
  }));
  await api('restore',{books:copies,notes:copies.map(b=>({...note,bookId:b.id,content:b.id}))});
  const {books}=await publish();
  assert.equal(books.length,1);
  const [edition]=books;
  const [child]=edition.copies;
  assert.equal(edition.isbn,'9780306406157');
  assert.equal(child.workSlug,edition.workSlug);
  assert.equal(child.isbn,undefined);
  assert.equal(child.coverUrl,jpgPath(2));
  assert.equal(edition.coverUrl,jpgPath(1));
  assert.equal(edition.notes[0].content,'paper');
  assert.equal(child.notes[0].content,'ebook');
  assert.doesNotMatch(JSON.stringify(books),/audio|workId|editionId/);
  assert.deepEqual((await api('publication-status')).changed,[]);
  assert.deepEqual((await api('preview')).changes,[]);
  const digital=(await api('state?deferLive=1')).books.find(b=>b.medium==='ebook');
  await api('books/ebook',{...digital,public:false},200,'PUT');
  const remaining=(await publish()).books;
  assert.equal(remaining.length,1);
  assert.doesNotMatch(JSON.stringify(remaining),/ebook|audio|workSlug/);
  assert.deepEqual((await publish(true)).books,books);
  const {copies:extra,...primary}=edition;
  for (const invalid of [[primary],[{...child,isbn:edition.isbn}],
    [primary,{...child,isbn:edition.isbn}],[{...edition,copies:[]}],
    [primary,{...child,isbn:'0-306-40615-2'}],
    ...[{isbn:edition.isbn},{workSlug:'private'},{workId:'private'},{slug:primary.slug},{copies:[child]}]
      .map(fields=>[{...edition,copies:[{...child,...fields}]}])]) {
    seed(db,invalid);
    assert.equal((await fetchRelease('catalog')).status,503);
  }
});
test('migrations can be reapplied without losing data or breaking note constraints',async t=>{
  const {api,env,db}=setup(t);
  await api('restore',{books:[book],notes:[note]});
  const version=seed(db,sample);
  env.DB.raw.exec(migration('private'));
  db.exec(migration('public'));
  assert.equal(db.prepare('SELECT version FROM publication').get().version,version);
  assert.deepEqual(await api('notes',{notes:[note]}),{added:0,skipped:1});
  await api('books/a',null,409,'DELETE');
  assert.equal((await api('preview')).books[0].notes.length,1);
});
test('signed-out visitors see the login page and cannot fetch admin assets',async t=>{
  const {env,requests}=setup(t);
  env.ASSETS={fetch:t.mock.fn(()=>new Response('private asset'))};
  const page=await admin.fetch(new Request(site+'/'),env);
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-type'),/^text\/html/);
  assert.match(await page.text(),/href="\/auth\/login"/);
  const script=await admin.fetch(new Request(site+'/admin.js'),env);
  assert.equal(script.status,401);
  assert.ok((await script.json()).error);
  for(const response of [page,script]) assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal(env.ASSETS.fetch.mock.callCount(),0);
  assert.deepEqual(requests,[]);
});
test('only the six intended static files are served after login, without rewriting the preview', async t => {
  const {env} = setup(t);
  const files = ['admin.css', 'admin.js', 'books.js', 'common.js', 'index.html', 'reading.js'];
  const dir = new URL('./public/', import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), files);
  const read = name => readFileSync(new URL(name, dir), 'utf8');
  env.ASSETS = {fetch: req => new Response(read(new URL(req.url).pathname.slice(1) || 'index.html'))};
  const headers = {Cookie: '__Host-library-session=' + actor};
  for (const file of ['', ...files]) {
    const res = await admin.fetch(new Request(site + '/' + file, {headers}), env);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /no-store/);
    assert.ok(await res.text() === read(file || 'index.html'), file);
  }
  assert.equal(read('admin.js').split('位置和关联笔记会随书公开。').length, 2);
  assert.equal((await admin.fetch(new Request(site + '/admin.mjs', {headers}), env)).status, 404);
});
test('provider credentials stay out of the client state, backup and published release', async t => {
  const {api, env, publish} = setup(t);
  env.WEREAD_ENABLED = 'true';
  assert.equal((await api('state')).weread, false);
  await api('weread/shelf', {}, 503);
  const names = ['WEREAD_API_KEY', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'];
  for (const name of names) env[name] = crypto.randomUUID();
  await api('restore', {books: [book], notes: [note]});
  const state = await api('state');
  assert.equal(state.weread, true);
  for (const obj of [state, await api('export'), await api('preview'), await publish()]) {
    const text = JSON.stringify(obj);
    for (const name of names) assert.ok(!text.includes(env[name]), name);
  }
});
test('vision refuses valid requests without OPENAI_API_KEY before contacting the provider',async t=>{
  const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('Unexpected network call')});
  for(const [path,payload] of [
    ['recognize',{image:upload(1)}],
    ['research',{queries:[{title:'Test'}]}],
    ['describe',{books:[{title:'Test'}]}]
  ]) {
    const request=new Request('https://internal/'+path,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
    });
    const response=await vision.fetch(request,{});
    assert.equal(response.status,503,path);
    assert.ok((await response.json()).error);
    assert.match(response.headers.get('cache-control'),/no-store/);
  }
  assert.equal(network.mock.callCount(),0);
});
test('legacy 15-field catalog and unchanged schedule', async t=>{
  const {db,settings,requests}=setup(t);
  assert.equal(Object.keys(sample[0]).length,15);
  settings.live=seed(db,sample);
  assert.deepEqual(await pullLibrary(opts),{version:settings.live,books:sample});
  requests.length=0;
  assert.equal(await pullLibrary({...opts,GITHUB_EVENT_NAME:'schedule'}),null);
  assert(!requests.includes('/release/catalog'));
});
test('18 fields, approved books only, note linkage, deduplication and thumbnails',async t=>{
  const {api,settings,env,db,requests,publish}=setup(t);
  const books=[book,{title:'Two',id:'b',public:true,coverUrl:remote},{title:'Three',id:'c',public:true,coverUrl:upload(2)},
    {title:'Hidden',id:'d',public:false,coverUrl:upload(3)},{title:'Local',id:'e',public:true,coverUrl:'/img/library/123.svg'}];
  const notes=[{...note,sourceUrl:'https://fixture.invalid/DO-NOT-SHARE',externalId:'DO-NOT-SHARE'},
    {bookId:'d',content:'DO-NOT-SHARE'},{content:'DO-NOT-SHARE'}];
  await api('restore',{books,notes});
  env.DB.raw.exec(`INSERT INTO books SELECT 'other','other','other',json_set(payload,'$.source','weread','$.title','DO-NOT-SHARE','$.slug','other') FROM books WHERE id='a';
    INSERT INTO notes SELECT 'other','other','a',json_set(payload,'$.source','weread','$.content','DO-NOT-SHARE') FROM notes WHERE book_id='a'`);
  const preview=await api('preview');
  assert.equal(db.prepare('SELECT count(*) AS n FROM publication_covers').get().n,0);
  assert.equal(preview.books.length,4);
  assert(preview.books.every(b=>Object.keys(b).length===18));
  assert(!/DO-NOT-SHARE|doubanio|base64/.test(JSON.stringify(preview)));
  const a=preview.books.find(b=>b.slug==='a');
  assert.equal(a.medium,'audio'); assert.equal(a.location,'Shelf A'); assert.equal(a.coverUrl,jpgPath(1));
  const {bookId,...exposed}=note;
  assert.deepEqual(a.notes,[exposed]); assert(preview.books.filter(b=>b!==a).every(b=>b.notes.length===0));
  assert.equal(preview.books.filter(b=>b.coverUrl===jpgPath(1)).length,2);
  assert.equal(preview.books.find(b=>b.title==='Three').coverUrl,jpgPath(2));
  const data=await publish();
  assert.equal(requests.filter(p=>p.startsWith('/release/covers/')).length,2);
  assert.equal(db.prepare('SELECT count(*) n FROM publication_covers').get().n,2);
  assert.equal(requests.filter(p=>p.endsWith('/s100.jpg')).length,3);
  settings.art=null;
  assert.deepEqual(await publish(),data);
  assert.equal(requests.filter(p=>p.endsWith('/s100.jpg')).length,3);
});
test('Pages pulls shared WeRead notes and statistics only from confirmed releases',async t=>{
  const {api,env,publish}=setup(t);
  const linked={...book,source:'weread-shelf',medium:'ebook',externalId:'ebook1',coverUrl:'',
    wereadSharing:{highlights:true,thoughts:true,stats:true}};
  await api('restore',{books:[linked],notes:[note]});
  const key=hash('line');
  const reading={readingStats:{progress:35,readTime:152},wereadNotes:[
    {key,kind:'highlight',quote:'划线片段',chapter:'第一章',content:''},
    {key:hash('idea'),kind:'thought',quote:'',chapter:'第二章',content:'章节感想'}]};
  env.DB.raw.prepare('UPDATE books SET payload=json_patch(payload,?) WHERE id=?').run(JSON.stringify(reading),linked.id);
  const before=await publish();
  const {notes}=before.books[0];
  assert.equal(notes.length,4);
  assert.match(JSON.stringify(notes),/35%/);
  assert.ok(notes.some(n=>n.quote==='划线片段'));
  assert.ok(notes.some(n=>n.content==='章节感想'));
  assert.ok(!JSON.stringify(before).includes(key));
  await api('books/a',{...linked,removeWereadNotes:[key],deleteReadingStats:true,
    wereadSharing:{...linked.wereadSharing,thoughts:false}},200,'PUT');
  assert.deepEqual(await pullLibrary(opts),before);
  const after=await publish();
  assert.deepEqual(after.books[0].notes,[notes[0]]);
  assert.equal(notes[0].content,note.content);
});
test('rollback restores only the selected release, purges unreferenced art and supports 15-field history',async t=>{
  const {api,db,publish,fetchRelease}=setup(t);
  const old=seed(db,sample);
  await api('restore',{books:[book],notes:[note]});
  const a=await publish();
  assert.equal((await publish(true)).version,old);
  const asset=id=>fetchRelease('covers/'+jpgPath(id).split('/').at(-1));
  assert.equal((await asset(1)).status,404);
  assert.deepEqual(await publish(true),a);
  await api('books/a',{...book,coverUrl:upload(2)},200,'PUT');
  const b=await publish();
  assert.equal((await asset(1)).status,404);
  assert.equal((await asset(2)).status,200);
  assert.deepEqual(await publish(true),a);
  assert.equal((await asset(2)).status,404);
  assert.deepEqual(await publish(true),b);
  await api('books/a',{...book,coverUrl:upload(3)},200,'PUT');
  await publish();
  assert.deepEqual(db.prepare('SELECT path FROM publication_covers').all().map(row=>row.path).sort(),[jpgPath(2),jpgPath(3)].sort());
});
test('changed, invalid or oversized cover cannot change the catalog; SQL failure rolls back',async t=>{
  const {api,db,settings,publish}=setup(t);
  const old=seed(db,sample);
  await api('restore',{books:[book],notes:[]});
  const preview=await api('preview');
  settings.art=bytes(2);
  await api('releases',preview,409);
  settings.art=Buffer.from('not an image');
  await api('preview',undefined,422);
  settings.art=Buffer.concat([bytes(1),Buffer.alloc(2000000)]);
  await api('preview',undefined,422);
  settings.art=bytes(1);
  await publish();
  await api('books/a',{...book,coverUrl:upload(3)},200,'PUT');
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON publication_covers BEGIN SELECT RAISE(ABORT, 'test failure'); END");
  await api('releases',await api('preview'),503);
  assert.equal((await pullLibrary(opts)).version,preview.version);
  assert.equal(db.prepare('SELECT version FROM previous_publication').get().version,old);
});
test('49 to 98 books: staged covers stay private, survive retries and roll back with the catalog',async t=>{
  const {api,env,db,settings,publish,fetchRelease}=setup(t);
  const previous=seed(db,sample);
  const rows=Array.from({length:98},(_,i)=>{
    const entry={id:'b'+i,slug:'b'+i,title:'Book '+i,description:'书'.repeat(330),public:true};
    if(i<49) return {...entry,coverUrl:i<43?upload(i):''};
    if(i>=95) return entry;
    const coverUrl=remote.replace('s100.jpg','s'+i+'.jpg');
    const art=Buffer.alloc(i===73?1_000_001:50_000,i);
    art.set([255,216,255]);
    art.set([255,217],art.length-2);
    settings.images.set(coverUrl,art);
    return {...entry,coverUrl};
  });
  const staged=()=>db.prepare('SELECT count(*) AS n FROM publication_cover_stage').get().n;
  const stored=()=>db.prepare('SELECT count(*) AS n FROM publication_covers').get().n;
  const backup=()=>db.prepare('SELECT version FROM previous_publication').get().version;
  await api('restore',{books:rows.slice(0,49),notes:[]});
  const original=await publish();
  assert.equal(original.books.length,49);
  assert.equal(stored(),43);
  await api('restore',{books:rows.slice(49),notes:[]});
  const draft=await api('preview');
  assert.deepEqual(draft.diff,{added:49,changed:0,removed:0});
  assert.deepEqual(draft.coverPlan,{count:46,bytes:3_250_001,batches:4});
  assert.equal(draft.books.filter(b=>b.coverUrl).length,89);
  const body={baseVersion:draft.baseVersion,version:draft.version};
  const checkOriginal=async()=>{
    assert.equal(staged(),0);
    assert.equal(stored(),43);
    assert.equal(backup(),previous);
    assert.deepEqual(await pullLibrary(opts),original);
  };
  assert.equal(stored(),43);
  assert.equal(backup(),previous);

  // Measure actual binary bindings, independent of statement order and SQL formatting.
  const sizes=new WeakMap(), batches=[];
  const prepare=env.PUBLIC_DB.prepare.bind(env.PUBLIC_DB);
  t.mock.method(env.PUBLIC_DB,'prepare',(sql,args=[])=>{
    const statement=prepare(sql,args);
    sizes.set(statement,args.filter(v=>v instanceof Uint8Array).map(v=>v.byteLength));
    return statement;
  });
  const batch=env.PUBLIC_DB.batch.bind(env.PUBLIC_DB);
  let duringFailure;
  t.mock.method(env.PUBLIC_DB,'batch',async statements=>{
    const blobs=statements.flatMap(stmt=>sizes.get(stmt)||[]);
    if(blobs.length) {
      batches.push(blobs);
      if(!duringFailure && batches.length===2) {
        const {path}=db.prepare('SELECT path FROM publication_cover_stage LIMIT 1').get();
        const response=await fetchRelease('covers/'+path.split('/').at(-1));
        duringFailure={staged:staged(),stored:stored(),status:response.status};
        throw new Error('offline staging failure');
      }
    }
    return batch(statements);
  });
  const errors=[];
  t.mock.method(console,'error',message=>errors.push(JSON.parse(message)));
  const aborted=await api('releases',body,503);
  assert.match(aborted.error,/第 2 \/ 4 批封面暂存失败/);
  assert.match(errors[0].ref,/^[0-9a-f]{8}$/);
  assert.ok(aborted.error.includes(errors[0].ref));
  assert.deepEqual(errors,[{event:'library.release',ref:errors[0].ref,step:'stage',batch:2,
    reason:'database',...draft.coverPlan}]);
  assert.equal(batches.length,2);
  assert.deepEqual(duringFailure,{staged:batches[0].length,stored:43,status:404});
  await checkOriginal();

  // A lost staged image must not turn into a release with a broken cover.
  db.exec(`CREATE TRIGGER lose_cover AFTER INSERT ON publication_cover_stage
    WHEN length(NEW.bytes)>1000000 BEGIN
      DELETE FROM publication_cover_stage WHERE token=NEW.token AND path=NEW.path;
    END`);
  await api('releases',body,409);
  db.exec('DROP TRIGGER lose_cover');
  await checkOriginal();

  db.exec("CREATE TRIGGER fail_promotion BEFORE INSERT ON publication_covers BEGIN SELECT RAISE(ABORT,'promotion failed'); END");
  const failed=await api('releases',body,503);
  assert.equal(errors[1].step,'commit');
  assert.ok(failed.error.includes(errors[1].ref));
  assert.doesNotMatch(JSON.stringify([aborted,failed,errors]),/offline staging failure|promotion failed|Book \d|https:|SELECT/i);
  db.exec('DROP TRIGGER fail_promotion');
  await checkOriginal();

  batches.length=0;
  assert.equal((await api('releases',body)).count,98);
  assert.deepEqual(batches.flat().sort((a,b)=>a-b),[...Array(45).fill(50_000),1_000_001]);
  assert.ok(batches.every(b=>b.length===1 || b.reduce((sum,n)=>sum+n,0)<=1_000_000));
  assert.equal(staged(),0);
  assert.equal(stored(),89);
  assert.equal(backup(),original.version);
  assert.deepEqual((await pullLibrary(opts)).books,draft.books);
  batches.length=0;
  await api('releases',body,409);
  await api('releases',{version:draft.version,baseVersion:draft.version});
  assert.deepEqual(batches,[]);
  assert.equal(backup(),original.version);
  assert.deepEqual(await publish(true),original);
  assert.equal(staged(),0);
  const newPath=draft.books.find(b=>b.slug==='b73').coverUrl;
  assert.equal((await fetchRelease('covers/'+newPath.split('/').at(-1))).status,404);
  assert.equal((await publish(true)).version,draft.version);
});
test('manifest, catalog and cover routes require trusted Actions identity',async t=>{
  const {api,publish,fetchRelease}=setup(t);
  await api('restore',{books:[book],notes:[]}); await publish();
  for(const path of ['manifest','catalog','covers/'+jpgPath(1).split('/').at(-1)]) {
    for(const auth of [null,'bad',job({aud:'other'}),job({event_name:'pull_request'}),job({ref:'refs/heads/other'}),job({repository_id:'0'}),job({exp:1})]) {
      assert.equal((await fetchRelease(path,auth)).status,403);
    }
    assert.equal((await fetchRelease(path)).status,200);
  }
});
test('invalid catalog rejected; missing or corrupt released image stops the pull',async t=>{
  const {api,db,publish,fetchRelease}=setup(t);
  await api('restore',{books:[book],notes:[note]});
  const {books}=await publish();
  db.prepare('UPDATE publication_covers SET bytes=?').run(bytes(2));
  await assert.rejects(pullLibrary(opts),/Invalid cover/);
  db.exec('DELETE FROM publication_covers');
  await assert.rejects(pullLibrary(opts),/Release request failed/);
  for(const b of [{...books[0],extra:'private'},{...books[0],notes:[note]},{...books[0],medium:'invalid'}]) {
    seed(db,[b]); assert.equal((await fetchRelease('catalog')).status,503);
  }
});
test('44-book legacy fixture upgrades after restore with a mix of local and remote assets',async t=>{
  const {api,db,publish}=setup(t);
  // Older public databases created before cover support have no cover table.
  db.exec('DROP TABLE publication_covers');
  seed(db,sample);
  const records=sample.map((item,index)=>({...item,id:'id-'+index,source:'history',public:true,
    ...(index<3 ? {coverUrl:remote} : {})}));
  const result=await api('restore',{books:records,notes:[]});
  assert.equal(result.added,44);
  await api('preview');
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='publication_covers'").get().n,0);
  const data=await publish();
  assert.deepEqual(data.books.map(b=>b.slug),sample.map(b=>b.slug));
  assert(data.books.every(b=>Object.keys(b).length===18 && b.medium==='paper' && b.location==='' && !b.notes.length));
  assert(data.books.slice(0,3).every(b=>b.coverUrl===jpgPath(1)));
  assert.equal(data.books[3].coverUrl,sample[3].coverUrl);
  assert.equal(db.prepare('SELECT count(*) n FROM publication_covers').get().n,1);
});
