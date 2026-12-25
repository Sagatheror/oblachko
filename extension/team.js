const $=id=>document.getElementById(id);
const target=new URLSearchParams(location.hash.slice(1)).get('site');
const role=group=>group==='copy'?'Копии':'Оригиналы';
const host=origin=>origin.startsWith('https://')?origin.slice(8):origin;
let owner=false,noticeTimer;
function notice(text,bad=false) {
  clearTimeout(noticeTimer);
  $('notice').classList.toggle('bad',bad);
  $('notice').textContent=text;
  if(text) noticeTimer=setTimeout(()=>notice(''),bad?10000:5500);
}
async function send(op,extra={}) {
  const result=await chrome.runtime.sendMessage({op,...extra});
  if(!result?.ok) throw Error(result?.error||'Обнови расширение и повтори.');
  return result.value;
}
function action(button,fn) {
  if(typeof button==='string') button=$(button);
  button.onclick=async()=>{
    button.disabled=true;
    notice('');
    try {await fn();}
    catch(e){notice(e.message,true);}
    finally {button.disabled=false;}
  };
}
async function install(origins,write) {
  if(!origins.length) throw Error('Отметь сайты для подключения.');
  if(!await chrome.permissions.request({origins:origins.map(TeamMemory.match)})) throw Error('Нет доступа к сайтам.');
  await send('install',{origins,write});
  await render();
  notice('Настройки подключены. Обнови открытые вкладки с карточками.');
}
function card(origin,data,template,all) {
  const article=$('siteCard').content.firstElementChild.cloneNode(true);
  const el=selector=>article.querySelector(selector);
  const active=origin===target,group=TeamMemory.groupOf(data);
  const write=!!data.team?.write,queued=data.outbox?.length||0;
  const count=data.rows.reduce((total,row)=>total+row.list.length,0);
  const codes=Object.keys(data.copies||{}).length;
  const fallback=data.source?'copy':'original';
  const mode=!group?'local':write?'write':'read';
  article.dataset.origin=origin;
  article.classList.toggle('current',active);
  el('h3').textContent=host(origin);
  el('h3').title=origin;
  el('small').hidden=!active;
  el('.role').textContent=role(group||fallback);
  el('.role').classList.toggle('copy',(group||fallback)==='copy');
  const paused=write && (queued || all.teamStatus?.error);
  el('.badge').textContent=paused?(queued?'В очереди':'Ошибка связи'):write?'Запись включена':group?'Только чтение':'Только локально';
  el('.badge').classList.add(paused?'pending':mode);
  const detail=[];
  if(data.subdomains) detail.push('Единые настройки для всех городов');
  const sources=MarkupMemory.sources(data);
  if(sources.length) detail.push(`Оригиналы: ${sources.map(host).join(', ')}`);
  if(owner) detail.push(template?'Шаблон доступен команде':'Нет шаблона для команды');
  if(template?.seed) detail.push('Начальная история загружена');
  if(template) {
    const managed=group && data.autoTemplate;
    detail.push(managed?(TeamMemory.formKey(data)===TeamMemory.formKey(template)?
      'Автообновление полей включено':'Новый шаблон ожидает синхронизации'):'Свои настройки полей');
    if(managed && data.templateAt) detail.push('Применён '+new Date(data.templateAt).toLocaleString('ru'));
  }
  el('.detail').textContent=detail.join(' · ');
  el('.detail').hidden=!detail.length;
  el('.hint').classList.toggle('warn',!write || !!paused);
  el('.hint').textContent=paused?(all.teamStatus?.error?'Запись включена. Проверь связь и нажми «Обновить».':'Запись включена. Отправляем сохранения в Firebase…'):
    write?'Новые сохранения отправляются в Firebase.':
    group?'Подсказки приходят из Firebase. Новые записи остаются на этом устройстве.':
    'Общие подсказки и отправка в Firebase отключены.';
  el('.count').textContent=count;
  el('.codes').textContent=codes;
  el('.queue').textContent=queued;
  el('.group').value=group||fallback;
  el('.mode').value=mode;
  el('.toggle').textContent=write?'Отключить запись':'Включить запись';
  el('.toggle').classList.toggle('primary',!write);
  el('.history').hidden=!owner || !!template?.seed || (!count && !codes) || !group;
  el('.publish').hidden=!owner || !group;
  el('.publish').textContent=template?'Сохранить мои поля для команды':'Создать шаблон для команды';
  el('.restore').hidden=!template;
  el('.pause').hidden=!template || !data.autoTemplate || !group;
  action(el('.pause'),async()=>{
    await send('pauseTemplate',{origin});
    await render();
    notice('Автообновление приостановлено. Чтобы возобновить, загрузи поля из шаблона.');
  });
  el('.discard').hidden=!queued;
  const setOpen=open=>{
    if(!open) {
      el('.group').value=group||fallback;
      el('.mode').value=mode;
    }
    el('.editor').hidden=!open;
    el('.edit').setAttribute('aria-expanded',String(open));
    el('.edit').textContent=open?'Свернуть':'Настроить сайт';
  };
  el('.edit').onclick=()=>setOpen(el('.editor').hidden);
  async function apply(nextGroup,nextMode) {
    const enable=nextMode==='write';
    const next=nextMode==='local'?'':nextGroup;
    if(enable && (!write || next!==group) &&
      !confirm(`Включить запись для ${origin} → ${role(next)}?\n\nПри сохранении команда увидит поставщика, наценку, код 1С, роль сайта, время и твой код, даже если сайт отклонит изменения. Для оригинала с шаблоном передаётся и адрес сайта. Подтверждённые пары названий станут общими. Владелец увидит результаты проверок, время синхронизации и версию расширения. В журнале останутся отправленные записи, пары и отмены. Прежняя история отправляется отдельно.`)) return;
    setOpen(false);
    await send('teamSettings',{origin,group:next,write:enable});
    await render();
    notice(`${host(origin)}: ${enable?'запись включена':next?'только чтение':'только локально'}.`);
  }
  action(el('.toggle'),()=>apply(group||fallback,write?'read':'write'));
  action(el('.save'),()=>apply(el('.group').value,el('.mode').value));
  action(el('.discard'),async()=>{
    if(!confirm(`Сбросить очередь ${origin}? Личные и уже отправленные данные сохранятся.`)) return;
    await send('discardTeam',{origin});
    await render();
  });
  action(el('.restore'),async()=>{
    if(!confirm(`Загрузить шаблон «${role(template.group)}» для ${origin} и автоматически применять изменения полей, роли и источников? Личная история сохранится. ${write?'Запись останется включённой.':'Включится чтение из Firebase.'}`)) return;
    await install([origin],write);
  });
  for(const op of ['history','publish']) action(el('.'+op),async()=>{
    const history=op==='history';
    const message=[`${origin} → ${role(group)}`];
    if(history) message.push(`Однократно добавить накопленную историю в Firebase? На устройстве: ${count} записей, ${codes} кодов 1С. Команда увидит поставщиков, наценки и коды. Уже известные коды пропускаются.`);
    if(!history || !template) message.push('Будет сохранён шаблон для сотрудников: адрес, путь формы, поля, кнопка и выбранные источники.');
    if(!write) message.push('Автоматическая отправка новых записей останется выключенной.');
    if(!confirm(message.join('\n\n'))) return;
    await send(op,{origin,group});
    await render();
    notice(`${host(origin)}: ${history?'история отправлена в Firebase':'шаблон сохранён для команды'}.`);
  });
  return article;
}

