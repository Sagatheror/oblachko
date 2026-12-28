// Local Realtime Database emulator only. No Firebase credentials or live data.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const net=require('node:net');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
require('./extension/core.js');
require('./extension/memory.js');
require('./extension/connection.js');
const C=TeamConnection;
const namespace='demo-oblachko';
function user(uid) {
  // Firebase Auth emulator test tokens, for the isolated demo namespace.
  const iat=Math.floor(Date.now()/1000);
  const encode=data=>Buffer.from(JSON.stringify(data)).toString('base64url');
  const claims={sub:uid,user_id:uid,iat,exp:iat+3600,auth_time:iat,aud:namespace,
    iss:`https://securetoken.google.com/${namespace}`,firebase:{sign_in_provider:'custom',identities:{}}};
  return {uid,token:encode({alg:'none',typ:'JWT'})+'.'+encode(claims)+'.'};
}
async function run(){
  const jar=process.env.OBL_DATABASE_JAR;
  assert(jar,'Set OBL_DATABASE_JAR to the Firebase database emulator JAR');
  const listener=net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const {port}=listener.address();
  await new Promise(resolve=>listener.close(resolve));
  const base=`http://127.0.0.1:${port}`;
  const child=spawn(process.env.OBL_JAVA||'java',['-jar',jar,'--host','127.0.0.1','--port',String(port)],
    {stdio:['ignore','pipe','pipe']});
  let log='';
  child.stdout.on('data',s=>log+=s);
  child.stderr.on('data',s=>log+=s);
  const localFetch=global.fetch;
  try {
    let response;
    for(let i=0;i<80 && child.exitCode===null;i++) {
      try {
        response=await localFetch(`${base}/.settings/rules.json?ns=${namespace}`,{
          method:'PUT',headers:{Authorization:'Bearer owner'},body:JSON.stringify(require('./database.rules.json'))});
        break;
      } catch {await delay(150);}
    }
    assert(response,log);
    assert(response.ok,await response.text());
    global.fetch=(url,options)=>{
      const {pathname,search}=new URL(url);
      return localFetch(base+pathname+search+'&ns='+namespace,{...options,redirect:'error'});
    };
    const owner=user('OWNER_UID'),staff=user('staff');
    const denied=task=>assert.rejects(task,e=>e.denied===true);
    await denied(C.request(staff,'team'));
    await C.change(owner,{'members/staff':'Тест'},'grant','Тест');
    await denied(C.journal(staff,{}));
    const entries=[25,'unit:2000','min:22:7000','min:20.5:7500.25'].map((value,i)=>({
      ...TeamMemory.entry('original',{at:Date.now(),name:'Тест',value,code:'00'+i},'https://a.example'),check:'ok'}));
    const sync=ops=>C.exchange(staff,ops,null,[],true,[],'1.9.0');
    const first=await sync(entries);
    assert.equal(first.sharedEntries.length,4);
    await sync(entries);
    const logs=await C.journal(owner,{staff:'Тест'});
    assert.equal(logs.length,5);
    assert.equal(logs.filter(e=>e.name==='Тест').length,4);
    const key='activity/'+entries[0].id;
    await denied(C.request(staff,key));
    await denied(C.request(staff,'',{[key]:null}));
    await denied(C.request(staff,key,{detail:'Изменено'}));
    await denied(C.change(staff,{},'grant','Тест'));
    await denied(C.request(staff,'',{['activity/'+crypto.randomUUID()]:{uid:owner.uid,kind:'save',at:Date.now(),detail:'Тест'}}));
    await denied(sync([{...entries[0],id:crypto.randomUUID(),value:'unknown'}]));
    const undo={id:crypto.randomUUID(),at:Date.now(),remove:entries[0].id,detail:'Отмена'};
    await sync([undo]);
    assert.equal((await C.journal(owner,{})).length,6);
    assert.equal(Object.keys(await C.request(owner,'team/entries')).length,3);
    const mod=user('mod'),other=user('other');
    assert.equal((await C.access(owner)).role,'owner');
    assert.equal((await C.access(staff)).role,'employee');
    await C.manage(owner,{uid:'mod',name:'Модератор'});
    await denied(C.request(mod,'moderators',{mod:true}));
    await denied(C.request(owner,'moderators',{absent:true}));
    await C.manage(owner,{op:'setModerator',uid:'mod',enable:true});
    assert.equal((await C.access(mod)).role,'moderator');
    await C.manage(mod,{uid:'other',name:'Коллега'});
    await denied(C.request(staff,'members',{extra:'Тест'}));
    await denied(C.members(staff));
    await denied(C.request(mod,'members'));
    await denied(C.request(mod,'members',{staff:'Новое имя'}));
    await denied(C.request(mod,'members',{staff:null}));
    await denied(C.request(mod,'members',{OWNER_UID:'Владелец'}));
    await denied(C.request(mod,'moderators',{other:true}));
    await denied(C.request(owner,'members',{mod:null}));
    await denied(C.request(mod,'team/templates',{test:'{}'}));
    await denied(C.journal(mod,{}));
    await denied(C.change(mod,{},'promote','Нет'));
    for(const path of ['reports','reports/staff','reports/staff/at','reports/staff/checks','reports/OWNER_UID/version'])
      await denied(C.request(mod,path));
    await denied(C.request(other,'reports/staff/version'));
    const directory=await C.directory(mod);
    assert.equal(directory.names.other,'Коллега');
    assert.equal(directory.versions.staff,'1.9.0');
    assert.equal(directory.versions.other,null);
    await C.submit(staff,'problem','Проблема');
    await C.submit(other,'idea','Пожелание');
    const own=await C.request(staff,'feedback/staff');
    const id=Object.keys(own)[0],path=`feedback/staff/${id}`;
    assert.equal((await C.request(mod,'feedback')).staff[id].text,'Проблема');
    await denied(C.request(other,'feedback'));
    await denied(C.request(other,path));
    await denied(C.request(other,'feedback/staff',{[crypto.randomUUID()]:own[id]}));
    await denied(C.request(staff,path,{text:'Изменено'}));
    await denied(C.request(staff,'feedback/staff',{[id]:null}));
    await denied(C.request(staff,'feedback/staff',{[crypto.randomUUID()]:{...own[id],at:{'.sv':'timestamp'},reply:{state:'done'}}}));
    const reply={uid:'staff',id,text:'Проверяем',state:'working',rev:0};
    await denied(C.answer(staff,reply));
    await C.answer(mod,reply);
    await denied(C.answer(owner,reply));
    await C.answer(owner,{...reply,text:'Готово',rev:1,state:'done'});
    assert.equal((await C.request(staff,path)).reply.text,'Готово');
    await denied(C.request(mod,path,{reply:null}));
    await denied(C.request(mod,path,{text:'Изменено'}));
    await C.manage(owner,{op:'setModerator',uid:'mod',enable:false});
    await denied(C.answer(mod,{...reply,rev:2}));
    await denied(C.request(mod,'feedback'));
    await denied(C.request(mod,'reports/staff/version'));
    await denied(C.request(mod,'members',{more:'Ещё'}));
    assert.equal((await C.access(mod)).role,'employee');
    assert((await C.journal(owner,{})).some(e=>e.uid==='mod' && e.kind==='grant'));
    await C.change(owner,{'members/staff':null},'revoke','Тест');
    await denied(sync([entries[0]]));
    await denied(C.request(staff,path));
    await denied(C.submit(staff,'idea','Проверка'));
    console.log('Firebase emulator: rates, retry, undo, immutable journal, roles, version privacy, feedback and revocation passed');
  } finally {
    global.fetch=localFetch;
    child.kill();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
