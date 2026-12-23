import assert from 'node:assert/strict';
import test from 'node:test';
import {candidateLookup, validIsbn, isbnCopies} from './public/common.js';
import {copyDraft, intakeHint, selectedPhotoBooks, isbn13} from './public/books.js';
import {shelfCopyStatus} from './public/reading.js';

const edition={
  title:'示例书', author:'作者', publisher:'出版社', publishedDate:'2025', category:'历史',
  isbn:'9780306406157', doubanUrl:'https://book.douban.com/subject/123/', doubanRating:7.9, ratingUpdatedAt:'2025-04-01'
};
const paper={...edition,medium:'paper',id:'print',source:'photo',public:true};
const digital={...edition,medium:'ebook',id:'ebook',source:'weread-shelf',externalId:'abc',public:true};

test('add another format starts with public metadata only, never carrying over personal data or links',()=>{
  const original={...digital,slug:'prior',workId:'group',location:'A-1',readingStats:{progress:40},status:'reading',
    description:'private',coverUrl:'data:image/jpeg;base64,private',articleUrl:'/prior/',review:'review',
    wereadSharing:{highlights:true},wereadNotes:[{quote:'text'}],wereadReview:'my thoughts',wereadSync:{sourcePrivate:true}};
  assert.deepEqual(copyDraft(original),{...edition,source:'manual',medium:'paper',public:false});
  assert.deepEqual(copyDraft(paper),{...edition,source:'manual',medium:'ebook',public:true});
  assert.equal(copyDraft({...paper,public:false}).public,false);
  assert.equal(copyDraft({...digital,medium:'audio'}).medium,'paper');
  assert.equal(copyDraft({...paper,workId:'group'},[original]).medium,'audio');
  assert.equal(copyDraft(paper,[digital]).medium,'audio');
});

test('only complete, valid ISBNs resolve to one catalog entry while typing',()=>{
  assert.equal(isbn13('0-306-40615-2'),edition.isbn);
  assert.equal(validIsbn('ISBN-10: 0-306-40615-2'),edition.isbn);
  for (const isbn of [undefined,'','9780','9780306406158','invalid']) {
    assert.equal(validIsbn(isbn),'');
    assert.deepEqual(isbnCopies({isbn},[{isbn}]),[]);
    assert.doesNotMatch(intakeHint({isbn},[paper]),/自动归入/);
  }
  assert.deepEqual(isbnCopies({...paper,isbn:'0-306-40615-2'},[paper,digital]),[digital]);
});

test('manual entry distinguishes automatic grouping, duplicate, and manual link by version',()=>{
  const find=candidateLookup([paper]);
  const draft=copyDraft(paper);
  assert.match(intakeHint(draft,find(draft)),/实体书.*电子书.*自动归入/);
  assert.match(intakeHint({...draft,isbn:'0-306-40615-2'},[paper]),/自动归入/);
  assert.match(intakeHint({...draft,medium:'paper',isbn:'0-306-40615-2',doubanUrl:''},[paper]),/重复藏本/);
  assert.match(intakeHint({...draft,medium:'paper',isbn:'',doubanUrl:edition.doubanUrl+'?a=b'},[{...paper,isbn:''}]),/重复藏本/);
  assert.match(intakeHint({...draft,medium:'paper',isbn:''},[paper]),/重复藏本/);
  assert.match(intakeHint({...draft,medium:'paper'},[{...paper,isbn:''}]),/重复藏本/);
  assert.match(intakeHint({...draft,medium:'paper',isbn:'9780140449136'},[paper]),/确认关联/);
  assert.match(intakeHint({...draft,isbn:''},[paper]),/确认关联/);
  assert.match(intakeHint(draft,[digital]),/电子书.*跳过重复藏本/);
  assert.equal(intakeHint(draft,[]),'');
});

test('photo rows are compared as physical by default and retain explicit formats after editing',()=>{
  const rows=[{chosen:true,book:{...edition,source:'photo'}},{chosen:true,book:{...edition,source:'photo',medium:'audio'}}];
  const [first,second]=selectedPhotoBooks(rows,true);
  assert.match(intakeHint(first,[digital]),/电子书.*实体书.*自动归入/);
  assert.match(intakeHint(first,[paper]),/重复藏本/);
  assert.equal(second.medium,'audio');
  assert.match(intakeHint(second,[first]),/实体书.*有声书.*自动归入/);
});

test('WeRead selection identifies possible local copies but never counts its own import as a new match',()=>{
  const row={title:edition.title,externalId:'abc',medium:'ebook'};
  assert.deepEqual(shelfCopyStatus({...row,isbn:edition.isbn},candidateLookup([digital])),{hint:'',duplicate:false});
  assert.equal(shelfCopyStatus({...row,title:'另一本'},candidateLookup([paper])).hint,'');
  assert.match(shelfCopyStatus(row,candidateLookup([digital,paper])).hint,/实体书.*确认关联/);
  const incoming={...row,title:'另一译名',isbn:'0-306-40615-2'};
  const automatic=shelfCopyStatus(incoming,candidateLookup([paper]));
  assert.equal(automatic.duplicate,false);
  assert.match(automatic.hint,/实体书.*自动归入/);
  const skipped=shelfCopyStatus(incoming,candidateLookup([paper,{...paper,id:'local',medium:'ebook'}]));
  assert.equal(skipped.duplicate,true);
  assert.match(skipped.hint,/电子书.*跳过重复藏本/);
});
