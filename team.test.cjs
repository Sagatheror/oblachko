const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
require('./extension/core.js');
require('./extension/memory.js');
require('./extension/connection.js');
require('./extension/releases.js');
const T=TeamMemory,M=MarkupMemory;
const config={supplier:'select[id="vendor"]',markup:'input[name="markup"]',
  code:'input[name="code"]',save:'button.save',version:1,path:'/edit/:id'};
const site={origin:'https://shop.example',config,group:'original'};
const data={rows:[]};
for(let i=0;i<10;i++) M.record(data,'Пример',20,'001');
const template=T.template({...site,seed:T.snapshot(data)});
const event=T.entry('original',{name:'Пример',value:25,code:'001',at:Date.now()});
const view=T.view({templates:[template],sharedEntries:[event]});
assert.equal(view.original.suppliers.get('пример').length,11);
assert(M.stats(view.original.suppliers.get('пример'),30).warn);
assert.equal(view.original.copies['code:001'].value,25);
assert.equal(template.seed.cards.length,1);
const sent={uid:'owner',group:'original',name:'Пример',value:20,code:'001'};
const remainder=T.snapshot(data,[sent,{...sent,uid:'other'},{...sent,group:'copy'}],'owner','original');
assert.equal(remainder.rows[0].list.length,9);
assert.equal(remainder.cards.length,0);
assert.equal(data.rows[0].list.length,10);
for(const origin of ['','not a URL','file:///c:/','https://*.example','https://shop.example/form','https://user@shop.example']) {
  assert.throws(()=>T.template({...site,origin}));
}
assert.throws(()=>T.template({...site,config:{...config,save:'button, input'}}));
assert.equal(T.validate([event,event,{...event,id:'bad'}]).length,1);
assert.deepEqual(T.merge([event],[event]),[event]);
assert.deepEqual(T.merge([event],[{remove:event.id}]),[]);
async function run(){
  const requests=[];
  global.fetch=async(url,params)=>{
    requests.push({url,params});
    return new Response(null,{status:204});
  };
  await TeamConnection.exchange({uid:'user',token:'test'},[event,{remove:event.id}],null,[],false);
  const patch=JSON.parse(requests[0].params.body);
  assert.equal(patch['entries/'+event.id],null);
  await TeamConnection.publish({token:'test'},template);
  assert(!requests[1].params.body.includes('last'));
  const listener={addListener(){}};
  let dispatch;
  const release={};
  const chrome={
    runtime:{getManifest:()=>({version:'1.2.0'}),getURL:path=>'chrome-extension://id/'+path,
      onStartup:listener,onInstalled:listener,onMessage:{addListener:fn=>{dispatch=fn;}}},
    storage:{local:{get:async()=>release,set:async value=>Object.assign(release,value)}},
    action:{setBadgeText(){},setBadgeBackgroundColor(){}},alarms:{onAlarm:listener}
  };
  const context={chrome,TeamMemory,URL,AbortSignal,importScripts(){},startTeam(){},
    Releases:{...Releases,localVersion:async()=>'1.2.0'},fetch:async()=>({status:404})};
  vm.runInNewContext(fs.readFileSync(__dirname+'/extension/worker.js','utf8'),context);
  for(const sender of [{},{url:''},{url:'not a URL'},{url:chrome.runtime.getURL('popup.html')}]) {
    const reply=await new Promise(resolve=>dispatch({op:'checkRelease'},sender,resolve));
    assert.equal(reply.ok,true);
    assert.equal(release.release.failed,false);
  }
  context.fetch=async url=>url===Releases.api ? {status:403} : Response.json({version:'1.2.1'});
  await new Promise(resolve=>dispatch({op:'checkRelease'},{},resolve));
  assert.equal(release.release.failed,false);
  assert.equal(release.release.version,'1.2.1');
  context.fetch=async()=>{throw Error('offline');};
  await new Promise(resolve=>dispatch({op:'checkRelease'},{},resolve));
  assert.equal(release.release.failed,true);
  assert.equal(release.release.version,'1.2.1');
  const invalid=await new Promise(resolve=>dispatch({op:'record'},{},resolve));
  assert.match(invalid.error,/рабочий сайт/);
  console.log('Team data and worker routing passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
