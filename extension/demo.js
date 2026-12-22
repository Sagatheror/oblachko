const byId = id => document.getElementById(id);
const examples={
  copy:byId('explain').textContent,
  usual:'Для «Авиатора» уже есть 10 записей по 30 %. Сейчас указано 25 %. Попробуй ввести привычные 30 %.',
  ok:'Наценка совпадает с привычной. Облачко улыбается. Попробуй изменить наценку.',
  learn:'У «Востока» пока мало записей. Сохрани ещё три примера по 25 %, чтобы завершить обучение.'
};
function example(id) {
  for(const key of Object.keys(examples)) byId(key).setAttribute('aria-pressed',String(key===id));
  byId('explain').textContent = examples[id];
  byId('supplier').value = id==='copy' || id==='learn' ? 'Восток' : 'Авиатор';
  byId('code').value = id==='copy' ? '00127' : '00128';
  byId('markup').value = id==='ok' ? '30' : '25';
  document.dispatchEvent(new CustomEvent('example',{detail:id}));
  byId('status').textContent = 'Рабочие данные не затрагиваются.';
}
for(const id of Object.keys(examples)) byId(id).onclick = () => example(id);
byId('reset').onclick = () => location.reload();
