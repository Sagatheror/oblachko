// An extension-origin IndexedDB is separate from the page and from the
// chrome.storage.local data accessible to the injected card script.
(() => {
  function credential(value) {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('oblachko-connection',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('settings');
      req.onerror=()=>reject(Error('Не открылись настройки подключения.'));
      req.onsuccess=()=>{
        const db=req.result;
        const tx=db.transaction('settings',value===undefined?'readonly':'readwrite');
        const store=tx.objectStore('settings');
        const operation=value===undefined ? store.get('access') :
          value ? store.put(value,'access') : store.delete('access');
        tx.oncomplete=()=>{db.close();resolve(operation.result);};
        tx.onabort=()=>{db.close();reject(Error('Ошибка настроек подключения.'));};
      };
    });
  }
  // Public Firebase web configuration. Access is enforced by Realtime Database rules.
  const key='AIzaSyD4tIQX1uyx5VpaS3S77hlkcwTyMV-l76Q';
  const base='https://oblachko-team-default-rtdb.europe-west1.firebasedatabase.app';
  const options={cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'};
  async function auth(url,body) {
    const form=body instanceof URLSearchParams;
    const response=await fetch(`${url}?key=${key}`,{
      ...options,method:'POST',signal:AbortSignal.timeout(15000),
      headers:form ? {} : {'Content-Type':'application/json'},body:form?body:JSON.stringify(body)
    });
    const data=await response.json();
    if(!response.ok) {
      const code=data.error?.message?.split(' ')[0];
      const message=({
        EMAIL_EXISTS:'Эта почта уже зарегистрирована. Нажми «Войти».',
        INVALID_EMAIL:'Проверь почту.', WEAK_PASSWORD:'Нужен пароль от 6 символов.',
        INVALID_LOGIN_CREDENTIALS:'Проверь почту и пароль.',
        INVALID_PASSWORD:'Проверь почту и пароль.',EMAIL_NOT_FOUND:'Проверь почту и пароль.',
        TOO_MANY_ATTEMPTS_TRY_LATER:'Слишком много попыток. Попробуй позже.'
      })[code];
      throw Object.assign(Error(message || (form?'Нужно войти заново.':'Ошибка входа в Firebase.')),{
        denied:form && response.status===400 && code!=='TOO_MANY_ATTEMPTS_TRY_LATER'
      });
    }
    return data;
  }
  async function login(email,password,register) {
    const endpoint=register?'signUp':'signInWithPassword';
    const r=await auth('https://identitytoolkit.googleapis.com/v1/accounts:'+endpoint,
      {email,password,returnSecureToken:true});
    return {uid:r.localId,email:r.email,token:r.idToken,refresh:r.refreshToken,expires:Date.now()+r.expiresIn*1000};
  }
  async function session() {
    const s=await credential();
    if(!s?.uid) return null;
    if(s.expires>Date.now()+60000) return s;
    const r=await auth('https://securetoken.googleapis.com/v1/token',
      new URLSearchParams({grant_type:'refresh_token',refresh_token:s.refresh}));
    if(s.uid!==r.user_id) throw Error('Войди заново.');
    Object.assign(s,{token:r.id_token,refresh:r.refresh_token,expires:Date.now()+r.expires_in*1000});
    await credential(s);
    return s;
  }
  async function request(s,path,body,query='') {
    const write=body!==undefined;
    const url=`${base}/${path}.json?auth=${encodeURIComponent(s.token)}${write?'&print=silent':''}${query}`;
    const r=await fetch(url,{...options,signal:AbortSignal.timeout(15000),
      method:write?'PATCH':'GET',body:write?JSON.stringify(body):undefined});
    if(!r.ok) {
      const denied=r.status===401 || r.status===403;
      throw Object.assign(Error(denied?(write?'Firebase отклонила запись. Проверь права и повтори обмен.':'Нет доступа. Передай свой код владельцу или войди заново.'):
        `Firebase: ошибка ${r.status}.`),{denied,write});
    }
    if(!write) return r.json();
  }
  function describeCard(row) {
    return [row.code?'1С: '+row.code:'Без кода 1С',row.name,MarkupMemory.percent(row.value),
      row.group && (row.group==='copy'?'Копия':'Оригинал'),row.origin,
      ({warn:'С предупреждением',fixed:'Исправлено',accepted:'Пара подтверждена'})[row.check]].filter(Boolean).join(' · ');
  }
  function activity(s,kind,detail,id=crypto.randomUUID(),at=Date.now()) {
    return {['activity/'+id]:{uid:s.uid,kind,detail:detail.slice(0,800),at}};
  }
  async function change(s,patch,kind,detail) {
    return request(s,'',{...patch,...activity(s,kind,detail)});
  }
  async function journal(s,members) {
    const result=await request(s,'activity',undefined,'&orderBy=%22at%22&limitToLast=500');
    return Object.values(result||{}).filter(e=>e && Number.isSafeInteger(e.at) && typeof e.detail==='string')
      .map(e=>({...e,name:e.uid===s.uid?'Владелец':members[e.uid]||'Бывший сотрудник · '+e.uid.slice(-6)}))
      .sort((a,b)=>b.at-a.at);
  }
  async function exchange(s,ops,revision,previous=[],refresh=true,previousAliases=[],version) {
    const report=version?{at:{'.sv':'timestamp'},version}:null;
    if(ops.length) {
      const patch={revision:crypto.randomUUID()},log={};
      for(const {id,remove,alias,forgetAlias,check,detail,...row} of ops) {
        if(alias) patch['aliases/'+id]={original:alias.original,copy:alias.copy,uid:s.uid};
        else if(forgetAlias) patch['aliases/'+forgetAlias]=null;
        else patch['entries/'+(remove||id)]=remove ? null : {...row,uid:s.uid};
        if(report && (check || remove)) report['checks/'+(remove||id)]=remove?null:check;
        // The queue's immutable ID and timestamp make retries idempotent.
        // Older pending alias/undo operations have no action timestamp.
        if(report && row.at) {
          const kind=alias?'alias':forgetAlias?'unpair':remove?'undo':'save';
          const text=alias?`${alias.original} ↔ ${alias.copy}`:detail||describeCard({...row,check});
          Object.assign(log,activity(s,kind,text,id,row.at));
        }
      }
      if(report) {
        const changes={...log};
        for(const [key,value] of Object.entries(patch)) changes['team/'+key]=value;
        for(const [key,value] of Object.entries(report)) changes[`reports/${s.uid}/${key}`]=value;
        await request(s,'',changes);
      } else await request(s,'team',patch);
      // Avoid downloading every card for every click. Keep the old revision so
      // the next scheduled read also picks up concurrent edits on other devices.
      if(!refresh) return {sharedEntries:TeamMemory.merge(previous,ops),
        sharedAliases:TeamMemory.aliases(previousAliases,ops)};
    } else {
      const unchanged=revision && await request(s,'team/revision')===revision;
      if(unchanged) {
        if(report && refresh) await request(s,'reports/'+s.uid,report);
        return {};
      }
    }
    const team=await request(s,'team') || {};
    const entries=Object.entries(team.entries||{}).map(([id,row])=>({...row,id}));
    const templates=Object.values(team.templates||{}).map(text=>TeamMemory.template(JSON.parse(text)));
    const sharedAliases=Object.entries(team.aliases||{}).map(([id,row])=>TeamMemory.alias({...row,id})).filter(Boolean);
    if(report && refresh && !ops.length) await request(s,'reports/'+s.uid,report);
    return {templates,sharedAliases,teamRevision:team.revision||null,
      sharedEntries:TeamMemory.merge(TeamMemory.validate(entries),[])};
  }
  async function publish(s,template,kind='template') {
    const text=TeamMemory.serializeTemplate(template);
    if(text.length>1048576) throw Error('История слишком велика для шаблона. Лимит — 1 048 576 символов.');
    const id=btoa(template.origin).replaceAll('/','_').replaceAll('+','-').replaceAll('=','');
    await change(s,{['team/templates/'+id]:text,'team/revision':crypto.randomUUID()},kind,
      `${template.origin} · ${template.group==='copy'?'Копии':'Оригиналы'}`);
  }
  globalThis.TeamConnection={credential,login,session,request,exchange,publish,change,journal,describeCard};
})();
