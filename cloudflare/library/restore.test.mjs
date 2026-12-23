import assert from 'node:assert/strict';
import test from 'node:test';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

function setup(t) {
  const DB = database('private');
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor), Date.now()+60000);
  t.after(() => DB.raw.close());
  const batches = [], sizes = [];
  const {prepare, batch} = DB;
  DB.prepare = function(sql, args) {
    if (args && /^INSERT INTO (books|notes)/.test(sql)) {
      assert.equal(args.length, 1);
      sizes.push(Buffer.byteLength(args[0]));
    }
    return prepare.call(this, sql, args);
  };
  DB.batch = function(statements) {
    // Only count restore batches, not first-use edition schema setup.
    if (DB.raw.prepare("SELECT 1 FROM sqlite_master WHERE name='editions'").get()) batches.push(statements.length);
    return batch.call(this, statements);
  };
  async function api(path, body, status=200) {
    const req = new Request(site+'/api/'+path, {
      method:body ? 'POST' : 'GET', body:JSON.stringify(body),
      headers:{Cookie:'__Host-library-session='+actor, Origin:site, 'Content-Type':'application/json',
        'X-Library':'1', 'X-CSRF-Token':hash('csrf:'+actor)}
    });
    const res = await admin.fetch(req, {DB, ORIGIN:site});
    assert.equal(res.status, status, path);
    return res.json();
  }
  return {api, batches, sizes, db:DB.raw};
}

const makeBook = i => ({
  id:'b'+i, slug:'s'+i, title:'藏书 '+i, medium:'ebook', description:'中文'.repeat(100),
  source:'weread-shelf', externalId:'item'+i
});

test('large WeRead backup round-trips in one bounded batch, preserving note links and order', async t => {
  const source = setup(t), target = setup(t);
  const books = Array.from({length:2050}, (_,i) => makeBook(i));
  const notes = books.map(({id},i) => ({id:'n'+i, bookId:id, content:'随笔 '+i+' — '+ '读'.repeat(220)}));
  notes.push({id:'loose', content:'独立笔记'});
  const counts = {added:books.length+notes.length, skipped:0};
  assert.deepEqual(await source.api('restore',{books,notes}),counts);
  const backup = await source.api('export');
  assert.equal(backup.checksum, hash(JSON.stringify({books:backup.books, notes:backup.notes})));
  assert.deepEqual(await target.api('restore',backup),counts);
  assert.equal(target.batches.length,1);
  assert.ok(target.batches[0] >= 4 && target.batches[0] < 10);
  assert.equal(target.sizes.length,target.batches[0]);
  assert.ok(target.sizes.every(n=>n <= 1_500_000));
  const copy = await target.api('export');
  assert.deepEqual(copy.books.map(b=>b.externalId),books.map(b=>b.externalId));
  assert.deepEqual(copy.notes.map(n=>[n.bookId,n.content]),notes.map(n=>[n.bookId || '',n.content]));
  assert.equal(target.db.prepare('SELECT book_id FROM notes WHERE id=?').get('loose').book_id,null);
  assert.deepEqual(await target.api('restore',backup),{added:0,skipped:counts.added});
});

test('restore remaps duplicate digital editions without attaching notes to a paper copy', async t => {
  const {api,db} = setup(t);
  const isbn = '9780306406157';
  const digital = {...makeBook(1),isbn};
  await api('restore',{books:[{id:'paper',title:'纸书',isbn},digital],notes:[]});
  const alias = {...digital,id:'other',slug:'other'};
  const notes = [{id:'first',bookId:'other',content:'同一条笔记'},{id:'second',bookId:digital.id,content:'同一条笔记'}];
  assert.deepEqual(await api('restore',{books:[alias],notes}),{added:1,skipped:2});
  const row = db.prepare('SELECT book_id,payload FROM notes').get();
  assert.equal(row.book_id,digital.id);
  assert.equal(JSON.parse(row.payload).bookId,digital.id);
});

test('late SQL failure rolls back all books and earlier groups of notes', async t => {
  const {api,db,batches} = setup(t);
  db.exec(`CREATE TRIGGER reject_last BEFORE INSERT ON notes WHEN NEW.id='reject'
    BEGIN SELECT RAISE(ABORT,'test failure'); END`);
  const notes = Array.from({length:12}, (_,i)=>({id:'note'+i,bookId:'b1',content:'读'.repeat(50000)+i}));
  notes.push({id:'reject',bookId:'b1',content:'last'});
  await api('restore',{books:[makeBook(1)],notes},503);
  assert.equal(batches.length,1);
  assert.ok(batches[0] >= 3);
  assert.equal(db.prepare('SELECT count(*) AS n FROM books').get().n,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM notes').get().n,0);
});

test('checksum, record limits and note validation run before any write', async t => {
  const {api,batches} = setup(t);
  const books = [makeBook(1)];
  await api('restore',{books,notes:[],checksum:hash('tampered')},400);
  await api('restore',{books,notes:[{bookId:'unknown',content:'missing book'}]},400);
  await api('restore',{books:Array(5001).fill(books[0]),notes:[]},400);
  await api('restore',{books,notes:Array(5001).fill({content:'note'})},400);
  await api('books',{books:Array(101).fill({title:'book'})},400);
  await api('notes',{notes:Array(101).fill({content:'note'})},400);
  assert.deepEqual(batches,[]);
});
