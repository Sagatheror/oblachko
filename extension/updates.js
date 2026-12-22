const $ = id=>document.getElementById(id);
const current = chrome.runtime.getManifest().version;
$('current').textContent = `Установлено: ${current}`;
async function render() {
  const {release} = await chrome.storage.local.get('release');
  const offer = Releases.offer(release,current);
  const local = await Releases.localVersion().catch(()=>null);
  const ready = !!offer && local===offer.version;
  $('title').textContent = offer ? `Доступна версия ${offer.version}` : 'Обновления';
  $('status').textContent = release?.failed ? 'Связи с GitHub нет. Показаны сохранённые сведения.' :
    release?.checked ? `Проверено: ${new Date(release.checked).toLocaleString('ru')}` : 'Нет сведений о выпусках.';
  $('heading').textContent = offer ? 'Что изменилось' : release?.failed ? 'Попробуй позже' : 'Доступных обновлений нет';
  $('notes').textContent = offer?.notes || '';
  $('link').href = offer?.url || Releases.site;
  $('link').textContent = offer ? `Открыть выпуск ${offer.version} на GitHub ↗` : 'Все выпуски на GitHub ↗';
  $('help').hidden = !offer;
  $('install').hidden = !ready;
  if (offer) $('help').textContent = ready ?
    'Новая версия уже в папке расширения. Сохрани открытые карточки и нажми «Обновить». После перезапуска обнови рабочие вкладки.' :
    `Скачай oblachko-${offer.version}.zip на странице выпуска. Распакуй содержимое папки extension в текущую папку расширения с заменой файлов. Вернись сюда и нажми «Проверить ещё раз».`;
  $('install').onclick = async ()=>{
    if (!ready || await Releases.localVersion().catch(()=>null)!==offer.version) return render();
    chrome.runtime.reload();
  };
}
$('check').onclick = async ()=>{
  $('check').disabled = true;
  $('status').textContent = 'Проверяю…';
  try {
    const result = await chrome.runtime.sendMessage({op:'checkRelease'});
    if(result?.error) throw Error(result.error);
    await render();
  } catch(e) {
    $('status').textContent = 'Проверка не удалась. '+e.message;
  } finally { $('check').disabled = false; }
};
render();
