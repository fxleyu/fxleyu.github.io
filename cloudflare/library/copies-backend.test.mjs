import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

const isbn = '9780306406157', doubanUrl = 'https://book.douban.com/subject/123/';
const paper = {id:'a',slug:'print',medium:'paper',title:'同名书',isbn,doubanUrl,public:true,location:'书架 A'};
const digital = {id:'b',slug:'digital',medium:'ebook',title:'同名书',isbn,doubanUrl,public:true};
const audio = {id:'c',slug:'audio',medium:'audio',title:'同名书',isbn,doubanUrl,public:false};
const editions = [paper,{...digital,isbn:'9787121347962'},{...audio,isbn:'9787229166922'}];
const selection = rows => ({ids:rows.map(b=>b.id),versions:rows.map(b=>b.updatedAt)});

function setup(t) {
  const DB=database('private'), PUBLIC_DB=database('public');
  const env={DB,PUBLIC_DB,ORIGIN:site};
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  t.after(()=>{DB.raw.close(); PUBLIC_DB.raw.close();});
  async function api(path,body,status=200,method=body?'POST':'GET',headers={}) {
    const request=new Request(site+'/api/'+path,{method,body:JSON.stringify(body),headers:{
      Cookie:'__Host-library-session='+actor,Origin:site,'X-Library':'1','Content-Type':'application/json',
      'X-CSRF-Token':hash('csrf:'+actor), ...headers
    }});
    const res=await admin.fetch(request,env);
    const data=await res.json();
    assert.equal(res.status,status,path+' '+(data.error||''));
    return data;
  }
  const books=async()=> (await api('state?deferLive=1')).books;
  const seed=async(rows=[paper,digital,audio],notes=[])=>{
    assert.equal((await api('restore',{books:rows,notes})).added,rows.length+notes.length);
    return books();
  };
  return {api,DB,env,books,seed};
}

test('manual ISBN and Douban identities are scoped to the medium, including legacy records',async t=>{
  const {api,DB,books,seed}=setup(t);
  await seed([digital]);
  DB.raw.prepare("UPDATE books SET identity=? WHERE id='b'").run(isbn);
  const request={books:[{...paper,workId:crypto.randomUUID()}],includeId:true};
  const result=await api('books',request);
  const original=await books();
  assert.deepEqual(result,{added:1,skipped:0,id:original[1].id});
  assert.equal(original[1].workId,undefined);
  assert.deepEqual(await api('books',request),{added:0,skipped:1});
  assert.deepEqual(await api('books',{books:[digital,{...digital,isbn:''},audio],includeId:true}),{added:1,skipped:2});
  const saved=await books();
  assert.deepEqual(saved.map(b=>b.medium),['ebook','paper','audio']);
  assert.ok(saved.every(b=>!b.workId));
  for(const fields of [{medium:'ebook'},{medium:'ebook',isbn:''}])
    await api('books/'+result.id,{...saved[1],...fields},409,'PUT');
  assert.deepEqual(await books(),saved);
  await api('books/'+result.id,{...saved[1],workId:crypto.randomUUID(),location:'新位置'},200,'PUT');
  assert.equal((await books())[1].workId,undefined);
});

test('associations are authenticated, CSRF protected and require distinct selected IDs and paired versions',async t=>{
  const {api,seed,books}=setup(t);
  const rows=await seed(), valid=selection(rows);
  for(const action of ['books/link','books/unlink']) {
    await api(action,valid,401,'POST',{Cookie:''});
    await api(action,valid,403,'POST',{'X-CSRF-Token':''});
    for (const payload of [null,{},selection([rows[0]]),selection([rows[0],rows[0]]),{...valid,public:true},
      {...valid,versions:['wrong']},{...valid,versions:[1,2,3]},{...valid,ids:['a','b','bad/id']}])
      await api(action,payload,400,'POST');
  }
  await api('books/unlink',valid,409);
  await api('books/link',{...valid,ids:['a','b','absent']},409);
  await api('books/link',{...valid,versions:[...valid.versions.slice(0,2),'stale']},409);
  assert.deepEqual(await books(),rows);
});

