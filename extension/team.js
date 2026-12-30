const $=id=>document.getElementById(id);
CloudHoliday.watch(document.querySelector('.mascot'));
$('themeButton').onclick=()=>$('appearance').showModal();
function filterSites() {
  const search=$('findSite').value.trim().toLowerCase();
  const role=$('siteFilter').value;
  const sites=$('sites').children;
  let visible=0;
  for(const site of sites) {
    site.hidden=!site.dataset.origin.toLowerCase().includes(search) || (!!role && site.dataset.role!==role);
    if(!site.hidden) visible++;
  }
  $('siteCount').textContent=visible===sites.length?visible:`${visible} из ${sites.length}`;
  $('noSites').hidden=!sites.length || !!visible;
}
$('findSite').oninput=$('siteFilter').onchange=filterSites;
$('resetSites').onclick=()=>{
  $('findSite').value=$('siteFilter').value='';
  filterSites();
  $('findSite').focus();
};
const target=new URLSearchParams(location.hash.slice(1)).get('site');
const role=group=>group==='copy'?'Копии':'Оригиналы';
const host=origin=>origin.startsWith('https://')?origin.slice(8):origin;
let owner=false,manager=false,noticeTimer,accountId='',userRole='',moderators={},view='home',generation=0;
const roles={owner:'Владелец',moderator:'Модератор',employee:'Сотрудник'};
const navigation=[...document.querySelectorAll('nav button')];
function element(tag,text,cls) {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function expand(button,panel,open) {
  $(panel).hidden=!open;
  $(button).setAttribute('aria-expanded',String(open));
  if(button==='compose') $('compose').textContent=open?'Свернуть':'+ Написать';
  if(button==='invite') $('invite').textContent=open?'Свернуть':'+ Выдать доступ';
}
for(const [button,panel] of [['invite','inviteForm'],['compose','composeForm'],['help','explain']]) {
  $(button).onclick=()=>expand(button,panel,$(panel).hidden);
}
document.addEventListener('click',e=>{if(!$('profile').contains(e.target)) $('profile').open=false;});
document.addEventListener('keydown',e=>{if(e.key==='Escape') $('profile').open=false;});
function notice(text,bad=false) {
  clearTimeout(noticeTimer);
  $('notice').classList.toggle('bad',bad);
  $('notice').textContent=text;
  if(text) noticeTimer=setTimeout(()=>notice(''),bad?10000:5500);
}
async function send(op,extra={}) {
  const result=await chrome.runtime.sendMessage({op,account:accountId,...extra});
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
  article.dataset.role=group||fallback;
  article.classList.toggle('copy',(group||fallback)==='copy');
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
  if(template?.changeFields) detail.push(group && data.autoTemplate?'Поля переноса из шаблона владельца':'В шаблоне есть поля переноса');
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
      !confirm(`Включить запись для ${origin} → ${role(next)}?\n\nПри сохранении команда увидит поставщика, наценку, код 1С, роль сайта, время и твой код, даже если сайт отклонит изменения. Для оригинала с шаблоном передаётся и адрес сайта. Подтверждённые пары названий станут общими. Владелец увидит результаты проверок и время синхронизации. Версию расширения увидят владелец и модераторы. В журнале останутся отправленные записи, пары и отмены. Прежняя история отправляется отдельно.`)) return;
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
    if(!history) message.push('Поля переноса меняются в карточке: «Настроить поля» → «Применить для команды».');
    if(!write) message.push('Автоматическая отправка новых записей останется выключенной.');
    if(!confirm(message.join('\n\n'))) return;
    await send(op,{origin,group});
    await render();
    notice(`${host(origin)}: ${history?'история отправлена в Firebase':'шаблон сохранён для команды'}.`);
  });
  return article;
}

