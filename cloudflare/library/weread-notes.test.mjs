import assert from 'node:assert/strict';
import test from 'node:test';
import admin from './admin.mjs';
import {actor, database, hash, site} from './test-support.mjs';

const shelf = '/user/notebooks';
const highlights = '/book/bookmarklist';
const mine = '/review/list/mine';
const link = 'https://weread.qq.com/web/reader/example';

function setup(t) {
  const DB = database('private');
  DB.raw.prepare('INSERT INTO sessions VALUES(?,?)').run(hash(actor), Date.now()+60000);
  const env = {DB,ORIGIN:site,WEREAD_ENABLED:'true',WEREAD_API_KEY:crypto.randomUUID()};
  const calls = [], unexpected = [];
  const replies = {
    [shelf]: [{books:[]}],
    [highlights]: [{updated:[]}],
    [mine]: [{reviews:[]}]
  };
  t.mock.method(globalThis,'fetch',async (url,init) => {
    const request = new Request(url,init);
    if (request.url==='https://i.weread.qq.com/api/agent/gateway' && request.method==='POST' &&
        request.redirect==='manual' && request.headers.get('Authorization')==='Bearer '+env.WEREAD_API_KEY) {
      const {skill_version,...call} = await request.json();
      calls.push(call);
      if (skill_version==='1.0.7' && Object.hasOwn(replies,call.api_name)) {
        const data = replies[call.api_name].shift();
        if (data) return Response.json({data});
      }
    }
    unexpected.push(new URL(request.url).pathname);
    throw Error('Unexpected gateway call');
  });
  t.after(() => {
    assert.deepEqual(unexpected,[]);
    for (const table of ['books','notes']) assert.equal(DB.raw.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
    DB.raw.close();
  });
  async function api(path,body={},status=200,loggedIn=true) {
    const headers=loggedIn ? {Cookie:'__Host-library-session='+actor,Origin:site,'Content-Type':'application/json',
      'X-Library':'1','X-CSRF-Token':hash('csrf:'+actor)} : {};
    const request = new Request(site+'/api/weread/'+path,{method:'POST',headers,body:JSON.stringify(body)});
    const res=await admin.fetch(request,env);
    assert.equal(res.status,status);
    assert.match(res.headers.get('cache-control'),/no-store/);
    const result=await res.json();
    assert.ok(!JSON.stringify(result).includes(env.WEREAD_API_KEY));
    return result;
  }
  return {api,calls,replies,env};
}

test('notebooks use lastSort, keep bookmark-only books, and never fetch unselected notes',async t=>{
  const {api,calls,replies}=setup(t);
  const row={bookId:17,book:{title:'Only bookmarks'},bookmarkCount:3,sort:123};
  replies[shelf]=[
    {books:[row],hasMore:1},
    {books:[row,{book:{bookId:'two',title:'Second',readerLink:link},noteCount:2,reviewCount:1}]}
  ];
  const {books,total}=await api('notebooks');
  assert.equal(total,2);
  assert.equal(books[0].externalId,'17');
  assert.equal(books[0].totalNoteCount,3);
  assert.equal(books[0].sourceUrl,'');
  assert.equal(books[1].sourceUrl,link);
  assert.deepEqual(calls,[{api_name:shelf,count:100},{api_name:shelf,count:100,lastSort:123}]);
  replies[highlights]=[{updated:[{type:0,markText:'bookmark'}]}];
  assert.deepEqual(await api('notes',{bookId:'17'}),{notes:[]});
  assert.deepEqual(calls.slice(2),[{api_name:highlights,bookId:'17'},{api_name:mine,bookid:'17',count:100}]);
});

test('selected book uses mine pagination, deduplicates notes and merges chapters in reading order',async t=>{
  const {api,calls,replies}=setup(t);
  const bookId='chosen';
  const line={type:1,chapterUid:8,range:'100-108',markText:'Later highlight',bookmarkId:9,createTime:1700000000};
  const thought={bookId,reviewId:'r1',chapterUid:8,range:'9-10',chapterName:'Explicit name',
    createTime:'1700000001',content:'Earlier thought',abstract:'Source',star:-1,readerLink:link};
  replies[highlights]=[{
    book:{bookId,title:'Example'},chapters:[{chapterUid:8,chapterIdx:2,title:'Second'}],
    updated:[line,line,{type:0,markText:'EXCLUDED bookmark'},
      {bookId:'other',type:1,markText:'EXCLUDED other book'},
      {type:1,chapterIdx:1,chapterName:'First',range:'200-210',markText:'First highlight'}],
    popular:[{markText:'EXCLUDED popular'}]
  }];
  replies[mine]=[
    {reviews:[{review:thought,comments:[{content:'EXCLUDED reply'}]},
      {review:{bookId:'other',content:'EXCLUDED other book'}},
      {bookId:'other',review:{content:'EXCLUDED wrong wrapper'}}],hasMore:1,synckey:77},
    {reviews:[{review:thought},{review:{reviewId:'whole',star:0}},
      {review:{reviewId:'whole2',star:5,content:'Overall impression',readerLink:'https://example.invalid/EXCLUDED'}},
      {review:{reviewId:'empty',star:-1}}]}
  ];
  const {notes}=await api('notes',{bookId,bookIds:['other'],userVid:'EXCLUDED'});
  assert.deepEqual(calls,[
    {api_name:highlights,bookId},
    {api_name:mine,bookid:bookId,count:100},
    {api_name:mine,bookid:bookId,count:100,synckey:77}
  ]);
  assert.deepEqual(notes.map(n=>n.chapter),['First','Explicit name','Second','','']);
  assert.deepEqual(notes.map(n=>n.star),[null,null,null,0,5]);
  assert.equal(notes[1].sourceUrl,link);
  assert.equal(notes[1].createdAt,'2023-11-14T22:13:21.000Z');
  assert.equal(notes[1].quote,'Source');
  assert.equal(notes[2].createdAt,'2023-11-14T22:13:20.000Z');
  assert.equal(notes[2].externalId,'chosen:highlight:9');
  assert.equal(notes[3].createdAt,'');
  assert.equal(notes[4].sourceUrl,'');
  assert.ok(notes.every(n=>n.source==='weread'));
  assert.doesNotMatch(JSON.stringify(notes),/EXCLUDED/);
});

test('a mismatched book or a broken review cursor never produces a partial export',async t=>{
  const {api,replies}=setup(t);
  replies[highlights]=[{book:{bookId:'other'},updated:[]},{updated:[]}];
  const incomplete={reviews:[{review:{content:'EXCLUDED partial'}}],hasMore:1,synckey:5};
  replies[mine]=[{reviews:[]},incomplete,incomplete];
  for (let i=0;i<2;i++) {
    const result=await api('notes',{bookId:'selected'},502);
    assert.equal(result.notes,undefined);
    assert.doesNotMatch(JSON.stringify(result),/EXCLUDED/);
  }
});

test('standalone export refuses any incomplete bookmark page, even with valid reviews',async t=>{
  const {api,replies}=setup(t);
  for (const hasMore of [true,1,'1','unknown']) {
    replies[highlights]=[{hasMore,updated:[{type:1,markText:'EXCLUDED'}]}];
    replies[mine]=[{reviews:[{review:{star:4,content:'EXCLUDED'}}]}];
    const result=await api('notes',{bookId:'selected'},502);
    assert.match(result.error,/划线未取全/);
    assert.doesNotMatch(JSON.stringify(result),/EXCLUDED/);
    assert.equal(result.notes,undefined);
  }
});

test('anonymous, disabled and invalid book requests do not call the gateway',async t=>{
  const {api,calls,env}=setup(t);
  for(const path of ['notebooks','notes']) await api(path,{bookId:'selected'},401,false);
  for(const bookId of ['', 'album:1', '../other']) await api('notes',{bookId},400);
  env.WEREAD_ENABLED='false';
  await api('notes',{bookId:'selected'},503);
  assert.deepEqual(calls,[]);
});
