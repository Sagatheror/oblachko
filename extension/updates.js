const $ = id=>document.getElementById(id);
const current = chrome.runtime.getManifest().version;
$('current').textContent = `Установлено: ${Releases.label}`;
const host='ru.oblachko.update.'+chrome.runtime.id;
async function helper(op,version) {
  const result=await chrome.runtime.sendNativeMessage(host,{op,version});
  if(!result?.ok || !Releases.valid(result.version)) throw Error(result?.error || 'Помощник не ответил.');
  return result;
}
function busy(active) {
  $('channel').disabled=$('check').disabled=$('install').disabled=active;
  $('recovery').inert=active;
  $('setup').inert=active;
}
function recovery(windows,status,local) {
  const previous='2.0.2';
  $('recovery').hidden=!['2.1.0','2.1.1'].includes(current) || Releases.installedBeta;
  if($('recovery').hidden) return;
  const ready=local===previous;
  const automatic=windows && status?.rollback===previous && status.version===current && local===current;
  $('previousZip').href=`${Releases.site}/download/v${previous}/oblachko-${previous}.zip?download=1`;
  $('recoverySetup').href=`${Releases.site}/download/v${current}/Oblachko-Setup-${current}.exe?download=1`;
  $('recoverySetup').hidden=!windows || ready || automatic;
  $('rollback').hidden=!ready && !automatic;
  $('recoveryHelp').textContent=ready?'Версия 2.0.2 уже в папке. Перезапусти расширение.':
    automatic?'Помощник восстановит проверенную копию 2.0.2 без подключения к сети.':
    windows?`Запусти установщик ${current}, выбери прежнюю папку extension и нажми «Вернуться к предыдущей стабильной версии 2.0.2». Затем перезагрузи Облачко в browser://extensions.`:
    'Замени файлы из папки extension в прежней папке расширения и перезагрузи его в браузере.';
  $('rollback').onclick=async()=>{
    if((!ready && !automatic) || !confirm('Вернуться на 2.0.2 во всех профилях этой папки? Сохрани открытые карточки перед возвратом.')) return;
    busy(true);
    fail('');
    try {
      if(automatic && (await helper('rollback',previous)).version!==previous) throw Error('Проверь версию на диске.');
      if(await Releases.localVersion()!==previous) throw Error('Проверь папку расширения.');
      chrome.runtime.reload();
    } catch(e) {
      fail('Не удалось завершить возврат. '+e.message+' Проверь версию ещё раз.');
    } finally {busy(false);}
  };
}
function fail(message) {
  $('error').textContent=message;
  $('error').hidden=!message;
}
async function render() {
  busy(true);
  fail('');
  const {release} = await chrome.storage.local.get('release');
  const offer = Releases.offer(release,current);
  $('channel').value=Releases.channel(release);
  $('hint').textContent=$('channel').value==='beta'?
    'В бете возможны ошибки. Установка по кнопке заменит файлы для всех профилей, использующих эту папку. Для возврата выбери «Стабильный».':
    'Только обычные выпуски. Выбор канала запускает проверку. Установка — по кнопке.';
  const ahead=!offer && Releases.newer(current,release?.version);
  const local = await Releases.localVersion().catch(()=>null);
  const ready = !!offer && local===offer.version;
  const windows=(await chrome.runtime.getPlatformInfo()).os==='win';
  const status=windows && !ready ? await helper('status').catch(()=>null) : null;
  const disk=status?.version;
  recovery(windows,status,local);
  const automatic=!!offer && !!disk && disk===local && (Releases.newer(offer.version,disk) ||
    (offer.restore && status.restore && disk===current));
  $('title').textContent = offer ? (offer.restore?'Возврат на ':'Доступна версия ')+offer.label : 'Обновления';
  $('status').textContent = release?.failed ? 'Связи с GitHub нет. Показаны сохранённые сведения.' :
    release?.checked ? `Проверено: ${new Date(release.checked).toLocaleString('ru')}` : 'Нет сведений о выпусках.';
  $('heading').textContent = offer ? 'Что изменилось' : release?.failed ? 'Попробуй позже' :
    ahead?`Локальная сборка новее выпуска GitHub ${release.version}`:'Доступных обновлений нет';
  $('notes').textContent = offer?.notes || '';
  $('link').href = offer?.url || Releases.site;
  $('link').textContent = offer ? `Открыть выпуск ${offer.label} на GitHub ↗` : 'Все выпуски на GitHub ↗';
  $('help').hidden = !offer && !windows;
  $('install').hidden = !ready && !automatic;
  $('setup').hidden = !windows || ready || (!!disk && (!offer?.restore || automatic)) || ahead;
  $('install').textContent=ready?'Перезапустить расширение':offer?.restore?'Вернуться на стабильную и перезапустить':'Обновить и перезапустить расширение';
  $('setup').href = `${Releases.site}/download/v${offer?.version||current}/Oblachko-Setup-${offer?.version||current}.exe?download=1`;
  if(ahead) $('help').textContent='Проверь, из какой папки загружено расширение. Автоматический откат отключён.';
  else if(ready) $('help').textContent='Новая версия уже в папке. Сохрани открытые карточки и перезапусти расширение.';
  else if(automatic) $('help').textContent='Сохрани открытые карточки. Помощник скачает архив с GitHub, проверит его и заменит файлы. Оставь эту вкладку открытой до перезапуска.';
  else if(windows && offer?.restore) $('help').textContent='Для возврата нужен новый помощник. Скачай стабильный установщик, выбери прежнюю папку extension и нажми «Вернуться на стабильную». Затем перезагрузи расширение в browser://extensions.';
  else if(windows && !disk) $('help').textContent='Помощник для Windows не подключён. Один раз запусти установщик и проверь путь к прежней папке extension. Потом нажми «Проверить ещё раз». Можно также заменить файлы вручную из ZIP на GitHub.';
  else if(offer) $('help').textContent=`Скачай oblachko-${offer.version}.zip на странице выпуска. Замени файлы в прежней папке extension и нажми «Проверить ещё раз».`;
  else $('help').textContent='Помощник для Windows подключён. Следующий выпуск можно будет установить по кнопке.';
  if(offer && $('channel').value==='beta' && windows && disk && !status.restore)
    $('help').textContent+=' Для возврата с бета-версии понадобится стабильный установщик.';
  const caption=$('install').textContent;
  $('install').onclick = async ()=>{
    if(!offer || (!automatic && !ready)) return;
    busy(true);
    fail('');
    try {
      const latest=Releases.offer((await chrome.storage.local.get('release')).release,current);
      if(latest?.version!==offer.version) throw Error('Канал или выпуск изменился. Проверь обновления ещё раз.');
      if(automatic) {
        $('install').textContent='Скачиваю и проверяю…';
        const {version:installed}=await helper(offer.restore?'restore':'install',offer.version);
        if(installed!==offer.version) throw Error('Проверь версию на диске.');
      }
      if(await Releases.localVersion()!==offer.version) throw Error('Файлы изменились. Нажми «Проверить ещё раз».');
      chrome.runtime.reload();
    } catch(e) {
      fail('Обновление не завершено. '+e.message+' Можно повторить проверку или установить ZIP вручную.');
    } finally {
      $('install').textContent=caption;
      busy(false);
    }
  };
  busy(false);
}
async function check(channel) {
  busy(true);
  $('status').textContent = 'Проверяю…';
  try {
    const result = await chrome.runtime.sendMessage(channel?{op:'chooseChannel',channel}:{op:'checkRelease'});
    if(result?.error) throw Error(result.error);
    await render();
  } catch(e) {
    $('status').textContent = 'Проверка не удалась. '+e.message;
  } finally { busy(false); }
}
$('check').onclick=()=>check();
$('channel').onchange=()=>check($('channel').value);
if(location.hash==='#check') $('check').click();
else render().catch(e=>{fail(e.message);busy(false);});
