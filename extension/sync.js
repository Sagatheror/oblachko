// Network operations run in order, independently of local card writes.
let network=Promise.resolve();
function cloud(task) {
  const result=network.then(task);
  network=result.catch(()=>{});
  return result;
}
const local=chrome.storage.local;
const emptyCache={templates:[],sharedEntries:[],sharedAliases:[],teamRevision:null,fieldAccess:null};
async function resetTeam(migrating=false) {
  await ordered(async()=>{
    const changes={...emptyCache,account:null,teamStatus:null};
    for(const [k,v] of Object.entries(await local.get(null))) {
      if(!k.startsWith('site:') || !v?.team) continue;
      if(migrating && v.outbox?.length) v.legacyOutbox=v.outbox;
      delete v.outbox;
      delete v.team;
      delete v.autoTemplate;
      delete v.changeFields;
      delete v.fieldsPaused;
      delete v.templateAt;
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
  let session;
  try {
    session=await TeamConnection.session();
    if(!session) return;
    const all=await local.get(null);
    const sites=Object.keys(all).filter(k=>k.startsWith('site:') &&
      all[k]?.team?.write && all[k].team.uid===session.uid);
    const ops=sites.flatMap(k=>all[k].outbox||[]);
    const sent=new Set(ops.map(op=>op.id));
    // Older clients strip unknown template properties. Refresh their cached
    // templates on the first successful exchange after an upgrade/rollback.
    const initialized=all.fieldAccess?.uid===session.uid && all.fieldAccess.version===chrome.runtime.getManifest().version;
    const snapshot=await TeamConnection.exchange(session,ops,initialized?all.teamRevision:null,all.sharedEntries,refresh,all.sharedAliases,
      sites.length?chrome.runtime.getManifest().version:null);
    if(refresh && !initialized) {
      try {
        const {role}=await TeamConnection.access(session);
        snapshot.fieldAccess={uid:session.uid,owner:role==='owner',version:chrome.runtime.getManifest().version};
      } catch { /* Retry the role lookup on the next sync. */ }
    }
    await ordered(async()=>{
      const changes={...snapshot,teamStatus:{at:Date.now()}};
      // Re-read after the network round trip to keep concurrent saves and edits.
      const templates=snapshot.templates||all.templates||[];
      const keys=refresh?Object.keys(all).filter(k=>k.startsWith('site:')):sites;
      for(const [k,v] of Object.entries(await local.get(keys))) {
        if(v.outbox?.some(op=>sent.has(op.id))) {
          if(v.last?.sharedID && sent.has(v.last.sharedID)) v.last.syncedAt=Date.now();
          v.outbox=v.outbox.filter(op=>!sent.has(op.id));
          changes[k]=v;
        }
        if(refresh && TeamMemory.follow(v,all.templates?.find(t=>t.origin===k.slice(5)),
          templates.find(t=>t.origin===k.slice(5)),session.uid)) changes[k]=v;
      }
      await local.set(changes);
      for(const key of sites) {
        const last=changes[key]?.last;
        if(!last?.sharedID || !sent.has(last.sharedID) || !Number.isInteger(last.tab)) continue;
        chrome.tabs.sendMessage(last.tab,{op:'synced',code:last.code||'',name:last.name,value:last.value},{frameId:0}).catch(()=>{});
      }
    });
  } catch(e) {
    // A validation failure on a multi-path write need not mean that access
    // to the team was revoked. Keep the queue and verify read access first.
    if(session && e.denied && e.write) {
      try {
        await TeamConnection.request(session,'team/revision');
        e.denied=false;
      } catch(readError) {
        if(readError.denied) e=readError;
      }
    }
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
  if(data.team && data.team.group!==group) {
    data.autoTemplate=false;
    delete data.changeFields;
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
    TeamMemory.applyTemplate(data,t);
    await ensureSite(match);
    changes[key]=data;
  }
  await local.set(changes);
  // Content script registrations only affect future navigations. Attach to
  // open cards too; page.js guards against registering its listeners twice.
  for(const origin of m.origins) {
    const pattern=changes['site:'+origin].subdomains && TeamMemory.cityMatch(origin);
    await attachTabs(origin,pattern||TeamMemory.match(origin));
  }
}
// Called only on the network queue. Re-read the published template to keep
// its initial history and base fields intact when editing just the mapping.
async function publishFields(origin,version,mapping,create) {
  const C=TeamConnection,s=await C.session();
  if(!s || (await C.access(s)).role!=='owner') throw Error('Только владелец может менять общие поля.');
  const remote=await C.request(s,'team/templates');
  const previous=Object.values(remote||{}).map(text=>TeamMemory.template(JSON.parse(text))).find(t=>t.origin===origin);
  const id='site:'+origin;
  const {[id]:data,account}=await local.get([id,'account']);
  const group=TeamMemory.groupOf(data);
  if(account?.uid!==s.uid || !data?.config || (data.team && data.team.uid!==s.uid) || !group || version!==data.config.version ||
    (previous && previous.group!==group) || (!previous && !create)) throw Error('Обнови шаблон сайта и повтори.');
  const base=previous||{origin,group,config:data.config,sources:MarkupMemory.sources(data)};
  await C.publish(s,{...base,changeFields:mapping});
  await ordered(async()=>{
    const site=(await local.get(id))[id];
    if((site?.team && site.team.uid!==s.uid) || site?.config?.version!==version) return;
    if(site.team) site.changeFields=mapping;
    await local.set({[id]:site,['changeFields:'+origin]:mapping});
  });
  await exchange();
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
  if(m.op==='dashboard' || m.op==='journal') {
    const s=await C.session();
    const members=await C.request(s,'members')||{};
    if(m.op==='journal') return C.journal(s,members);
    const [reports,entries]=await Promise.all([C.request(s,'reports'),C.request(s,'team/entries')]);
    const start=new Date();
    start.setHours(0,0,0,0);
    start.setDate(start.getDate()-([1,7,30].includes(m.days)?m.days-1:0));
    return TeamMemory.dashboard(members,s.uid,entries,reports,m.days===0?0:start.getTime());
  }
  if(m.op==='forgetAlias') {
    const {sharedAliases}=await local.get('sharedAliases');
    const pair=sharedAliases?.find(p=>p.id===m.id);
    if(!pair) throw Error('Пара не найдена. Обнови память.');
    await C.change(await C.session(),{['team/aliases/'+m.id]:null,'team/revision':crypto.randomUUID()},
      'unpair',`${pair.original} ↔ ${pair.copy}`);
    await exchange();
    return;
  }
  if(['access','member','setModerator','directory','feedback','submit','answer'].includes(m.op)) {
    const s=await C.session();
    if(!s || s.uid!==m.account) throw Error('Аккаунт изменился. Обнови страницу.');
    if(m.op==='access') return C.access(s);
    if(m.op==='directory') return C.directory(s);
    if(m.op==='submit') return C.submit(s,m.type,m.text);
    if(m.op==='answer') return C.answer(s,m);
    if(m.op==='feedback') {
      if(!m.all) return {items:{[s.uid]:await C.request(s,'feedback/'+s.uid)||{}}};
      const [items,names]=await Promise.all([C.request(s,'feedback'),C.members(s)]);
      return {items:items||{},names};
    }
    return C.manage(s,m);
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
    const template={origin:m.origin,config:data.config,sources:MarkupMemory.sources(data),group,seed:previous?.seed,
      changeFields:previous?.changeFields};
    if(m.op==='history') {
      if(previous?.seed) throw Error('Начальная история сайта уже загружена. Обнови память.');
      if(previous && previous.group!==group) throw Error('Сначала обнови роль в шаблоне команды.');
      if(data.outbox?.length) throw Error('Сначала отправь очередь кнопкой «Обновить».');
      const seed=TeamMemory.snapshot(data,Object.values(remote.entries||{}),s.uid,group,m.origin);
      if(!seed.rows.length && !seed.cards.length) throw Error('Нет новых данных для переноса.');
      await C.publish(s,{...(previous||template),seed},'history');
    } else {
      if(previous?.seed && previous.group!==group) throw Error('У шаблона уже есть история в другой группе.');
      await C.publish(s,template);
    }
    await exchange();
    return;
  } else if(!['teamSettings','discardTeam','pauseTemplate'].includes(m.op)) throw Error('Неизвестная команда.');
  await ordered(async()=>{
    const data=(await local.get(id))[id];
    if(!data?.config) throw Error('Сначала настрой поля на сайте.');
    if(m.op==='pauseTemplate') {
      data.autoTemplate=false;
      data.fieldsPaused=true;
    }
    else if(m.op==='discardTeam') delete data.outbox;
    else setMode(data,m.group,m.write,account.uid);
    await local.set({[id]:data});
  });
}
