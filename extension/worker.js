importScripts('core.js','releases.js','memory.js','connection.js','sync.js','changes.js');

const current = chrome.runtime.getManifest().version;
const updatesPage = chrome.runtime.getURL('updates.html');
let checking;
async function checkRelease(selected) {
  const {release: old} = await chrome.storage.local.get('release');
  const channel=selected||Releases.channel(old),preview=channel==='beta';
  const release = {...(channel===Releases.channel(old)?old:{}),channel,failed:false,checked:Date.now()};
  release.stableVersion=old?.stableVersion || (old?.channel!=='beta'?old?.version:undefined);
  if(preview!==Releases.betaName(release.display)) {
    delete release.version;
    delete release.display;
    delete release.notes;
  }
  release.local = await Releases.localVersion().catch(()=>null);
  const request=url=>fetch(url,{
    credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    redirect:'error', signal:AbortSignal.timeout(12000)
  });
  try {
    const response = await request(preview?Releases.feed:Releases.api);
    if (response.status===404) {
      delete release.version;
      delete release.display;
      delete release.notes;
    } else {
      if (!response.ok) throw Error('GitHub unavailable');
      const body=await response.json();
      const info=preview?body.map(item=>Releases.parse(item,true)).find(Boolean):Releases.parse(body);
      if (!info && !preview) throw Error('Incomplete release');
      if(info) Object.assign(release,info);
      else {delete release.version;delete release.notes;delete release.display;}
      if(preview) release.stableVersion=body.map(item=>Releases.parse(item)).find(Boolean)?.version||release.stableVersion;
    }
  } catch {
    try {
      // The workflow advances stable only after publishing the ZIP. A cached
      // manifest can lag behind a more recent successful release API result.
      const response=await request(preview?Releases.beta:Releases.stable);
      if(!response.ok) throw Error();
      const {version,version_name}=await response.json();
      if(!Releases.valid(version) || preview!==Releases.betaName(version_name)) throw Error();
      if(!Releases.valid(release.version) || Releases.newer(version,release.version)) {
        release.version=version;
        if(preview) release.display=version_name;
        release.notes='Подробности на странице выпуска GitHub.';
      }
    } catch {release.failed=true;}
  }
  if(!preview) release.stableVersion=release.version;
  await chrome.storage.local.set({release});
  await badge(release);
}
function check(selected) {
  if(checking && selected) return checking.then(()=>check(selected));
  if (!checking) checking = checkRelease(selected).finally(()=>{checking=null;});
  return checking;
}
async function badge(state) {
  const offer = Releases.offer(state,current);
  await chrome.action.setBadgeBackgroundColor({color:'#11675f'});
  await chrome.action.setBadgeText({text:offer ? '↑' : ''});
}
async function schedule() {
  if (!await chrome.alarms.get('releases')) {
    await chrome.alarms.create('releases',{periodInMinutes:360});
  }
  const {release} = await chrome.storage.local.get('release');
  await badge(release);
  if (!release || Date.now()-release.checked > 3600000 || release.local!==current) await check();
}
const scriptsJS = ['core.js','releases.js','memory.js','holiday.js','theme.js','changes.js','transfer.js','page.js'];
async function ensureSite(match,exclude) {
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  const entry = scripts.find(s=>s.matches.includes(match));
  if (!entry) {
    await chrome.scripting.registerContentScripts([{
      id:'site-'+crypto.randomUUID(),matches:[match],js:scriptsJS,
      runAt:'document_start',persistAcrossSessions:true,...(exclude?{excludeMatches:[exclude]}:{})
    }]);
  } else if (entry.js.join()!==scriptsJS.join()) {
    await chrome.scripting.updateContentScripts([{id:entry.id,js:scriptsJS}]);
  }
}
async function removeSite(match) {
  const scripts=await chrome.scripting.getRegisteredContentScripts();
  const ids=scripts.filter(s=>s.matches.includes(match)).map(s=>s.id);
  if(ids.length) await chrome.scripting.unregisterContentScripts({ids});
  await chrome.permissions.remove({origins:[match]});
}
async function cities(origin,data,enable) {
  const pattern=TeamMemory.cityMatch(origin);
  if(!pattern || !data.config) throw Error('Сначала настрой основной сайт.');
  if(enable) {
    if(!await chrome.permissions.contains({origins:[pattern]})) throw Error('Разреши доступ к поддоменам.');
    await ensureSite(pattern,TeamMemory.match(origin));
  }
  data.subdomains=enable;
  await chrome.storage.local.set({['site:'+origin]:data});
  if(!enable) return removeSite(pattern);
  await attachTabs(origin,pattern);
}
async function attachTabs(origin,pattern) {
  const tabs=await chrome.tabs.query({url:pattern});
  for(const tab of tabs) {
    if(!tab.url) continue;
    const actual=new URL(tab.url).origin;
    if(actual!==origin && !TeamMemory.parentSites(actual).includes(origin)) continue;
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:scriptsJS}).catch(()=>{});
  }
}
async function restoreSites() {
  const all = await chrome.storage.local.get(null);
  const cleanup={};
  if(all.cardChanges?.some(row=>row.items.photos)) cleanup.cardChanges=CardChanges.history(all.cardChanges);
  for(const [key,map] of Object.entries(all)) {
    if(key.startsWith('changeFields:') && map && Object.hasOwn(map,'photos')) {
      delete map.photos;
      cleanup[key]=map;
    }
  }
  if(Object.keys(cleanup).length) await chrome.storage.local.set(cleanup);
  for (const [k,v] of Object.entries(all)) {
    if (!k.startsWith('site:') || !v?.config || !TeamMemory.validOrigin(k.slice(5))) continue;
    const match = TeamMemory.match(k.slice(5));
    if (await chrome.permissions.contains({origins:[match]})) await ensureSite(match);
    const pattern=v.subdomains && TeamMemory.cityMatch(k.slice(5));
    if(pattern && await chrome.permissions.contains({origins:[pattern]})) await ensureSite(pattern,match);
  }
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='releases') check();});

