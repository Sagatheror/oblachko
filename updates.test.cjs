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
const beta={tag_name:'v2.0.101',name:'Облачко 2.1.0 Beta 1',prerelease:true,assets:[{name:'oblachko-2.0.101.zip',state:'uploaded'}]};
assert.equal(Releases.parse(beta),null);
assert.equal(Releases.parse({...beta,prerelease:false}),null);
assert.equal(Releases.parse(release,true),null);
const info=Releases.parse(beta,true);
assert.equal(Releases.offer(info,'2.0.2'),null);
assert.equal(Releases.offer({...info,channel:'beta'},'2.0.2').label,'2.1.0 Beta 1');
const box={chrome:{runtime:{getManifest:()=>({version:'2.0.101',version_name:info.display})}}};
require('node:vm').runInNewContext(require('node:fs').readFileSync(__dirname+'/extension/releases.js','utf8'),box);
assert.equal(box.Releases.offer({version:'2.0.2'},'2.0.101'),null);
assert.equal(box.Releases.offer({version:'2.0.1',channel:'stable'},'2.0.101'),null);
assert.equal(box.Releases.offer({version:'2.0.2',channel:'stable'},'2.0.101').restore,true);
console.log('Release checks passed');
