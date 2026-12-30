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
          !name || !validText(code,100) || !M.validValue(value) ||
          !Number.isSafeInteger(at) || at<0) return [];
      seen.add(id);
      return {id,group,name,value,code,at,...(validOrigin(row.origin)?{origin:row.origin}:{})};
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
  // Only a configured HTTPS site can share settings. Never infer ownership
  // by taking the last two components of an arbitrary hostname.
  function cityMatch(origin) {
    if(!validOrigin(origin)) return '';
    const {protocol,hostname,port}=new URL(origin);
    if(protocol!=='https:' || port || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(hostname)) return '';
    return `https://*.${hostname}/*`;
  }
  function parentSites(origin) {
    if(!cityMatch(origin)) return [];
    const parts=new URL(origin).hostname.split('.');
    const parents=[];
    while(parts.length>2) {
      parts.shift();
      parents.push('https://'+parts.join('.'));
    }
    return parents;
  }
  function siteOrigin(origin,all) {
    if(all['site:'+origin]?.config) return origin;
    return parentSites(origin).find(parent=>{
      const site=all['site:'+parent];
      return site?.config && site.subdomains===true;
    })||origin;
  }
  // Only accept the simple selectors produced by identify() in page.js.
  const selector=/^[a-z][\w-]*(?:\.(?:[\w\u0080-\uFFFF-]|\\[a-f0-9]{1,6} |\\[^\r\n])+|\[(?:name|data-testid|id|aria-label|placeholder|title|type)="(?:[^"\\\r\n]|\\[^\r\n])+"\])?$/;
  // The shared template contains only field identifiers or explicit skips.
  // An empty map deliberately restores automatic detection.
  function changeMap(input) {
    if(!input || typeof input!=='object' || Array.isArray(input)) throw Error('Проверь поля переноса.');
    const result={},titles=new Set();
    for(const field of ['title','title2','title3','description','length','width','height']) {
      if(!Object.hasOwn(input,field)) continue;
      const key=input[field];
      if(key!=='-' && (typeof key!=='string' || key.length>150 || !/^(?:name|id):[^\x00-\x1f\x7f]+$/u.test(key) ||
        /password|passcode|secret|token|cc-|one-time|credit.card|cvv|cvc|парол|login|mail|phone|телефон|адрес|address|auth|user/i.test(key)))
        throw Error('Проверь идентификатор поля.');
      if(field.startsWith('title') && key!=='-') {
        if(titles.has(key)) throw Error('Выбери разные части названия.');
        titles.add(key);
      }
      result[field]=key;
    }
    return result;
  }
  function template(t) {
    const {origin,source,group,config}=t;
    const seed=t.seedV2??t.seed;
    const sources=M.sources(t);
    const {path,version,supplier,markup,code,save}=config||{};
    const fields=[supplier,markup,code,save];
    if(!validOrigin(origin) || (source && (!validOrigin(source) || source===origin)) ||
      !Array.isArray(sources) || sources.some(s=>!validOrigin(s) || s===origin) ||
      !groups.includes(group) || !Number.isSafeInteger(version) ||
      typeof path!=='string' || path.length>2048 || (path && !path.startsWith('/')) || /[?#]/.test(path) ||
      new Set(fields).size!==4 || fields.some(s=>typeof s!=='string' || s.length>512 || !selector.test(s))) {
      throw Error('Проверь адрес и поля шаблона.');
    }
    const list=group==='copy'?[...new Set(sources)]:[];
    const result={origin,source:list[0]||'',sources:list,group,config:{path,version,supplier,markup,code,save}};
    if(t.changeFields) result.changeFields=changeMap(t.changeFields);
    if(seed) {
      const name=n=>validText(n,150) && n;
      if(!Array.isArray(seed.rows) || !Array.isArray(seed.cards) ||
          seed.rows.some(r=>!name(r.name) || !Array.isArray(r.list) || r.list.length>100 || !r.list.every(M.validValue)) ||
          seed.cards.some(c=>!name(c.name) || !validText(c.code,100) || !c.code || !M.validValue(c.value))) {
        throw Error('Проверь историю шаблона.');
      }
      result.seed={rows:seed.rows.map(({name,list})=>({name,list})),
        cards:seed.cards.map(({code,name,value})=>({code,name,value}))};
    }
    return result;
  }
  // Pre-1.9 clients reject the entire team response if a seed includes
  // non-numeric rates. Keep a numeric subset for them on the wire.
  function serializeTemplate(input) {
    const t=template(input);
    if(t.seed) {
      const numeric=v=>typeof v==='number';
      const {rows,cards}=t.seed;
      if(rows.some(r=>!r.list.every(numeric)) || cards.some(c=>!numeric(c.value))) {
        t.seedV2=t.seed;
        t.seed={rows:rows.map(r=>({...r,list:r.list.filter(numeric)})).filter(r=>r.list.length),
          cards:cards.filter(c=>numeric(c.value))};
      }
    }
    return JSON.stringify(t);
  }
  function snapshot(data,entries=[],uid,group,origin) {
    // Older profiles only store lists of values, without event IDs. Subtract
    // matching saves from this account and group, one occurrence at a time.
    const sent=new Map(),codes=new Set();
    const key=(name,value)=>JSON.stringify([M.key(name),value]);
    for(const row of entries) {
      if(row.group!==group || (origin && row.origin && row.origin!==origin)) continue;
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
  function entry(group,last,origin) {
    return {id:crypto.randomUUID(),group,name:last.name,value:last.value,code:last.code||'',at:last.at,
      ...(origin?{origin}:{})};
  }
  function alias(row) {
    const {id,original,copy,uid}=row||{};
    if(!validID(id) || !validText(original,150) || !validText(copy,150) ||
      !M.key(original) || !M.key(copy) || M.key(original)===M.key(copy) ||
      (uid!=null && (typeof uid!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)))) return null;
    return {id,original:M.supplier(original),copy:M.supplier(copy),...(uid?{uid}:{})};
  }
  function aliases(saved=[],operations=[]) {
    const pairs=new Map(saved.map(p=>[p.id,p]));
    for(const op of operations) {
      if(op.alias) pairs.set(op.id,op.alias);
      if(op.forgetAlias) pairs.delete(op.forgetAlias);
    }
    return [...pairs.values()];
  }
  // An operation may be retried after losing the response to a successful PATCH.
  // Retain 100 observations per supplier plus the last two values of every code.
  function merge(entries,operations) {
    const rows = new Map(entries.map(r=>[r.id,r]));
    for (const op of operations) {
      if(op.alias || op.forgetAlias) continue;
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
      const inCards=row.code && keep(codes,JSON.stringify([row.group,row.origin,row.code]),2);
      if(inHistory || inCards) result.push(row);
    }
    return result.reverse();
  }
  function index(entries,templates=[]) {
    const make=()=>({suppliers:new Map(),copies:Object.create(null)});
    const result={original:make(),copy:make(),bySource:new Map(),legacy:make()};
    function card(group,origin,code,name,value) {
      const id=M.codeId(code);
      if(!id) return;
      const item={name:M.supplier(name),value,origin};
      result[group].copies[id]=item;
      if(group!=='original') return;
      if(!origin) result.legacy.copies[id]=item;
      else {
        if(!result.bySource.has(origin)) result.bySource.set(origin,{copies:Object.create(null)});
        result.bySource.get(origin).copies[id]=item;
      }
    }
    for (const {group,seed,origin} of templates) {
      if(!seed) continue;
      const {suppliers}=result[group];
      for(const {name,list} of seed.rows) {
        const key=M.key(name);
        suppliers.set(key,[...(suppliers.get(key)||[]),...list].slice(-100));
      }
      // Cards already contributed to the original statistics.
      for(const {code,name,value} of seed.cards) card(group,origin,code,name,value);
    }
    for (const {group,name,value,code,origin} of entries) {
      const {suppliers}=result[group];
      const key=M.key(name);
      if (!suppliers.has(key)) suppliers.set(key,[]);
      const list=suppliers.get(key);
      list.push(value);
      if(list.length>100) list.shift();
      if(code) card(group,origin,code,name,value);
    }
    return result;
  }
  function groupOf(data) {
    return data?.team?.group ?? (M.sources(data).length ? 'copy' : 'original');
  }
  function fieldPlan(all,origin) {
    const data=all['site:'+origin],uid=all.account?.uid,group=groupOf(data);
    const connected=!!(uid && data?.config && group && (!data.team || data.team.uid===uid));
    const owner=!!(connected && all.fieldAccess?.uid===uid && all.fieldAccess.owner);
    const template=connected && all.templates?.find(t=>t.origin===origin);
    // Sites configured locally can still receive the additional fields in
    // read-only mode without replacing their base selectors or sources.
    const compatible=template && template.group===group && template.config.path===data.config.path;
    const shared=connected && (data.autoTemplate?data.changeFields:
      data.fieldsPaused?data.changeFields:compatible?template.changeFields:data.changeFields);
    return {owner,create:owner && !template,locked:!!shared && !data.fieldsPaused && !owner,
      mapping:shared||all['changeFields:'+origin]||{}};
  }
  function originals(all,data,team) {
    const selected=M.sources(data);
    const shared=groupOf(data)==='copy' && team;
    const candidates=[];
    for(const origin of selected) {
      const local=all['site:'+origin];
      const remote=shared && team.bySource.get(origin);
      if(remote) candidates.push({origin,shared:true,source:remote});
      if(local?.config) candidates.push({origin,shared:false,source:local});
    }
    if(shared && !selected.length) {
      for(const [origin,source] of team.bySource) candidates.push({origin,source,shared:true});
    }
    return candidates;
  }
  function view(all) {
    const ops=[];
    for (const [k,v] of Object.entries(all)) {
      if(k.startsWith('site:') && v.team?.write) ops.push(...(v.outbox||[]));
    }
    const summary=index(merge(all.sharedEntries||[],ops),all.templates);
    summary.aliases=aliases(all.sharedAliases,ops);
    summary.uid=all.account?.uid;
    return summary;
  }
  function formKey(site) {
    if(!site?.config) return '';
    const {path,supplier,markup,code,save}=site.config;
    return JSON.stringify([site.group??groupOf(site),path,supplier,markup,code,save,M.sources(site)]);
  }
  function applyTemplate(site,t) {
    site.config={...t.config,version:Math.max(Date.now(),(site.config?.version||0)+1)};
    site.team.group=t.group;
    site.sources=M.sources(t);
    site.source=site.sources[0]||'';
    site.autoTemplate=true;
    delete site.fieldsPaused;
    site.templateAt=Date.now();
    if(t.changeFields) site.changeFields=changeMap(t.changeFields);
    else delete site.changeFields;
  }
  function follow(site,previous,next,uid) {
    if(!site?.config || !site.team?.group || site.team.uid!==uid || !next || site.autoTemplate===false) return false;
    // Older versions did not mark imported templates. Only migrate exact matches.
    const key=formKey(site);
    if(!site.autoTemplate && key!==formKey(previous) && key!==formKey(next)) return false;
    if(key===formKey(next)) {
      if(site.autoTemplate && JSON.stringify(site.changeFields)===JSON.stringify(next.changeFields)) return false;
      // Field-only updates must not reset the base form or its pending writes.
      if(next.changeFields) site.changeFields=changeMap(next.changeFields);
      else delete site.changeFields;
      site.templateAt=Date.now();
      site.autoTemplate=true;
      return true;
    }
    if(site.outbox?.length) return false;
    applyTemplate(site,next);
    return true;
  }
  // Use the full remote journal, not the rolling 100-item prediction cache.
  // A deleted save has no entry, so its check never contributes to a report.
  function dashboard(members,owner,entries,reports,since) {
    const users=new Map(),vendors=new Map();
    const counts=()=>({saves:0,checked:0,warnings:0,fixed:0,accepted:0});
    for(const [uid,name] of [...Object.entries(members),[owner,'Владелец']]) {
      const report=reports?.[uid];
      users.set(uid,{...counts(),name,codes:new Set(),at:Number.isSafeInteger(report?.at)?report.at:0,
        version:typeof report?.version==='string'?report.version:''});
    }
    for(const [id,row] of Object.entries(entries||{})) {
      if(!validID(id) || !row || !Number.isSafeInteger(row.at) || row.at<since || !validText(row.name,150)) continue;
      const user=users.get(row.uid);
      if(!user) continue;
      user.saves++;
      if(row.code) user.codes.add(JSON.stringify([row.group,row.origin,row.code]));
      const check=reports?.[row.uid]?.checks?.[id];
      if(!['ok','warn','fixed','accepted'].includes(check)) continue;
      user.checked++;
      if(check==='ok') continue;
      user.warnings++;
      if(check==='fixed') user.fixed++;
      if(check==='accepted') user.accepted++;
      const key=M.key(row.name);
      const vendor=vendors.get(key)||{name:M.supplier(row.name),warnings:0};
      vendor.warnings++;
      vendors.set(key,vendor);
    }
    return {users:[...users.values()].map(({codes,...u})=>({...u,cards:codes.size})).sort((a,b)=>b.saves-a.saves),
      vendors:[...vendors.values()].sort((a,b)=>b.warnings-a.warnings).slice(0,5)};
  }
  globalThis.TeamMemory={validate,entry,alias,aliases,merge,index,groups,groupOf,view,originals,template,snapshot,validOrigin,match,
    formKey,applyTemplate,follow,dashboard,cityMatch,parentSites,siteOrigin,serializeTemplate,changeMap,fieldPlan};
})();
