// Templates, initial history and subsequent card saves have separate formats.
(() => {
  const M = MarkupMemory;
  const groups = ['original','copy'];
  const validID = id=>typeof id==='string' && /^[a-f0-9-]{36}$/.test(id);
  const validText = (s,max)=>typeof s==='string' && s.length<=max && M.clean(s)===s;
  function validate(entries) {
    const seen = new Set();
    return entries.flatMap(row=>{
      const {id,group,name,value,code,at} = row || {};
      if (!validID(id) || seen.has(id) || !groups.includes(group) || !validText(name,150) ||
          !name || !validText(code,100) || typeof value!=='number' || M.parse(value)!==value ||
          !Number.isSafeInteger(at) || at<0) return [];
      seen.add(id);
      return {id,group,name,value,code,at};
    });
  }
  function validOrigin(origin) {
    return typeof origin==='string' && /^https?:\/\//.test(origin) &&
      URL.canParse(origin) && new URL(origin).origin===origin && !origin.includes('*');
  }
  function match(origin) {
    if(!validOrigin(origin)) throw Error('Неверный адрес сайта.');
    const url=new URL(origin);
    return `${url.protocol}//${url.hostname}/*`;
  }
  // Only accept the simple selectors produced by identify() in page.js.
  const selector=/^[a-z][\w-]*(?:\.(?:[\w\u0080-\uFFFF-]|\\[a-f0-9]{1,6} |\\[^\r\n])+|\[(?:name|data-testid|id|aria-label|placeholder|title|type)="(?:[^"\\\r\n]|\\[^\r\n])+"\])?$/;
  function template(t) {
    const {origin,source,group,config,seed}=t;
    const {path,version,supplier,markup,code,save}=config||{};
    const fields=[supplier,markup,code,save];
    if(!validOrigin(origin) || (source && (!validOrigin(source) || source===origin)) ||
      !groups.includes(group) || !Number.isSafeInteger(version) ||
      typeof path!=='string' || path.length>2048 || (path && !path.startsWith('/')) || /[?#]/.test(path) ||
      new Set(fields).size!==4 || fields.some(s=>typeof s!=='string' || s.length>512 || !selector.test(s))) {
      throw Error('Проверь адрес и поля шаблона.');
    }
    const result={origin,source:group==='copy'?source||'':'',group,config:{path,version,supplier,markup,code,save}};
    if(seed) {
      const number=v=>typeof v==='number' && M.parse(v)===v;
      const name=n=>validText(n,150) && n;
      if(!Array.isArray(seed.rows) || !Array.isArray(seed.cards) ||
          seed.rows.some(r=>!name(r.name) || !Array.isArray(r.list) || r.list.length>100 || !r.list.every(number)) ||
          seed.cards.some(c=>!name(c.name) || !validText(c.code,100) || !c.code || !number(c.value))) {
        throw Error('Проверь историю шаблона.');
      }
      result.seed={rows:seed.rows.map(({name,list})=>({name,list})),
        cards:seed.cards.map(({code,name,value})=>({code,name,value}))};
    }
    return result;
  }
  function snapshot(data,entries=[],uid,group) {
    // Older profiles only store lists of values, without event IDs. Subtract
    // matching saves from this account and group, one occurrence at a time.
    const sent=new Map(),codes=new Set();
    const key=(name,value)=>JSON.stringify([M.key(name),value]);
    for(const row of entries) {
      if(row.group!==group) continue;
      if(row.code) codes.add(row.code);
      if(row.uid!==uid) continue;
      const k=key(row.name,row.value);
      sent.set(k,(sent.get(k)||0)+1);
    }
    const rows=[];
    for(const row of data.rows) {
      const list=row.list.slice().reverse().filter(value=>{
        const k=key(row.name,value);
        if(!sent.get(k)) return true;
        sent.set(k,sent.get(k)-1);
        return false;
      }).reverse();
      if(list.length) rows.push({name:row.name,list});
    }
    const cards=Object.entries(data.copies||{}).map(([k,{name,value}])=>({code:k.slice(5),name,value}))
      .filter(c=>!codes.has(c.code));
    return {rows,cards};
  }
  function entry(group,last) {
    return {id:crypto.randomUUID(),group,name:last.name,value:last.value,code:last.code||'',at:last.at};
  }
  // An operation may be retried after losing the response to a successful PATCH.
  // Retain 100 observations per supplier plus the last two values of every code.
  function merge(entries,operations) {
    const rows = new Map(entries.map(r=>[r.id,r]));
    for (const op of operations) {
      if (op.remove) rows.delete(op.remove);
      else if (!rows.has(op.id)) rows.set(op.id,op);
    }
    const ordered = [...rows.values()].sort((a,b)=>a.at-b.at);
    const suppliers=new Map(), codes=new Map(), result=[];
    function keep(map,k,limit) {
      const n=(map.get(k)||0)+1;
      map.set(k,n);
      return n<=limit;
    }
    for (let i=ordered.length-1;i>=0;i--) {
      const row=ordered[i];
      const inHistory=keep(suppliers,row.group+':'+M.key(row.name),100);
      const inCards=row.code && keep(codes,row.group+':'+row.code,2);
      if(inHistory || inCards) result.push(row);
    }
    return result.reverse();
  }
  function index(entries,templates=[]) {
    const make=()=>({suppliers:new Map(),copies:Object.create(null)});
    const result={original:make(),copy:make()};
    for (const {group,seed} of templates) {
      if(!seed) continue;
      const {suppliers,copies}=result[group];
      for(const {name,list} of seed.rows) {
        const key=M.key(name);
        suppliers.set(key,[...(suppliers.get(key)||[]),...list].slice(-100));
      }
      // Cards already contributed to the original statistics.
      for(const {code,name,value} of seed.cards) copies[M.codeId(code)]={name,value};
    }
    for (const {group,name,value,code} of entries) {
      const {suppliers,copies}=result[group];
      const key=M.key(name);
      if (!suppliers.has(key)) suppliers.set(key,[]);
      const list=suppliers.get(key);
      list.push(value);
      if(list.length>100) list.shift();
      if(code) copies[M.codeId(code)]={name,value};
    }
    return result;
  }
  function groupOf(data) {
    return data?.team?.group ?? (data?.source ? 'copy' : 'original');
  }
  function view(all) {
    const ops=[];
    for (const [k,v] of Object.entries(all)) {
      if(k.startsWith('site:') && v.team?.write) ops.push(...(v.outbox||[]));
    }
    return index(merge(all.sharedEntries||[],ops),all.templates);
  }
  globalThis.TeamMemory={validate,entry,merge,index,groups,groupOf,view,template,snapshot,validOrigin,match};
})();