let reportRequest=0;
const reportPanel=$('dashboard').querySelector('details');
function clearReport() {
  reportRequest++;
  $('reportResult').hidden=true;
  for(const id of ['reportRows','totals','vendorRanks','reportStatus']) $(id).replaceChildren();
}
async function showReport() {
  clearReport();
  if(!owner || !reportPanel.open) return;
  const request=reportRequest;
  $('reportStatus').textContent='Загружаю отчёт…';
  try {
    const {users,vendors}=await send('dashboard',{days:Number($('period').value)});
    if(request!==reportRequest || !owner) return;
    const sum=k=>users.reduce((n,u)=>n+u[k],0);
    $('reportStatus').textContent=`Передано записей: ${sum('saves')}. С результатом проверки: ${sum('checked')}.`;
    for(const [key,label] of [['warnings','С предупреждениями'],['fixed','Исправлено'],['accepted','Подтверждено пар']]) {
      const cell=document.createElement('span'),count=document.createElement('b');
      count.textContent=sum(key);
      cell.append(label+': ',count);
      $('totals').append(cell);
    }
    for(const u of users) {
      const tr=document.createElement('tr');
      for(const value of [u.name,u.cards,u.saves,u.checked?u.warnings:'—',u.checked?u.fixed:'—',u.version||'—',
        u.at?new Date(u.at).toLocaleString('ru',{dateStyle:'short',timeStyle:'short'}):'—']) {
        const td=document.createElement('td');
        td.textContent=value;
        tr.append(td);
      }
      $('reportRows').append(tr);
    }
    if(!vendors.length) $('vendorRanks').textContent='За этот период нет записей с предупреждениями.';
    for(const v of vendors) {
      const row=document.createElement('div'),label=document.createElement('span'),bar=document.createElement('progress'),n=document.createElement('b');
      row.className='line';
      label.textContent=v.name;
      bar.max=vendors[0].warnings;
      bar.value=v.warnings;
      n.textContent=v.warnings;
      bar.setAttribute('aria-label',v.name);
      row.append(label,bar,n);
      $('vendorRanks').append(row);
    }
    $('reportResult').hidden=false;
  } catch(e) {if(request===reportRequest) $('reportStatus').textContent='Отчёт недоступен. '+e.message;}
}
reportPanel.ontoggle=showReport;
$('period').onchange=showReport;
action('refreshReport',showReport);
const journalPanel=$('journal').querySelector('details');
const eventLabels={save:'Сохранить',undo:'Отмена записи',alias:'Пара подтверждена',unpair:'Пара отменена',
  template:'Шаблон опубликован',history:'История загружена',grant:'Доступ выдан',revoke:'Доступ отозван',rename:'Имя изменено'};
