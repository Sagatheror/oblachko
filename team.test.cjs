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
const city='https://orel57.shop.example';
const sites={['site:'+site.origin]:{config,subdomains:true}};
assert.equal(T.cityMatch(site.origin),'https://*.shop.example/*');
assert.equal(T.siteOrigin(city,sites),site.origin);
assert.equal(T.siteOrigin('https://new-city.shop.example',sites),site.origin);
assert.equal(T.siteOrigin(city,{['site:'+site.origin]:{config}}),city);
assert.equal(T.siteOrigin(city,{...sites,['site:'+city]:{config}}),city);
for(const origin of ['https://shop.example.invalid','https://badshop.example','https://orel.shop-alt.example',
    'https://orel.shop.example:8080','http://orel.shop.example']) assert.equal(T.siteOrigin(origin,sites),origin);
for(const origin of ['https://localhost','https://127.0.0.1','https://example','https://shop.example:444','http://shop.example'])
  assert.equal(T.cityMatch(origin),'');
const data={rows:[]};
for(let i=0;i<10;i++) M.record(data,'Пример',20,'001');
const template=T.template({...site,seed:T.snapshot(data)});
const rates={rows:[]};
M.record(rates,'Сервис',20,'001');
M.record(rates,'Сервис','min:22:7000','002');
M.record(rates,'Сервис','unit:2000','003');
const modern={...site,seed:T.snapshot(rates)};
const wire=JSON.parse(T.serializeTemplate(modern));
assert.deepEqual(wire.seed.rows[0].list,[20]);
assert.equal(wire.seed.cards.length,1);
assert.deepEqual(T.template(wire).seed,modern.seed);
assert.equal(T.index([], [T.template(wire)]).original.copies['code:002'].value,'min:22:7000');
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
const other='https://other.example',copy='https://copy.example';
const pair=T.alias({id:crypto.randomUUID(),original:'Карло (С НДС)',copy:'Карло',uid:'employee'});
assert(pair);
assert(!T.alias({...pair,copy:'× Карло (С НДС)'}));
assert(!T.alias({...pair,original:''}));
assert.equal(M.key('× ✕ Карло'),'карло');
assert.equal(M.supplier('Х-Фирма × 2'),'Х-Фирма × 2');
const queued={id:pair.id,alias:pair};
const forget={id:crypto.randomUUID(),forgetAlias:pair.id};
assert.deepEqual(T.aliases([pair],[queued,forget]),[]);
assert.deepEqual(T.merge([event],[queued,forget]),[event]);
const second=T.entry('original',{name:pair.original,value:35,code:'001',at:Date.now()},other);
const original=T.entry('original',{name:'Пример',value:25,code:'001',at:Date.now()},site.origin);
const both=T.template({origin:copy,group:'copy',config,sources:[site.origin,other,other]});
assert.deepEqual(both.sources,[site.origin,other]);
assert.equal(both.source,site.origin);
assert.deepEqual(T.template({origin:copy,group:'copy',config,source:other}).sources,[other]);
assert.throws(()=>T.template({...both,sources:[copy]}));
assert.equal(T.snapshot(data,[{...sent,origin:other}],'owner','original',site.origin).cards.length,1);
const all={templates:[template],sharedEntries:T.validate([original,second]),['site:'+copy]:{team:{write:true},outbox:[queued]}};
const combined=T.view(all);
const candidates=T.originals(all,both,combined);
const check=(name,value)=>M.compareSources(candidates,'001',name,value,combined.aliases);
assert.equal(check('Пример',25).origin,site.origin);
assert.equal(check('× Карло',35).origin,other);
assert.equal(check('Карло',35).supplier,false);
assert.equal(check('Карло',25).markup,true);
assert.equal(check('Карло плюс',35).supplier,true);
assert.equal(M.compareSources(T.originals(all,{source:site.origin},combined),'001','Карло',35,[pair]).supplier,true);
assert.equal(M.compareSources(candidates,'1','Карло',35,[pair]),null);
assert.equal(M.compareSources(candidates,'001','Карло',35,[]).supplier,true);
assert.equal(M.compareSources([...candidates,{origin:site.origin,source:data}],'001','Пример',20).markup,true);
const managed={config:{...config,version:222},rows:data.rows,source:site.origin,
  position:{x:0.2,y:0.4},team:{uid:'user',group:'copy',write:false}};
