// Local beta data. Keep it separate from site records, templates and the sync queue.
(() => {
  const labels={title:'Название',description:'Описание',length:'Длина',width:'Ширина',height:'Высота',photos:'Фото'};
  const fields=Object.keys(labels);
  const copy=data=>!!MarkupMemory.sources(data).length || data.team?.group==='copy';
  const accepts=(data,origin)=>copy(data) && (!MarkupMemory.sources(data).length || MarkupMemory.sources(data).includes(origin));
  const matching=(list,data,site,code)=>list.filter(row=>row.code===code && (copy(data)?
    row.origin!==site && accepts(data,row.origin):row.origin===site));
  const done=(item,site)=>item.done.includes(site);
  function merge(list,origin,code,delta) {
    const previous=list.find(row=>row.code===code && row.origin===origin);
    const items={...previous?.items};
    let updated=false;
    for(const key of fields) {
      const change=delta?.[key];
      if(!change || ![change.before,change.after].every(v=>typeof v==='string' && v.length<=32000) ||
        change.before===change.after || items[key]?.after===change.after) continue;
      items[key]={before:change.before,after:change.after,done:[]};
      updated=true;
    }
    if(!updated) return list;
    const next=[{origin,code,items,at:Date.now(),id:crypto.randomUUID()},...list.filter(r=>r!==previous)].slice(0,100);
    // Bound the footprint even on profiles with very long descriptions.
    let left=1500000;
    const encoder=new TextEncoder();
    return next.filter(row=>(left-=encoder.encode(JSON.stringify(row)).length)>=0);
  }
  function mark(list,site,data,code,marks) {
    for(const row of matching(list,data,site,code)) {
      for(const field of fields) {
        const item=row.items[field];
        const action=marks.find(m=>m.id===row.id && m.field===field);
        if(!item || !action || !accepts(data,row.origin)) continue;
        item.done=item.done.filter(s=>s!==site);
        if(action.done===true) item.done.push(site);
      }
    }
  }
  globalThis.CardChanges={fields,labels,copy,matching,done,merge,mark};
})();
