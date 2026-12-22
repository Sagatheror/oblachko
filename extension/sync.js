// Network operations run in order, independently of local card writes.
let network=Promise.resolve();
function cloud(task) {
  const result=network.then(task);
  network=result.catch(()=>{});
  return result;
}
const local=chrome.storage.local;
const emptyCache={templates:[],sharedEntries:[],sharedAliases:[],teamRevision:null};
async function resetTeam(migrating=false) {
  await ordered(async()=>{
    const changes={...emptyCache,account:null,teamStatus:null};
    for(const [k,v] of Object.entries(await local.get(null))) {
      if(!k.startsWith('site:') || !v?.team) continue;
      if(migrating && v.outbox?.length) v.legacyOutbox=v.outbox;
      delete v.outbox;
      delete v.team;
      if(v.last) delete v.last.sharedID;
      changes[k]=v;
    }
    await local.set(changes);
    await TeamConnection.credential(null);
  });
}
async function startTeam() {
  if(!await chrome.alarms.get('team')) await chrome.alarms.create('team',{periodInMinutes:5});
  return cloud(async()=>{
    const old=await TeamConnection.credential();
    // Never submit a queue from the former GitHub prototype to Firebase.
    if(typeof old==='string') await resetTeam(true);
    else if(old?.uid) await exchange();
    else await local.set({...emptyCache,account:null,teamStatus:null});
  });
}
async function exchange(refresh=true) {
  try {
    const session=await TeamConnection.session();
    if(!session) return;
    const all=await local.get(null);
    const sites=Object.keys(all).filter(k=>k.startsWith('site:') &&
      all[k]?.team?.write && all[k].team.uid===session.uid);
    const ops=sites.flatMap(k=>all[k].outbox||[]);
    const sent=new Set(ops.map(op=>op.id));
    const snapshot=await TeamConnection.exchange(session,ops,all.teamRevision,all.sharedEntries,refresh,all.sharedAliases);
    await ordered(async()=>{
      const changes={...snapshot,teamStatus:{at:Date.now()}};
      if(sent.size) {
        // A click or undo may have happened during the request.
        for(const [k,v] of Object.entries(await local.get(sites))) {
          if(!v.outbox?.some(op=>sent.has(op.id))) continue;
          v.outbox=v.outbox.filter(op=>!sent.has(op.id));
          changes[k]=v;
        }
      }
      await local.set(changes);
    });
  } catch(e) {
    const {teamStatus}=await local.get('teamStatus');
    const error=['AbortError','TimeoutError','TypeError'].includes(e.name)
      ? 'Нет связи с Firebase. Повторим автоматически.' : e.message;
    await local.set({...(e.denied?emptyCache:{}),teamStatus:{at:e.denied?0:teamStatus?.at||0,error}});
  }
}
function syncTeam(refresh=true) {return cloud(()=>exchange(refresh));}

