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
  async function request(s,path,body) {
    const write=body!==undefined;
    const url=`${base}/${path}.json?auth=${encodeURIComponent(s.token)}${write?'&print=silent':''}`;
    const r=await fetch(url,{...options,signal:AbortSignal.timeout(15000),
      method:write?'PATCH':'GET',body:write?JSON.stringify(body):undefined});
    if(!r.ok) {
      const denied=r.status===401 || r.status===403;
      throw Object.assign(Error(denied?'Нет доступа. Передай свой код владельцу или войди заново.':
        `Firebase: ошибка ${r.status}.`),{denied});
    }
    if(!write) return r.json();
  }
  async function exchange(s,ops,revision,previous=[],refresh=true,previousAliases=[],version) {
    const report=version?{at:{'.sv':'timestamp'},version}:null;
    if(ops.length) {
      const patch={revision:crypto.randomUUID()};
      for(const {id,remove,alias,forgetAlias,check,...row} of ops) {
        if(alias) patch['aliases/'+id]={original:alias.original,copy:alias.copy,uid:s.uid};
        else if(forgetAlias) patch['aliases/'+forgetAlias]=null;
        else patch['entries/'+(remove||id)]=remove ? null : {...row,uid:s.uid};
        if(report && (check || remove)) report['checks/'+(remove||id)]=remove?null:check;
      }
      if(report) {
        const changes={};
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
  async function publish(s,template) {
    const text=JSON.stringify(TeamMemory.template(template));
    if(text.length>1048576) throw Error('История слишком велика для шаблона. Лимит — 1 048 576 символов.');
    const id=btoa(template.origin).replaceAll('/','_').replaceAll('+','-').replaceAll('=','');
    await request(s,'team',{['templates/'+id]:text,revision:crypto.randomUUID()});
  }
  globalThis.TeamConnection={credential,login,session,request,exchange,publish};
})();