const category={alias:'pairs',unpair:'pairs',template:'sites',history:'sites',grant:'access',revoke:'access',rename:'access'};
let events=[],logRequest=0;
function clearJournal() {
  logRequest++;
  events=[];
  $('events').replaceChildren();
  $('moreEvents').hidden=true;
  $('logStatus').textContent='';
}
function renderJournal(append=false) {
  if(!owner || !journalPanel.open) return;
  if(!append) $('events').replaceChildren();
  const search=MarkupMemory.key($('searchJournal').value),kind=$('kind').value;
  const matches=events.filter(e=>(!kind || kind===(category[e.kind]||e.kind)) &&
    MarkupMemory.key(`${e.name} ${e.detail}`).includes(search));
  const start=$('events').childElementCount;
  for(const e of matches.slice(start,start+20)) {
    const row=document.createElement('div'),date=document.createElement('time'),body=document.createElement('div'),
      label=document.createElement('span'),who=document.createElement('b'),detail=document.createElement('p');
    date.textContent=new Date(e.at).toLocaleString('ru',{dateStyle:'short',timeStyle:'medium'});
    label.className='badge '+(['undo','revoke','unpair'].includes(e.kind)?'pending':'write');
    label.textContent=eventLabels[e.kind]||'Действие';
    who.textContent=e.name;
    detail.textContent=e.detail;
    body.append(label,who,detail);
    row.append(date,body);
    $('events').append(row);
  }
  const shown=$('events').childElementCount;
  $('logStatus').textContent=matches.length?`Показано: ${shown} из ${matches.length}`:events.length?'Совпадений нет.':'Пока нет событий.';
  $('moreEvents').hidden=shown>=matches.length;
}
async function loadJournal() {
  clearJournal();
  if(!owner || !journalPanel.open) return;
  const id=logRequest;
  $('logStatus').textContent='Загружаю журнал…';
  try {
    const rows=await send('journal');
    if(id!==logRequest || !owner || !journalPanel.open) return;
    events=rows;
    renderJournal();
  } catch(e) {if(id===logRequest) $('logStatus').textContent='Не удалось загрузить журнал. '+e.message;}
}
journalPanel.ontoggle=loadJournal;
$('kind').onchange=$('searchJournal').oninput=()=>renderJournal();
$('moreEvents').onclick=()=>renderJournal(true);
action('refreshJournal',loadJournal);
function people(members) {
  owner=!!members;
  $('journal').hidden=!owner;
  if(!owner) {
    journalPanel.open=false;
    $('kind').value=$('searchJournal').value='';
    clearJournal();
  } else if(journalPanel.open) loadJournal();
  $('dashboard').hidden=!owner;
  if(!owner) {reportPanel.open=false;clearReport();}
  else if(reportPanel.open) showReport();
  $('owner').hidden=!owner;
  $('people').replaceChildren();
  for(const [uid,name] of Object.entries(members||{})) {
    const row=document.createElement('div'),person=document.createElement('div');
    const code=document.createElement('code'),remove=document.createElement('button');
    row.className='line';
    person.className='person';
    person.textContent=name;
    code.textContent=uid;
    person.append(code);
    remove.textContent='Отозвать';
    remove.className='link danger';
    action(remove,async()=>{
      if(confirm(`Закрыть доступ для ${name}? Уже скачанные данные могут остаться на устройстве.`)) {
        people(await send('member',{uid,name:null}));
      }
    });
    row.append(person,remove);
    $('people').append(row);
  }
}
function pairs(all) {
  const list=all.sharedAliases||[];
  $('aliases').hidden=!list.length;
  $('pairCount').textContent=list.length;
  $('pairs').replaceChildren();
  for(const pair of list) {
    const row=document.createElement('div'),label=document.createElement('p');
    row.className='line detail';
    label.textContent=`${pair.original} ↔ ${pair.copy}`;
    row.append(label);
    if(owner || pair.uid===all.account?.uid) {
      const remove=document.createElement('button');
      remove.textContent='Отменить';
      remove.className='link danger';
      action(remove,async()=>{
        if(!confirm(`Снова различать названия «${pair.original}» и «${pair.copy}» для всей команды?`)) return;
        await send('forgetAlias',{id:pair.id});
        await render();
      });
      row.append(remove);
    }
    $('pairs').append(row);
  }
}
function summary(all) {
  const {teamStatus,sharedEntries,templates}=all;
  const index=TeamMemory.index(sharedEntries||[],templates);
  $('vendors').textContent=new Set([...index.original.suppliers.keys(),...index.copy.suppliers.keys()]).size;
  $('originals').textContent=Object.keys(index.original.copies).length;
  $('copies').textContent=Object.keys(index.copy.copies).length;
  $('status').textContent=teamStatus?.at?'Firebase · обновлено '+new Date(teamStatus.at).toLocaleString('ru'):'Нет данных из Firebase';
  $('error').textContent=teamStatus?.error||'';
}
function draw(all) {
  const {account,teamStatus,templates=[]}=all;
  $('login').hidden=!!account;
  $('profile').hidden=$('connected').hidden=!account;
  $('who').textContent=account?.email||'';
  $('uid').textContent=account?.uid||'';
  $('waiting').hidden=!!teamStatus?.at;
  $('workspace').hidden=!teamStatus?.at;
  summary(all);
  pairs(all);
  if(!account || !teamStatus?.at) {
    $('sites').replaceChildren();
    $('list').replaceChildren();
    people(null);
    return;
  }
  const available=templates.filter(t=>!all['site:'+t.origin]?.config);
  const checked=new Map([...$('list').querySelectorAll('input')].map(i=>[i.value,i.checked]));
  $('list').replaceChildren();
  $('templates').hidden=!available.length;
  for(const t of available) {
    const label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('strong');
    label.className='check';
    input.type='checkbox';
    input.value=t.origin;
    input.checked=checked.get(t.origin)??true;
    text.textContent=`${host(t.origin)} · ${role(t.group)}`;
    label.append(input,text);
    $('list').append(label);
  }
  const sites=Object.keys(all).filter(k=>k.startsWith('site:') && all[k]?.config).map(k=>k.slice(5));
  sites.sort((a,b)=>a===target?-1:b===target?1:a.localeCompare(b));
  $('empty').hidden=!!sites.length;
  const old=new Map([...$('sites').children].map(a=>[a.dataset.origin,a]));
  const cards=sites.map(origin=>{
    const data=all['site:'+origin],template=templates.find(t=>t.origin===origin);
    const next=card(origin,data,template,all),previous=old.get(origin);
    if(previous && !previous.querySelector('.editor').hidden) {
      next.querySelector('.edit').click();
      for(const field of ['.group','.mode']) next.querySelector(field).value=previous.querySelector(field).value;
    }
    return next;
  });
  $('sites').replaceChildren(...cards);
}
async function render(){draw(await chrome.storage.local.get(null));}
let refreshId=0;
async function init() {
  const id=++refreshId;
  const all=await chrome.storage.local.get(null);
  if(id!==refreshId) return;
  draw(all);
  if(!all.account || !all.teamStatus?.at) return;
  try {
    const members=await send('members');
    if(id!==refreshId) return;
    people(members);
    await render();
  } catch {
    notice('Не удалось проверить права владельца. Обнови память после подключения к сети.',true);
  }
}
for(const id of ['enter','register']) action(id,async()=>{
  const email=$('email').value.trim(),password=$('password').value;
  if(!email || !$('email').checkValidity() || password.length<6) throw Error('Проверь почту и пароль (от 6 символов).');
  $('password').value='';
  await send('login',{email,password,register:id==='register'});
  await init();
  $('profile').open=!$('waiting').hidden;
});
action('copy',async()=>{
  await navigator.clipboard.writeText($('uid').textContent);
  notice('Код скопирован.');
});
action('logout',async()=>{
  if(!confirm('Выйти и удалить с этого устройства общую память и неотправленную очередь? Личные записи и настройки форм сохранятся.')) return;
  await send('logout');
  $('profile').open=false;
  $('owner').querySelector('details').open=false;
  await init();
});
action('allow',async()=>{
  const uid=$('member').value.trim(),name=$('name').value.trim();
  if(!uid || !name) throw Error('Введи имя и код сотрудника.');
  people(await send('member',{uid,name}));
  $('member').value=$('name').value='';
  notice('Доступ выдан. Сотрудник может обновить память.');
});
action('refresh',async()=>{
  $('status').textContent='Получаю общую память…';
  await send('syncTeam');
  await init();
});
action('install',()=>install([...$('list').querySelectorAll('input:checked')].map(i=>i.value),$('contribute').checked));
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local') return;
  if(changes.account) people(null);
  if(changes.account || (changes.teamStatus && !!changes.teamStatus.oldValue?.at!==!!changes.teamStatus.newValue?.at)) init();
  else if(changes.templates || changes.sharedAliases || Object.keys(changes).some(k=>k.startsWith('site:'))) render();
  else if(changes.teamStatus || changes.sharedEntries) chrome.storage.local.get(['teamStatus','sharedEntries','templates']).then(summary);
});
init().catch(e=>notice(e.message,true));
