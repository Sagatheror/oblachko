// Runs only inside the extension's isolated world on a configured card form.
(() => {
  const C=CardChanges;
  const aliases={
    description:/^(description|(?:full|product|item)description|descriptionfull|detailtext|text|opisanie|(?:полное|подробное)?описание(?:товара)?)$/i,
    length:/^(length|lenght|dlina|длина)$/i,
    width:/^(width|shirina|ширина)$/i,
    height:/^(height|vysota|visota|высота)$/i
  };
  const textFields=Object.keys(aliases);
  const simple=s=>s.replace(/^f_/i,'').replace(/[\s_-]/g,'').replace(/(?:мм|см|mm|cm)$/i,'');
  // Reading input.labels[0] for every input repeatedly walks the document in
  // Chromium. Index explicit labels once and handle wrapping labels locally.
  const captions=new WeakMap();
  const label=el=>captions.get(el) || el.getAttribute('aria-label') || el.placeholder || '';
  const controlSelector='input,textarea,select,[contenteditable=true]';
  const layoutSelector=controlSelector+',label';
  // Netcat forms may put the caption in a separate table cell or in
  // a label beside the input's wrapper, without a for/id relationship.
  function adjacentCaption(el) {
    let box=el;
    for(let depth=0;depth<3 && box && !box.matches('form');depth++,box=box.parentElement) {
      const prev=box.previousElementSibling;
      if(!prev) continue;
      const caption=prev.matches('label,th,td,.control-label,.col-form-label,.nc-field-caption') ||
        (prev.matches('div,span,b,strong') && prev.childElementCount<=1 &&
          /^(?:название|наименование|серия|модель|описание)(?:\s+товара)?\s*[:* ]*$/i.test(prev.textContent.trim()));
      if(!caption || (prev.htmlFor && prev.htmlFor!==el.id) || prev.querySelector(controlSelector)) return;
      if(box!==el && box.querySelectorAll(controlSelector).length!==1) return;
      return prev;
    }
  }
  function indexLabels(form) {
    const byId=new Map();
    for(const el of form.ownerDocument.querySelectorAll('label[for]')) {
      if(el.htmlFor && !byId.has(el.htmlFor)) byId.set(el.htmlFor,el);
    }
    return el=>{
      const source=byId.get(el.id) || el.closest('label:not([for])') || adjacentCaption(el);
      const caption=source?.innerText?.trim().split('\n')[0].slice(0,55) || '';
      captions.set(el,caption);
    };
  }
  function titleIndex(text) {
    const key=simple(text).replace(/[\[\]:*(),.№]/g,'');
    if(/^(?:(?:item|product)?(?:series|serie|seria|seriya|serija)|серия(?:товара)?)$/i.test(key)) return 'series';
    if(/^(?:(?:item|product)?model(?:name)?|модель(?:товара)?)$/i.test(key)) return 'model';
    return /^(?:name(?:tovara)?|title|itemname|itemtitle|productname|producttitle|(?:nazvanie|naimenovanie)(?:tovara)?|(?:название|наименование)(?:товара)?)(?:part|часть)?([0-3]?)$/i.exec(key)?.[1];
  }
  const metadata=el=>/(?:\bseo\b|\bmeta\b|мета[- ]?(?:тег|описание)|(?:заголовок|название|описание) страницы|для поисковых систем)/i.test(label(el)) ||
    /^(?:seo|meta)(?:title|name|description)$/i.test(simple(el.name||el.id));
  function detectTitle(choices,auto) {
    const groups=new Map(),scores=new Map();
    for(const [key,el] of choices) {
      const caption=titleIndex(label(el));
      const index=titleIndex(el.name||'')??titleIndex(el.id)??caption;
      if(index===undefined || metadata(el)) continue;
      // Netcat can have both f_Name and the browser page's f_Title.
      // A product caption takes priority; leave equally good candidates
      // unresolved. Never use the expected text to pick an input.
      const generic=/^title$/i.test(simple(el.name||el.id));
      const score=(caption===index?2:0)+(generic?0:1);
      const best=scores.get(index)??-1;
      if(score>=best) {
        scores.set(index,score);
        groups.set(index,score===best?null:key);
      }
    }
    // Both Name, Name2, Name3 and Name, Name1, Name2 are common.
    const order=groups.has('0')?['0','1','2']:
      groups.has('')?(groups.has('1') && !groups.has('3')?['','1','2']:['','2','3']):['1','2','3'];
    order.forEach((index,i)=>{
      if(groups.get(index)) auto[C.titleFields[i]]=groups.get(index);
    });
    // Keep numbered inputs authoritative. A standalone model/specification
    // on a single-title form is not sufficient evidence for a composite name.
    if((groups.get('series') || auto.title2) && (groups.get('model') || auto.title3)) {
      if(!groups.has(order[1]) && groups.get('series')) auto.title2=groups.get('series');
      if(!groups.has(order[2]) && groups.get('model')) auto.title3=groups.get('model');
    }
  }
  function controls(form,safe,config) {
    const choices=new Map(), auto={};
    const index=indexLabels(form);
    for(const el of form.querySelectorAll(controlSelector)) {
      if(!safe(el) || el.disabled || [config.code,config.markup,config.supplier].some(s=>el.matches(s))) continue;
      const key=el.name?'name:'+el.name:el.id?'id:'+el.id:'';
      if(!key || key.length>150 || /login|mail|phone|телефон|адрес|address|auth|user|парол/i.test(key)) continue;
      index(el);
      if(el.readOnly && (metadata(el) || (titleIndex(el.name||el.id)??titleIndex(label(el)))===undefined)) continue;
      choices.set(key,choices.has(key)?null:el);
    }
    for(const [key,el] of choices) if(!el) choices.delete(key);
    detectTitle(choices,auto);
    for(const field of textFields) {
      const test=aliases[field];
      const candidates=field==='description'?[...choices].filter(([,el])=>!metadata(el)):[...choices];
      const labelled=([,el])=>test.test(simple(label(el).replace(/[:*(),.]/g,'')));
      let found=candidates.filter(([,el])=>test.test(simple(el.name||el.id)));
      if(field==='description' && found.length>1) {
        const named=candidates.filter(labelled);
        if(named.length===1) found=named;
      }
      if(!found.length) found=candidates.filter(labelled);
      if(found.length===1) auto[field]=found[0][0];
    }
    return {choices,auto};
  }
  function valueOf(el) {
    if(el.matches('select')) return [...el.selectedOptions].filter(o=>o.value && !o.disabled).map(o=>o.label).join(' ');
    if(el.matches('textarea') && (el.id || el.name)) {
      const id=el.id||el.name;
      const editor=document.getElementById(id+'_ifr') || document.getElementById('cke_'+id)?.querySelector('iframe');
      const body=editor?.contentDocument?.body;
      if(body?.isContentEditable) return body.innerHTML.trim();
    }
    return (el.value??el.innerHTML).trim();
  }
  // Parse only in inert template content: no rendering, script execution or
  // resource requests. Keep links, formatting, tables and real line breaks.
  const boundary=/^(?:P|DIV|BR|HR|UL|OL|LI|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|H[1-6]|BLOCKQUOTE|SECTION)$/;
  function descriptionKey(html) {
    const template=document.createElement('template');
    template.innerHTML=html;
    const root=template.content;
    for(const el of root.querySelectorAll('br[data-mce-bogus="1"],br[data-cke-filler="true"]')) el.remove();
    const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    for(let text=walk.nextNode();text;text=walk.nextNode()) {
      if(text.parentElement?.closest('pre,code,script,style,textarea,[style*="white-space" i]')) continue;
      let value=text.data.replace(/[\t\n\r\f \u00a0]+/g,' ');
      const edge=n=>n?boundary.test(n.nodeName):!text.parentElement || boundary.test(text.parentElement.nodeName);
      if(edge(text.previousSibling)) value=value.replace(/^ /,'');
      if(edge(text.nextSibling)) value=value.replace(/ $/,'');
      text.data=value;
    }
    return template.innerHTML || html;
  }
  function descriptionMatcher() {
    const cache=new Map();
    function key(html) {
      if(cache.has(html)) return cache.get(html);
      if(cache.size>=8) cache.delete(cache.keys().next().value);
      const value=descriptionKey(html);
      cache.set(html,value);
      return value;
    }
    return (a,b)=>{
      if(a===b) return true;
      if(typeof a!=='string' || typeof b!=='string' || !a || !b) return false;
      try {return key(a)===key(b);} catch {return false;}
    };
  }
  function titleOf({choices,auto},mapping) {
    const selected=new Set();
    const explicit=new Set(C.titleFields.map(field=>mapping[field]).filter(Boolean));
    const parts=[];
    for(const field of C.titleFields) {
      const key=mapping[field]??auto[field];
      if(!key || key==='-' || (!mapping[field] && explicit.has(key))) {parts.push(null);continue;}
      const el=choices.get(key);
      if(!el) return {warning:'Поле названия не найдено. Проверь настройку.'};
      if(selected.has(key)) return {warning:'Одно поле выбрано дважды. Выбери разные части названия.'};
      selected.add(key);
      parts.push(MarkupMemory.clean(valueOf(el)));
    }
    return {parts,text:selected.size?C.titleText(parts):undefined};
  }
  globalThis.createTransfer=({node,button,safe,refresh,focusControl})=>{
    let initial,settings=false,notice='',cache,revision=0,bindings;
    const sameDescription=descriptionMatcher();
    const expanded=new Set();
    function invalidate(records) {
      if(!bindings) return;
      for(const r of records) {
        const target=r.target.nodeType===1?r.target:r.target.parentElement;
        if(target?.closest('label') ||
          (r.type==='attributes' && (r.attributeName==='contenteditable' || target?.matches(controlSelector))) ||
          (r.type==='childList' && [...r.addedNodes,...r.removedNodes].some(n=>
            n.nodeType===1 && (n.matches(layoutSelector) || n.querySelector(layoutSelector))))) {
          bindings=null;
          break;
        }
      }
    }
    const observer=new MutationObserver(invalidate);
    function reset() {
      observer.disconnect();
      initial=bindings=null;
      expanded.clear();
    }
    function resolve(form,config) {
      // Include synchronous form replacements made immediately before submit.
      invalidate(observer.takeRecords());
      if(!bindings) {
        bindings=controls(form,safe,config);
        revision++;
      }
      return bindings;
    }
    function load(all,site) {
      const data=all['site:'+site],list=C.history(all.cardChanges);
      const {owner,locked,create,mapping}=TeamMemory.fieldPlan(all,site);
      const published=owner && !!all.templates?.find(t=>t.origin===site)?.changeFields;
      const signature=JSON.stringify([site,mapping,owner,locked,create,published,list.map(row=>[row.id,Object.values(row.items).map(item=>item.done)])]);
      if(cache?.signature!==signature) revision++;
      cache={list,mapping,site,signature,owner,locked,create,published};
    }
    function inspect(state,data) {
      if(!cache || !state.form || document.readyState==='loading') return;
      const {form,code}=state,{site,mapping,list,owner,locked,create,published}=cache;
      const copy=C.copy(data);
      const context=JSON.stringify([site,location.pathname,location.search,copy,data.config.version,mapping]);
      if(initial?.form!==form || initial.context!==context) {
        reset();
        observer.observe(form,{childList:true,subtree:true,characterData:true,attributes:true,
          attributeFilter:['id','name','type','disabled','readonly','autocomplete','aria-label','placeholder','contenteditable','for','data-testid','title','class']});
        initial={form,context,values:{},code};
        settings=false;
        notice='';
      }
      const {choices,auto}=resolve(form,data.config);
      const title=titleOf({choices,auto},mapping);
      const values={},tooLong=[];
      for(const field of C.fields) {
        const key=mapping[field]??auto[field];
        if(field!=='title' && key==='-') continue;
        const el=choices.get(key);
        const value=field==='title'?title.text:el?valueOf(el):undefined;
        if(value===undefined) continue;
        if(value?.length>32000 || /data:image\/[^;]+;base64,/i.test(value)) {tooLong.push(field);continue;}
        values[field]=value??'';
        if(!(field in initial.values)) {
          initial.values[field]=state.creating?'':values[field];
          if(field==='title') initial.parts=state.creating?title.parts.map(p=>p===null?null:''):title.parts;
        }
      }
      const rows=C.matching(list,data,site,code);
      const matches=(field,item)=>field==='description'?sameDescription(values.description,item.after):
        values[field]===(field==='title'?MarkupMemory.clean(item.after):item.after);
      const entries=rows.flatMap(row=>Object.entries(row.items).map(([field,item])=>({
        field,id:row.id,item,match:matches(field,item),done:C.done(item,site)
      })));
      const active=copy?entries.filter(e=>!e.done):[];
      const pending=active.filter(e=>!e.match);
      const titles=pending.filter(e=>e.field==='title');
      const compact=copy && entries.length>0 && !pending.length && !notice && !title.warning && !tooLong.length;
      // Refresh an expanded comparison even when an edit still doesn't match.
      if(copy && rows.length && textFields.some(k=>initial.live?.[k]!==values[k])) {
        initial.live=values;
        revision++;
      }
      const key=JSON.stringify([revision,settings,notice,title.warning,title.parts,Object.keys(values),tooLong,entries.map(e=>e.match)]);
      return {site,copy,choices,auto,owner,locked,create,published,title,values,tooLong,entries,rows,pending,active,titles,key,compact,settings,
        mapping,version:data.config.version,code,creating:state.creating};
    }
    function save(info) {
      if(!info || !MarkupMemory.codeId(info.code)) return;
      if(info.copy) {
        const marks=info.active.filter(e=>e.match).map(({id,field})=>({id,field,done:true}));
        return marks.length?{marks}:undefined;
      }
      if(!info.creating && initial.code && initial.code!==info.code) {
        notice='Код 1С изменён. Открой карточку заново для сверки полей.';
        return;
      }
      const delta={};
      for(const [field,after] of Object.entries(info.values)) {
        const before=initial.values[field];
        const same=field==='description'?sameDescription(before,after):before===after;
        if(!same) delta[field]={before,after};
      }
      if(delta.title) Object.assign(delta.title,{parts:info.title.parts,beforeParts:initial.parts});
      initial.parts=info.title.parts;
      initial.values=info.creating?{}:{...info.values};
      initial.code=info.code;
      return Object.keys(delta).length?{delta}:undefined;
    }
    async function send(message) {
      try {
        const response=await chrome.runtime.sendMessage(message);
        if(!response?.ok) throw Error(response?.error||'Обнови вкладку.');
        notice='';
        settings=false;
      } catch(e) {notice=e.message;}
      refresh();
    }
    function configure(parent,info) {
      node('div',parent,'Настрой до редактирования. После применения текущие значения станут исходными.','note');
      if(info.owner) node('div',parent,info.create?
        'Будет создан шаблон команды: сайт, путь формы, поля, кнопка сохранения и источники.':
        'Выбор полей обновится у команды при синхронизации. Значения из карточки останутся в этом профиле.','note');
      const selects={};
      node('div',parent,'Название собирается по порядку. Пустые части пропускаются.','note');
      const mapping=()=>Object.fromEntries(Object.entries(selects).filter(([,el])=>el.value).map(([field,el])=>[field,el.value]));
      let preview;
      function showTitle() {
        const title=titleOf(info,mapping());
        preview.textContent=title.warning || 'Итог: '+(title.text===undefined?'поля не выбраны':title.text||'пусто');
        return !title.warning;
      }
      for(const field of C.mappingFields) {
        const index=C.titleFields.indexOf(field);
        const labelEl=node('label',parent,index<0?C.labels[field]:`Название ${index+1}`,'mapping');
        const select=selects[field]=node('select',labelEl);
        const add=(key,text)=>{node('option',select,text).value=key;};
        add('','Авто · '+(info.auto[field]?.split(':').slice(1).join(':')||'нет'));
        add('-','Пропустить');
        for(const [key,el] of info.choices) add(key,[label(el),key.slice(key.indexOf(':')+1)].filter(Boolean).join(' · '));
        const saved=info.mapping[field]||'';
        if(saved && ![...select.options].some(o=>o.value===saved)) add(saved,'Нет на форме · '+saved);
        select.value=saved;
        if(index>=0) select.onchange=showTitle;
        if(index===2) {
          preview=node('div',parent,null,'note');
          showTitle();
        }
      }
      button(parent,info.owner?'Применить для команды':'Применить поля',async e=>{
        if(!e.isTrusted || !showTitle()) return;
        const btn=e.currentTarget;
        btn.disabled=true;
        await send({op:'mapChanges',version:info.version,mapping:mapping(),share:!!info.owner,create:!!info.create});
        btn.disabled=false;
      },'primary');
    }
    function copyButton(parent,label,text) {
      button(parent,label,async e=>{
        if(!e.isTrusted) return;
        const btn=e.currentTarget;
        try {await navigator.clipboard.writeText(text);btn.textContent='Скопировано';}
        catch {btn.textContent='Выдели текст выше';}
      });
    }
    function comparison(parent,runs,live) {
      const edits=runs.filter(r=>r.changed);
      if(edits.length===1) {
        const {old,next}=edits[0];
        const where=edits[0]===runs.at(-1)?' в конце':edits[0]===runs[0]?' в начале':'';
        if(old.length+next.length<=32) {
          const hint=!old?`Добавлено${where}: «${next}»`:!next?`Удалено${where}: «${old}»`:`Замена: «${old}» → «${next}»`;
          node('div',parent,hint,'editHint');
        }
      }
      for(const [side,label,tag] of [['old',live?'В копии':'Было','del'],['next',live?'Оригинал':'Стало','ins']]) {
        const line=node('div',parent,null,'editLine');
        node('span',line,label);
        const content=node('div',line);
        for(const run of runs) {
          if(!run[side]) continue;
          if(run.changed) node(tag,content,run[side]);
          else content.append(run[side]);
        }
        if(!content.textContent) node('i',content,'пусто');
      }
    }
    function jump(parent,info,i) {
      const field=C.titleFields[i];
      const el=info.choices.get(info.mapping[field]??info.auto[field]);
      if(el) button(parent,'К полю '+(i+1),e=>{
        if(e.isTrusted && el.isConnected && safe(el)) focusControl(el);
      });
    }
    function fieldSource(info,field) {
      const key=info.mapping[field]??info.auto[field];
      if(key==='-') return 'пропущено в настройках';
      if(!key) return 'не распознано';
      return (info.mapping[field]?'':'авто · ')+key.slice(key.indexOf(':')+1);
    }
    function renderTitles(parent,info) {
      for(const {item,id} of info.titles) {
        const row=info.rows.find(r=>r.id===id);
        const live=info.values.title!==undefined?info.title:null;
        const {changed,runs,sameLayout}=C.titlePlan(item,live);
        const box=node('div',parent,null,'titleAlert');
        const multi=item.parts?.filter(p=>p!==null).length>1;
        const indices=changed.map(p=>p.i+1).join(', ');
        const location=multi && indices?(changed.length===1?' · часть ':' · части ')+indices:'';
        node('b',box,'Название'+location);
        node('div',box,`1С ${info.code} · ${new URL(row.origin).host}`,'sourceLine');
        if(!live) node('div',box,'Поле в копии не найдено. Проверь настройку.','note');
        const showParts=multi && changed.length && changed.every(part=>part.runs);
        if(showParts) {
          for(const part of changed) {
            if(changed.length>1) node('b',box,'Часть '+(part.i+1),'partNumber');
            comparison(box,part.runs,live && sameLayout);
            if(sameLayout) {
              const actions=node('div',box,null,'actions');
              if(part.text) copyButton(actions,'Копировать часть '+(part.i+1),part.text);
              else node('b',actions,'Очисти поле '+(part.i+1));
              jump(actions,info,part.i);
            }
          }
        } else comparison(box,runs,live);
        const single=live?.parts.filter(p=>p!==null).length===1;
        if(single) {
          const actions=node('div',box,null,'actions');
          if(item.after) copyButton(actions,'Копировать название',item.after);
          else node('b',actions,'Очисти название');
          jump(actions,info,live.parts.findIndex(p=>p!==null));
        }
        const history=live && live.text!==item.before;
        if(multi || !single || history) {
          const more=node('details',box,null,'titleMore');
          node('summary',more,multi?'Полное название и части':'Изменение оригинала');
          node('b',more,'Поля в копии','partNumber');
          const used=new Set(C.titleFields.map(field=>info.mapping[field]).filter(Boolean));
          C.titleFields.forEach((field,i)=>{
            const value=live?.parts[i];
            const source=!info.mapping[field] && used.has(info.auto[field])?'выбрано в другой части':fieldSource(info,field);
            node('div',more,`${i+1}. ${source}`+(value==null?'':`: ${value||'пусто'}`),'note');
          });
          node('b',more,'Оригинал','partNumber');
          if(history) comparison(more,C.titleDiff(item.before,item.after),false);
          else if(showParts) comparison(more,runs,live);
          if(!single && item.after) copyButton(node('div',more,null,'actions'),'Копировать название',item.after);
          item.parts?.forEach((text,i)=>{
            if(!text) return;
            const line=node('div',more,null,'actions');
            node('span',line,`${i+1}. ${text}`);
            copyButton(line,`Копировать часть ${i+1}`,text);
          });
        }
        button(box,'Готово вручную',e=>{
          if(e.isTrusted) send({op:'markChange',code:info.code,id,field:'title',done:true});
        },'manual');
      }
    }
    function render(parent,info) {
      if(!info) return;
      const box=node('div',parent,null,'transfer');
      node('b',box,'Память изменений');
      node('div',box,info.copy?`К переносу: ${info.pending.length} · 1С ${info.code||'—'}`:
        'При сохранении сравню: '+(Object.keys(info.values).map(k=>C.labels[k]).join(', ')||'поля не найдены'),'note');
      if(notice) node('div',box,notice,'note');
      if(info.title.warning) node('div',box,info.title.warning,'note');
      else if(!settings && !info.pending.length && 'title' in info.values) node('div',box,'Название: '+(info.values.title||'пусто'),'note');
      if(info.tooLong.length) node('div',box,'Пропущено: большой текст или встроенные данные · '+info.tooLong.map(k=>C.labels[k]).join(', '),'note');
      const checked=info.pending.length?info.entries.filter(e=>e.done || e.match):[];
      const visible=info.entries.filter(e=>!info.titles.includes(e) && !checked.includes(e));
      renderRows(box,info,visible);
      if(checked.length) {
        const more=node('details',box,null,'moreChecks');
        node('summary',more,'Совпадают или отмечены · '+checked.length);
        more.ontoggle=()=>{
          if(more.open && more.isConnected && more.childElementCount===1) renderRows(more,info,checked);
        };
      }
      if(info.copy && info.active.length) node('div',box,'Совпадения отмечу при сохранении. «Готово вручную» оставит свой вариант.','note');
      if(info.locked) node('div',box,'Поля настроены владельцем','note');
      else {
        if(info.published && !settings) node('div',box,'✓ Поля сохранены для команды','note');
        button(box,settings?'Закрыть настройку':'Настроить поля',()=>{settings=!settings;refresh();});
        if(settings) configure(box,info);
      }
      node('div',box,'История изменений только в этом профиле','note');
    }
    function renderRows(box,info,list) {
      for(const row of info.rows) {
        const entries=list.filter(e=>e.id===row.id);
        if(!entries.length) continue;
        node('div',box,new URL(row.origin).host+' · '+new Date(row.at).toLocaleString('ru'),'note');
        for(const {field,item,done,match,id} of entries) {
          const part=node('details',box,null,'change');
          if(info.copy && !done && !match) part.classList.add('pending');
          const status=!info.copy?'изменено':done?'✓ готово':match?'✓ совпадает':
            field in info.values?'перенести':'поле не найдено';
          node('summary',part,C.labels[field]+' · '+status);
          const key=id+field;
          part.open=expanded.has(key);
          part.ontoggle=()=>{if(part.isConnected) part.open?expanded.add(key):expanded.delete(key);};
          if(field==='title') comparison(part,C.titleDiff(item.before,item.after),false);
          else if(info.copy) {
            const current=info.values[field];
            node('div',part,'В копии: '+(current===undefined?'не удалось прочитать':current||'пусто'),'old');
            node('div',part,'Оригинал: '+(item.after||'пусто'),'new');
            node('div',part,'Поле копии: '+fieldSource(info,field),'note');
            if(field==='description' && match && current!==item.after) {
              node('div',part,'Отличаются только пробелы или запись HTML.','note');
            }
            const history=node('details',part,null,'titleMore');
            node('summary',history,'История оригинала');
            node('div',history,'Было: '+(item.before||'пусто'),'old');
            node('div',history,'Стало: '+(item.after||'пусто'),'new');
          } else {
            node('div',part,'Было: '+(item.before||'пусто'),'old');
            node('div',part,'Стало: '+(item.after||'пусто'),'new');
          }
          if(!info.copy) continue;
          const rowButtons=node('div',part,null,'actions');
          if(item.after) copyButton(rowButtons,'Копировать',item.after);
          if(field==='title' && item.parts?.filter(p=>p!==null).length>1) {
            item.parts.forEach((text,i)=>{
              if(text===null) return;
              const row=node('div',part,null,'actions');
              node('span',row,`${i+1}. ${text||'пусто'}`);
              if(text) copyButton(row,`Копировать часть ${i+1}`,text);
            });
          }
          button(rowButtons,done?'Вернуть в список':'Готово вручную',e=>{
            if(e.isTrusted) send({op:'markChange',code:info.code,id,field,done:!done});
          });
        }
      }
    }
    return {load,inspect,save,render,renderTitles,reset};
  };
})();
