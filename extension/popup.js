const $ = id => document.getElementById(id);
const fail = err => $('error').textContent = err.message;
$('team').onclick = ()=>chrome.runtime.openOptionsPage();
async function version() {
  const {release} = await chrome.storage.local.get('release');
  const current = chrome.runtime.getManifest().version;
  const offer = Releases.offer(release,current);
  const status = release?.failed ? 'GitHub недоступен' : offer ? 'есть обновление' :
    release?.checked ? 'обновлений нет' : 'проверка ещё не завершена';
  $('version').textContent = `Версия ${current} · ${status}`;
  $('release').hidden = !offer;
  if (offer) $('release').textContent = `Обновить до ${offer.version} →`;
}
$('check').onclick = async () => {
  $('error').textContent = '';
  $('check').disabled = true;
  $('check').textContent = 'Проверяю…';
  try {
    const result = await chrome.runtime.sendMessage({op:'checkRelease'});
    if (result?.error) throw Error(result.error);
    await version();
  } catch(e) {fail(e);}
  finally {
    $('check').disabled = false;
    $('check').textContent = 'Проверить обновления';
  }
};
$('release').onclick = ()=>chrome.tabs.create({url:chrome.runtime.getURL('updates.html')});
chrome.storage.onChanged.addListener((c,area)=>{if(area==='local' && c.release) version().catch(fail);});
version().catch(fail);
$('demo').onclick = () => chrome.tabs.create({url: chrome.runtime.getURL('demo.html')});

async function init() {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if (!/^https?:\/\//.test(tab?.url)) return;
  if (!URL.canParse(tab.url)) return;
  const {origin, hostname, protocol} = new URL(tab.url);
  const match = protocol + '//' + hostname + '/*';
  const id = 'site:' + origin;
  const {[id]:data,templates,teamStatus} = await chrome.storage.local.get([id,'templates','teamStatus']);
  const shared=templates?.some(t=>t.origin===origin);
  if(shared && !data?.config) {
    $('useTeam').hidden=false;
    $('useTeam').onclick=()=>chrome.runtime.openOptionsPage();
  }
  if(data?.config) {
    const mode=data.team?.group==='' || !teamStatus?.at ? 'Только локально' : data.team?.write ? 'Запись в Firebase' : 'Только чтение';
    $('connection').textContent=mode + (data.outbox?.length ? ` · очередь: ${data.outbox.length}` : '') +
      (data.team?.group!=='' && teamStatus?.error ? ` · ${teamStatus.error}` : '');
  }
  const enabled = data?.config && await chrome.permissions.contains({origins:[match]});
  $('site').textContent = origin;
  $('setup').hidden = false;
  $('stop').hidden = !data?.config;
  $('info').textContent = enabled
    ? 'Настроено. Учитывается нажатие кнопки сохранения, даже если сайт позже вернул ошибку.'
    : shared ? 'В команде уже настроены поля и кнопка сохранения для этого сайта.' :
      'Выбери поставщика, наценку, код 1С и кнопку сохранения. Доступ запрашивается для этого сайта.';
  if (enabled) {
    const all = await chrome.storage.local.get(null);
    $('pair').hidden = false;
    for (const [k,v] of Object.entries(all)) {
      if (k.startsWith('site:') && k!==id && v.config) $('source').add(new Option(k.slice(5), k.slice(5)));
    }
    $('source').value = data.source || '';
    $('source').onchange = () => send('source');
  }
  if (enabled) $('setup').textContent = 'Выбрать поля заново';
  $('setup').onclick = async () => {
    try {
      if (!await chrome.permissions.request({origins:[match]})) throw Error('Нет доступа к сайту.');
      await chrome.scripting.executeScript({target:{tabId:tab.id}, files:['core.js','releases.js','memory.js','page.js']});
      await chrome.tabs.sendMessage(tab.id, {op:'pick'});
      window.close();
    } catch (e) {fail(e);}
  };
  async function send(op) {
    try {
      const result = await chrome.runtime.sendMessage({op, origin, source:$('source').value, at:data.last?.at});
      if (result?.error) throw Error(result.error);
      location.reload();
    } catch (e) {fail(e);}
  }
  $('stop').onclick = () => send('disconnect');
  if (!data?.rows.length) return;
  $('history').hidden = false;
  $('undo').hidden = !data.last;
  const {percent,stats} = MarkupMemory;
  if (data.last) $('last').textContent = `Последняя: ${data.last.name} · ${percent(data.last.value)} · ${data.last.code || 'без кода 1С'}`;
  $('undo').onclick = () => send('undo');
  $('clear').onclick = () => {
    if ($('clear').dataset.sure) return send('clear');
    $('clear').dataset.sure = '1';
    $('clear').textContent = 'Да, удалить локальные записи сайта';
  };
  for (const row of data.rows) {
    const {total,usual,hits} = stats(row.list);
    const line = document.createElement('div');
    line.textContent = `${row.name} · ${percent(usual)} (${hits} из ${total})`;
    $('rows').append(line);
  }
}
init().catch(fail);