function setMode(data,group,write,uid) {
  if(!['',...TeamMemory.groups].includes(group) || (write && !group)) throw Error('Выбери режим сайта.');
  if(data.outbox?.length && (!write || data.team?.group!==group || data.team?.uid!==uid)) {
    throw Error('Сначала отправь или сбрось очередь.');
  }
  data.team={group,write:!!write,uid};
  if(group==='original') {
    data.source='';
    data.sources=[];
  }
}
async function installTemplates(m,uid) {
  const {templates}=await local.get('templates');
  const changes={};
  for(const origin of m.origins) {
    const t=templates.find(t=>t.origin===origin);
    if(!t) throw Error('Шаблон не найден. Обнови общую память.');
    const match=TeamMemory.match(origin);
    if(!await chrome.permissions.contains({origins:[match]})) throw Error('Разреши доступ к сайту.');
    const key='site:'+origin;
    const data=(await local.get(key))[key] || {rows:[]};
    setMode(data,t.group,m.write,uid);
    data.config={...t.config,version:Date.now()};
    data.source=t.source;
    data.sources=MarkupMemory.sources(t);
    await ensureSite(match);
    changes[key]=data;
  }
  await local.set(changes);
  // Content script registrations only affect future navigations. Attach to
  // open cards too; page.js guards against registering its listeners twice.
  for(const origin of m.origins) {
    const tabs=await chrome.tabs.query({url:TeamMemory.match(origin)});
    for(const tab of tabs) {
      if(!tab.url || new URL(tab.url).origin!==origin) continue;
      await chrome.scripting.executeScript({target:{tabId:tab.id},files:scriptsJS}).catch(()=>{});
    }
  }
}
async function settings(m) {
  const C=TeamConnection;
  if(m.op==='syncTeam') return exchange();
  if(m.op==='logout') return resetTeam();
  if(m.op==='login') {
    const s=await C.login(m.email,m.password,m.register);
    const previous=await C.credential();
    if(previous?.uid && previous.uid!==s.uid) throw Error('Сначала выйди из прежней учётной записи.');
    await C.credential(s);
    await local.set({account:{uid:s.uid,email:s.email}});
    return exchange();
  }
  const {account,teamStatus}=await local.get(['account','teamStatus']);
  if(!account || !teamStatus?.at) throw Error('Войди и обнови общую память.');
  if(m.op==='install') return ordered(()=>installTemplates(m,account.uid));
  if(m.op==='forgetAlias') {
    const {sharedAliases}=await local.get('sharedAliases');
    if(!sharedAliases?.some(p=>p.id===m.id)) throw Error('Пара не найдена. Обнови память.');
    await C.request(await C.session(),'team',{['aliases/'+m.id]:null,revision:crypto.randomUUID()});
    await exchange();
    return;
  }
  if(m.op==='members' || m.op==='member') {
    const s=await C.session();
    if(m.op==='member') {
      if(!/^[a-zA-Z0-9_-]{1,128}$/.test(m.uid) || m.uid===s.uid) throw Error('Проверь код сотрудника.');
      await C.request(s,'members',{[m.uid]:m.name});
    }
    try {return (await C.request(s,'members'))||{};}
    catch(e) {if(e.denied) return null; throw e;}
  }
  const id='site:'+m.origin;
  if(m.op==='publish' || m.op==='history') {
    const s=await C.session();
    const remote=await C.request(s,'team') || {};
    const {[id]:data}=await local.get(id);
    if(!data?.config) throw Error('Сначала настрой поля на сайте.');
    const group=TeamMemory.groupOf(data);
    if(!group || group!==m.group) throw Error('Проверь роль сайта и повтори.');
    const previous=Object.values(remote.templates||{}).map(t=>TeamMemory.template(JSON.parse(t)))
      .find(t=>t.origin===m.origin);
    const template={origin:m.origin,config:data.config,sources:MarkupMemory.sources(data),group,seed:previous?.seed};
    if(m.op==='history') {
      if(previous?.seed) throw Error('Начальная история сайта уже загружена. Обнови память.');
      if(previous && previous.group!==group) throw Error('Сначала обнови роль в шаблоне команды.');
      if(data.outbox?.length) throw Error('Сначала отправь очередь кнопкой «Обновить».');
      const seed=TeamMemory.snapshot(data,Object.values(remote.entries||{}),s.uid,group,m.origin);
      if(!seed.rows.length && !seed.cards.length) throw Error('Нет новых данных для переноса.');
      await C.publish(s,{...(previous||template),seed});
    } else {
      if(previous?.seed && previous.group!==group) throw Error('У шаблона уже есть история в другой группе.');
      await C.publish(s,template);
    }
    await exchange();
    return;
  } else if(!['teamSettings','discardTeam'].includes(m.op)) throw Error('Неизвестная команда.');
  await ordered(async()=>{
    const data=(await local.get(id))[id];
    if(!data?.config) throw Error('Сначала настрой поля на сайте.');
    if(m.op==='discardTeam') delete data.outbox;
    else setMode(data,m.group,m.write,account.uid);
    await local.set({[id]:data});
  });
}
