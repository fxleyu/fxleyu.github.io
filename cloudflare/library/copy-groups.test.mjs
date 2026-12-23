import test from 'node:test';
import assert from 'node:assert/strict';
import {groupCopies, workKey, suggestedWorks, candidateLookup, sameWorkCandidate, bookPicker,bookMatches} from './public/common.js';
import {groupNotes,libraryNotes} from './public/reading.js';

const a={id:'a',title:'旅行',medium:'paper',workId:'joined',isbn:'9780306406157'};
const b={id:'b',title:'旅行',medium:'ebook',workId:'joined',source:'weread-shelf',
  wereadNotes:[{kind:'highlight',chapter:'序',quote:'一段划线'}]};
const c={id:'joined',title:'旅行',medium:'audio'};
test('format terms narrow catalog searches to the matching copy',()=>{
  for (const label of ['实体书','纸书','纸质书']) assert.ok(bookMatches(a,[a.title],'旅行 '+label));
  assert.ok(!bookMatches(a,['电子书笔记'],'电子书'));
  assert.ok(bookMatches(b,[b.title],'电子书 旅行'));
  assert.ok(bookMatches(c,[c.title],'有声书'));
});
test('matching ISBNs group holdings before any manual association, empty ones remain independent',()=>{
  const books=[{...a,workId:undefined},{...b,workId:undefined,isbn:a.isbn}];
  assert.equal(groupCopies(books).size,1);
  assert.equal(suggestedWorks(books).size,0);
  assert.equal(groupCopies(books.map(b=>({...b,isbn:''}))).size,2);
  assert.equal(groupNotes(books.map(b=>({bookId:b.id,kind:'note'})),new Map(books.map(b=>[b.id,b]))).length,1);
});
test('suggesting a match never groups books, even with identical titles and matching keys',()=>{
  assert.equal(groupCopies([a,b,c]).size,2);
  assert.equal(groupCopies([a,c]).size,2);
  assert.deepEqual([...suggestedWorks([a,b])],[]);
  assert.deepEqual(suggestedWorks([a,b,c]),new Set([workKey(a),workKey(c)]));
  const find=candidateLookup([a,b,c]);
  assert.deepEqual(find(a),[c]);
  assert.deepEqual(find({title:'旅 行',isbn:'978-0-306-40615-7'}),[a,b,c]);
  assert.equal(sameWorkCandidate(a,{title:'旅行 II'}),false);
  assert.equal(sameWorkCandidate(a,b),false);
  assert.equal(sameWorkCandidate(a,{title:'另一译名',isbn:a.isbn}),true);
  assert.equal(sameWorkCandidate({},{}),false);
  assert.deepEqual(groupCopies([a,c,b]).get(workKey(a)),[a,b]);
});
test('notebooks group by work but keep per-copy actions and reading sources',()=>{
  const books=[a,b,c];
  const catalog=new Map(books.map(book=>[book.id,book]));
  const notes=libraryNotes(books,[{kind:'note',bookId:'a',chapter:'序'},{kind:'thought',bookId:c.id}]);
  const groups=groupNotes(notes,catalog);
  assert.equal(groups.length,2);
  assert.deepEqual([...groups[0].owners],[a,b]);
  assert.deepEqual([...groups[0].sharing],[b]);
  assert.deepEqual(groups[0].chapters.get('序').map(i=>notes[i].bookId),['a','b']);
  assert.match(bookPicker(b.id,books),/实体书.*selected.*电子书.*微信读书.*有声书/);
});
