importScripts('core.js','releases.js','memory.js','connection.js','sync.js');

const current = chrome.runtime.getManifest().version;
const updatesPage = chrome.runtime.getURL('updates.html');
let checking;
async function checkRelease() {
  const {release: old} = await chrome.storage.local.get('release');
  const release = {...old, failed:false, checked:Date.now()};
  release.local = await Releases.localVersion().catch(()=>null);
  const request=url=>fetch(url,{
    credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    redirect:'error', signal:AbortSignal.timeout(12000)
  });
  try {
    const response = await request(Releases.api);
    if (response.status===404) {
      delete release.version;
      delete release.notes;
    } else {
      if (!response.ok) throw Error('GitHub unavailable');
      const info = Releases.parse(await response.json());
      if (!info) throw Error('Incomplete release');
      Object.assign(release,info);
    }
  } catch {
    try {
      // The workflow advances stable only after publishing the ZIP. A cached
      // manifest can lag behind a more recent successful release API result.
      const response=await request(Releases.stable);
      if(!response.ok) throw Error();
      const {version}=await response.json();
      if(!Releases.valid(version)) throw Error();
      if(!Releases.valid(release.version) || Releases.newer(version,release.version)) {
        release.version=version;
        release.notes='Подробности на странице выпуска GitHub.';
      }
    } catch {release.failed=true;}
  }
  await chrome.storage.local.set({release});
  await badge(release);
}
function check() {
  if (!checking) checking = checkRelease().finally(()=>{checking=null;});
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
const scriptsJS = ['core.js','releases.js','memory.js','page.js'];
async function ensureSite(match) {
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  const entry = scripts.find(s=>s.matches.includes(match));
  if (!entry) {
    await chrome.scripting.registerContentScripts([{
      id:'site-'+crypto.randomUUID(),matches:[match],js:scriptsJS,
      runAt:'document_start',persistAcrossSessions:true
    }]);
  } else if (entry.js.join()!==scriptsJS.join()) {
    await chrome.scripting.updateContentScripts([{id:entry.id,js:scriptsJS}]);
  }
}
async function restoreSites() {
  const all = await chrome.storage.local.get(null);
  for (const [k,v] of Object.entries(all)) {
    if (!k.startsWith('site:') || !v?.config || !TeamMemory.validOrigin(k.slice(5))) continue;
    const match = TeamMemory.match(k.slice(5));
    if (await chrome.permissions.contains({origins:[match]})) await ensureSite(match);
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

chrome.runtime.onInstalled.addListener(startTeam);
chrome.runtime.onStartup.addListener(startTeam);
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='team') syncTeam();});
const teamPage=chrome.runtime.getURL('team.html');
chrome.runtime.onInstalled.addListener(()=>{
  pending = pending.then(restoreSites).catch(e=>console.warn(e.message));
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Internal release commands do not depend on the active tab or sender URL.
  const task = message.op==='checkRelease' ? check() :
    message.op==='showRelease' ? handle(message,sender) :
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
  const origin = popup ? m.origin : URL.canParse(sender.url) ? new URL(sender.url).origin : '';
  if (!TeamMemory.validOrigin(origin) || (!popup && sender.frameId !== 0)) throw Error('Открой рабочий сайт.');
  const store = chrome.storage.local;
  const id = 'site:' + origin;
  const data = (await store.get(id))[id] || {rows: []};
  if (m.op === 'configure' && !popup) {
    const url = new URL(origin);
    const match = `${url.protocol}//${url.hostname}/*`;
    if (!await chrome.permissions.contains({origins:[match]})) throw Error('Разреши доступ к сайту.');
    await ensureSite(match);
    data.config = m.config;
  } else if (m.op === 'record' && data.config && !popup) {
    if (m.version !== data.config.version) throw Error('Настройка изменилась.');
    const last = data.last;
    if (last && last.tab === sender.tab.id && Date.now() - last.at < 850 &&
        last.id === MarkupMemory.key(m.name) && last.value === m.value &&
        last.code === (m.code || undefined)) return;
    MarkupMemory.record(data, m.name, m.value, m.code);
    data.last.tab = sender.tab.id;
    if(data.team?.write && data.team.uid) {
      const event=TeamMemory.entry(data.team.group,data.last);
      (data.outbox??=[]).push(event);
      data.last.sharedID=event.id;
    }
  } else if (m.op === 'source' && popup && data.config) {
    if (m.source && (m.source === origin || !(await store.get('site:'+m.source))['site:'+m.source]?.config))
      throw Error('Сначала подключи сайт с оригиналами.');
    data.source = m.source;
  } else if (m.op === 'undo' && popup) {
    const sharedID=data.last?.sharedID;
    MarkupMemory.undo(data, m.at);
    if(sharedID && data.team?.write && data.team.uid) {
      (data.outbox??=[]).push({id:crypto.randomUUID(),remove:sharedID});
    }
  } else if (m.op === 'clear' && popup) {
    if(data.outbox?.length) throw Error('Сначала отправь или сбрось очередь общей памяти.');
    data.rows = [];
    delete data.last;
    delete data.copies;
  } else if (m.op === 'disconnect' && popup) {
    if(data.outbox?.length) throw Error('Сначала отправь или сбрось очередь общей памяти.');
    delete data.config;
    delete data.source;
    delete data.team;
    await store.set({[id]:data});
    const match = new URL(origin).protocol + '//' + new URL(origin).hostname + '/*';
    const all = await store.get(null);
    if (!Object.keys(all).some(k => k.startsWith('site:') && all[k]?.config &&
      TeamMemory.validOrigin(k.slice(5)) && TeamMemory.match(k.slice(5))===match)) {
      const scripts = await chrome.scripting.getRegisteredContentScripts();
      const ids = scripts.filter(s => s.matches.includes(match)).map(s => s.id);
      if (ids.length) await chrome.scripting.unregisterContentScripts({ids});
      await chrome.permissions.remove({origins:[match]});
    }
    return;
  } else throw Error('Открой настроенную страницу.');
  await store.set({[id]:data});
  if(data.outbox?.length) syncTeam(false);
}
