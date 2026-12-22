(() => {
  if (globalThis.oblachkoActive) return;
  globalThis.oblachkoActive = true;
  const demo = ['file:', 'chrome-extension:'].includes(location.protocol);
  const M = MarkupMemory;
  const storeKey = 'site:' + location.origin;
  const route = () => location.pathname.replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/$/, '');
  const fields = 'input,select,textarea,[contenteditable=true],[role=combobox],.select2-selection__rendered,.select2-chosen,.chosen-single,.filter-option-inner-inner';
  const buttons = 'button,input[type=submit],input[type=button],input[type=image],a,[role=button],[onclick]';
  const single = selector => {
    if (!CSS.supports(`selector(${selector})`)) return null;
    const found = document.querySelectorAll(selector);
    return found.length === 1 ? found[0] : null;
  };
  function safe(el) {
    if (!el || !el.matches(fields)) return false;
    if (el.matches('input') && !['text','number','search'].includes(el.type)) return false;
    return !/(password|passcode|secret|token|cc-|one-time|credit.card|cvv|cvc|пароль)/i.test(
      [el.id, el.name, el.autocomplete, el.getAttribute('aria-label')].join(' '));
  }
  function identify(el) {
    const tag = el.localName;
    for (const attr of ['name','data-testid','id','aria-label','placeholder','title','type']) {
      const v = el.getAttribute(attr);
      if (!v || v.length > 100) continue;
      const s = `${tag}[${attr}="${CSS.escape(v)}"]`;
      if (single(s) === el) return s;
    }
    for (const c of el.classList) {
      const s = tag + '.' + CSS.escape(c);
      if (single(s) === el) return s;
    }
    return el.matches(buttons) && single(tag) === el ? tag : null;
  }
  function read(el) {
    if (!safe(el)) return '';
    if (el.matches('select')) {
      const item = el.selectedOptions[0];
      return item && !item.disabled && item.value && !/^[-—\s]*(не выбран[ао]?|выберите( поставщика)?|нет)[-—\s]*$/i.test(item.label) ? M.clean(item.label) : '';
    }
    return M.clean(el.value ?? el.innerText);
  }
  function node(tag, parent, text, cls) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    parent.append(n);
    return n;
  }
  const css = `
    :host{all:initial;position:fixed!important;z-index:2147483647!important;right:22px;bottom:22px;display:block;color-scheme:light}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    .card{color:#152f43;background:#fff;border:1px solid #dfe9eb;box-shadow:0 12px 40px #0e33442b,0 2px 6px #0e334411;
      border-radius:21px;padding:15px;width:min(308px,95vw);max-height:94vh;overflow:auto;
      font:14px/1.45 "Segoe UI",sans-serif;animation:show .18s ease-out;overflow-wrap:anywhere}
    @keyframes show{from{transform:translateY(7px);opacity:.2}}
    .bar,.row,.pill{display:flex;align-items:center;gap:8px}
    .bar,.pill{cursor:grab;user-select:none;touch-action:none;font-weight:650}
    .logo{color:#fff;background:#12675f;border-radius:12px;width:32px;line-height:32px;font-size:19px;text-align:center;flex:none}
    .heading{flex:1}
    .note{font-size:13px;color:#526b7a;margin-top:10px}
    .values{display:flex;gap:10px;padding:10px 0 0}
    .values div{flex:1;padding:9px 12px;border-radius:12px;background:#eef7f5;font-size:12px;color:#365f5a}
    strong{display:block;font-size:21px;letter-spacing:-.4px}
    .warn .logo,.warn.pill .logo{background:#c75410}
    .warn .values div:first-child{background:#fff1df;color:#943c12}
    .diff{background:#fff4e6;padding:10px 12px;border-radius:12px;margin-top:8px;color:#7e3917}
    .diff small{display:block;color:#805535;margin-top:4px}
    .diff button{margin-top:7px;background:white;color:#7e3917}
    .name{display:block;margin:11px 0 0;font-size:16px}
    button{background:#e6f4f1;border:0;border-radius:11px;color:#105e58;font:600 13px "Segoe UI",sans-serif;padding:9px 12px;cursor:pointer}
    button:hover{filter:brightness(.93)}
    .row{margin-top:13px}
    .primary{background:#12675f;color:white;flex:1}
    .icon{font-size:17px;width:30px;padding:3px;background:#eff4f6;color:#415866}
    .pill{padding:7px 14px 7px 7px;width:auto;max-width:95vw;font-size:13px;border-radius:25px}
    .screen{position:fixed;inset:0;cursor:crosshair;z-index:-1}
    .mark{position:fixed;outline:3px solid #0d9986;border-radius:4px;background:#0d998620;pointer-events:none}
    @media(prefers-reduced-motion:reduce){.card{animation:none}}`;
  const host = document.createElement('div');
  const root = host.attachShadow({mode:'closed'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  const screen = node('div',root,null,'screen');
  const mark = node('div',screen,null,'mark');
  screen.hidden = true;
  const card = node('div',root,null,'card');
  card.setAttribute('aria-live','polite');
  let data, source, picking, opened = false, dismissed, previous = '', drag, pip, timer, error = '', release, team;

  function clamp() {
    if (!host.isConnected || !host.style.left) return;
    const rect = host.getBoundingClientRect();
    host.style.left = Math.max(0, Math.min(rect.left, innerWidth-rect.width-4)) + 'px';
    host.style.top = Math.max(0, Math.min(rect.top, innerHeight-rect.height-4)) + 'px';
  }
  function movable(bar, onTap) {
    bar.onpointerdown = e => {
      if (e.target.closest('button') && e.target.closest('button') !== bar) return;
      const r = host.getBoundingClientRect();
      drag = {x:e.clientX, y:e.clientY, left:r.left, top:r.top, moved:false};
      bar.setPointerCapture(e.pointerId);
    };
    bar.onpointermove = e => {
      if (!drag) return;
      const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
      if (!drag.moved && Math.abs(dx)+Math.abs(dy)<5) return;
      drag.moved = true;
      Object.assign(host.style,{right:'auto', bottom:'auto', left:drag.left+dx+'px', top:drag.top+dy+'px'});
      clamp();
    };
    bar.onpointerup = () => {
      const tap = drag && !drag.moved;
      drag = null;
      if (tap && onTap) onTap();
    };
    bar.onpointercancel = () => drag = null;
  }
  function button(parent, text, fn, cls) {
    const b = node('button',parent,text,cls);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }
  function header(container, title) {
    const bar = node('div',container,null,'bar');
    node('span',bar,'☁','logo');
    node('span',bar,title,'heading');
    if (container === card) movable(bar);
    return bar;
  }
  function show() {
    if (!host.isConnected) document.documentElement.append(host);
    card.replaceChildren();
    card.className = 'card';
    requestAnimationFrame(clamp);
  }
  function focusField(field) {
    const el = single(data.config[field]);
    if (safe(el)) {el.scrollIntoView({block:'center'});el.focus();el.select?.();}
  }
  function values(parent, state) {
    const {name,value,stat,diff,code} = state;
    if (diff?.supplier || diff?.markup) {
      node('b',parent,'Код 1С · '+code,'name');
      node('div',parent,state.sharedCard ? 'Оригинал: общая память' : 'Оригинал: '+new URL(data.source).host,'note');
      for (const [field,label,was,now] of [
        ['supplier','Поставщик',diff.original.name,name || 'пусто'],
        ['markup','Наценка',M.percent(diff.original.value),value == null ? 'пусто или не число' : M.percent(value)]
      ]) {
        if (!diff[field]) continue;
        const row = node('div',parent,null,'diff');
        node('b',row,`${label}: ${now}`);
        node('small',row,'В оригинале: '+was);
        if (parent===card) button(row,'К полю',()=>focusField(field));
      }
      if (error) node('div',parent,error,'note');
      return;
    }
    node('b',parent,name || 'Поставщик не выбран','name');
    const grid = node('div',parent,null,'values');
    node('strong',node('div',grid,'Сейчас'),value == null ? '—' : M.percent(value));
    node('strong',node('div',grid,'Обычно'),stat.ready ? M.percent(stat.usual) : '—');
    const hint = stat.ready ? `${stat.hits} из ${stat.total} прошлых записей — ${M.percent(stat.usual)}.`
      : stat.total < 10 ? `Обучение: ${stat.total} из 10 записей.` : 'Пока нет устойчивой наценки.';
    node('div',parent,error || hint,'note');
    if(state.sharedStats || data.team?.write) {
      const info=[state.sharedStats?'Общая статистика':'Личная статистика'];
      if(data.team?.write) info.push(data.outbox?.length ? `В очереди: ${data.outbox.length}` : 'Запись в Firebase');
      node('div',parent,info.join(' · '),'note');
    }
    if(state.sharedCard) node('div',parent,`Код 1С ${code}: совпадает с общим оригиналом.`,'note');
    else if (data.source) node('div',parent,!source?.config ? 'Источник отключён.' :
      !M.codeId(code) ? 'Нет кода 1С для сверки.' : diff ? `Код 1С ${code}: совпадает с оригиналом.` : `Код 1С ${code}: оригинал ещё не сохранён.`,'note');
    else if (!demo) node('div',parent,!M.codeId(code) ? 'Код 1С пуст. Будет записана только наценка.' :
      data.team?.group==='copy' ? `Код 1С ${code}: общий оригинал не найден.` : `Код 1С · ${code}`,'note');
  }
  async function floatCard() {
    try {
      pip = await window.documentPictureInPicture.requestWindow({width:328,height:330});
      const doc = pip.document;
      const style = new pip.CSSStyleSheet();
      style.replaceSync(css + 'body{margin:0}.card{width:100%;border:0;box-shadow:none}');
      doc.adoptedStyleSheets = [style];
      pip.addEventListener('pagehide', () => {pip = null; update(true);},{once:true});
      opened = false;
      update(true);
    } catch {pip?.close();pip=null;error = 'В этом браузере отдельное окно недоступно.'; update(true);}
  }
  function current() {
    const c = data?.config;
    if (!c || c.path !== route()) return null;
    const supplier = single(c.supplier), markup = single(c.markup), save = single(c.save), codeEl = single(c.code);
    if (!save?.matches(buttons) || !safe(supplier) || !safe(markup) || !safe(codeEl)) return null;
    const code = read(codeEl);
    const name = read(supplier);
    const value = M.parse(read(markup));
    const group = team && TeamMemory.groupOf(data);
    const shared = team?.[group]?.suppliers.get(M.key(name));
    const local = data.rows.find(x => x.id === M.key(name))?.list || [];
    const sharedStats = !!shared && (shared.length>=10 || shared.length>=local.length);
    const list = sharedStats ? shared : local;
    const sharedCard = group==='copy' && M.compare(team.original,code,name,value);
    const diff = sharedCard || (source?.config ? M.compare(source,code,name,value) : null);
    return {name, value, stat:M.stats(list,value), save, code, diff, sharedStats, sharedCard:!!sharedCard};
  }
  function update(force=false) {
    if (picking || drag || !document.documentElement) return;
    const state = current();
    if (!state) {
      host.remove();
      if (pip) pip.close();
      previous = '';
      return;
    }
    const {name, value, stat, diff, code} = state;
    const mismatch = diff?.supplier || diff?.markup;
    const pair = JSON.stringify([M.key(name),value,code,diff,data.source,!!source?.config]);
    if (dismissed !== pair) dismissed = null;
    const warn = (stat.warn || mismatch) && dismissed !== pair;
    const signature = JSON.stringify([pair,stat,opened,warn,error,!!pip,release?.version,
      state.sharedStats,state.sharedCard,data.team,data.outbox?.length]);
    if (!force && previous === signature && host.isConnected) return;
    previous = signature;
    show();
    const title = warn ? mismatch ? 'Копия отличается' : 'Проверь наценку' : 'Облачко';
    if (pip) {
      const body = pip.document.body;
      body.replaceChildren();
      const box = node('div',body,null,'card' + (warn?' warn':''));
      header(box,title);
      values(box,state);
    }
    if (!opened && (!warn || pip) && !error && (M.codeId(code) || (!data.source && data.team?.group!=='copy') || dismissed === pair)) {
      card.className = 'card pill' + (warn?' warn':'');
      node('span',card,'☁','logo');
      node('span',card,pip ? 'В окне' : diff && !mismatch ? 'Копия совпадает' : stat.total<10 ? `${stat.total} / 10` : 'Наценка');
      if (release) node('span',card,'↑ '+release.version);
      const expand = () => {opened = true; update();};
      movable(card,expand);
      card.tabIndex = 0;
      card.setAttribute('role','button');
      card.setAttribute('aria-label','Облачко: показать наценку');
      card.onkeydown = e => { if (['Enter',' '].includes(e.key)) {e.preventDefault();expand();} };
      return;
    }
    card.removeAttribute('role');
    card.removeAttribute('aria-label');
    card.removeAttribute('tabindex');
    card.onkeydown = null;
    if (warn) card.classList.add('warn');
    const bar = header(card,title);
    function minimize() {
      dismissed = pair;
      opened = false;
      error = '';
      update();
    }
    if (window.documentPictureInPicture && !pip) {
      button(bar,'↗',floatCard,'icon').title = 'В отдельном окне поверх программ';
    }
    button(bar,'−',minimize,'icon').title = 'Свернуть';
    values(card,state);
    if (warn) {
      const row = node('div',card,null,'row');
      if (!mismatch) button(row,'К полю',() => focusField('markup'),'primary');
      button(row,'Оставить',minimize);
    }
    if (release) {
      button(node('div',card,null,'row'),`Обновить до ${release.version} →`,e=>{
        if (e.isTrusted) chrome.runtime.sendMessage({op:'showRelease'});
      },'primary');
    }
  }
  function pickTarget(e) {
    screen.style.pointerEvents = 'none';
    const el = document.elementFromPoint(e.clientX,e.clientY);
    screen.style.pointerEvents = '';
    if (!el) return null;
    if (picking.length === 3) return el.closest(buttons);
    const field = el.closest(fields) || el.closest('label')?.control;
    return safe(field) ? field : null;
  }
  screen.onpointermove = e => {
    const r = pickTarget(e)?.getBoundingClientRect();
    mark.hidden = !r;
    if (r) Object.assign(mark.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  };
  function cancel() {
    picking = null;
    screen.hidden = true;
    window.removeEventListener('keydown',escape,true);
    update(true);
  }
  function escape(e) {
    if (e.key === 'Escape') { e.stopImmediatePropagation();cancel(); }
  }
  function step(reason) {
    show();
    card.onkeydown = null;
    mark.hidden = true;
    const n = picking.length;
    const names = ['поле «Поставщик»','поле «Наценка»','поле «Код 1С»','кнопку сохранения'];
    header(card, `${n+1} из 4 · Настройка`);
    node('b',card,'Нажми на ' + names[n],'name');
    node('div',card,reason || 'Щелчок только выбирает элемент. Esc — выход. Облачко можно перетащить за заголовок.','note');
    button(node('div',card,null,'row'),'Отмена',cancel);
  }
  screen.onclick = async e => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.isTrusted || !picking || picking.length >= 4) return;
    const el = pickTarget(e);
    if (!el) return step('Выбери обычное поле, список или кнопку на странице.');
    const s = identify(el);
    if (!s || picking.includes(s)) return step('Не удалось однозначно определить элемент. Попробуй другой.');
    picking.push(s);
    if (picking.length < 4) return step();
    const [supplier,markup,code,save] = picking;
    const config = {supplier,markup,code,save,path:route(),version:Date.now()};
    try {
      const result = await chrome.runtime.sendMessage({op:'configure',config});
      if (result?.error) throw Error(result.error);
      data = (await chrome.storage.local.get(storeKey))[storeKey];
      opened = true;
      cancel();
    } catch (e) {
      if (picking) {picking.pop(); step(e.message);}
    }
  };
  function saveClick(e) {
    if (!e.isTrusted || picking || e.target === host || !data?.config) return;
    const save = e.target.closest?.(buttons);
    if (!save || !save.matches(data.config.save)) return;
    const state = current();
    if (!state || state.save !== save) return;
    const {name,value,code} = state;
    if (!name || name.length>150 || value == null) {
      error = 'Запись пропущена: проверь поставщика и числовую наценку.';
      return update();
    }
    error = '';
    if (demo) {
      M.record(data,name,value,code);
      document.getElementById('status').textContent = `В примере сохранено: ${name} · ${M.percent(value)}`;
      update();
      return;
    }
    chrome.runtime.sendMessage({op:'record',version:data.config.version,name,value,code}).then(r => {
      if (r?.error) throw Error(r.error);
    }).catch(e => {error = 'Запись не добавлена. ' + e.message;update();});
  }
  function start() {
    window.addEventListener('resize',clamp);
    window.addEventListener('click',saveClick,true);
    window.addEventListener('input',e => {
      if (picking || !data?.config || e.target === host) return;
      if (!e.target.matches?.([data.config.markup,data.config.supplier,data.config.code].join(','))) return;
      error = '';
      clearTimeout(timer);
      timer = setTimeout(()=>{timer=null;update();},350);
    },true);
    // Frameworks sometimes change .value without dispatching input/change.
    const poll = setInterval(() => {
      if (!demo && !chrome.runtime?.id) {
        clearInterval(poll);
        data = null;
        cancel();
        window.removeEventListener('click',saveClick,true);
      } else if (!timer && (!document.hidden || pip)) update();
    },650);
    update();
  }
  if (demo) {
    data = {config:{supplier:'#supplier',markup:'#markup',code:'#code',save:'#save',path:route()},rows:[],source:'https://original.example'};
    source = {config:{},rows:[]};
    M.record(source,'Авиатор',30,'00127');
    for (let i=0;i<10;i++) M.record(data,'Авиатор',30);
    start();
  } else {
    chrome.runtime.onMessage.addListener((m,_,reply) => {
      if (m.op !== 'pick') return;
      picking = [];
      screen.hidden = false;
      window.addEventListener('keydown',escape,true);
      step();
      reply(true);
    });
    let revision = 0;
    async function refresh() {
      const rev = ++revision;
      const all = await chrome.storage.local.get(null);
      const local=all[storeKey];
      const other=local?.source && all['site:'+local.source];
      if (rev !== revision) return;
      data = local;
      source = other;
      team = local?.config && globalThis.TeamMemory && TeamMemory.groupOf(local) ? TeamMemory.view(all) : null;
      update();
    }
    function setRelease(state) {
      if (!globalThis.Releases) return;
      release = Releases.offer(state,chrome.runtime.getManifest().version);
      update();
    }
    chrome.storage.local.get('release').then(({release})=>setRelease(release));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area==='local' && changes.release) setRelease(changes.release.newValue);
      if (area === 'local' && (changes.sharedEntries || Object.keys(changes).some(k=>k.startsWith('site:')))) refresh();
    });
    refresh().then(start);
  }
})();
