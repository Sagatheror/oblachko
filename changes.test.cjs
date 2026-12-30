const assert=require('node:assert/strict');
require('./extension/core.js');
require('./extension/changes.js');
const C=CardChanges,a='https://a.example',b='https://b.example',c='https://c.example';
const copy={sources:[a]};
assert.deepEqual(C.history([{items:{photos:{}}},{items:{photos:{},width:{after:'1'}}}]),[{items:{width:{after:'1'}}}]);
assert.deepEqual(C.merge([],a,'001',{photos:{before:'a',after:'b'}}),[]);
for(const [parts,title] of [
  [[' Облако ','  белое',' малое  '],'Облако белое малое'],
  [['Облако','','малое'],'Облако малое'],
  [['','белое',''],'белое'],
  [[null,null,'малое'],'малое'],
  [['','',''],'']
]) assert.equal(C.titleText(parts),title);
const parts=['Облако','','малое'];
const edits=(a,b)=>C.titleDiff(a,b).filter(r=>r.changed).map(r=>[r.old,r.next]);
assert.deepEqual(edits('Модель 12340','Модель 123401'),[['','1']]);
assert.deepEqual(edits('А-33 Б-55','А-34 Б-56'),[['3','4'],['5','6']]);
assert.deepEqual(edits('Лира ✨','Лира'),[[' ✨','']]);
assert.deepEqual(edits('X'.repeat(1000),'Y'.repeat(1000)),[['X'.repeat(1000),'Y'.repeat(1000)]]);
const oldTitle={before:'Модель А-120',after:'Модель А-1201',parts:['Модель','','А-1201']};
assert.deepEqual(C.titlePlan(oldTitle,{text:oldTitle.before,parts:[oldTitle.before,null,null]}).changed.map(p=>p.i),[2]);
assert.deepEqual(C.titlePlan(oldTitle,{text:'Модель А-120',parts:['Модель','','А-120']}).changed.map(p=>p.i),[2]);
const removed={before:'Модель 1 А',after:'Модель А',beforeParts:['Модель','1','А'],parts:['Модель','','А']};
assert.deepEqual(C.titlePlan(removed,null).changed.map(p=>p.i),[1]);
const combined=C.merge([],a,'002',{title:{before:'Облако',after:'Облако малое',parts}});
assert.deepEqual(combined[0].items.title.parts,parts);
assert.equal(C.merge(combined,a,'002',{title:{before:'Облако малое',after:'Облако малое',parts}}),combined);
let rows=C.merge([],a,'001',{title:{before:'Было',after:'Стало'},width:{before:'10',after:'20'}});
const first=rows[0].id;
assert.equal(C.matching(rows,copy,c,'1').length,0);
assert.equal(C.matching(rows,{sources:[b]},c,'001').length,0);
assert.equal(C.matching(rows,{team:{group:'copy'}},c,'001').length,1);
const mark={field:'title',id:first,done:true};
C.mark(rows,c,copy,'001',[mark]);
assert.deepEqual(rows[0].items.title.done,[c]);
assert.equal(C.done(rows[0].items.title,b),false);
C.mark(rows,c,copy,'001',[{...mark,done:false}]);
assert.equal(C.done(rows[0].items.title,c),false);
C.mark(rows,c,copy,'001',[mark]);
rows=C.merge(rows,a,'001',{width:{before:'20',after:'30'}});
assert.equal(C.done(rows[0].items.title,c),true);
rows=C.merge(rows,a,'001',{title:{before:'Стало',after:'Снова'}});
C.mark(rows,c,copy,'001',[mark]);
assert.equal(C.done(rows[0].items.title,c),false);
assert.equal(rows[0].items.width.after,'30');
assert.equal(C.merge(rows,a,'001',{description:{before:'',after:'x'.repeat(32001)}}),rows);
for(let i=0;i<105;i++) rows=C.merge(rows,b,String(i),{title:{before:'',after:'Товар'}});
assert.equal(rows.length,100);
assert.equal(rows[0].code,'104');
console.log('Change history, source isolation, limits and completion passed');
