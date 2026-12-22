importScripts('core.js','releases.js');

const current = chrome.runtime.getManifest().version;
const updatesPage = chrome.runtime.getURL('updates.html');
let checking;
async function checkRelease() {
  const {release: old} = await chrome.storage.local.get('release');
  const release = {...old, failed:false, checked:Date.now()};
  release.local = await Releases.localVersion().catch(()=>null);
  try {
    // A public endpoint with CORS. No site names, account, cookies or form values.
    const response = await fetch(Releases.api,{
      credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
      redirect:'error', signal:AbortSignal.timeout(12000)
    });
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
    release.failed = true; // Keep a previous offer if GitHub is unreachable.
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
const scriptsJS = ['core.js','releases.js','page.js'];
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
    if (!k.startsWith('site:') || !v.config) continue;
    const url = new URL(k.slice(5));
    const match = `${url.protocol}//${url.hostname}/*`;
    if (await chrome.permissions.contains({origins:[match]})) await ensureSite(match);
  }
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='releases') check();});

// Keep writes ordered even if two tabs are saving at once.
let pending = Promise.resolve();
chrome.runtime.onInstalled.addListener(()=>{
  pending = pending.then(restoreSites).catch(e=>console.warn(e.message));
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const update = ['checkRelease','showRelease'].includes(message.op);
  const task = update ? handle(message,sender) : pending.then(() => handle(message, sender));
  if (!update) pending = task.catch(() => {});
  task.then(() => reply({ok: true}), error => reply({error: error.message}));
  return true;
});

async function handle(m, sender) {
  const popup = sender.url === chrome.runtime.getURL('popup.html');
  if (m.op==='showRelease') {
    const {release} = await chrome.storage.local.get('release');
    if (Releases.offer(release,current)) await chrome.tabs.create({url:updatesPage});
    return;
  }
  if (m.op==='checkRelease' && (popup || sender.url===updatesPage)) return check();
  const origin = new URL(popup ? m.origin : sender.url).origin;
  if (!/^https?:\/\//.test(origin) || (!popup && sender.frameId !== 0)) throw Error('Нет доступа.');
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
  } else if (m.op === 'source' && popup && data.config) {
    if (m.source && (m.source === origin || !(await store.get('site:'+m.source))['site:'+m.source]?.config))
      throw Error('Сначала подключи сайт с оригиналами.');
    data.source = m.source;
  } else if (m.op === 'undo' && popup) {
    MarkupMemory.undo(data, m.at);
  } else if (m.op === 'clear' && popup) {
    data.rows = [];
    delete data.last;
    delete data.copies;
  } else if (m.op === 'disconnect' && popup) {
    delete data.config;
    delete data.source;
    await store.set({[id]:data});
    const match = new URL(origin).protocol + '//' + new URL(origin).hostname + '/*';
    const all = await store.get(null);
    if (!Object.keys(all).some(k => k.startsWith('site:') && all[k].config &&
      new URL(k.slice(5)).hostname === new URL(origin).hostname &&
      new URL(k.slice(5)).protocol === new URL(origin).protocol)) {
      const scripts = await chrome.scripting.getRegisteredContentScripts();
      const ids = scripts.filter(s => s.matches.includes(match)).map(s => s.id);
      if (ids.length) await chrome.scripting.unregisterContentScripts({ids});
      await chrome.permissions.remove({origins:[match]});
    }
    return;
  } else throw Error('Открой настроенную страницу.');
  await store.set({[id]:data});
}