test('linking and unlinking touch the entire confirmed set atomically and preserve independent records',async t=>{
  const {api,DB,seed,books}=setup(t);
  const rows=await seed([...editions,{id:'d',title:'其他版本'}]);
  const before=selection(rows.slice(0,2));
  assert.deepEqual(await api('books/link',before),{ok:true});
  await api('books/unlink',before,409);
  const linked=await books();
  assert.ok(linked[0].workId);
  assert.equal(linked[0].workId,linked[1].workId);
  await api('books/link',selection(linked.slice(0,2)),409);
  await api('books/link',selection(linked.slice(1,3)),409);
  await api('books/unlink',selection(linked.slice(1)),409);
  assert.deepEqual(await books(),linked);
  await api('books/link',selection(linked.slice(2)));
  await api('books/link',selection(await books()));
  const merged=await books();
  assert.equal(new Set(merged.map(b=>b.workId)).size,1);
  assert.ok(merged[0].workId);
  await api('books/unlink',selection(merged.slice(0,3)),409);
  DB.raw.exec(`CREATE TRIGGER interrupt BEFORE UPDATE ON books WHEN old.id='c'
    BEGIN SELECT RAISE(ABORT,'test failure'); END`);
  await api('books/unlink',selection(merged),503);
  assert.deepEqual(await books(),merged);
  DB.raw.exec('DROP TRIGGER interrupt');
  for (const i of [2,3,1]) {
    const current=(await books()).filter(b=>b.workId);
    const chosen=current.find(b=>b.id===rows[i].id);
    assert.deepEqual(await api('books/unlink',selection([chosen,...current.filter(b=>b!==chosen)])),{ok:true});
    const after=await books();
    assert.equal(after[i].workId,undefined);
    assert.equal(after.filter(b=>b.workId).length,current.length===2?0:current.length-1);
    assert.ok(after.every(b=>!b.workId||b.workId===merged[0].workId));
  }
  const clean=({updatedAt,...fields})=>fields;
  assert.deepEqual((await books()).map(clean),rows.map(clean));
});

test('only public peers form a public work, preserving note links, releases and withdrawal privacy',async t=>{
  const {api,seed,books}=setup(t);
  const notes=[paper,digital,audio].map(b=>({bookId:b.id,content:'笔记 '+b.slug}));
  const rows=await seed(editions,notes);
  const first=await api('preview');
  assert.ok(first.books.every(b=>!b.workSlug));
  await api('releases',{version:first.version});
  await api('books/link',selection(rows));
  const linked=await books();
  const second=await api('preview');
  assert.deepEqual(second.changes.map(c=>c.fields),[['workSlug'],['workSlug']]);
  assert.equal(second.books.length,2);
  assert.ok(!JSON.stringify(second).includes(linked[0].workId));
  assert.doesNotMatch(JSON.stringify(second),/workId|audio/);
  for (const b of second.books) {
    assert.equal(b.workSlug,'digital');
    assert.equal(b.notes[0].content,'笔记 '+b.slug);
  }
  await api('releases',{version:first.version},409);
  await api('releases',{version:second.version});
  await api('books/b',{...linked[1],public:false,workId:'forged'},200,'PUT');
  assert.equal((await books())[1].workId,linked[0].workId);
  const last=await api('preview');
  assert.equal(last.books.length,1);
  assert.deepEqual(last.books[0],first.books.find(b=>b.slug==='print'));
  assert.doesNotMatch(JSON.stringify(last.books),/workId|workSlug|audio|digital/);
  await api('releases',{version:last.version});
  assert.deepEqual((await api('previous')).books,second.books);
});

