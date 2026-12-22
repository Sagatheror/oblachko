const byId = id => document.getElementById(id);
const original = byId('explain').textContent;
function example(copy) {
  byId('copy').setAttribute('aria-pressed',String(copy));
  byId('usual').setAttribute('aria-pressed',String(!copy));
  byId('explain').textContent = copy ? original :
    'Для «Авиатора» уже есть 10 записей по 30 %. Сейчас указано 25 %. Попробуй ввести привычные 30 %.';
  byId('supplier').value = copy ? 'Восток' : 'Авиатор';
  byId('code').value = copy ? '00127' : '00128';
  byId('markup').value = '25';
  byId('markup').dispatchEvent(new Event('input',{bubbles:true}));
  byId('status').textContent = 'Рабочие данные не затрагиваются.';
}
byId('copy').onclick = () => example(true);
byId('usual').onclick = () => example(false);
byId('reset').onclick = () => location.reload();
