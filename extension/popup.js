const $ = id => document.getElementById(id);
const fail = err => $('error').textContent = err.message;
$('team').onclick = ()=>chrome.runtime.openOptionsPage();
async function version() {
  const {release} = await chrome.storage.local.get('release');
  const current = chrome.runtime.getManifest().version;
  const offer = Releases.offer(release,current);
  const status = release?.failed ? 'GitHub недоступен' : offer ? 'есть обновление' :
    Releases.newer(current,release?.version) ? `на GitHub ${release.version} · локальная сборка новее` :
    release?.checked ? 'обновлений нет' : 'проверка ещё не завершена';
  $('version').textContent = `Версия ${current} · ${status}`;
  $('release').hidden = !offer;
  $('manage').hidden = !!offer;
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
$('manage').onclick = $('release').onclick = ()=>chrome.tabs.create({url:chrome.runtime.getURL('updates.html')});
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
  const {[id]:data,templates,teamStatus,sharedEntries} = await chrome.storage.local.get([id,'templates','teamStatus','sharedEntries']);
  const shared=templates?.some(t=>t.origin===origin);
  $('team').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('team.html')+'#site='+encodeURIComponent(origin)});
  if(shared && !data?.config) $('team').textContent='Подключить настройки команды';
  const group=data?.config && teamStatus?.at && TeamMemory.groupOf(data);
  if(data?.config) {
    const write=group && data.team?.write;
    const title=document.createElement('strong');
    const queued=data.outbox?.length||0;
    title.textContent=group ? `${group==='copy'?'Копии':'Оригиналы'} · ${write?'Запись включена':'Только чтение'}`:'Только на устройстве';
    const status=write ? queued?`В очереди на отправку: ${queued}.`:'Новые записи отправляются в Firebase.':
      'Новые записи сохраняются только в этом браузере.';
    $('connection').classList.toggle('write',!!write && !queued && !teamStatus?.error);
    $('connection').append(title,status,teamStatus?.error?' '+teamStatus.error:'');
    $('team').textContent=group && !write?'Настроить запись в Firebase →':'Общая память и настройки сайта →';
  }
  const enabled = data?.config && await chrome.permissions.contains({origins:[match]});
  $('site').textContent = origin.replace(/^https:\/\//,'');
  $('settings').open=!enabled;
  $('setup').hidden = false;
  $('stop').hidden = !data?.config;
  $('info').textContent = enabled
    ? 'Настроено. Учитывается нажатие кнопки сохранения, даже если сайт позже вернул ошибку.'
    : shared ? 'В команде уже настроены поля и кнопка сохранения для этого сайта.' :
      'Выбери поставщика, наценку, код 1С и кнопку сохранения. Доступ запрашивается для этого сайта.';
  if (enabled) {
    if(tab.id!=null) {
      const diagnosis=await chrome.tabs.sendMessage(tab.id,{op:'diagnose'},{frameId:0}).catch(()=>null);
      $('info').textContent=!diagnosis?'Не удалось проверить шаблон. Обнови вкладку с карточкой.':
        diagnosis.valid?'Все поля и кнопка сохранения найдены. Учитывается нажатие, даже если сайт позже вернул ошибку.':
        diagnosis.issues.length?'История не записывается. Проверь: '+diagnosis.issues.join(', ')+'.':
        'Открой настроенную страницу карточки для проверки шаблона.';
      if(diagnosis?.issues.length) $('settings').open=true;
    }
    const all = await chrome.storage.local.get(null);
    const chosen=MarkupMemory.sources(data);
    const options=new Set(chosen);
    for (const [k,v] of Object.entries(all)) {
      if (k.startsWith('site:') && k!==id && v?.config && TeamMemory.groupOf(v)!=='copy') options.add(k.slice(5));
    }
    if(data.team?.group!=='') for(const t of templates||[]) {
      if(t.origin!==origin && t.group==='original') options.add(t.origin);
    }
    $('pair').hidden=!options.size;
    $('sources').replaceChildren();
    for(const s of options) {
      const label=document.createElement('label'),input=document.createElement('input');
      input.type='checkbox';
      input.value=s;
      input.checked=chosen.includes(s);
      label.append(input,s);
      $('sources').append(label);
    }
    $('applySources').onclick=()=>{
      const sources=[...$('sources').querySelectorAll('input:checked')].map(i=>i.value);
      if(sources.length && data.team?.group==='original' && !confirm(`Изменить роль ${origin} на «Копии»?`)) return;
      return send('source',{sources});
    };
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
  async function send(op,extra={}) {
    try {
      const result = await chrome.runtime.sendMessage({op, origin, ...extra, at:data.last?.at});
      if (result?.error) throw Error(result.error);
      location.reload();
    } catch (e) {fail(e);}
  }
  $('stop').onclick = () => send('disconnect');
  if (!data?.rows.length) return;
  $('history').hidden = false;
  $('undo').hidden = !data.last;
  const {percent,stats} = MarkupMemory;
  if (data.last) $('last').textContent = `Последняя: ${MarkupMemory.supplier(data.last.name)} · ${percent(data.last.value)} · ${data.last.code || 'без кода 1С'}`;
  $('undo').onclick = () => send('undo');
  $('clear').onclick = () => {
    if ($('clear').dataset.sure) return send('clear');
    $('clear').dataset.sure = '1';
    $('clear').textContent = 'Да, удалить локальные записи сайта';
  };
  const team=group && TeamMemory.index(sharedEntries||[],templates)[group];
  for (const row of data.rows) {
    const {total,usual,hits} = stats(row.list);
    const line = document.createElement('div');
    const name=document.createElement('b');
    name.textContent=MarkupMemory.supplier(row.name);
    line.append(name,`Здесь: ${percent(usual)} (${hits} из ${total})`);
    if(team) {
      const description=document.createElement('small');
      const shared=stats(team.suppliers.get(MarkupMemory.key(row.name))||[]);
      description.textContent=shared.total?`В группе Firebase: ${percent(shared.usual)} (${shared.hits} из ${shared.total})`:'В этой группе Firebase пока нет записей';
      line.append(description);
    }
    $('rows').append(line);
  }
}
init().catch(fail);