test('both backup formats restore groups and notes without linking into existing works',async t=>{
  const source=setup(t);
  const initial=await source.seed(editions,[{bookId:'b',content:'电子版笔记'}]);
  await source.api('books/link',selection(initial));
  for(const path of ['export','export?full=1']) {
    const backup=await source.api(path);
    const original=backup.books[0].workId;
    assert.ok(original && backup.books.every(b=>b.workId===original));
    const target=setup(t);
    const initialTarget=await target.seed([{id:'x',title:'甲'},{id:'y',title:'乙'}]);
    await target.api('books/link',selection(initialTarget));
    const current=await target.books();
    const local=current[0].workId;
    backup.books.forEach(book=>{book.workId=local;});
    const payload={...(backup.format===2?{format:2}:{}),books:backup.books,notes:backup.notes};
    backup.checksum=hash(JSON.stringify(payload));
    assert.equal((await target.api('restore/preview',backup)).books,3);
    assert.deepEqual(await target.books(),current);
    await target.api('restore',backup);
    const combined=await target.books();
    assert.deepEqual(combined.slice(0,2),current);
    assert.ok(combined[2].workId && combined[2].workId!==local);
    assert.ok(combined.slice(2).every(b=>b.workId===combined[2].workId));
    assert.equal((await target.api('export')).notes[0].bookId,'b');
    assert.deepEqual(await target.api('restore',backup),{added:0,skipped:4});
  }
  await source.api('restore',{books:[{...paper,workId:'invalid'}],notes:[]},400);
});

test('WeRead progress sync keeps an explicitly linked electronic copy separate from the paper copy',async t=>{
  const {api,seed,books,env}=setup(t);
  const initial=await seed([paper,{...editions[1],source:'weread-shelf',externalId:'remote'}]);
  await api('books/link',selection(initial));
  const linked=await books();
  env.WEREAD_ENABLED='true';
  env.WEREAD_API_KEY=crypto.randomUUID();
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const {api_name}=JSON.parse(init.body);
    if (api_name==='/shelf/sync') return Response.json({books:[{bookId:'remote',title:'同名书'}]});
    if (api_name==='/book/getprogress') return Response.json({bookId:'remote',book:{progress:42,recordReadingTime:123}});
    throw Error('unexpected API');
  });
  assert.equal((await api('weread/import',{ids:['remote'],updateOnly:true})).updated,1);
  const after=await books();
  assert.equal(after.length,2);
  assert.deepEqual(after[0],linked[0]);
  assert.equal(after[1].workId,linked[0].workId);
  assert.equal(after[1].readingStats.progress,42);
  assert.equal(after[1].status,'reading');
});

const editionRows=db=>db.raw.prepare("SELECT id,isbn FROM editions ORDER BY id").all();
const storedCopies=db=>db.raw.prepare("SELECT identity,payload FROM books ORDER BY rowid").all();

test('one normalized ISBN has one stored edition, distinct copy IDs and independently removable holdings',async t=>{
  const {api,DB,books}=setup(t);
  const request={includeId:true,books:[{...paper,isbn:'0-306-40615-2'}]};
  const first=await api('books',request);
  assert.equal(first.added,1);
  assert.equal(first.skipped,0);
  assert.ok(first.id);
  const [stored]=editionRows(DB);
  assert.equal(stored.isbn,isbn);
  assert.deepEqual(await api('books',{books:[paper,digital,audio]}),{added:2,skipped:1});
  assert.deepEqual(editionRows(DB),[stored]);
  const rows=await books();
  assert.equal(rows.length,3);
  assert.equal(rows[0].id,first.id);
  assert.ok(rows.every(b=>b.isbn===isbn&&!('editionId' in b)));
  for (const row of storedCopies(DB)) {
    assert.doesNotMatch(JSON.stringify(row),new RegExp(isbn));
    const copy=JSON.parse(row.payload);
    assert.ok(!('isbn' in copy));
    assert.equal(copy.editionId,stored.id);
  }
  const visible=(await api('preview')).books;
  assert.equal(visible.length,2);
  assert.ok(visible.every(b=>b.workSlug===visible.map(b=>b.slug).sort()[0]));
  assert.doesNotMatch(JSON.stringify(visible),/editionId|workId|audio/);
  await api('books/link',selection(rows),409);
  await api('books/unlink',selection(rows),409);
  await api('books/'+first.id,null,200,'DELETE');
  assert.deepEqual(editionRows(DB),[stored]);
  assert.equal((await api('preview')).books[0].workSlug,undefined);
  await api('books/'+rows[1].id,{...rows[1],isbn:editions[1].isbn,doubanUrl:''},200,'PUT');
  assert.equal(editionRows(DB).length,2);
  await api('books/'+rows[2].id,{...rows[2],isbn:'',doubanUrl:''},200,'PUT');
  assert.deepEqual(editionRows(DB).map(b=>b.isbn),[editions[1].isbn]);
  const [corrected,empty]=await books();
  assert.equal(corrected.isbn,editions[1].isbn);
  assert.equal(empty.isbn,'');
  const {isbn:omitted,...edit}=corrected;
  await api('books/'+edit.id,{...edit,location:'变更位置'},200,'PUT');
  assert.equal((await books())[0].isbn,omitted);
  await api('books/'+edit.id,null,200,'DELETE');
  assert.deepEqual(editionRows(DB),[]);
});