// Keep writes ordered even if two tabs are saving at once.
let pending = Promise.resolve();
function ordered(task) {
  const result=pending.then(task);
  pending=result.catch(()=>{});
  return result;
}

chrome.runtime.onInstalled.addListener(async()=>{
  // A rollback can leave a cached revision from a client that did not
  // understand the extra template fields.
  await chrome.storage.local.remove('fieldAccess');
  await startTeam();
});
chrome.runtime.onStartup.addListener(startTeam);
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='team') syncTeam();});
const teamPage=chrome.runtime.getURL('team.html');
chrome.runtime.onInstalled.addListener(()=>{
  pending = pending.then(restoreSites).catch(e=>console.warn(e.message));
});
chrome.runtime.onStartup.addListener(()=>ordered(restoreSites).catch(e=>console.warn(e.message)));
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Internal release commands do not depend on the active tab or sender URL.
  const task = message.op==='chooseChannel' && sender.url?.split('#')[0]===updatesPage &&
    ['stable','beta'].includes(message.channel) ? check(message.channel) :
    message.op==='checkRelease' ? check() :
    message.op==='showRelease' ? handle(message,sender) :
    message.op==='mapChanges' && message.share===true ? cloud(()=>handle(message,sender)) :
    sender.url?.split('#')[0]===teamPage ? cloud(()=>settings(message)) : ordered(()=>handle(message,sender));
  task.then(value => reply({ok:true,value}), error => reply({error:error.message}));
  return true;
});

