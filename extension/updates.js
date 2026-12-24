const $ = id=>document.getElementById(id);
const current = chrome.runtime.getManifest().version;
$('current').textContent = `Установлено: ${current}`;
const host='ru.oblachko.update.'+chrome.runtime.id;
async function helper(op,version) {
  const result=await chrome.runtime.sendNativeMessage(host,{op,version});
  if(!result?.ok || !Releases.valid(result.version)) throw Error(result?.error || 'Помощник не ответил.');
  return result.version;
}
function busy(active) {
  $('check').disabled=$('install').disabled=active;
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
  const ahead=Releases.newer(current,release?.version);
  const local = await Releases.localVersion().catch(()=>null);
  const ready = !!offer && local===offer.version;
  const windows=(await chrome.runtime.getPlatformInfo()).os==='win';
  const disk=windows && !ready ? await helper('status').catch(()=>null) : null;
  const automatic=!!offer && !!disk && disk===local && Releases.newer(offer.version,disk);
  $('title').textContent = offer ? `Доступна версия ${offer.version}` : 'Обновления';
  $('status').textContent = release?.failed ? 'Связи с GitHub нет. Показаны сохранённые сведения.' :
    release?.checked ? `Проверено: ${new Date(release.checked).toLocaleString('ru')}` : 'Нет сведений о выпусках.';
  $('heading').textContent = offer ? 'Что изменилось' : release?.failed ? 'Попробуй позже' :
    ahead?`Локальная сборка новее выпуска GitHub ${release.version}`:'Доступных обновлений нет';
  $('notes').textContent = offer?.notes || '';
  $('link').href = offer?.url || Releases.site;
  $('link').textContent = offer ? `Открыть выпуск ${offer.version} на GitHub ↗` : 'Все выпуски на GitHub ↗';
  $('help').hidden = !offer && !windows;
  $('install').hidden = !ready && !automatic;
  $('setup').hidden = !windows || ready || !!disk || ahead;
  $('setup').href = `${Releases.site}/download/v${offer?.version||current}/Oblachko-Setup-${offer?.version||current}.exe?download=1`;
  if(ahead) $('help').textContent='Проверь, из какой папки загружено расширение. Автоматический откат отключён.';
  else if(ready) $('help').textContent='Новая версия уже в папке. Сохрани открытые карточки и перезапусти расширение.';
  else if(automatic) $('help').textContent='Сохрани открытые карточки. Помощник скачает архив с GitHub, проверит его и заменит файлы. Оставь эту вкладку открытой до перезапуска.';
  else if(windows && !disk) $('help').textContent='Помощник для Windows не подключён. Один раз запусти установщик и проверь путь к прежней папке extension. Потом нажми «Проверить ещё раз». Можно также заменить файлы вручную из ZIP на GitHub.';
  else if(offer) $('help').textContent=`Скачай oblachko-${offer.version}.zip на странице выпуска. Замени файлы в прежней папке extension и нажми «Проверить ещё раз».`;
  else $('help').textContent='Помощник для Windows подключён. Следующий выпуск можно будет установить по кнопке.';
  $('install').onclick = async ()=>{
    if(!offer || (!automatic && !ready)) return;
    busy(true);
    fail('');
    try {
      if(automatic) {
        $('install').textContent='Скачиваю и проверяю…';
        const installed=await helper('install',offer.version);
        if(installed!==offer.version) throw Error('Проверь версию на диске.');
      }
      if(await Releases.localVersion()!==offer.version) throw Error('Файлы изменились. Нажми «Проверить ещё раз».');
      chrome.runtime.reload();
    } catch(e) {
      fail('Обновление не завершено. '+e.message+' Можно повторить проверку или установить ZIP вручную.');
    } finally {
      $('install').textContent='Обновить и перезапустить расширение';
      busy(false);
    }
  };
  busy(false);
}
$('check').onclick = async ()=>{
  busy(true);
  $('status').textContent = 'Проверяю…';
  try {
    const result = await chrome.runtime.sendMessage({op:'checkRelease'});
    if(result?.error) throw Error(result.error);
    await render();
  } catch(e) {
    $('status').textContent = 'Проверка не удалась. '+e.message;
  } finally { busy(false); }
};
if(location.hash==='#check') $('check').click();
else render().catch(e=>{fail(e.message);busy(false);});