test('the client cannot redirect a holding by supplying the private edition ID',async t=>{
  const {api,DB,seed,books}=setup(t);
  const [first,second]=await seed(editions.slice(0,2));
  const [a,b]=editionRows(DB);
  await api('books/'+first.id,{...first,editionId:b.id,location:'书房'},200,'PUT');
  assert.equal(JSON.parse(storedCopies(DB)[0].payload).editionId,a.id);
  await api('books/'+second.id,{...second,editionId:a.id,isbn:''},200,'PUT');
  assert.deepEqual((await books()).map(copy=>copy.isbn),[first.isbn,'']);
  assert.deepEqual(editionRows(DB),[a]);
});

test('migration and rollback retain old slugs, notes, external IDs and independent visibility',async t=>{
  const {api,DB,books}=setup(t);
  const original=[{...paper,isbn:'0-306-40615-2'},{...digital,source:'weread-shelf',externalId:'remote'},audio];
  const insert=DB.raw.prepare('INSERT INTO books VALUES (?,?,?,?)');
  original.forEach((b,i)=>insert.run(b.id,b.slug,i===1?'weread:remote':b.medium+':'+b.isbn,
    JSON.stringify({...b,createdAt:'2025-01-01',updatedAt:'2025-01-01'})));
  DB.raw.prepare("INSERT INTO notes VALUES ('n','n','a',?)").run(JSON.stringify({id:'n',bookId:'a',content:'留存'}));
  const originalNotes=DB.raw.prepare("SELECT * FROM notes").all();
  const initial=await books();
  assert.equal(editionRows(DB).length,1);
  assert.deepEqual(initial.map(b=>[b.id,b.slug,b.isbn,b.public]),original.map(b=>[b.id,b.slug,isbn,b.public]));
  const saved=storedCopies(DB);
  assert.equal(saved[1].identity,'weread:remote');
  assert.ok(saved.every(row=>!('isbn' in JSON.parse(row.payload))));
  assert.throws(()=>DB.raw.prepare("UPDATE books SET payload=? WHERE id='a'").run(JSON.stringify({...paper,isbn:''})),/missing edition reference/);
  assert.deepEqual(await books(),initial);
  assert.deepEqual(storedCopies(DB),saved);
  for (const path of ['export','export?full=1']) {
    const target=setup(t);
    const backup=await api(path);
    assert.ok(backup.books.every(b=>b.isbn===isbn&&!('editionId' in b)));
    assert.deepEqual(await target.api('restore',backup),{added:4,skipped:0});
    assert.equal(editionRows(target.DB).length,1);
    assert.deepEqual((await target.books()).map(b=>b.isbn),[isbn,isbn,isbn]);
    assert.equal((await target.api('state?deferLive=1')).notes[0].bookId,paper.id);
  }
  const rollback=readFileSync(new URL('./migrations/rollback/0004_editions.sql',import.meta.url),'utf8');
  DB.raw.exec(rollback);
  DB.raw.exec(rollback);
  assert.ok(storedCopies(DB).every(row=>JSON.parse(row.payload).isbn===isbn));
  assert.deepEqual(await books(),initial);
  assert.deepEqual(editionRows(DB).map(row=>row.isbn),[isbn]);
  assert.deepEqual(DB.raw.prepare("SELECT * FROM notes").all(),originalNotes);
  await api('books/a',null,409,'DELETE');
});

