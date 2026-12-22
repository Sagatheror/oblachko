const $=id=>document.getElementById(id);
let templates=[],owner=false;
const selected=()=>$('site').value;
const notice=text=>{$('notice').textContent=text;};
async function send(op,extra={}) {
  const result=await chrome.runtime.sendMessage({op,origin:selected(),...extra});
  if(!result?.ok) throw Error(result?.error||'Обнови расширение и повтори.');
  return result.value;
}
function action(button,fn) {
  if(typeof button==='string') button=$(button);
  button.onclick=async()=>{
    button.disabled=true;
    notice('');
    try {await fn();}
    catch(e){notice(e.message);}
    finally {button.disabled=false;}
  };
}
async function status() {
  const {teamStatus,sharedEntries,templates}=await chrome.storage.local.get(['teamStatus','sharedEntries','templates']);
  const summary=TeamMemory.index(sharedEntries||[],templates);
  const vendors=new Set([...summary.original.suppliers.keys(),...summary.copy.suppliers.keys()]);
  $('summary').hidden=!teamStatus?.at;
  $('waiting').hidden=!!teamStatus?.at;
  $('summary').textContent=`Поставщики: ${vendors.size} · Оригиналы: ${Object.keys(summary.original.copies).length} · Копии: ${Object.keys(summary.copy.copies).length}`;
  const last=teamStatus?.at?'Последнее обновление: '+new Date(teamStatus.at).toLocaleString('ru'):'';
  $('status').textContent=[last,teamStatus?.error].filter(Boolean).join(' · ');
}
async function site(reset=true) {
  const id='site:'+selected();
  const data=(await chrome.storage.local.get(id))[id];
  if(!data?.config) return;
  if(reset) {
    $('mode').value=TeamMemory.groupOf(data);
    $('write').checked=!!data.team?.write;
    $('seed').checked=false;
  }
  const queued=data.outbox?.length||0;
  $('activity').textContent=(data.team?.write?'Общая запись включена':'Новые записи остаются на этом устройстве') + ` · В очереди: ${queued}`;
  $('discard').hidden=!queued;
  $('publishBox').hidden=!owner;
  $('seedBox').hidden=!data.rows.length || !!data.team?.write || templates.some(t=>t.origin===selected() && t.seed);
}
function people(members) {
  owner=!!members;
  $('owner').hidden=!owner;
  $('people').replaceChildren();
  for(const [uid,name] of Object.entries(members||{})) {
    const row=document.createElement('div'),remove=document.createElement('button');
    row.textContent=`${name} · ${uid}`;
    remove.textContent='Отозвать';
    action(remove,async()=>{
      if(confirm(`Закрыть доступ для ${name}? Уже скачанные данные могут остаться на устройстве.`)) {
        people(await send('member',{uid,name:null}));
      }
    });
    row.append(remove);
    $('people').append(row);
  }
}
async function init() {
  const all=await chrome.storage.local.get(null);
  const {account,teamStatus}=all;
  $('login').hidden=!!account;
  $('profile').hidden=!account;
  $('who').textContent=account?.email||'';
  $('uid').textContent=account?.uid||'';
  $('sites').hidden=!account || !teamStatus?.at;
  templates=all.templates||[];
  $('templates').hidden=$('sites').hidden || !templates.length;
  $('list').replaceChildren();
  people(null);
  await status();
  if($('sites').hidden) return;
  for(const t of templates) {
    const label=document.createElement('label'),input=document.createElement('input');
    label.className='box';
    input.type='checkbox';
    input.value=t.origin;
    input.checked=!all['site:'+t.origin]?.config;
    label.append(input,`${t.origin} · ${t.group==='original'?'Оригиналы':'Копии'}${input.checked?'':' · заменить текущие настройки'}`);
    $('list').append(label);
  }
  const sites=Object.keys(all).filter(id=>id.startsWith('site:') && all[id]?.config);
  const previous=selected();
  $('site').replaceChildren(...sites.map(k=>new Option(k.slice(5),k.slice(5))));
  if(sites.includes('site:'+previous)) $('site').value=previous;
  $('empty').hidden=!!sites.length;
  $('form').hidden=!sites.length;
  try {people(await send('members'));}
  catch {notice('Не удалось проверить права владельца. Обнови память после подключения к сети.');}
  await site();
}
for(const id of ['enter','register']) action(id,async()=>{
  const email=$('email').value.trim(),password=$('password').value;
  if(!email || !$('email').checkValidity() || password.length<6) throw Error('Проверь почту и пароль (от 6 символов).');
  $('password').value='';
  await send('login',{email,password,register:id==='register'});
  await init();
});
action('logout',async()=>{
  if(!confirm('Выйти и удалить с этого устройства общую память и неотправленную очередь? Личные записи и настройки форм сохранятся.')) return;
  await send('logout');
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
action('install',async()=>{
  const origins=[...$('list').querySelectorAll('input:checked')].map(i=>i.value);
  if(!origins.length) throw Error('Отметь сайты для подключения.');
  const write=$('contribute').checked;
  if(!await chrome.permissions.request({origins:origins.map(TeamMemory.match)})) throw Error('Нет доступа к сайтам.');
  await send('install',{origins,write});
  await init();
  notice('Настройки подключены. Обнови открытые вкладки с карточками.');
});
$('site').onchange=()=>site();
$('mode').onchange=()=>{if(!$('mode').value) $('write').checked=false;};
for(const id of ['apply','publish']) action(id,async()=>{
  const group=$('mode').value,write=$('write').checked,seed=!$('seedBox').hidden && $('seed').checked;
  const publish=id==='publish';
  if(!group && (write || publish)) throw Error('Выбери «Оригиналы» или «Копии».');
  const info=[publish?`Сохранить шаблон ${selected()} для команды?`:'',
    publish && seed?'Добавится прежняя история.':'',
    write?'Новые сохранения будут отправляться в Firebase: поставщик, наценка, код 1С, группа, время и твой код.':''];
  if((publish || write) && !confirm(info.filter(Boolean).join('\n'))) return;
  await send(publish?'publish':'teamSettings',{group,write,seed});
  await init();
  notice(publish?'Шаблон сохранён.':'Настройки сайта сохранены.');
});
action('discard',async()=>{
  if(!confirm('Сбросить очередь этого сайта? Уже отправленные и личные данные сохранятся.')) return;
  await send('discardTeam');
  await site();
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local') return;
  if(changes.teamStatus || changes.sharedEntries) status();
  if(changes['site:'+selected()]) site(false);
});
init().catch(e=>notice(e.message));