let reportRequest=0;
function clearReport() {
  reportRequest++;
  $('reportResult').hidden=true;
  for(const id of ['reportRows','totals','vendorRanks','reportStatus']) $(id).replaceChildren();
}
async function showReport() {
  clearReport();
  if(!owner || view!=='dashboard') return;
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
$('period').onchange=showReport;
action('refreshReport',showReport);
const eventLabels={save:'Сохранить',undo:'Отмена записи',alias:'Пара подтверждена',unpair:'Пара отменена',
  template:'Шаблон опубликован',history:'История загружена',grant:'Доступ выдан',revoke:'Доступ отозван',rename:'Имя изменено',
  promote:'Назначен модератор',demote:'Снята роль модератора'};
const category={alias:'pairs',unpair:'pairs',template:'sites',history:'sites',grant:'access',revoke:'access',rename:'access',promote:'access',demote:'access'};
let events=[],logRequest=0;
function clearJournal() {
  logRequest++;
  events=[];
  $('events').replaceChildren();
  $('moreEvents').hidden=true;
  $('logStatus').textContent='';
}
function renderJournal(append=false) {
  if(!owner || view!=='journal') return;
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
  if(!owner || view!=='journal') return;
  const id=logRequest;
  $('logStatus').textContent='Загружаю журнал…';
  try {
    const rows=await send('journal');
    if(id!==logRequest || !owner || view!=='journal') return;
    events=rows;
    renderJournal();
  } catch(e) {if(id===logRequest) $('logStatus').textContent='Не удалось загрузить журнал. '+e.message;}
}
$('kind').onchange=$('searchJournal').oninput=()=>renderJournal();
$('moreEvents').onclick=()=>renderJournal(true);
action('refreshJournal',loadJournal);
function navigate(next) {
  generation++;
  clearReport();
  clearJournal();
  $('people').replaceChildren();
  $('tickets').replaceChildren();
  view=navigation.some(b=>!b.hidden && b.dataset.view===next)?next:'home';
  for(const b of navigation) {
    const active=b.dataset.view===view;
    $(b.dataset.view).hidden=!active;
    if(active) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  }
  if(view==='dashboard') showReport();
  if(view==='journal') loadJournal();
  if(view==='owner') loadPeople();
  if(view==='feedback') loadFeedback();
}
for(const b of navigation) b.onclick=()=>{
  if(view===b.dataset.view) return;
  navigate(b.dataset.view);
  window.scrollTo(0,0);
};
function access(info={},reload=true) {
  const changed=userRole!==(info.role||'');
  userRole=info.role||'';
  moderators=info.moderators||{};
  owner=userRole==='owner';
  manager=owner || userRole==='moderator';
  $('myRole').textContent=roles[userRole]||'Аккаунт';
  $('adminTitle').hidden=!manager;
  for(const b of navigation) {
    if(b.dataset.view==='owner') b.hidden=!manager;
    if(['dashboard','journal'].includes(b.dataset.view)) b.hidden=!owner;
  }
  $('feedbackLabel').textContent=$('feedbackHeading').textContent=manager?'Обращения':'Обратная связь';
  $('inboxTitle').textContent=manager?'Входящие':'Мои обращения';
  $('compose').hidden=owner;
  if(changed || !userRole) {
    $('searchPeople').value=$('member').value=$('name').value=$('filter').value='';
    $('kind').value=$('searchJournal').value='';
    $('outdated').checked=false;
    expand('invite','inviteForm',false);
    expand('compose','composeForm',false);
  }
  if(changed || reload) navigate(userRole?view:'home');
}
async function updateMember(op,fields,message) {
  const id=generation;
  await send(op,fields);
  if(id!==generation) return;
  notice(message);
  await init();
}
function person(uid,name,version,latest) {
  const mod=moderators[uid]===true,old=Releases.newer(latest,version);
  const row=element('article'),line=element('div',undefined,'line');
  row.dataset.old=String(old);
  row.dataset.key=MarkupMemory.key(name+' '+uid);
  const info=element('div',undefined,'person');
  info.append(element('b',name),element('small',mod?'Модератор':'Сотрудник'));
  const badge=element(old?'button':'span',version?`v${version}${old?' · Напомнить':''}`:'Нет данных','badge '+(old?'pending':version?'write':''));
  if(old) {
    badge.title='Скопировать напоминание для чата';
    action(badge,async()=>{
      await navigator.clipboard.writeText(`${name}, привет! Последняя известная версия «Облачка» у тебя — ${version}. Обнови, пожалуйста, до ${latest}. Сохрани открытые карточки, нажми на значок «Облачка» и выбери обновление. После установки перезагрузи рабочие вкладки.`);
      notice('Напоминание скопировано. Отправь его сотруднику в чате.');
    });
  }
  line.append(element('span',name[0].toUpperCase(),'avatar'+(mod?' mod':'')),info,badge);
  row.append(line);
  if(!owner) return row;
  const edit=element('button','Изменить'),panel=element('div',undefined,'editor');
  panel.hidden=true;
  edit.setAttribute('aria-expanded','false');
  edit.onclick=()=>{
    panel.hidden=!panel.hidden;
    edit.setAttribute('aria-expanded',String(!panel.hidden));
    edit.textContent=panel.hidden?'Изменить':'Свернуть';
  };
  const change=element('button',mod?'Снять роль модератора':'Назначить модератором');
  const rename=element('button','Изменить имя','link');
  const remove=element('button','Отозвать доступ','link danger');
  remove.hidden=mod;
  action(change,async()=>{
    const question=mod?`Снять роль модератора у ${name}? Доступ сотрудника сохранится.`:
      `Назначить ${name} модератором? Сотрудник сможет выдавать доступ, видеть версии расширения и отвечать на обращения всей команды.`;
    if(confirm(question)) await updateMember('setModerator',{uid,enable:!mod},'Роль изменена.');
  });
  action(rename,async()=>{
    const next=prompt('Имя сотрудника',name)?.trim();
    if(next && next!==name) await updateMember('member',{uid,name:next,rename:true},'Имя изменено.');
  });
  action(remove,async()=>{
    if(confirm(`Закрыть доступ для ${name}? Уже скачанные данные могут остаться на устройстве.`))
      await updateMember('member',{uid,name:null},'Доступ отозван.');
  });
  line.append(edit);
  const links=element('div',undefined,'links');
  links.append(change,rename,remove);
  panel.append(element('code',uid),links);
  row.append(panel);
  return row;
}
function filterPeople() {
  const q=MarkupMemory.key($('searchPeople').value);
  let visible=0;
  for(const row of $('people').children) {
    row.hidden=!row.dataset.key.includes(q) || ($('outdated').checked && row.dataset.old!=='true');
    if(!row.hidden) visible++;
  }
  $('peopleStatus').textContent=visible?'':$('people').childElementCount?'Совпадений нет.':'Пока нет сотрудников.';
}
$('searchPeople').oninput=$('outdated').onchange=filterPeople;
async function loadPeople() {
  const id=generation;
  $('peopleStatus').textContent='Загружаю сотрудников…';
  $('versionHelp').textContent='';
  try {
    const [{names,versions},{release}]=await Promise.all([send('directory'),chrome.storage.local.get('release')]);
    if(id!==generation) return;
    const stable=release?.channel==='beta'?release.stableVersion:release?.version;
    const latest=Releases.valid(stable)?stable:Releases.installedBeta?'2.0.2':chrome.runtime.getManifest().version;
    $('versionHelp').textContent=`Сравнение со стабильной версией ${latest}. Показана последняя известная версия аккаунта. Она передаётся при включённой записи хотя бы на одном сайте.`+
      (Object.values(versions).some(v=>Releases.newer(latest,v))?' «Напомнить» копирует текст для чата.':'');
    const list=Object.entries(names).sort((a,b)=>a[1].localeCompare(b[1],'ru'));
    for(const [uid,name] of list) $('people').append(person(uid,name,versions[uid],latest));
    filterPeople();
  } catch(e) {if(id===generation) $('peopleStatus').textContent='Не удалось загрузить список. '+e.message;}
}
const states={open:'Новое',working:'В работе',done:'Решено'};
function ticket(uid,id,item,name) {
  const {reply}=item,state=reply?.state||'open';
  const card=element('article'),head=element('div',undefined,'line');
  card.dataset.state=state;
  const date=at=>new Date(at).toLocaleString('ru',{dateStyle:'short',timeStyle:'short'});
  const title=item.type==='problem'?'Проблема':'Пожелание';
  head.append(element('b',title+(manager?' · '+name:'')),
    element('span',states[state],'badge '+({open:'pending',working:'progress',done:'write'})[state]));
  card.append(head,element('small',date(item.at)),element('p',item.text,'body'));
  if(reply) {
    const response=element('div',undefined,'reply');
    response.append(element('small','Ответ команды · '+date(reply.at)),element('p',reply.text||states[state],'body'));
    card.append(response);
  }
  if(!manager) return card;
  const toggle=element('button',reply?'Изменить ответ':'Ответить','link');
  const panel=element('div',undefined,'editor');
  panel.hidden=true;
  toggle.onclick=()=>{
    panel.hidden=!panel.hidden;
    toggle.textContent=panel.hidden?(reply?'Изменить ответ':'Ответить'):'Свернуть';
  };
  const status=element('select'),text=element('textarea'),save=element('button','Сохранить','primary');
  for(const [value,label] of Object.entries(states)) status.add(new Option(label,value));
  status.value=state;
  status.setAttribute('aria-label','Статус');
  text.maxLength=2000;
  text.rows=3;
  text.placeholder='Ответ сотруднику';
  text.setAttribute('aria-label',text.placeholder);
  text.value=reply?.text||'';
  const line=element('div',undefined,'line');
  line.append(status,save);
  panel.append(text,line);
  card.append(toggle,panel);
  action(save,async()=>{
    const before=generation;
    try {await send('answer',{uid,id,text:text.value,state:status.value,rev:reply?.rev||0});}
    catch(e){throw Error(e.message+' Если ответ уже изменили, обнови список.');}
    if(before!==generation) return;
    notice('Ответ сохранён.');
    navigate(view);
  });
  return card;
}
function filterTickets() {
  const state=$('filter').value;
  let count=0;
  for(const card of $('tickets').children) {
    card.hidden=!!state && card.dataset.state!==state;
    if(!card.hidden) count++;
  }
  $('inboxStatus').textContent=count?'':state?'Нет обращений с таким статусом.':'Обращений пока нет.';
}
$('filter').onchange=filterTickets;
async function loadFeedback() {
  const id=generation;
  $('inboxStatus').textContent='Загружаю обращения…';
  try {
    const {items,names}=await send('feedback',{all:manager});
    if(id!==generation) return;
    const list=Object.entries(items).flatMap(([uid,rows])=>Object.entries(rows).map(([key,item])=>({uid,key,item})));
    if(!list.length && userRole==='employee') expand('compose','composeForm',true);
    list.sort((a,b)=>b.item.at-a.item.at);
    for(const {uid,key,item} of list)
      $('tickets').append(ticket(uid,key,item,names?.[uid]||'Бывший сотрудник · '+uid.slice(-6)));
    filterTickets();
  } catch(e) {if(id===generation) $('inboxStatus').textContent='Не удалось загрузить обращения. '+e.message;}
}
$('message').oninput=()=>$('chars').textContent=`${$('message').value.length} / 2000`;
action('submitFeedback',async()=>{
  const account=accountId;
  await send('submit',{type:$('type').value,text:$('message').value});
  if(account!==accountId) return;
  $('message').value=$('filter').value='';
  $('message').oninput();
  expand('compose','composeForm',false);
  notice('Обращение отправлено. Ответ появится здесь.');
  if(view==='feedback') navigate(view);
});
function pairs(all) {
  const list=all.sharedAliases||[];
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
  $('status').textContent=teamStatus?.at?'Обновлено '+new Date(teamStatus.at).toLocaleString('ru',{dateStyle:'short',timeStyle:'short'}):'Ожидаем подключения';
  $('status').classList.toggle('ok',!!teamStatus?.at && !teamStatus.error);
  $('error').textContent=teamStatus?.error||'';
}
function draw(all) {
  const {account,teamStatus,templates=[]}=all;
  if(accountId!==(account?.uid||'')) {
    accountId=account?.uid||'';
    access();
    $('message').value='';
    $('message').oninput();
    $('type').value='problem';
    $('profile').open=false;
    $('findSite').value=$('siteFilter').value='';
    $('list').replaceChildren();
    $('sites').replaceChildren();
    $('contribute').checked=true;
    notice('');
  }
  $('login').hidden=!!account;
  $('profile').hidden=$('connected').hidden=!account;
  $('who').textContent=account?.email||'';
  $('initial').textContent=account?.email?.[0]?.toUpperCase()||'';
  $('uid').textContent=account?.uid||'';
  $('waiting').hidden=!!teamStatus?.at;
  $('workspace').hidden=$('menu').hidden=!teamStatus?.at;
  summary(all);
  pairs(all);
  if(!account || !teamStatus?.at) {
    $('sites').replaceChildren();
    $('list').replaceChildren();
    access();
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
  $('empty').hidden=!!sites.length || !!available.length;
  $('findSite').parentElement.hidden=!sites.length;
  $('privacy').hidden=!sites.some(origin=>all['site:'+origin]?.team?.write);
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
  filterSites();
}
async function render(){draw(await chrome.storage.local.get(null));}
let refreshId=0;
async function init(reload=true) {
  const id=++refreshId;
  const all=await chrome.storage.local.get(null);
  if(id!==refreshId) return;
  draw(all);
  if(!all.account || !all.teamStatus?.at) return;
  try {
    const info=await send('access');
    if(id!==refreshId) return;
    access(info,reload);
    await render();
  } catch {
    if(id!==refreshId) return;
    access();
    await render();
    notice('Не удалось проверить права. Обнови память после подключения к сети.',true);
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
  await init();
});
action('allow',async()=>{
  const uid=$('member').value.trim(),name=$('name').value.trim();
  if(!uid || !name) throw Error('Введи имя и код сотрудника.');
  await updateMember('member',{uid,name},'Доступ выдан. Сотрудник может обновить память.');
  $('member').value=$('name').value='';
  expand('invite','inviteForm',false);
});
action('refresh',async()=>{
  $('status').textContent='Получаю общую память…';
  await send('syncTeam');
  await init();
});
action('install',()=>install([...$('list').querySelectorAll('input:checked')].map(i=>i.value),$('contribute').checked));
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local') return;
  if(changes.account) access();
  if(changes.account || (changes.teamStatus && !!changes.teamStatus.oldValue?.at!==!!changes.teamStatus.newValue?.at)) init();
  else if(changes.teamStatus && !changes.teamStatus.newValue?.error && !document.hidden) init(false);
  else if(changes.templates || changes.sharedAliases || Object.keys(changes).some(k=>k.startsWith('site:'))) render();
  else if(changes.teamStatus || changes.sharedEntries) chrome.storage.local.get(['teamStatus','sharedEntries','templates']).then(summary);
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden && accountId) init(false);});
init().catch(e=>notice(e.message,true));
