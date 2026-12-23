import assert from 'node:assert/strict';
import test from 'node:test';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

function setup(t) {
  const DB = database('private'), PUBLIC_DB = database('public');
  const env = {DB, PUBLIC_DB, ORIGIN:site};
  t.after(() => {DB.raw.close(); PUBLIC_DB.raw.close();});
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const insert = DB.raw.prepare('INSERT INTO books(id,slug,identity,payload) VALUES(?,?,?,?)');
  function book(id, fields={}) {
    const row = {id, slug:'b-'+id, title:'书 '+id, source:'photo', medium:'paper',
      public:false, createdAt:'2024-01-01T00:00:00.000Z', updatedAt:'2024-01-01T00:00:00.000Z', ...fields};
    insert.run(id,row.slug,'identity-'+id,JSON.stringify(row));
    return row;
  }
  const read = id => JSON.parse(DB.raw.prepare('SELECT payload FROM books WHERE id=?').get(id).payload);
  async function include(body, status=200, headers={}) {
    const req = new Request(site+'/api/books/include',{
      method:'POST', body:JSON.stringify(body), headers:{
        Origin:site, 'Content-Type':'application/json', 'X-Library':'1',
        Cookie:'__Host-library-session='+actor, 'X-CSRF-Token':hash('csrf:'+actor), ...headers
      }
    });
    const res = await admin.fetch(req,env);
    assert.equal(res.status,status);
    assert.match(res.headers.get('Cache-Control'),/no-store/);
    return res.json();
  }
  return {DB,PUBLIC_DB,book,read,include,env};
}

test('including books requires the signed-in owner and a same-origin CSRF-checked POST',async t=>{
  const {book,read,include} = setup(t);
  const before = book('paper'), body = {ids:['paper']};
  await include(body,401,{Cookie:''});
  for (const headers of [{'X-CSRF-Token':''},{Origin:'https://other.invalid'},{'X-Library':''},{'Content-Type':'text/plain'}])
    await include(body,403,headers);
  assert.deepEqual(read(before.id),before);
});

test('invalid, duplicate and oversized selections are rejected before any changes',async t=>{
  const {book,read,include} = setup(t);
  const before = book('valid');
  for (const body of [null,{}, {ids:'valid'}, {ids:[]}, {ids:['valid'],public:false},
      {ids:Array.from({length:5001},(_,i)=>i?'id-'+i:'valid')}])
    await include(body,400);
  for (const bad of ['valid','',null,42,{},['id'],'two words','bad/path','a'.repeat(101)])
    await include({ids:['valid',bad]},400);
  assert.deepEqual(read(before.id),before);
});

test('only the selected books enter the next preview, preserving other data and the live submission',async t=>{
  const {book,read,include,DB,PUBLIC_DB} = setup(t);
  const paper = book('paper',{location:'书房',doubanRating:8.6});
  const digital = book('digital',{source:'weread-shelf',medium:'ebook',externalId:'remote',
    wereadSync:{sourcePrivate:false,thoughts:{status:'ok',count:1}},
    wereadNotes:[{key:hash('idea'),kind:'thought',content:'我的想法'}],
    wereadSharing:{highlights:false,thoughts:true,stats:false},wereadRemoved:[hash('removed')],
    readingStats:{progress:42,readTime:600},statusManual:true});
  const untouched = [book('unselected'),book('included',{public:true}),book('legacy',{source:'weread'}),
    book('private',{source:'weread-shelf',wereadSync:{sourcePrivate:true}})];
  DB.raw.prepare('INSERT INTO notes VALUES(?,?,?,?)').run('note','note','paper','{"content":"笔记"}');
  const old = JSON.stringify({version:'old',books:[]});
  PUBLIC_DB.raw.prepare("INSERT INTO publication VALUES(1,'old',?)").run(old);
  const request = {ids:['paper','digital','included','missing','private','legacy']};
  assert.deepEqual(await include(request),{added:2,skipped:4});
  for (const b of [paper,digital]) {
    const saved = read(b.id);
    assert.ok(Date.parse(saved.updatedAt)>Date.parse(b.updatedAt));
    assert.deepEqual(saved,{...b,public:true,updatedAt:saved.updatedAt});
  }
  for (const b of untouched) assert.deepEqual(read(b.id),b);
  const after = DB.raw.prepare('SELECT * FROM books ORDER BY id').all();
  assert.deepEqual(await include(request),{added:0,skipped:6});
  assert.deepEqual(DB.raw.prepare('SELECT * FROM books ORDER BY id').all(),after);
  assert.equal(DB.raw.prepare('SELECT payload FROM notes').get().payload,'{"content":"笔记"}');
  assert.equal(PUBLIC_DB.raw.prepare('SELECT json FROM publication').get().json,old);
  assert.equal(PUBLIC_DB.raw.prepare('SELECT * FROM previous_publication').get(),undefined);
});

