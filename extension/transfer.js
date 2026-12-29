// Runs only inside the extension's isolated world on a configured card form.
(() => {
  const C=CardChanges;
  const aliases={
    description:/^(description|fulldescription|descriptionfull|detailtext|text|opisanie|описание)$/i,
    length:/^(length|lenght|dlina|длина)$/i,
    width:/^(width|shirina|ширина)$/i,
    height:/^(height|vysota|visota|высота)$/i
  };
  const textFields=Object.keys(aliases);
  const images=/photo|foto|image|picture|gallery|kartink|фото|изображ|галере/i;
  const simple=s=>s.replace(/^f_/i,'').replace(/[\s_-]/g,'').replace(/(?:мм|см|mm|cm)$/i,'');
  const label=el=>el.labels?.[0]?.innerText?.trim().split('\n')[0].slice(0,55) || el.getAttribute('aria-label') || el.placeholder || '';
  function titleIndex(text) {
    return /^(?:name|title|itemname|itemtitle|productname|producttitle|(?:nazvanie|naimenovanie)(?:tovara)?|(?:название|наименование)(?:товара)?)(?:part|часть)?([0-3]?)$/i
      .exec(simple(text).replace(/[\[\]:*(),.№]/g,''))?.[1];
  }
  function detectTitle(choices,auto) {
    const groups=new Map();
    for(const [key,el] of choices) {
      const index=titleIndex(el.name||el.id)??titleIndex(label(el));
      if(index===undefined) continue;
      groups.set(index,groups.has(index)?null:key);
    }
    // Both Name, Name2, Name3 and Name, Name1, Name2 are common.
    const order=groups.has('0')?['0','1','2']:
      groups.has('')?(groups.has('1') && !groups.has('3')?['','1','2']:['','2','3']):['1','2','3'];
    order.forEach((index,i)=>{
      if(groups.get(index)) auto[C.titleFields[i]]=groups.get(index);
    });
  }
  function controls(form,safe,config) {
    const choices=new Map(), auto={};
    for(const el of form.querySelectorAll('input,textarea,select,[contenteditable=true]')) {
      if(!safe(el) || el.disabled || el.readOnly || [config.code,config.markup,config.supplier].some(s=>el.matches(s))) continue;
      const key=el.name?'name:'+el.name:el.id?'id:'+el.id:'';
      if(!key || key.length>150 || /login|mail|phone|телефон|адрес|address|auth|user|парол/i.test(key)) continue;
      choices.set(key,choices.has(key)?null:el);
    }
    for(const [key,el] of choices) if(!el) choices.delete(key);
    detectTitle(choices,auto);
    for(const field of textFields) {
      const test=aliases[field];
      let found=[...choices].filter(([,el])=>test.test(simple(el.name||el.id)));
      if(!found.length) found=[...choices].filter(([,el])=>test.test(simple(label(el).replace(/[:*(),.]/g,''))));
      if(found.length===1) auto[field]=found[0][0];
    }
    return {choices,auto};
  }
  function valueOf(el) {
    if(el.matches('select')) return [...el.selectedOptions].filter(o=>o.value && !o.disabled).map(o=>o.label).join(' ');
    if(el.matches('textarea') && el.id) {
      const editor=document.getElementById(el.id+'_ifr') || document.getElementById('cke_'+el.id)?.querySelector('iframe');
      const body=editor?.contentDocument?.body;
      if(body?.isContentEditable) return body.innerHTML.trim();
    }
    return (el.value??el.innerHTML).trim();
  }
  function titleOf({choices,auto},mapping) {
    const selected=new Set();
    const parts=[];
    for(const field of C.titleFields) {
      const key=mapping[field]??auto[field];
      if(!key || key==='-') {parts.push(null);continue;}
      const el=choices.get(key);
      if(!el) return {warning:'Поле названия не найдено. Проверь настройку.'};
      if(selected.has(key)) return {warning:'Одно поле выбрано дважды. Выбери разные части названия.'};
      selected.add(key);
      parts.push(MarkupMemory.clean(valueOf(el)));
    }
    return {parts,text:selected.size?C.titleText(parts):undefined};
  }
  function photos(form,selected) {
    const uploads=[...form.querySelectorAll('input[type=file]')];
    const available=uploads.map(el=>el.name||el.id).filter(Boolean);
    const parts=[];
    let active=false;
    for(const el of uploads) {
      const key=el.name||el.id;
      if(selected?selected!==key:!images.test(key+' '+label(el)) && !el.accept.includes('image/')) continue;
      active=true;
      for(const file of el.files) parts.push(`Выбран: ${file.name} (${file.size} Б)`);
    }
    for(const el of form.querySelectorAll('img[src],input[type=checkbox]')) {
      const box=el.closest('[data-gallery],.gallery,.photos,.nc-field,.form-group,fieldset,tr');
      const hint=[el.id,el.name,el.className,box?.id,box?.className,box?.getAttribute('data-gallery'),
        box?.querySelector('input[type=file]')?.name].join(' ');
      if(!images.test(hint) && !box?.hasAttribute('data-gallery') && !(selected && hint.includes(selected))) continue;
      active=true;
      if(el.matches('input')) {
        if(el.checked && /del|remove|удал/i.test(hint+' '+label(el))) parts.push('Удаление: '+(el.name||label(el)));
      } else if(/^https?:/.test(el.src)) {
        const name=new URL(el.src).pathname.split('/').pop();
        if(name) parts.push(name.slice(-180));
      }
    }
    return {available,value:active?parts.join('\n'):undefined};
  }
  globalThis.createTransfer=({node,button,safe,refresh})=>{
    let initial,settings=false,notice='',cache,revision=0;
    const expanded=new Set();
    function load(all,site) {
      const list=all.cardChanges||[],mapping=all['changeFields:'+site]||{};
      const signature=JSON.stringify([site,mapping,list.map(row=>[row.id,Object.values(row.items).map(item=>item.done)])]);
      if(cache?.signature!==signature) revision++;
      cache={list,mapping,site,signature};
    }
    function inspect(state,data) {
      if(!cache || !state.form || document.readyState==='loading') return;
      const {form,code}=state,{site,mapping,list}=cache;
      const copy=C.copy(data);
      const context=JSON.stringify([site,location.pathname,location.search,copy,data.config.version,mapping]);
      if(initial?.form!==form || initial.context!==context) {
        initial={form,context,values:{},code};
        settings=false;
        notice='';
        expanded.clear();
      }
      const {choices,auto}=controls(form,safe,data.config);
      const title=titleOf({choices,auto},mapping);
      const photo=photos(form,mapping.photos);
      const values={},tooLong=[];
      for(const field of C.fields) {
        const key=mapping[field]??auto[field];
        if(field!=='title' && key==='-') continue;
        const el=choices.get(key);
        const value=field==='title'?title.text:field==='photos'?photo.value:el?valueOf(el):undefined;
        if(value===undefined && !(field==='photos' && field in initial.values)) continue;
        if(value?.length>32000 || /data:image\/[^;]+;base64,/i.test(value)) {tooLong.push(field);continue;}
        values[field]=value??'';
        if(!(field in initial.values)) initial.values[field]=state.creating?'':values[field];
      }
      const rows=C.matching(list,data,site,code);
      const matches=(field,item)=>field!=='photos' && values[field]===(field==='title'?MarkupMemory.clean(item.after):item.after);
      const entries=rows.flatMap(row=>Object.entries(row.items).map(([field,item])=>({
        field,id:row.id,item,match:matches(field,item),done:C.done(item,site)
      })));
      const active=copy?entries.filter(e=>!e.done):[];
      const pending=active.filter(e=>!e.match);
      const key=JSON.stringify([revision,settings,notice,title.warning,values.title,Object.keys(values),tooLong,entries.map(e=>e.match)]);
      return {site,copy,choices,auto,photo,title,values,tooLong,entries,rows,pending,active,key,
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
        if(before!==after) delta[field]={before,after};
      }
      if(delta.title) delta.title.parts=info.title.parts;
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
      node('div',parent,'Настрой до редактирования. После применения текущие значения станут исходными. Настройки действуют на этом сайте.','note');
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
        add('','Авто · '+(field==='photos'?(field in info.values?'найдено':'нет'):info.auto[field]?.split(':').slice(1).join(':')||'нет'));
        add('-','Пропустить');
        if(field==='photos') for(const name of new Set(info.photo.available)) add(name,name);
        else for(const [key,el] of info.choices) add(key,[label(el),key.slice(key.indexOf(':')+1)].filter(Boolean).join(' · '));
        const saved=info.mapping[field]||'';
        if(saved && ![...select.options].some(o=>o.value===saved)) add(saved,'Нет на форме · '+saved);
        select.value=saved;
        if(index>=0) select.onchange=showTitle;
        if(index===2) {
          preview=node('div',parent,null,'note');
          showTitle();
        }
      }
      button(parent,'Применить поля',e=>{
        if(!e.isTrusted) return;
        if(showTitle()) send({op:'mapChanges',version:info.version,mapping:mapping()});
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
    function render(parent,info) {
      if(!info) return;
      const box=node('div',parent,null,'transfer');
      node('b',box,'Память изменений · Бета');
      node('div',box,info.copy?`К переносу: ${info.pending.length} · 1С ${info.code||'—'}`:
        'При сохранении сравню: '+(Object.keys(info.values).map(k=>C.labels[k]).join(', ')||'поля не найдены'),'note');
      if(notice) node('div',box,notice,'note');
      if(info.title.warning) node('div',box,info.title.warning,'note');
      else if(!settings && 'title' in info.values) node('div',box,'Название: '+(info.values.title||'пусто'),'note');
      if(info.tooLong.length) node('div',box,'Пропущено: большой текст или встроенное фото · '+info.tooLong.map(k=>C.labels[k]).join(', '),'note');
      for(const row of info.rows) {
        node('div',box,new URL(row.origin).host+' · '+new Date(row.at).toLocaleString('ru'),'note');
        for(const {field,item,done,match,id} of info.entries.filter(e=>e.id===row.id)) {
          const part=node('details',box,null,'change');
          const status=!info.copy?'изменено':done?'✓ готово':match?'✓ совпадает':field==='photos'?'сверь вручную':
            field in info.values?'перенести':'поле не найдено';
          node('summary',part,C.labels[field]+' · '+status);
          const key=id+field;
          part.open=expanded.has(key);
          part.ontoggle=()=>{if(part.isConnected) part.open?expanded.add(key):expanded.delete(key);};
          node('div',part,'Было: '+(item.before||'пусто'),'old');
          node('div',part,'Стало: '+(item.after||'пусто'),'new');
          if(!info.copy) continue;
          const rowButtons=node('div',part,null,'actions');
          if(field!=='photos' && item.after) copyButton(rowButtons,'Копировать',item.after);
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
      if(info.copy && info.active.length) node('div',box,'Совпадения отмечу при сохранении. Если текст должен отличаться или фото проверены, нажми «Готово вручную».','note');
      button(box,settings?'Закрыть настройку':'Настроить поля',()=>{settings=!settings;refresh();});
      if(settings) configure(box,info);
      node('div',box,'Только в этом профиле · без отправки в Firebase','note');
    }
    return {load,inspect,save,render};
  };
})();
