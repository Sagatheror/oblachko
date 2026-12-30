// Card values stay separate from site records, templates and the sync queue.
(() => {
  const labels={title:'Название',description:'Описание',length:'Длина',width:'Ширина',height:'Высота'};
  const fields=Object.keys(labels);
  // Keep the Beta 1 setting and history key for the first input and the complete title.
  const titleFields=['title','title2','title3'];
  const mappingFields=[...titleFields,...fields.slice(1)];
  // Ignore retired beta fields even if an older browser profile wrote them.
  const history=(list=[])=>list.flatMap(row=>{
    const items=Object.fromEntries(Object.entries(row.items).filter(([k])=>fields.includes(k)));
    return Object.keys(items).length?[{...row,items}]:[];
  });
  const titleText=parts=>MarkupMemory.clean(parts.filter(Boolean).join(' '));
  const validParts=(parts,text)=>Array.isArray(parts) && parts.length===3 &&
    parts.every(p=>p===null || (typeof p==='string' && p.length<=32000 && MarkupMemory.clean(p)===p)) &&
    titleText(parts)===text;

  // Keep the surrounding text intact, including repeated digits. Bound the
  // comparison matrix for unusually long names; those get one changed span.
  function titleDiff(before,after) {
    const a=Array.from(before),b=Array.from(after);
    let start=0,endA=a.length,endB=b.length;
    while(start<endA && start<endB && a[start]===b[start]) start++;
    while(endA>start && endB>start && a[endA-1]===b[endB-1]) {endA--;endB--;}
    const runs=[];
    function add(old,next) {
      if(!old && !next) return;
      const last=runs.at(-1),changed=old!==next;
      if(last && last.changed===changed) {last.old+=old;last.next+=next;}
      else runs.push({old,next,changed});
    }
    const prefix=a.slice(0,start).join(''),suffix=a.slice(endA).join('');
    add(prefix,prefix);
    const n=endA-start,m=endB-start;
    if(!n || !m || (n+1)*(m+1)>65536) {
      add(a.slice(start,endA).join(''),b.slice(start,endB).join(''));
    } else {
      const stride=m+1,table=new Uint16Array((n+1)*stride);
      for(let i=n-1;i>=0;i--) for(let j=m-1;j>=0;j--) {
        const k=i*stride+j;
        table[k]=a[start+i]===b[start+j]?1+table[k+stride+1]:Math.max(table[k+1],table[k+stride]);
      }
      let i=0,j=0;
      while(i<n || j<m) {
        const k=i*stride+j;
        if(i<n && j<m && a[start+i]===b[start+j]) add(a[start+i++],b[start+j++]);
        else if(i<n && (j===m || table[k+stride]>=table[k+1])) add(a[start+i++],'');
        else add('',b[start+j++]);
      }
    }
    add(suffix,suffix);
    return runs;
  }
  function titlePlan(item,live) {
    const before=live?.text??item.before,after=item.after;
    const runs=titleDiff(before,after);
    const parts=item.parts;
    const aligned=values=>!!parts && !!values && parts.every((p,i)=>(p===null)===(values[i]===null));
    const sameLayout=aligned(live?.parts);
    const old=sameLayout?live.parts:before===item.before && aligned(item.beforeParts)?item.beforeParts:null;
    const changed=[];
    if(old) {
      parts.forEach((text,i)=>{
        if(text!==old[i]) changed.push({i,text,runs:titleDiff(old[i],text)});
      });
    } else if(parts) {
      // Beta 2 only stored the new parts. Locate inserted/replaced text
      // in that title without guessing which input supplied a deleted word.
      let offset=0;
      const ranges=[];
      for(const run of runs) {
        if(run.changed) ranges.push([offset,offset+run.next.length]);
        offset+=run.next.length;
      }
      offset=0;
      parts.forEach((text,i)=>{
        if(!text) return;
        const end=offset+text.length;
        if(ranges.some(([a,b])=>a<end && b>offset)) changed.push({i,text});
        offset=end+1;
      });
    }
    return {runs,changed,sameLayout};
  }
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
      if(key==='title' && validParts(change.parts,change.after)) {
        items.title.parts=change.parts;
        if(validParts(change.beforeParts,change.before)) items.title.beforeParts=change.beforeParts;
      }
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
  globalThis.CardChanges={fields,labels,titleFields,mappingFields,history,titleText,titleDiff,titlePlan,copy,matching,done,merge,mark};
})();