test('numeric and string legacy flags do not bypass privacy or produce numeric public values',async t=>{
  const {book,read,include} = setup(t);
  const rows = [book('zero',{public:0}),book('one',{public:1}),book('text',{public:'false'})];
  const blocked = [book('secret',{wereadSync:{sourcePrivate:1}}),book('ambiguous',{wereadSync:{sourcePrivate:'true'}})];
  assert.deepEqual(await include({ids:[...rows,...blocked].map(b=>b.id)}),{added:3,skipped:2});
  for (const b of rows) assert.equal(read(b.id).public,true);
  for (const b of blocked) assert.deepEqual(read(b.id),b);
});

test('the preview picks up selected books, locations and linked notes and honors sharing opt-outs',async t=>{
  const {book,include,DB,PUBLIC_DB,env} = setup(t);
  const a = book('paper',{location:'书架 A'});
  const b = book('digital',{source:'weread-shelf',medium:'ebook',wereadSharing:{thoughts:true,highlights:false,stats:false},
    wereadNotes:[{kind:'thought',content:'有趣'},{kind:'highlight',quote:'未分享的划线'}],readingStats:{progress:80}});
  book('other');
  DB.raw.prepare('INSERT INTO notes VALUES(?,?,?,?)').run('n','n',a.id,JSON.stringify({bookId:a.id,content:'手记'}));
  assert.deepEqual(await include({ids:[a.id,b.id]}),{added:2,skipped:0});
  const response = await admin.fetch(new Request(site+'/api/preview',{headers:{Cookie:'__Host-library-session='+actor}}),env);
  assert.equal(response.status,200);
  const {books} = await response.json();
  assert.deepEqual(books.map(row=>row.slug),[a.slug,b.slug]);
  assert.equal(books[0].location,a.location);
  assert.deepEqual(books.flatMap(row=>row.notes.map(n=>n.content)),['手记','有趣']);
  assert.equal(PUBLIC_DB.raw.prepare('SELECT * FROM publication').get(),undefined);
});

test('a selection spanning multiple library pages uses one conditional update for up to 5000 IDs',async t=>{
  const {book,read,include,DB} = setup(t);
  const ids = Array.from({length:5000},(_,i)=>book('id-'+i).id);
  const prepare = t.mock.method(DB,'prepare');
  assert.deepEqual(await include({ids}),{added:5000,skipped:0});
  assert.equal(prepare.mock.calls.filter(({arguments:[sql,args]})=>!args && /^UPDATE books/.test(sql)).length,1);
  for (const i of [0,47,48,49,4999]) assert.equal(read(ids[i]).public,true);
});

test('a failed update cannot leave a partially changed selection',async t=>{
  const {book,read,include,DB} = setup(t);
  const before = [book('first'),book('last')];
  DB.raw.exec(`CREATE TRIGGER stop_update BEFORE UPDATE ON books WHEN old.id='last'
    BEGIN SELECT RAISE(ABORT,'simulated failure'); END;`);
  await include({ids:before.map(b=>b.id)},503);
  for (const b of before) assert.deepEqual(read(b.id),b);
});
