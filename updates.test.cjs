const assert = require('node:assert/strict');
require('./extension/releases.js');
const release = {tag_name:'v1.10.0', body:'Тест', assets:[{name:'oblachko-1.10.0.zip',state:'uploaded'}]};
const good = Releases.parse(release);
assert.equal(good.version,'1.10.0');
assert.equal(Releases.offer(good,'1.9.9').ready,false);
assert.equal(Releases.offer({...good,local:'1.10.0'},'1.9.9').ready,true);
assert.equal(Releases.offer(good,'1.10.0'),null);
assert.equal(Releases.offer(good,'2.0.0'),null);
for(const bad of [{draft:true},{prerelease:true},{assets:[]},{tag_name:'v1.11.0'},{tag_name:'v1.10.0/../test'}]) {
  assert.equal(Releases.parse({...release,...bad}),null);
}
console.log('Release checks passed');
