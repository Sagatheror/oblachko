(() => {
  const clean = s => String(s ?? '').trim().replace(/\s+/g, ' ');
  // Select2's remove control is sometimes included in the rendered label.
  // Keep the letters X and Х and punctuation inside the supplier name intact.
  const supplier = s => clean(s).replace(/^(?:[×✕✖]\s*)+/u,'');
  const key = s => supplier(s).toLocaleLowerCase('ru');
  const sources = data => data?.sources ?? (data?.source ? [data.source] : []);
  const money=String.raw`(\d{1,9}|\d{1,3}(?: \d{3}){1,2})([.,]\d{1,2})?\s*(?:₽|р(?:уб(?:лей|ля|ль)?)?\.?)`;
  const minimum=new RegExp(String.raw`^(\d{1,6}(?:[.,]\d{1,6})?)\s*%\s*(?:и|,|·)?\s*(?:минималка|минимум|мин\.?|но не менее)\s*:?\s*${money}$`,'i');
  const fixed=new RegExp(String.raw`^фикс(?:\.|ированная|ировано)?\s*:?\s*${money}\s*(?:за|/)\s*(?:ед(?:иницу)?|шт(?:уку)?)\.?$`,'i');
  const amount=(rub,cents='')=>Number((rub+cents).replaceAll(' ','').replace(',','.'));
  function parse(s) {
    const text=clean(s);
    if(text.length>100) return null;
    const min=minimum.exec(text);
    if(min) return `min:${Number(min[1].replace(',','.'))}:${amount(min[2],min[3])}`;
    const unit=fixed.exec(text);
    if(unit) return `unit:${amount(unit[1],unit[2])}`;
    const raw = text.replace(/\s*%$/, '').replace(',', '.');
    if (!/^[+-]?(?:\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})$/.test(raw)) return null;
    return Number(raw);
  }
  const decimal=n=>String(n).replace('.',',');
  function percent(n) {
    if(typeof n==='number') return decimal(n)+' %';
    const [kind,a,b]=String(n).split(':');
    if(kind==='min') return `${decimal(a)}% и минималка ${decimal(b)} рублей`;
    if(kind==='unit') return `фикс. ${decimal(a)}р за ед.`;
    return '—';
  }
  function validValue(value) {
    if(typeof value==='number') return parse(value)===value;
    return typeof value==='string' && value.length<=40 && parse(percent(value))===value;
  }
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
  function samePair(pair,a,b) {
    const first=key(pair.original),second=key(pair.copy);
    return (first===key(a) && second===key(b)) || (first===key(b) && second===key(a));
  }
  function compare(source, code, name, value,aliases=[]) {
    const original = source?.copies?.[codeId(code)];
    if (!original) return null;
    const different=key(original.name)!==key(name);
    const alias=different && aliases.find(pair=>samePair(pair,original.name,name));
    return {original, supplier:different && !alias, markup:original.value!==value,alias:alias||null};
  }
  function compareSources(candidates,code,name,value,aliases,choice) {
    let best=null,score=-1;
    const seen=new Set();
    const options=[];
    for(const {origin,shared,source} of candidates) {
      // A stale local copy must not mask a newer shared card from the same site.
      if(seen.has(origin)) continue;
      const diff=compare(source,code,name,value,aliases);
      if(!diff) continue;
      seen.add(origin);
      if(diff.supplier) options.push({...diff,origin,shared});
      const rank=(diff.supplier?0:2)+(diff.markup?0:1);
      if(rank>score) {
        best={...diff,origin,shared};
        score=rank;
      }
      if(score===3) break;
    }
    if(best?.supplier && new Set(options.map(d=>key(d.original.name))).size>1) {
      const selected=options.find(d=>choice?.code===code && choice.name===name &&
        d.origin===choice.origin && d.original.name===choice.original);
      return {...(selected||best),options,needsChoice:!selected};
    }
    return best;
  }
  // Dismissing a notice only closes the panel. The face still reflects the check.
  function status({name,value,code,diff,stat,creating},isCopy,error) {
    const warn=title=>({mood:'warn',title,badge:'!'});
    const wait=(title,badge)=>({mood:'learn',title,badge});
    if(error) return warn('Проверь запись');
    if(diff?.supplier || diff?.markup) return warn('Копия отличается');
    if(!name || name.length>150) return warn('Проверь поставщика');
    if(value==null || stat.warn) return warn('Проверь наценку');
    if((creating || isCopy || code) && !codeId(code)) return warn('Проверь код 1С');
    if(diff) return {mood:'ok',title:'Копия совпадает',badge:''};
    if(isCopy) return wait('Нет оригинала для сверки','?');
    if(stat.total<10) return wait('Обучение',`${stat.total} / 10`);
    if(!stat.ready) return wait('Нет устойчивой наценки','…');
    return {mood:'ok',title:'Наценка в норме',badge:''};
  }
  function record(data, rawName, value, code) {
    const name = supplier(rawName);
    if (!name || name.length > 150 || !validValue(value)) {
      throw Error('Проверь поставщика и наценку.');
    }
    const id = key(name);
    let row = data.rows.find(x => key(x.name) === id);
    if (!row) {
      row = {id, name, list: []};
      data.rows.push(row);
    }
    row.name=name;
    row.id=id;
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
  globalThis.MarkupMemory = {clean,supplier,key,sources,parse,percent,validValue,stats,record,undo,compare,compareSources,samePair,codeId,status};
})();
