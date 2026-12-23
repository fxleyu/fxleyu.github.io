import assert from 'node:assert/strict';
import test from 'node:test';
import admin from './admin.mjs';
import {entryVisibility, selectedPhotoBooks} from './public/books.js';
import {actor, database, hash, site} from './test-support.mjs';

const photo=(title,fields={})=>({chosen:true,book:{title,source:'photo',...fields}});

test('new manual and photo entries default into the next release without opting in old records',()=>{
  assert.equal(entryVisibility({}),true);
  for (const source of ['manual','photo']) {
    assert.equal(entryVisibility({source}),true);
    assert.equal(entryVisibility({source,public:false}),false);
    assert.equal(entryVisibility({source,id:'old'}),false);
    assert.equal(entryVisibility({source,id:'old',public:false}),false);
    assert.equal(entryVisibility({source,id:'old',public:true}),true);
    assert.equal(entryVisibility({source,id:'old',public:'false'}),false);
  }
  for (const source of ['weread-shelf','weread','file','history']) {
    assert.equal(entryVisibility({source}),false);
  }
  assert.equal(entryVisibility({source:'weread',public:true}),false);
  assert.equal(entryVisibility({source:'weread-shelf',id:'linked',public:false}),false);
});

test('batch changes apply to photo and added rows, keeping individual choices and skipping unselected rows',()=>{
  const rows=[photo('甲',{isbn:'0-306-40615-2'}),photo('补录'),photo('乙',{public:false}),
    photo('丙',{public:true}),{...photo('',{isbn:'bad'}),chosen:false}];
  const original=structuredClone(rows);
  const flags=batch=>selectedPhotoBooks(rows,batch).map(b=>b.public);
  assert.deepEqual(flags(true),[true,true,false,true]);
  assert.deepEqual(flags(false),[false,false,false,true]);
  assert.deepEqual(flags(true),[true,true,false,true]);
  assert.equal(selectedPhotoBooks(rows,true)[0].isbn,'9780306406157');
  assert.deepEqual(rows,original);
  rows[4].chosen=true;
  assert.throws(()=>selectedPhotoBooks(rows,false),/书名/);
  rows[4].book.title='丁';
  assert.throws(()=>selectedPhotoBooks(rows,false),/ISBN/);
});

test('an intake batch never republishes a duplicate private copy or writes the live snapshot',async t=>{
  const DB=database('private'), PUBLIC_DB=database('public');
  t.after(()=>{DB.raw.close(); PUBLIC_DB.raw.close();});
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor),Date.now()+60000);
  const insert=async books=>{
    const request=new Request(site+'/api/books',{method:'POST',body:JSON.stringify({books}),headers:{
      Origin:site,'Content-Type':'application/json','X-Library':'1','X-CSRF-Token':hash('csrf:'+actor),
      Cookie:'__Host-library-session='+actor
    }});
    const result=await admin.fetch(request,{DB,PUBLIC_DB,ORIGIN:site});
    assert.equal(result.status,200);
    return result.json();
  };
  const isbn='9780306406157';
  await insert([{title:'原有藏书',isbn,source:'manual',public:false}]);
  const selected=selectedPhotoBooks([photo('重复书',{isbn}),photo('新书'),photo('私藏',{public:false})],true);
  assert.deepEqual(await insert(selected),{added:2,skipped:1});
  const books=DB.raw.prepare('SELECT payload FROM books').all().map(row=>JSON.parse(row.payload));
  assert.deepEqual(Object.fromEntries(books.map(b=>[b.title,b.public])),{'原有藏书':false,'新书':true,'私藏':false});
  assert.equal(PUBLIC_DB.raw.prepare('SELECT * FROM publication').get(),undefined);
});
