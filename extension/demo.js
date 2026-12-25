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

const lessons=[
  ['ok','Познакомься с Облачком','Наценка совпадает с историей. Нажми на улыбающееся облачко, чтобы увидеть расчёт. Его можно перетащить в удобное место.'],
  ['copy','Найди расхождения','В оригинале 00127 поставщик «Авиатор», наценка 30 %. В карточке ниже выбери «Авиатор» и замени 25 на 30.'],
  ['usual','Проверь сложную наценку','Нажми одну из кнопок ниже. Облачко сравнит всё условие с обычными 30 %. Сохрани пример, чтобы увидеть результат под формой.'],
  ['ok','Выбери, кто видит записи','В режиме «Только чтение» подсказки общие, а новые записи остаются у тебя. При включённой записи команда получает данные карточки. Владелец видит журнал действий. Галочка на облачке означает отправку в Firebase. Успех на сайте проверяй отдельно.']
];
let step=0;
const installed=location.protocol==='chrome-extension:';
function lesson(n) {
  step=n;
  const [mode,title,text]=lessons[n];
  example(mode);
  byId('finish').hidden=true;
  byId('guide').hidden=false;
  byId('demoTitle').textContent='Обучение на примере';
  byId('step').textContent=`Шаг ${n+1} из 4`;
  document.querySelector('progress').value=n+1;
  byId('lesson').textContent=title;
  byId('task').textContent=text;
  byId('practice').hidden=n!==2;
  byId('back').hidden=n===0;
  byId('next').textContent=n===3?'Завершить':'Дальше →';
  byId('feedback').textContent='';
}
for(const id of ['setMin','setUnit']) byId(id).onclick=()=>{
  byId('markup').value=byId(id).textContent;
  byId('markup').dispatchEvent(new Event('input',{bubbles:true}));
  byId('feedback').textContent='';
};
function finish() {
  byId('guide').hidden=true;
  byId('finish').hidden=false;
  byId('connect').hidden=!installed;
  byId('demoTitle').textContent='Проверка карточки';
  if(installed) chrome.storage.local.set({guideDone:true});
  example('ok');
}
byId('repeat').onclick=()=>lesson(0);
byId('connect').onclick=()=>chrome.runtime.openOptionsPage();
byId('skipGuide').onclick=finish;
byId('back').onclick=()=>lesson(step-1);
byId('next').onclick=()=>{
  const value=MarkupMemory.parse(byId('markup').value);
  if(step===1 && (byId('supplier').value!=='Авиатор'||value!==30||byId('code').value!=='00127')) {
    byId('feedback').textContent='Проверь три поля: 00127, Авиатор, 30 %.';
    return;
  }
  if(step===2 && (typeof value!=='string'||!byId('status').textContent.endsWith(' · '+MarkupMemory.percent(value)))) {
    byId('feedback').textContent='Выбери сложную наценку и нажми «Сохранить пример».';
    return;
  }
  if(step===lessons.length-1) finish();
  else lesson(step+1);
};
if(location.hash==='#guide') lesson(0);