const previousTemplate={...both,sources:[site.origin]};
assert.equal(T.follow(managed,previousTemplate,both,'user'),true);
assert.deepEqual(managed.sources,[site.origin,other]);
assert.equal(managed.team.write,false);
assert.equal(managed.rows,data.rows);
assert.equal(managed.position.x,0.2);
assert.equal(T.follow(managed,both,both,'user'),false);
assert.equal(T.follow({...managed,autoTemplate:false},both,previousTemplate,'user'),false);
assert.equal(T.follow({...managed,outbox:[queued]},both,previousTemplate,'user'),false);
assert.equal(T.follow({...managed,autoTemplate:undefined,config:{...config,save:'button.personal'}},both,previousTemplate,'user'),false);
assert.equal(T.follow(managed,both,previousTemplate,'someoneElse'),false);
const journal={[event.id]:{...event,uid:'user',at:10},[second.id]:{...second,uid:'user',at:20},
  [original.id]:{...original,uid:'user',at:30}};
const reports={user:{version:'1.7.1',at:42,checks:{[event.id]:'fixed',[original.id]:'accepted',[pair.id]:'warn'}}};
const stats=T.dashboard({user:'Пример'},'owner',journal,reports,0);
assert.deepEqual(stats.users[0],{name:'Пример',version:'1.7.1',at:42,saves:3,cards:3,checked:2,warnings:2,fixed:1,accepted:1});
assert.equal(T.dashboard({user:'Пример'},'owner',journal,reports,15).users[0].warnings,1);
assert.equal(T.dashboard({},'owner',journal,reports,0).users.length,1);
async function run(){
  const requests=[];
  global.fetch=async(url,params)=>{
    requests.push({url,params});
    return new Response(null,{status:204});
  };
  await TeamConnection.exchange({uid:'user',token:'test'},[event,{remove:event.id}],null,[],false);
  const patch=JSON.parse(requests[0].params.body);
  assert.equal(patch['entries/'+event.id],null);
  await TeamConnection.publish({token:'test',uid:'owner'},template);
  assert(!requests[1].params.body.includes('last'));
  assert.match(requests[1].params.body,/activity\//);
  const cached=await TeamConnection.exchange({uid:'employee',token:'test'},[queued,second],null,[],false);
  assert.deepEqual(cached.sharedAliases,[pair]);
  assert.deepEqual(cached.sharedEntries,[second]);
  const saved=JSON.parse(requests[2].params.body);
  assert.equal(saved['aliases/'+pair.id].uid,'employee');
  assert.equal(saved['entries/'+second.id].origin,other);
  await TeamConnection.exchange({uid:'employee',token:'test'},[forget],null,[],false,[pair]);
  assert.equal(JSON.parse(requests[3].params.body)['aliases/'+pair.id],null);
  await TeamConnection.exchange({uid:'employee',token:'test'},[{...event,check:'fixed'}],null,[],false,[],'1.7.1');
  const multi=JSON.parse(requests[4].params.body);
  assert.equal(multi['team/entries/'+event.id].check,undefined);
  assert.equal(multi['reports/employee/checks/'+event.id],'fixed');
  assert.deepEqual(multi['reports/employee/at'],{'.sv':'timestamp'});
  assert.equal(multi['reports/employee/version'],'1.7.1');
  assert.equal(multi['activity/'+event.id].uid,'employee');
  assert.equal(multi['activity/'+event.id].kind,'save');
  const special={...original,value:'unit:2000'};
  for(let i=0;i<2;i++) await TeamConnection.exchange({uid:'employee',token:'test'},[special],null,[],false,[],'1.9.0');
  const batch=JSON.parse(requests[5].params.body),retry=JSON.parse(requests[6].params.body);
  assert.deepEqual(batch['activity/'+special.id],retry['activity/'+special.id]);
  assert.match(batch['activity/'+special.id].detail,/фикс\. 2000р за ед\./);
  assert.equal(batch['team/entries/'+special.id].value,'unit:2000');
  assert.equal(T.validate([special])[0].value,'unit:2000');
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
  const choose=(channel,url=chrome.runtime.getURL('updates.html#check'))=>new Promise(resolve=>dispatch({op:'chooseChannel',channel},{url},resolve));
  assert.ok((await choose('beta','https://example.org')).error);
  assert.equal(release.release.channel,'stable');
  context.fetch=async url=>url===Releases.beta?Response.json({version:'2.0.101',version_name:'2.1.0 Beta 1'}):{status:403};
  assert.ok((await choose('beta')).ok);
  assert.equal(release.release.display,'2.1.0 Beta 1');
  assert.equal(release.release.stableVersion,'1.2.1');
  assert.ok((await choose('stable')).ok);
  assert.equal(release.release.failed,true);
  assert.equal(release.release.version,undefined);
  const invalid=await new Promise(resolve=>dispatch({op:'record'},{},resolve));
  assert.match(invalid.error,/рабочий сайт/);
  console.log('Team data and worker routing passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
