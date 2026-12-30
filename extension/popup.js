const $=id=>document.getElementById(id);
CloudHoliday.watch($('face'));
const T=TeamMemory,M=MarkupMemory;
const host=origin=>origin.replace(/^https:\/\//,'');
function pane(id) {
  for(const panel of document.querySelectorAll('[data-pane]')) panel.hidden=panel.id!==id;
  for(const tab of document.querySelectorAll('[data-tab]')) {
    if(tab.dataset.tab===id) tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
  document.querySelector('main').scrollTop=0;
}
for(const tab of document.querySelectorAll('[data-tab]')) tab.onclick=()=>pane(tab.dataset.tab);
$('adjust').onclick=()=>pane('sitePanel');
function searchHistory() {
  const query=$('find').value.trim().toLowerCase();
  const list=$('history').hidden?$('changeList'):$('rows');
  let matches=0;
  for(const line of list.children) {
    line.hidden=!line.textContent.toLowerCase().includes(query);
    if(!line.hidden) matches++;
  }
  $('noResults').hidden=!query || !!matches;
}
$('find').oninput=searchHistory;
function memory(rates) {
  $('history').hidden=!rates;
  $('transfers').hidden=rates;
  $('showHistory').setAttribute('aria-pressed',String(rates));
  $('showChanges').setAttribute('aria-pressed',String(!rates));
  $('find').value='';
  $('find').placeholder=rates?'Поставщик':'Код 1С или сайт';
  searchHistory();
  pane('memory');
}
$('showHistory').onclick=$('vendors').onclick=()=>memory(true);
$('showChanges').onclick=$('edits').onclick=()=>memory(false);
const fail=err=>{
  $('error').textContent=err.message;
  $('error').scrollIntoView({block:'nearest'});
};
const openPage=path=>chrome.tabs.create({url:chrome.runtime.getURL(path)});
$('team').onclick=()=>chrome.runtime.openOptionsPage();
$('demo').onclick=$('startGuide').onclick=()=>openPage('demo.html#guide');
$('skip').onclick=async()=>{
  await chrome.storage.local.set({guideDone:true});
  $('welcome').hidden=true;
  $('demo').hidden=false;
};
$('manage').onclick=()=>openPage('updates.html#check');
$('release').onclick=()=>openPage('updates.html');
function version(release) {
  const current=chrome.runtime.getManifest().version;
  const offer=Releases.offer(release,current);
  $('version').textContent=Releases.label;
  $('release').hidden=!offer;
  $('manage').hidden=!!offer;
  if(offer) $('release').textContent=offer.restore?'Вернуться на стабильную':`Обновить до ${offer.label} →`;
  else $('manage').textContent='Обновления ↗';
}
chrome.storage.onChanged.addListener((c,area)=>{
  if(area==='local' && c.release) version(c.release.newValue);
});
function state(label,info='',style='') {
  $('status').className=style;
  $('state').textContent=label;
  $('info').textContent=info;
}
async function send(op,origin,extra={}) {
  const result=await chrome.runtime.sendMessage({op,origin,...extra});
  if(!result?.ok) throw Error(result?.error||'Открой меню заново.');
  location.reload();
}
function action(id,fn) {
  $(id).onclick=async()=>{
    $(id).disabled=true;
    $('error').textContent='';
    try {await fn();} catch(e) {fail(e);}
    finally {$(id).disabled=false;}
  };
}
function offerCities(origin,data,fromCity=false) {
  const name=host(origin);
  $('cityBox').hidden=false;
  $('cityTitle').hidden=fromCity;
  if(fromCity) {
    $('adjust').textContent='Подключить города →';
    $('adjust').hidden=false;
    $('sitePanel').insertBefore($('cityBox'),$('settings'));
  }
  $('enableCities').textContent=fromCity?'Подключить все города':'Разрешить доступ к поддоменам';
  $('scope').textContent=`Все поддомены ${name} будут использовать его поля и историю. `+
    (data.team?.write?'Новые записи увидит команда.':'Новые записи останутся на устройстве.');
  action('enableCities',async()=>{
    if(!await chrome.permissions.request({origins:[T.cityMatch(origin)]})) {
      throw Error('Доступ к городам не выдан. Настройки основного сайта сохранены.');
    }
    await send('cities',origin,{enable:true});
  });
}
function connection(data,group,teamStatus) {
  const write=!!data.team?.write,queued=data.outbox?.length||0;
  const title=document.createElement('b');
  title.textContent=write?'Новые записи видит команда':group?'Только чтение':'Личная история';
  const message=queued?`В очереди на отправку: ${queued}.`:
    write?'':group?'Подсказки общие. Записи остаются на устройстве.':'Записи остаются в этом браузере.';
  const error=data.team?.group && teamStatus?.error;
  if(write && (queued || error)) title.textContent='Отправка в общую память';
  $('connection').classList.toggle('warn',!!(queued || error));
  $('connection').replaceChildren(title,[message,error].filter(Boolean).join(' '));
}
function sources(all,origin,data) {
  const chosen=M.sources(data),options=new Set(chosen);
  for(const [k,v] of Object.entries(all)) {
    if(k.startsWith('site:') && k.slice(5)!==origin && v?.config && T.groupOf(v)!=='copy') options.add(k.slice(5));
  }
  if(data.team?.group!=='') for(const t of all.templates||[]) {
    if(t.origin!==origin && t.group==='original') options.add(t.origin);
  }
  $('pair').hidden=!options.size;
  $('sources').replaceChildren();
  for(const s of options) {
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';
    input.value=s;
    input.checked=chosen.includes(s);
    label.append(input,host(s));
    $('sources').append(label);
  }
  action('applySources',()=>{
    const sources=[...$('sources').querySelectorAll('input:checked')].map(i=>i.value);
    if(sources.length && data.team?.group==='original' && !confirm(`Изменить роль ${origin} на «Копии»?`)) return;
    return send('source',origin,{sources});
  });
}
function history(all,origin,data,group) {
  const {last,rows}=data;
  $('recent').hidden=!last;
  if(last) {
    $('last').textContent=`${M.supplier(last.name)} · ${M.percent(last.value)}`;
    $('code').textContent=(last.code?'Код 1С: '+last.code:'Без кода 1С')+' · '+
      new Date(last.at).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    action('undo',()=>{
      const where=last.sharedID && data.team?.write?'из личной и общей истории':'из личной истории';
      if(confirm(`Убрать запись «${$('last').textContent}» ${where}? Карточка на сайте не изменится.`))
        return send('undo',origin,{at:last.at});
    });
  }
  $('showHistory').disabled=false;
  $('vendors').parentElement.hidden=false;
  $('vendors').firstChild.textContent=rows.length;
  $('historyHint').textContent=rows.length?`Поставщиков: ${rows.length} · Частые наценки`:'Пока нет записей';
  $('clear').hidden=!rows.length;
  action('clear',()=>{
    if(confirm(`Очистить историю ${host(origin)}${data.subdomains?' и его городов':''} в этом браузере? Общая история сохранится.`))
      return send('clear',origin);
  });
  const team=group && T.index(all.sharedEntries||[],all.templates)[group];
  const summary=({usual,hits,total})=>`${M.percent(usual)} (${hits} из ${total})`;
  $('rows').replaceChildren();
  for(const row of rows) {
    const line=document.createElement('div'),name=document.createElement('b');
    name.textContent=M.supplier(row.name);
    line.append(name,`На устройстве: ${summary(M.stats(row.list))}`);
    if(team) {
      const description=document.createElement('small');
      const shared=M.stats(team.suppliers.get(M.key(row.name))||[]);
      description.textContent=shared.total?`У команды: ${summary(shared)}`:'У команды пока нет записей';
      line.append(description);
    }
    $('rows').append(line);
  }
}
function transfers(all) {
  const list=CardChanges.history(all.cardChanges);
  $('edits').firstChild.textContent=list.length;
  $('transferHint').textContent=list.length?`Карточек в этом профиле: ${list.length}`:'Пока нет изменений названия, описания и габаритов.';
  $('changeList').replaceChildren();
  for(const row of list) {
    const line=document.createElement('p'),title=document.createElement('b');
    title.textContent=`${host(row.origin)} · 1С ${row.code}`;
    line.append(title,document.createElement('br'),Object.keys(row.items).map(k=>CardChanges.labels[k]).join(', '));
    for(const [key,data] of Object.entries(all)) {
      if(!key.startsWith('site:') || !data.config || !CardChanges.matching([row],data,key.slice(5),row.code).length) continue;
      const count=Object.values(row.items).filter(item=>!CardChanges.done(item,key.slice(5))).length;
      const status=document.createElement('small');
      status.textContent=host(key.slice(5))+(count?' · осталось: '+count:' · ✓ готово');
      line.append(status);
    }
    $('changeList').append(line);
  }
  $('clearChanges').hidden=!list.length;
  action('clearChanges',()=>{
    if(confirm('Удалить все изменения карточек и отметки переноса в этом профиле? Наценки и настройки сохранятся.')) return send('clearChanges');
  });
}
async function init() {
  const [[tab],all]=await Promise.all([chrome.tabs.query({active:true,currentWindow:true}),chrome.storage.local.get(null)]);
  version(all.release);
  transfers(all);
  if(all.account) $('teamHint').textContent=all.teamStatus?.error?'Проверь подключение команды':
    all.teamStatus?.at?'Сайты команды и режим записи':'Подключение к команде';
  const beginner=!all.guideDone && !Object.keys(all).some(k=>k.startsWith('site:') && all[k]?.config);
  $('welcome').hidden=!beginner;
  $('demo').hidden=beginner;
  if(!URL.canParse(tab?.url) || !/^https?:\/\//.test(tab.url)) return;
  const actual=new URL(tab.url).origin;
  const origin=T.siteOrigin(actual,all);
  const data=all['site:'+origin];
  const parent=!data?.config && T.parentSites(actual).find(o=>all['site:'+o]?.config);
  const template=all.templates?.find(t=>t.origin===origin) ||
    (!data?.config && all.templates?.find(t=>T.parentSites(actual).includes(t.origin)));
  const target=parent || template?.origin || origin;
  $('team').onclick=()=>openPage('team.html#site='+encodeURIComponent(target));
  $('site').textContent=$('siteTitle').textContent=host(actual);
  $('noSite').hidden=true;
  $('settings').hidden=$('adjust').hidden=false;
  $('stop').hidden=!data?.config;
  $('cityBox').hidden=$('disableCities').hidden=true;
  $('connection').replaceChildren();
  $('description').textContent='';
  const match=T.match(origin);
  const pattern=T.cityMatch(origin);
  const activeCities=data?.subdomains && pattern && await chrome.permissions.contains({origins:[pattern]});
  const enabled=data?.config && (origin===actual?await chrome.permissions.contains({origins:[match]}):activeCities);
  const group=data?.config && all.teamStatus?.at && T.groupOf(data);
  if(data?.config) {
    if(!enabled) state('Нужен доступ к сайту','Разреши доступ, чтобы снова проверять карточки.','wait');
    else {
      $('adjust').hidden=true;
      const diagnosis=tab.id!=null && await chrome.tabs.sendMessage(tab.id,{op:'diagnose'},{frameId:0}).catch(()=>null);
      if(!diagnosis) state('Сайт настроен','Обнови вкладку, чтобы запустить проверку.','idle');
      else if(diagnosis.warning) state(diagnosis.warning,'Подробности — в облачке на карточке.','wait');
      else if(diagnosis.valid) state('Проверка работает');
      else if(diagnosis.issues.length) {
        state('Запись приостановлена','Проверь поля: '+diagnosis.issues.join(', ')+'.','wait');
        $('adjust').hidden=false;
        $('adjust').textContent='Проверить поля →';
      } else state('Сайт настроен','Открой карточку товара для проверки.','idle');
    }
    const originals=M.sources(data).map(host);
    const copy=group==='copy'||originals.length;
    $('description').textContent=copy?'Копии · Сверка по коду 1С'+(originals.length?' с '+originals.join(', '):''):
      'Оригиналы · Проверка наценки поставщика';
    connection(data,group,all.teamStatus);
    if(activeCities) {
      $('settingsHint').textContent=`Все города · ${host(origin)}`;
      $('stop').textContent=`Отключить ${host(origin)} и все города`;
      $('disableCities').hidden=false;
      action('disableCities',()=>{
        if(confirm(`Отключить общие настройки городов ${host(origin)}? Основной сайт и история сохранятся.`))
          return send('cities',origin,{enable:false});
      });
    } else if(pattern) offerCities(origin,data);
    $('fieldsHint').textContent=`Поля ${host(origin)}${activeCities?' и его городов':''}: поставщик, наценка, код 1С и кнопка сохранения.`;
    $('auto').hidden=!data.autoTemplate;
    if(enabled) sources(all,origin,data);
  } else if(parent) {
    state('Город ещё не подключён',`Уже настроен основной сайт ${host(parent)}.`,'idle');
    offerCities(parent,all['site:'+parent],true);
    $('enableCities').classList.add('primary');
    $('settingsHint').textContent='Настроить этот город отдельно';
  } else if(template) {
    state('Есть готовый шаблон',`Подключи ${host(template.origin)} в общей памяти.`,'idle');
    $('teamTitle').textContent='Подключить сайт команды';
  } else {
    state('Сайт ещё не настроен','Подключи готовый шаблон команды или выбери поля вручную.','idle');
    $('adjust').textContent='Выбрать поля →';
  }
  if(data?.config && !enabled && origin===actual) $('adjust').textContent='Настроить доступ →';
  $('setup').textContent=enabled?'Выбрать поля заново':data?.config?'Разрешить доступ':'Выбрать поля и кнопку';
  action('setup',async()=>{
    const permission=origin!==actual?pattern:match;
    if(!await chrome.permissions.request({origins:[permission]})) throw Error('Нет доступа к сайту.');
    if(data?.config && !enabled) return send(origin===actual?'restoreAccess':'cities',origin,{enable:true});
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['core.js','releases.js','memory.js','holiday.js','theme.js','changes.js','transfer.js','page.js']});
    await chrome.tabs.sendMessage(tab.id,{op:'pick',origin});
    window.close();
  });
  action('stop',()=>{
    if(confirm(`Отключить ${host(origin)}${data.subdomains?' и его города':''}? История сохранится.`))
      return send('disconnect',origin);
  });
  if(data) history(all,origin,data,group);
}
init().catch(fail);