test('failed migration preserves all copies, and retry safely applies the complete upgrade',async t=>{
  const {api,DB,books}=setup(t);
  DB.raw.prepare('INSERT INTO books VALUES (?,?,?,?)').run('a','print',isbn,JSON.stringify(paper));
  const before=storedCopies(DB);
  DB.raw.exec(`CREATE TRIGGER stop_migration BEFORE UPDATE ON books BEGIN SELECT RAISE(ABORT,'test'); END`);
  await api('state?deferLive=1',undefined,503);
  assert.deepEqual(storedCopies(DB),before);
  assert.equal(DB.raw.prepare("SELECT 1 FROM sqlite_master WHERE name='editions'").get(),undefined);
  DB.raw.exec('DROP TRIGGER stop_migration');
  assert.equal((await books())[0].isbn,isbn);
  assert.equal(editionRows(DB).length,1);
});

test('linking and unlinking moves the whole ISBN even for additional copies and rejects partial groups',async t=>{
  const {api,books,seed}=setup(t);
  const first=await seed([paper,editions[2]]);
  await api('books/link',selection(first));
  const linked=await books();
  await api('books',{books:[digital]});
  await api('books/unlink',selection(linked),409);
  const complete=await books();
  assert.ok(complete.every(b=>b.workId===linked[0].workId));
  await api('books/unlink',selection(complete));
  const split=await books();
  assert.ok(split.every(b=>!b.workId));
  await api('books/link',selection(split.slice(0,2)),409);
  const preview=await api('preview');
  assert.equal(preview.books.length,2);
  assert.ok(preview.books.every(b=>b.workSlug==='digital'||b.workSlug===split[2].slug));
});

test('WeRead, concurrent manual inserts and same-ISBN imports cannot create duplicate media',async t=>{
  const {api,DB,env,books}=setup(t);
  await api('export');
  const requests=await Promise.all([1,2].map(()=>api('books',{books:[digital],includeId:true})));
  assert.deepEqual(requests.map(r=>r.added).sort(),[0,1]);
  assert.equal(requests.filter(r=>r.id).length,1);
  const before=await books();
  env.WEREAD_ENABLED='true';
  env.WEREAD_API_KEY=crypto.randomUUID();
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const {api_name}=JSON.parse(init.body);
    if (api_name==='/shelf/sync') return Response.json({books:[{bookId:'remote',title:'微信版',isbn}]});
    if (api_name==='/book/info') return Response.json({bookId:'remote',isbn});
    if (api_name==='/book/getprogress') return Response.json({bookId:'remote',book:{progress:42}});
    if (api_name==='/book/bookmarklist') return Response.json({updated:[]});
    if (api_name==='/review/list/mine') return Response.json({reviews:[]});
    throw Error('unexpected API');
  });
  const submit=()=>api('weread/import',{ids:['remote'],enrich:false,includeReviews:false});
  const result=await submit();
  assert.equal(result.added,0);
  assert.equal(result.skipped,1);
  assert.deepEqual(await books(),before);
  const original=before[0];
  await api('books/'+original.id,{...original,medium:'paper'},200,'PUT');
  assert.equal((await submit()).added,1);
  assert.equal((await submit()).updated,1);
  assert.equal((await books()).length,2);
  assert.equal(editionRows(DB).length,1);
  assert.ok(storedCopies(DB).every(row=>JSON.parse(row.payload).editionId===editionRows(DB)[0].id));
});