async function handle(m, sender) {
  const popup = sender.url === chrome.runtime.getURL('popup.html');
  if (m.op==='showRelease') {
    const {release} = await chrome.storage.local.get('release');
    if (Releases.offer(release,current)) await chrome.tabs.create({url:updatesPage});
    return;
  }
  if(popup && m.op==='clearChanges') return chrome.storage.local.remove('cardChanges');
  const actual = popup ? m.origin : URL.canParse(sender.url) ? new URL(sender.url).origin : '';
  if (!TeamMemory.validOrigin(actual) || (!popup && sender.frameId !== 0)) throw Error('Открой рабочий сайт.');
  const store = chrome.storage.local;
  // Content scripts cannot choose the site whose history they modify.
  const keys=[actual,...TeamMemory.parentSites(actual)].map(o=>'site:'+o);
  const sites=await store.get(keys);
  const origin=popup?actual:TeamMemory.siteOrigin(actual,sites);
  const id = 'site:' + origin;
  const data = sites[id] || {rows: []};
  if(!popup && data.config && m.op==='mapChanges') {
    if(m.version!==data.config.version) throw Error('Настройки изменились. Обнови вкладку.');
    const mapping=TeamMemory.changeMap(m.mapping);
    if(m.share===true) return publishFields(origin,m.version,mapping,m.create===true);
    const plan=TeamMemory.fieldPlan(await store.get([id,'account','fieldAccess','templates']),origin);
    if(plan.locked || (plan.owner && !data.fieldsPaused)) throw Error('Поля заданы владельцем.');
    delete data.changeFields;
    return store.set({[id]:data,['changeFields:'+origin]:mapping});
  }
  if(!popup && data.config && m.op==='markChange' && CardChanges.copy(data)) {
    const {cardChanges=[]}=await store.get('cardChanges');
    CardChanges.mark(cardChanges,origin,data,m.code,[m]);
    return store.set({cardChanges});
  }
  if(popup && m.op==='cities') return cities(origin,data,m.enable===true);
  if(popup && m.op==='restoreAccess' && data.config) {
    const pattern=TeamMemory.match(origin);
    if(!await chrome.permissions.contains({origins:[pattern]})) throw Error('Нет доступа к сайту.');
    await ensureSite(pattern);
    return attachTabs(origin,pattern);
  }
  if (m.op === 'configure' && !popup) {
    if(m.origin!==undefined && m.origin!==origin) throw Error('Сайт изменился. Открой меню заново.');
    const match = TeamMemory.match(origin);
    if (!await chrome.permissions.contains({origins:[match]})) throw Error('Разреши доступ к сайту.');
    await ensureSite(match);
    data.config = m.config;
    data.autoTemplate=false;
  } else if(m.op==='position' && !popup && data.config) {
    if(![m.x,m.y].every(n=>Number.isFinite(n) && n>=0 && n<=1)) throw Error('Проверь позицию.');
    data.position={x:m.x,y:m.y};
  } else if (m.op === 'record' && data.config && !popup) {
    if (m.version !== data.config.version) throw Error('Настройка изменилась.');
    const last = data.last;
    if (last && last.tab === sender.tab.id && Date.now() - last.at < 850 &&
        last.id === MarkupMemory.key(m.name) && last.value === m.value &&
        last.code === (m.code || undefined)) return rememberChanges(m,origin,data);
    MarkupMemory.record(data, m.name, m.value, m.code);
    data.last.tab = sender.tab.id;
    if(data.team?.write && data.team.uid) {
      const {templates}=await store.get('templates');
      const published=data.team.group==='original' && templates?.some(t=>t.origin===origin);
      const event=TeamMemory.entry(data.team.group,data.last,published?origin:undefined);
      if(['ok','warn','fixed','accepted'].includes(m.check)) event.check=m.check;
      (data.outbox??=[]).push(event);
      data.last.sharedID=event.id;
    }
  } else if(m.op==='acceptSupplier' && !popup && data.config) {
    const shared=!!(data.team?.write && data.team.uid);
    if(m.version!==data.config.version || m.shared!==shared) throw Error('Настройки изменились. Проверь пару ещё раз.');
    const pair=TeamMemory.alias({id:crypto.randomUUID(),original:m.original,copy:m.copy,uid:shared?data.team.uid:null});
    if(!pair) throw Error('Проверь названия поставщиков.');
    const aliases=shared?TeamMemory.view(await store.get(null)).aliases:data.aliases||[];
    if(aliases.some(p=>MarkupMemory.samePair(p,pair.original,pair.copy))) return;
    if(shared) (data.outbox??=[]).push({id:pair.id,alias:pair,at:Date.now()});
    else (data.aliases??=[]).push(pair);
  } else if(m.op==='forgetSupplier' && data.config) {
    const localPair=data.aliases?.find(p=>p.id===m.id);
    if(localPair) data.aliases=data.aliases.filter(p=>p.id!==m.id);
    else {
      const pair=TeamMemory.view(await store.get(null)).aliases.find(p=>p.id===m.id);
      if(!pair || !data.team?.write || pair.uid!==data.team.uid) throw Error('Отменить может автор с записью или владелец.');
      (data.outbox??=[]).push({id:crypto.randomUUID(),forgetAlias:m.id,at:Date.now(),detail:`${pair.original} ↔ ${pair.copy}`});
    }
  } else if (m.op === 'source' && popup && data.config) {
    const sites=m.sources??(m.source?[m.source]:[]);
    if(!Array.isArray(sites)) throw Error('Проверь список сайтов.');
    const all=await store.get(null);
    for(const s of sites) {
      if(!TeamMemory.validOrigin(s) || s===origin || !(all['site:'+s]?.config ||
        all.templates?.some(t=>t.origin===s && t.group==='original') || MarkupMemory.sources(data).includes(s)))
        throw Error('Сначала подключи сайт с оригиналами.');
    }
    if(sites.length && data.team?.group==='original') {
      if(data.outbox?.length) throw Error('Сначала отправь очередь этого сайта.');
      data.team.group='copy';
    }
    data.sources=[...new Set(sites)];
    data.source=data.sources[0]||'';
    data.autoTemplate=false;
  } else if (m.op === 'undo' && popup) {
    const sharedID=data.last?.sharedID;
    const last=data.last;
    MarkupMemory.undo(data, m.at);
    if(sharedID && data.team?.write && data.team.uid) {
      (data.outbox??=[]).push({id:crypto.randomUUID(),remove:sharedID,at:Date.now(),
        detail:TeamConnection.describeCard(last)});
    }
  } else if (m.op === 'clear' && popup) {
    if(data.outbox?.length) throw Error('Сначала отправь или сбрось очередь общей памяти.');
    data.rows = [];
    delete data.last;
    delete data.copies;
  } else if (m.op === 'disconnect' && popup) {
    if(data.outbox?.length) throw Error('Сначала отправь или сбрось очередь общей памяти.');
    const pattern=data.subdomains && TeamMemory.cityMatch(origin);
    delete data.subdomains;
    delete data.config;
    delete data.source;
    delete data.sources;
    delete data.team;
    delete data.changeFields;
    delete data.fieldsPaused;
    await store.set({[id]:data});
    if(pattern) await removeSite(pattern);
    const match = TeamMemory.match(origin);
    const all = await store.get(null);
    if (!Object.keys(all).some(k => k.startsWith('site:') && all[k]?.config &&
      TeamMemory.validOrigin(k.slice(5)) && TeamMemory.match(k.slice(5))===match)) {
      await removeSite(match);
    }
    return;
  } else throw Error('Открой настроенную страницу.');
  await store.set({[id]:data});
  if(data.outbox?.length) syncTeam(false);
  return rememberChanges(m,origin,data);
}
async function rememberChanges(m,origin,data) {
  const store=chrome.storage.local;
  if(m.op==='record' && m.transfer && MarkupMemory.codeId(m.code)) {
    try {
      const {cardChanges=[]}=await store.get('cardChanges');
      if(CardChanges.copy(data)) {
        if(!m.transfer.marks?.length) return;
        CardChanges.mark(cardChanges,origin,data,m.code,m.transfer.marks);
        await store.set({cardChanges});
      } else {
        const next=CardChanges.merge(cardChanges,origin,m.code,m.transfer.delta);
        if(next!==cardChanges) await store.set({cardChanges:next});
      }
    } catch {return {warning:'Наценка записана. Не удалось сохранить изменения полей. Проверь свободное место в профиле.'};}
  }
}
