(() => {
  const clean = s => String(s ?? '').trim().replace(/\s+/g, ' ');
  const key = s => clean(s).toLocaleLowerCase('ru');
  function parse(s) {
    const raw = clean(s).replace(/\s*%$/, '').replace(',', '.');
    if (!/^[+-]?(?:\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})$/.test(raw)) return null;
    return Number(raw);
  }
  const percent = n => String(n).replace('.', ',') + ' %';
  function stats(list, value) {
    const count = new Map();
    for (const n of list) count.set(n, (count.get(n) || 0) + 1);
    const [usual, hits] = [...count].sort((a,b) => b[1]-a[1])[0] || [null, 0];
    const total = list.length;
    const ready = total >= 10 && hits * 100 >= 85 * total;
    return {usual, hits, total, ready, warn: ready && value != null && usual !== value};
  }
  function codeId(code) {
    const text = clean(code);
    return text && text.length <= 100 ? 'code:' + text : '';
  }
  function compare(source, code, name, value) {
    const original = source?.copies?.[codeId(code)];
    if (!original) return null;
    return {original, supplier:key(original.name)!==key(name), markup:original.value!==value};
  }
  // Dismissing a notice only closes the panel. The face still reflects the check.
  function status({name,value,code,diff,stat},isCopy,error) {
    const warn=title=>({mood:'warn',title,badge:'!'});
    const wait=(title,badge)=>({mood:'learn',title,badge});
    if(error) return warn('Проверь запись');
    if(diff?.supplier || diff?.markup) return warn('Копия отличается');
    if(!name || name.length>150) return warn('Проверь поставщика');
    if(value==null || stat.warn) return warn('Проверь наценку');
    if((isCopy || code) && !codeId(code)) return warn('Проверь код 1С');
    if(diff) return {mood:'ok',title:'Копия совпадает',badge:''};
    if(isCopy) return wait('Нет оригинала для сверки','?');
    if(stat.total<10) return wait('Обучение',`${stat.total} / 10`);
    if(!stat.ready) return wait('Нет устойчивой наценки','…');
    return {mood:'ok',title:'Наценка в норме',badge:''};
  }
  function record(data, supplier, value, code) {
    const name = clean(supplier);
    if (!name || name.length > 150 || value == null || parse(value) !== value) {
      throw Error('Проверь поставщика и наценку.');
    }
    const id = key(name);
    let row = data.rows.find(x => x.id === id);
    if (!row) {
      row = {id, name, list: []};
      data.rows.push(row);
    }
    row.list.push(value);
    const removed = row.list.length > 100 ? row.list.shift() : null;
    data.last = {id, name, value, removed, at: Date.now()};
    const k = codeId(code);
    if (k) {
      data.copies ??= {};
      data.last.code = clean(code);
      data.last.before = data.copies[k];
      data.copies[k] = {name,value};
    }
  }
  function undo(data, at) {
    if (!data.last || data.last.at !== at) throw Error('История уже изменилась. Открой её заново.');
    const row = data.rows.find(x => x.id === data.last.id);
    row.list.pop();
    if (data.last.removed != null) row.list.unshift(data.last.removed);
    if (!row.list.length) data.rows.splice(data.rows.indexOf(row), 1);
    if (data.last.code) {
      const k = codeId(data.last.code);
      if (data.last.before) data.copies[k] = data.last.before;
      else delete data.copies[k];
    }
    delete data.last;
  }
  globalThis.MarkupMemory = {clean, key, parse, percent, stats, record, undo, compare, codeId, status};
})();
