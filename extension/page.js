(() => {
  if (globalThis.oblachkoActive) return;
  globalThis.oblachkoActive = true;
  const demo = ['file:', 'chrome-extension:'].includes(location.protocol);
  const M = MarkupMemory;
  let storeKey = 'site:' + location.origin, pickOrigin;
  const route = () => location.pathname.replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/$/, '');
  // Netcat uses two endpoints for the same card. Keep the saved template
  // intact and never enable lookalike forms on unrelated pages.
  function cardRoute(path) {
    const here=route();
    const netcat=/\/netcat\/(?:message|add)\.php$/i;
    if(path!==here && !(netcat.test(path) && netcat.test(here) &&
      path.replace(netcat,'')===here.replace(netcat,''))) return null;
    return /\/netcat\/add\.php$/i.test(here)?'create':'edit';
  }
  const fields = 'input,select,textarea,[contenteditable=true],[role=combobox],.select2-selection__rendered,.select2-chosen,.chosen-single,.filter-option-inner-inner';
  const buttons = 'button,input[type=submit],input[type=button],input[type=image],a,[role=button],[onclick]';
  const single = (selector,root=document) => {
    // CSS.supports(selector(...)) rejects selector lists, including the
    // Select2 fallbacks needed before its visible widget has been mounted.
    try {
      const found = root.querySelectorAll(selector);
      return found.length === 1 ? found[0] : null;
    } catch {return null;}
  };
  // Select2 appends a random suffix to IDs when a select has a name but no ID.
  // Resolve templates made by older releases as well as newly selected fields.
  function underlying(el) {
    const select=el?.closest('.select2-container,.select2')?.previousElementSibling;
    return select?.matches('select') && safe(select)?select:null;
  }
  function supplierField(selector,root=document) {
    let el=single(selector,root);
    if(!el) {
      const old=/^span\[id="select2-([\w-]+)-[a-z0-9]{2,6}-container"\]$/i.exec(selector);
      if(old) {
        const base=CSS.escape(old[1]);
        el=single(`select[name="${base}"],select[name="${base}[]"],select[id="${base}"]`,root) ||
          single(`span[id^="select2-${base}-"][id$="-container"]`,root);
      }
    }
    return underlying(el)||el;
  }
  function supplierText(el) {
    if(el.matches('select')) {
      // An empty initial option can remain selected alongside the first
      // real supplier in multi-selects on new cards.
      return [...el.selectedOptions].map(optionText).filter(Boolean).map(M.supplier).join(', ');
    }
    if(el.matches('.select2-selection__rendered,.select2-chosen')) {
      const labels=[...el.querySelectorAll('.select2-selection__choice')];
      return (labels.length?labels:[el]).map(item=>{
        const text=item.cloneNode(true);
        text.querySelectorAll('.select2-selection__choice__remove,.select2-selection__clear,.select2-selection__placeholder').forEach(n=>n.remove());
        return M.supplier(text.textContent);
      }).filter(Boolean).join(', ');
    }
    return M.supplier(read(el));
  }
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
  function optionText(item) {
    return item && !item.disabled && item.value && !/^[-—\s]*(не выбран[ао]?|выберите( поставщика)?|нет)[-—\s]*$/i.test(item.label) ? M.clean(item.label) : '';
  }
  function read(el) {
    if (!safe(el)) return '';
    if (el.matches('select')) return optionText(el.selectedOptions[0]);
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
    :host{all:initial;position:fixed!important;z-index:2147483647!important;right:22px;bottom:22px;display:block;width:min(100px,80vw);color-scheme:light}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    .card{color:var(--ink);background:var(--panel);backdrop-filter:var(--blur);border:1px solid var(--line);box-shadow:0 16px 48px #132f552e,0 3px 9px #132f5514;
      border-radius:20px;padding:0 15px 15px;width:min(348px,95vw);max-height:94vh;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;
      font:14px/1.45 "Segoe UI",sans-serif;animation:show .18s ease-out;overflow-wrap:anywhere}
    @keyframes show{from{transform:translateY(7px);opacity:.2}}
    .floating{position:absolute;z-index:2}
    .bar,.row{display:flex;align-items:center;gap:8px}
    .bar,.cloud{cursor:grab;user-select:none;touch-action:none;font-weight:650}
    .bar{position:sticky;top:0;z-index:1;margin:0 -15px;padding:12px 13px;background:var(--surface);border-bottom:1px solid var(--line);flex-wrap:wrap;gap:6px}
    .heading{flex:1;font-size:16px;letter-spacing:-.25px;display:flex;align-items:center;gap:8px;line-height:1.2}
    .heading:before{content:"";width:9px;height:9px;flex:none;border-radius:50%;background:var(--accent);box-shadow:0 0 0 4px var(--soft);margin:0 3px}
    .note{font-size:13px;color:var(--muted);margin-top:8px}
    .values{display:flex;gap:8px;padding:10px 0 0}
    .values div{flex:1;min-width:0;padding:9px 12px;border-radius:12px;background:var(--soft);font-size:12px;color:var(--accent)}
    .values div+div{background:var(--positive);color:var(--good)}
    .values.rates{flex-direction:column;gap:6px}
    .values.rates strong{font-size:16px;letter-spacing:0}
    strong{display:block;font-size:21px;letter-spacing:-.4px}
    .warn .heading,.card:has(.pending,.titleAlert) .heading{color:var(--amber)}
    .warn .heading:before,.card:has(.pending,.titleAlert) .heading:before{background:var(--amber);box-shadow:0 0 0 4px var(--caution)}
    .warn .values div:first-child{background:var(--negative);color:var(--danger)}
    .diff{padding:10px 12px;border:1px solid var(--line);border-radius:13px;margin-top:9px;display:grid;grid-template-columns:1fr auto;align-items:center;gap:4px 8px}
    .diff b{color:var(--danger)}
    .diff small{grid-column:1;color:var(--good);font-size:13px;font-weight:600}
    .diff button{grid-area:1/2/3/3}
    .steps{flex:0 0 100%;display:flex;align-items:center;gap:6px;font-size:13px;font-weight:500;color:var(--muted)}
    .steps span{margin-right:auto}
    .steps button{padding:3px 12px;font-size:15px}
    .selected{outline:2px solid var(--accent);outline-offset:1px}
    .name{display:block;margin:11px 0 0;font-size:16px}
    button{background:var(--soft);border:0;border-radius:10px;color:var(--accent);font:600 13px "Segoe UI",sans-serif;padding:9px 12px;cursor:pointer}
    .card :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    button:hover{filter:brightness(.93)}
    .row{margin-top:13px}
    .primary{background:var(--primary);color:white;flex:1}
    .transfer{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
    .transfer>b{color:var(--ink);font-size:15px}
    .transfer .note{margin:6px 0}
    .change{background:var(--soft);margin:8px 0;border-radius:11px;padding:9px 11px}
    .change summary{cursor:pointer;font-weight:600;color:var(--accent)}
    .change.pending{background:var(--caution)}
    .change.pending summary{color:var(--amber)}
    .change .old,.change .new{white-space:pre-wrap;max-height:140px;overflow:auto;margin-top:8px;user-select:text;font-size:13px}
    .change .old{color:var(--muted)}
    .actions{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}
    .actions button{background:var(--surface);padding:7px}
    .titleAlert{margin:12px 0;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--surface)}
    .titleAlert>b{color:var(--ink);font-size:15px}
    .sourceLine{color:var(--muted);font-size:12px;margin:2px 0 9px}
    .partNumber{display:block;margin-top:12px}
    .editHint{margin:7px 0;padding:6px 9px;border-radius:8px;color:var(--amber);background:var(--caution);font-size:13px;font-weight:600}
    .editLine{display:grid;grid-template-columns:66px minmax(0,1fr);align-items:baseline;margin:5px 0;gap:6px;user-select:text}
    .editLine>span{font-size:12px;color:var(--muted)}
    .editLine>div{white-space:pre-wrap;max-height:140px;overflow:auto;line-height:1.55}
    .editLine del,.editLine ins{font-weight:750;border-radius:3px;padding:0 2px}
    .editLine del{background:var(--negative);color:var(--danger)}
    .editLine ins{background:var(--positive);color:var(--good);text-decoration:underline;text-underline-offset:2px}
    .titleAlert .actions{gap:6px}
    .titleAlert .actions button{background:var(--soft);padding:8px 10px}
    .titleAlert>.actions button:first-child{background:var(--primary);color:white}
    .titleMore,.supplierInfo{margin-top:10px;font-size:13px;color:var(--muted)}
    .titleMore summary,.supplierInfo>summary{cursor:pointer;font-weight:600}
    .titleAlert .manual{margin-top:6px;background:none;color:var(--muted);padding:5px 0}
    .complete .bar{padding-block:8px;background:var(--positive);border-bottom:0}
    .complete .heading{color:var(--good);font-size:15px}
    .complete .heading:before{content:'✓';background:none;box-shadow:none;width:auto;height:auto;color:var(--good);font-size:17px}
    .saveHint{margin-top:9px;color:var(--ink)}
    .moreChecks{margin:10px 0 0}
    .moreChecks>summary{cursor:pointer;color:var(--accent);font-size:13px;font-weight:600}
    .moreChecks[open]>summary{padding-bottom:8px;border-bottom:1px solid var(--line)}
    .mapping{display:grid;grid-template-columns:90px 1fr;align-items:center;margin:8px 0}
    .mapping select{min-width:0;padding:6px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}
    .icon{font-size:17px;width:30px;padding:3px;background:var(--soft);color:var(--muted)}
    @media(max-height:360px){.bar{position:static}}
    .cloud{display:block;position:relative;width:100%;padding:0;aspect-ratio:10/7;border-radius:46%;background:transparent;cursor:grab;touch-action:none}
    .cloud:hover{filter:none}
    .cloud:focus-visible{outline:2px solid #2275df;outline-offset:3px}
    .model{position:relative;display:block;width:100%;aspect-ratio:10/7;pointer-events:none;
      filter:drop-shadow(0 2px 1px #7494dd66) drop-shadow(0 8px 8px #315bae30);transition:transform .32s ease-out;animation:bob 4.7s ease-in-out infinite}
    .model img,.face{position:absolute;inset:0;width:100%;height:100%;display:block}
    .face{transition:translate .18s ease-out}
    .cloud:hover .model{transform:scale(1.055) rotate(-2deg)}
    .grab,.grab .bar{cursor:grabbing}
    .cloud.grab .model{animation-play-state:paused;transform:scale(1.07) rotate(var(--angle,0deg));transition:transform .12s}
    .eye,.blush,.mouth,.brow{position:absolute;display:block;border-radius:50%}
    .eye{top:45%;width:9%;height:16.5%;background:radial-gradient(ellipse at 34% 23%,white 0 13%,transparent 18%),
      radial-gradient(ellipse at 68% 71%,#c2eaff 0 6%,transparent 11%),radial-gradient(ellipse at 55% 85%,#548dcc,#182e53 45%,#102445 68%,#49648d);
      box-shadow:0 1px 2px #1a408834;animation:blink 5.7s infinite}
    .eye.left{left:31%}.eye.right{right:31%}
    .blush{top:58%;width:16%;height:12%;background:radial-gradient(ellipse,#ff859fcf,#ffadc297 40%,#ffb1c200 74%)}
    .blush.left{left:20%}.blush.right{right:20%}
    .mouth{left:44%;top:58%;width:12%;height:10%;border:2px solid #1d3456;border-top:none;border-radius:0 0 15px 15px}
    .brow{display:none;top:37%;width:10%;height:7%;border-top:2px solid #384e73}
    .brow.left{left:29%;transform:rotate(-25deg)}.brow.right{right:29%;transform:rotate(25deg)}
    .warn .brow,.offline .brow,.curious .brow.left{display:block}
    .model.warn .mouth{transform:rotate(180deg);top:61%}
    .model.warn img{filter:sepia(.29) saturate(1.65) hue-rotate(-20deg)}
    .model.learn .mouth{left:47%;width:6%;border-radius:50%;background:#21395e}
    .model.offline img{filter:grayscale(.7)}
    .model.offline .mouth{border-width:0 0 2px;border-radius:0;height:6%;transform:rotate(-10deg)}
    .model.offline .flag{background:#516383}
    .cloud .model.curious .face{transform:rotate(-7deg)}
    .cloud .model.curious .eye.left{scale:1.13}
    .model.thinking .mouth{height:5%;top:61%;border:0;border-bottom:2px solid #1d3456;rotate:-12deg;left:46%;width:9%;background:none}
    .model.thinking .eye{translate:12% -10%}
    .model.thinking .winter-hat{translate:-15% -3%}
    .cloud.grab .model .mouth{height:13%;width:8%;left:46%;background:#21395e;border-radius:50%}
    .cloud.grab .model .eye{scale:1.15;animation:none}
    .cloud.acknowledged .model.ok .eye.right{animation:none;height:7%;top:51%;border-radius:8px 8px 0 0;background:none;border-top:2px solid #293e59;box-shadow:none}
    .cloud.sleep .model.ok .eye{animation:none;height:7%;top:52%;border-radius:0 0 9px 9px;background:none;border-bottom:2px solid #293e59;box-shadow:none}
    .cloud.sleep .model.ok:after{content:"z Z";position:absolute;right:5%;top:0;color:#485c94;font:700 14px "Segoe UI";transform:rotate(-14deg)}
    .cloud.celebrate .model.ok{animation:happy .7s ease-out}
    .cloud.celebrate .model.ok .mouth{height:13%;background:radial-gradient(ellipse at 50% 100%,#ff879b 0 40%,#1d3456 45%)}
    .cloud.celebrate .model.ok .eye{animation:none;top:49%;height:9%;background:none;border-radius:8px 8px 0 0;border-top:2.5px solid #21395e;box-shadow:none}
    .cloud.celebrate .model.ok:after{content:"✦";position:absolute;left:5px;top:3px;color:#ffbd37;font:700 19px/1 "Segoe UI";text-shadow:62px -5px #64c8c0,76px 25px #ffc14a;animation:spark .95s ease-out both}
    @keyframes spark{0%{opacity:0;translate:0 7px}30%,65%{opacity:1}100%{opacity:0;translate:0 -7px}}
    @keyframes happy{25%{transform:translateY(-8px) rotate(7deg) scale(1.09)}60%{transform:rotate(-5deg)}}
    .ack{position:absolute;bottom:0;left:2px;background:#087b5c;color:white;border:2px solid white;
      width:24px;border-radius:50%;font:700 14px/20px "Segoe UI",sans-serif}
    .flag,.upgrade{position:absolute;color:white;border-radius:20px;box-shadow:0 2px 6px #44329733;font:700 12px/20px "Segoe UI",sans-serif;white-space:nowrap}
    .flag{z-index:1;top:-3%;right:-2%;border:2px solid white;background:linear-gradient(155deg,#8b7ce9,#5847b7 74%);padding:0 7px}
    .model.warn .flag{background:linear-gradient(155deg,#ffc14a,#f27617 74%);padding:0;width:23px;font-size:17px;line-height:23px}
    .upgrade{bottom:-9px;left:50%;transform:translateX(-50%);padding:0 8px;background:#12675f}
    .bar .model{width:53px;filter:drop-shadow(0 2px 3px #315bae36);animation:none}
    .bar .mouth{border-width:1px}
    @keyframes bob{0%,100%{translate:0 3%}50%{translate:0 -3%}}
    @keyframes blink{0%,40%,43%,89%,92%,100%{scale:1 1}41.5%,90.5%{scale:1.08 .08}}
    .screen{position:fixed;inset:0;cursor:crosshair;z-index:1}
    .mark{position:fixed;outline:3px solid #0d9986;border-radius:4px;background:#0d998620;pointer-events:none}
    @media(prefers-reduced-motion:reduce){.card,.model,.eye,.cloud.celebrate .model.ok,.cloud.celebrate .model.ok:after{animation:none}.model,.face{transition:none}}`;
  const host = document.createElement('div');
  const root = host.attachShadow({mode:'closed'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  const screen = node('div',root,null,'screen');
  const mark = node('div',screen,null,'mark');
  screen.hidden = true;
  const imageURL=demo ? new URL('cloud3d.png',location.href).href : chrome.runtime.getURL('cloud3d.png');
  function model(parent) {
    const shape=node('span',parent,null,'model');
    shape.setAttribute('aria-hidden','true');
    const image=node('img',shape);
    image.alt='';
    image.src=imageURL;
    const face=node('span',shape,null,'face');
    for (const part of ['blush left','blush right','brow left','brow right','eye left','eye right','mouth']) node('i',face,null,part);
    return shape;
  }
  const cloud=node('button',root,null,'cloud');
  cloud.type='button';
  const shape=model(cloud);
  const flag=node('span',shape,null,'flag');
  const ack=node('span',cloud,'✓','ack');
  ack.hidden=true;
  const upgrade=node('span',cloud,null,'upgrade');
  const card = node('div',root,null,'card floating');
  // Disclosure panels change height without a full update.
  const cardSize=new ResizeObserver(()=>{if(!card.hidden) clamp();});
  cardSize.observe(card);
  card.id='details';
  cloud.setAttribute('aria-controls',card.id);
  card.setAttribute('aria-live','polite');
  let data, originals=[], choice, picking, opened = false, dismissed, previous = '', drag, pip, timer, error = '', release, team;
  let connection='',activity=Date.now(),ackUntil=0,brokenSince=0,positioned=false,celebration;
  let observation;
  const stopTheme=CloudTheme.watch(()=>{
    CloudTheme.apply(card);
    if(pip) CloudTheme.apply(pip.document.body);
  });
  const transfer=demo?null:globalThis.createTransfer?.({node,button,safe,focusControl,refresh:()=>update(true)});
  function inspectChanges(state) {
    try {return transfer?.inspect(state,data);}
    catch {return undefined;} // An unsupported editor must not interrupt a markup check.
  }
  card.addEventListener('toggle',()=>requestAnimationFrame(clamp),true);
  function rememberPosition() {
    if(demo || !data?.config) return;
    const r=host.getBoundingClientRect();
    const x=limit(r.left/Math.max(1,innerWidth-r.width),0,1);
    const y=limit(r.top/Math.max(1,innerHeight-r.height),0,1);
    chrome.runtime.sendMessage({op:'position',x,y}).catch(()=>{});
  }

  const limit=(v,min,max)=>Math.max(min,Math.min(v,max));
  function move(left,top) {
    Object.assign(host.style,{right:'auto',bottom:'auto',
      left:limit(left,5,innerWidth-host.offsetWidth-5)+'px',
      top:limit(top,shape.querySelector('.winter-hat')?30:5,innerHeight-host.offsetHeight-15)+'px'});
  }
  function clamp() {
    if (!host.isConnected) return;
    if(host.style.left) move(host.offsetLeft,host.offsetTop);
    if(card.hidden) return;
    const r=host.getBoundingClientRect(), w=card.offsetWidth;
    const gap=shape.querySelector('.winter-hat')?28:14;
    const above=r.top-gap-5,below=innerHeight-r.bottom-gap-5;
    const side=Math.max(r.left,innerWidth-r.right)>w+gap+5;
    card.style.maxHeight=side?'94vh':Math.max(90,Math.max(above,below))+'px';
    const h=card.offsetHeight;
    let left=r.left+(r.width-w)/2,top=r.top-h-gap;
    if(top<5) {
      if(r.bottom+h+gap+5<=innerHeight) top=r.bottom+gap;
      else if(side) {
        left=r.left>w+gap+5 ? r.left-w-gap : r.right+gap;
        top=r.top+(r.height-h)/2;
      } else top=r.bottom+gap;
    }
    card.style.left=limit(left,5,innerWidth-w-5)-r.left+'px';
    card.style.top=limit(top,5,innerHeight-h-5)-r.top+'px';
  }
  function movable(bar) {
    bar.onpointerdown = e => {
      if (!e.isPrimary || e.button!==0 || drag || (e.target.closest('button') && e.target.closest('button') !== bar)) return;
      const r = host.getBoundingClientRect();
      drag = {id:e.pointerId,x:e.clientX, y:e.clientY, left:r.left, top:r.top, last:e.clientX,moved:false};
      bar.setPointerCapture(e.pointerId);
    };
    bar.onpointermove = e => {
      if (drag?.id!==e.pointerId) return;
      const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
      if (!drag.moved && Math.abs(dx)+Math.abs(dy)<5) return;
      drag.moved = true;
      cloud.classList.add('grab');
      cloud.style.setProperty('--angle',limit((e.clientX-drag.last)*.65,-9,9)+'deg');
      drag.last=e.clientX;
      move(drag.left+dx,drag.top+dy);
      clamp();
    };
    bar.onpointerup = bar.onpointercancel = bar.onlostpointercapture = e => {
      if(drag?.id!==e.pointerId) return;
      const moved=drag.moved;
      drag = null;
      cloud.classList.remove('grab');
      if(moved) rememberPosition();
      if(moved && bar===cloud) suppressClick=true;
    };
  }
  let suppressClick=false;
  movable(cloud);
  cloud.addEventListener('pointerdown',()=>{suppressClick=false;});
  cloud.onclick=e=>{
    if(picking || (suppressClick && e.detail)) return;
    if(!card.hidden) return minimize();
    opened=true;
    update();
  };
  cloud.onkeydown=e=>{
    if(e.key==='Escape' && !card.hidden) return minimize();
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!delta) return;
    e.preventDefault();
    const r=host.getBoundingClientRect();
    move(r.left+delta[0]*22,r.top+delta[1]*22);
    clamp();
    rememberPosition();
  };
  let activePair,detailsFor;
  function minimize() {
    dismissed=activePair;
    opened=false;
    error='';
    update();
  }
  function paint({mood,badge,title},expanded) {
    shape.className='model '+mood+(mood==='learn'?(badge==='?'?' curious':' thinking'):'');
    flag.hidden=!badge;
    flag.textContent=badge;
    upgrade.hidden=!release || expanded;
    upgrade.textContent=release?(release.restore?'Стабильная':'↑ '+release.label):'';
    cloud.disabled=!!picking;
    cloud.setAttribute('aria-expanded',String(expanded));
    ack.hidden=Date.now()>=ackUntil || !!picking;
    cloud.classList.toggle('acknowledged',!ack.hidden);
    cloud.title=[title,mood==='learn' && badge.includes('/')?badge:'',pip?'В окне':'',
      ack.hidden?'':'Записано в Firebase',
      release?'Обновление '+release.label:'',expanded?'Свернуть':'Показать подробности'].filter(Boolean).join(' · ');
    cloud.setAttribute('aria-label','Облачко: '+cloud.title);
    card.hidden=!expanded;
  }
  function button(parent, text, fn, cls) {
    const b = node('button',parent,text,cls);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }
  function header(container, title) {
    const bar = node('div',container,null,'bar');
    if(container!==card) {
      const mini=model(bar);
      mini.className=shape.className;
      globalThis.CloudHoliday?.decorate(mini);
    }
    node('span',bar,title,'heading');
    if (container === card) movable(bar);
    return bar;
  }
  function show() {
    if (!host.isConnected) document.documentElement.append(host);
    if(!positioned && data?.config) {
      positioned=true;
      if(data.position) move(data.position.x*(innerWidth-host.offsetWidth),data.position.y*(innerHeight-host.offsetHeight));
    }
    card.replaceChildren();
    card.scrollTop=0;
    card.className = 'card floating';
    requestAnimationFrame(clamp);
  }
  function differenceSteps(panel) {
    const items=[...panel.querySelectorAll('.diff,.titleAlert,.change.pending')];
    if(items.length<2) return;
    const bar=panel.querySelector('.bar');
    const controls=node('div',bar,null,'steps');
    const count=node('span',controls,`Расхождения · 1 из ${items.length}`);
    let index=0;
    function moveBy(delta) {
      items[index].classList.remove('selected');
      index=(index+delta+items.length)%items.length;
      const current=items[index];
      if(current.matches('details')) current.open=true;
      current.classList.add('selected');
      count.textContent=`Расхождения · ${index+1} из ${items.length}`;
      const top=current.getBoundingClientRect().top-panel.getBoundingClientRect().top;
      panel.scrollTop+=top-bar.offsetHeight-9;
    }
    for(const [delta,icon,label] of [[-1,'←','Предыдущее расхождение'],[1,'→','Следующее расхождение']]) {
      const step=button(controls,icon,()=>moveBy(delta));
      step.setAttribute('aria-label',label);
      step.title=label;
    }
  }
  function focusField(field) {
    const el = field==='supplier'?supplierField(data.config.supplier):single(data.config[field]);
    if(!safe(el)) return;
    focusControl(el);
  }
  function focusControl(el) {
    const widget=el.matches('select') && el.nextElementSibling?.matches('.select2-container,.select2')
      ? el.nextElementSibling.querySelector('.select2-selection,[role=combobox]') : null;
    const target=widget||el;
    target.scrollIntoView({block:'center'});
    target.focus();
    target.select?.();
  }
  function canAccept({name,diff}) {
    return !error && diff?.supplier && !diff.needsChoice && name && name.length<=150 && M.key(diff.original.name);
  }
  async function supplierDecision(state,forget=false) {
    const {name,diff,code}=state;
    const now=current();
    if(!now?.diff || now.name!==name || now.code!==code || now.diff.original.name!==diff.original.name ||
      (forget ? now.diff.alias?.id!==diff.alias.id : !canAccept(now))) {
      update(true);
      return;
    }
    const shared=!!(data.team?.write && data.team.uid);
    if(observation && !forget) observation.confirming=true;
    try {
      if(demo) {
        data.aliases=forget?[]:[{original:diff.original.name,copy:name,id:'demo'}];
      } else {
        const command=forget?{op:'forgetSupplier',id:diff.alias.id}:
          {op:'acceptSupplier',version:data.config.version,original:diff.original.name,copy:name,shared};
        const result=await chrome.runtime.sendMessage(command);
        if(!result?.ok) throw Error(result?.error||'Не удалось сохранить пару.');
      }
      choice=null;
      opened=false;
      dismissed=null;
      error='';
    } catch(e) {
      if(observation) observation.confirming=false;
      error=e.message;
    }
    update(true);
  }
  function values(parent, state) {
    const {name,value,stat,diff,code} = state;
    const origin=diff?.origin ? new URL(diff.origin).host+(diff.shared?' · Firebase':'') : 'Firebase · без адреса сайта';
    if(diff?.alias) {
      node('div',parent,`Подтверждена пара: ${diff.original.name} ↔ ${name} (${diff.alias.uid?'команда':'локально'}).`,'note');
      if((parent===card || parent.parentElement===card) && (!diff.alias.uid || (data.team?.write && diff.alias.uid===team?.uid))) {
        button(parent,'Отменить соответствие',e=>{if(e.isTrusted) supplierDecision(state,true);});
      }
    }
    if (diff?.supplier || diff?.markup) {
      node('b',parent,'Код 1С · '+code,'name');
      if(diff.options) {
        node('div',parent,`Поставщик в копии: ${name||'пусто'}. Выбери оригинал для сравнения:`,'note');
        for(const candidate of diff.options) {
          const label=`${new URL(candidate.origin).host} · ${candidate.original.name} · ${M.percent(candidate.original.value)}`;
          if(parent!==card) node('div',parent,label,'note');
          else button(node('div',parent,null,'row'),label,()=>{
            choice={code,name,origin:candidate.origin,original:candidate.original.name};
            update(true);
          },!diff.needsChoice && diff.origin===candidate.origin?'primary':'');
        }
        if(diff.needsChoice) return;
      }
      node('div',parent,'Оригинал: '+origin,'note');
      for (const [field,label,was,now] of [
        ['supplier','Поставщик',M.supplier(diff.original.name),name || 'пусто'],
        ['markup','Наценка',M.percent(diff.original.value),value == null ? state.raw?'не распознана':'пусто' : M.percent(value)]
      ]) {
        if (!diff[field]) continue;
        const row = node('div',parent,null,'diff');
        node('b',row,`${label}: ${now}`);
        node('small',row,'В оригинале: '+was);
        if (parent===card) button(row,'К полю',()=>focusField(field));
      }
      if(canAccept(state) && parent===card) {
        const where=demo?'в примере':data.team?.write?'для всей команды':'на этом сайте в браузере';
        node('div',parent,`«Оставить» запомнит оба названия как одного поставщика ${where}. Наценка проверяется отдельно.`,'note');
      }
      if (error) node('div',parent,error,'note');
      return;
    }
    node('b',parent,name || 'Поставщик не выбран','name');
    const grid = node('div',parent,null,typeof value==='string'||typeof stat.usual==='string'?'values rates':'values');
    node('strong',node('div',grid,'Сейчас'),value == null ? state.raw?'Не распознано':'Не выбрано' : M.percent(value));
    node('strong',node('div',grid,'Обычно'),stat.ready ? M.percent(stat.usual) : '—');
    const hint = stat.ready ? `${stat.hits} из ${stat.total} прошлых записей — ${M.percent(stat.usual)}.`
      : stat.total < 10 ? `Обучение: ${stat.total} из 10 записей.` : 'Пока нет устойчивой наценки.';
    node('div',parent,error || hint,'note');
    if(state.sharedStats || data.team?.write) {
      const info=[state.sharedStats?'Общая статистика':'Личная статистика'];
      if(data.team?.write) info.push(data.outbox?.length ? `В очереди: ${data.outbox.length}` : 'Запись в Firebase');
      node('div',parent,info.join(' · '),'note');
    }
    if(state.creating && !M.codeId(code)) node('div',parent,'Для записи новой карточки нужен код 1С от 1 до 100 символов.','note');
    else if(code && !M.codeId(code)) node('div',parent,'Код 1С длиннее 100 символов. Сверка недоступна.','note');
    else if(diff) node('div',parent,`Код 1С ${code}: поставщик и наценка совпадают. Источник: ${origin}.`,'note');
    else if (M.sources(data).length) node('div',parent,
      !M.codeId(code) ? 'Нет кода 1С для сверки.' : `Код 1С ${code}: в выбранных источниках нет оригинала.`,'note');
    else if (!demo) node('div',parent,!M.codeId(code) ? 'Код 1С пуст. Будет записана только наценка.' :
      data.team?.group==='copy' ? `Код 1С ${code}: общий оригинал не найден.` : `Код 1С · ${code}`,'note');
  }
  async function floatCard() {
    try {
      pip = await window.documentPictureInPicture.requestWindow({width:328,height:330});
      const doc = pip.document;
      const style = new pip.CSSStyleSheet();
      style.replaceSync(css + 'body{margin:0;background:var(--bg)}.card{width:100%;max-height:100vh;border:0;box-shadow:none}');
      doc.adoptedStyleSheets = [style];
      CloudTheme.apply(doc.body);
      pip.addEventListener('pagehide', () => {pip = null; update(true);},{once:true});
      opened = false;
      update(true);
    } catch {pip?.close();pip=null;error = 'В этом браузере отдельное окно недоступно.'; update(true);}
  }
  function saveButton(selector,form,creating) {
    const configured=single(selector);
    if(!creating && configured) return configured;
    if(!form && !creating) return null;
    const root=form||document;
    const choices=CSS.supports(`selector(${selector})`)?[...root.querySelectorAll(selector)]:[];
    if(!creating && choices.length===1) return choices[0];
    const label=el=>M.clean(el.innerText||el.value||el.getAttribute('aria-label')||el.title);
    const save=el=>/^сохранить(?:\s|$)/i.test(label(el));
    const add=el=>/^(добавить|создать)(?: (товар|объект|запись|карточку))?(?: и .+)?[.!]?$/i.test(label(el));
    if(creating) {
      // The create button may have a different tag/class. Restrict fallback
      // to the form containing all three fields, never to the entire page.
      const candidates=form?[...new Set([...choices,...form.querySelectorAll('button,input[type=submit],input[type=button]')])]:choices;
      const labeled=candidates.filter(el=>save(el) || add(el));
      const submits=labeled.filter(el=>el.type==='submit');
      if(submits.length===1) return submits[0];
      if(labeled.length===1) return labeled[0];
      if(labeled.length>1) return null;
      return choices.length===1 && !label(choices[0])?choices[0]:null;
    }
    const labeled=choices.filter(save);
    const submit=choices.filter(el=>el.type==='submit');
    if(labeled.length===1) return labeled[0];
    return !labeled.length && submit.length===1?submit[0]:null;
  }
  function current(issues=[]) {
    const c = data?.config;
    const mode=c && cardRoute(c.path);
    if(!mode) return null;
    const creating=mode==='create';
    const markup=single(c.markup);
    const form=markup?.closest('form');
    let supplier=supplierField(c.supplier,form||document) || (form && supplierField(c.supplier));
    if(creating && !supplier && c.supplier==='ul.select2-selection__rendered')
      supplier=single('select[name="f_Provider"],select[name="f_Provider[]"]',form||document);
    const codeEl=single(c.code,form||document) || (form && single(c.code));
    const cardForm=form && form.contains(codeEl) && form.contains(supplier)?form:null;
    const save=creating && form && !cardForm?null:saveButton(c.save,cardForm,creating);
    if(!safe(supplier)) issues.push('Поставщик');
    if(!safe(markup)) issues.push('Наценка');
    if(!safe(codeEl)) issues.push('Код 1С');
    if(!save?.matches(buttons)) issues.push('Кнопка сохранения');
    if(issues.length) return null;
    const code = read(codeEl);
    const name = supplierText(supplier);
    // Some forms expose a meaningful rate in the label even if the option
    // has an empty value. Never treat a numeric database ID as a percentage.
    const option=markup.matches('select') && markup.selectedOptions[0];
    const raw=option && !option.disabled?M.clean(option.label):read(markup);
    const value = M.parse(raw);
    const group = team && TeamMemory.groupOf(data);
    const shared = team?.[group]?.suppliers.get(M.key(name));
    const local = data.rows.find(x => M.key(x.name) === M.key(name))?.list || [];
    const sharedStats = !!shared && (shared.length>=10 || shared.length>=local.length);
    const list = sharedStats ? shared : local;
    const aliases=[...(team?.aliases||[]),...(data.aliases||[])];
    let diff=M.compareSources(originals,code,name,value,aliases,choice);
    if(!diff?.options || diff.needsChoice) choice=null;
    // Historical Firebase rows have no domain. Use them only when no selected
    // source has this code, and clearly label their provenance in the panel.
    if(!diff && group==='copy') {
      const legacy=M.compare(team.legacy,code,name,value,aliases);
      if(legacy) diff={...legacy,shared:true};
    }
    return {name,value,raw,stat:M.stats(list,value),save,code,diff,sharedStats,sharedCard:!!diff?.shared,
      creating,form:cardForm};
  }
  function diagnose(issues,force) {
    const pair='missing:'+issues.join(', ');
    activePair=pair;
    const expanded=opened || dismissed!==pair;
    const signature=JSON.stringify([pair,expanded]);
    if(!force && previous===signature && host.isConnected) return;
    previous=signature;
    show();
    paint({mood:'warn',badge:'!',title:'Проверь шаблон'},expanded);
    if(!expanded) return;
    card.classList.add('warn');
    const bar=header(card,'Проверь шаблон');
    button(bar,'−',minimize,'icon').title='Свернуть';
    node('b',card,'История не записывается','name');
    node('div',card,'Не удалось однозначно определить: '+issues.join(', ')+'.','note');
    node('div',card,'Проверка возобновится автоматически, когда форма загрузится. Если сайт изменился, сообщи владельцу или выбери поля заново.','note');
    const row=node('div',card,null,'row');
    button(row,'Проверить',()=>update(true));
    button(row,'Выбрать поля',e=>{if(e.isTrusted) beginPick();},'primary');
  }
  function checkResult(state,display=false) {
    const {name,code,value,diff,stat}=state;
    const key=JSON.stringify([location.pathname,location.search,data.config.version,code,data.team?.uid,!!data.team?.write]);
    if(observation?.key!==key) observation={key};
    const o=observation;
    const warn=stat.warn || diff?.supplier || diff?.markup;
    if(warn) {
      if(display && name && value!=null) {
        o.issue={name:M.key(name),value,alias:diff?.alias?.id};
        o.resolved=false;
      }
      return 'warn';
    }
    if(!o.issue || !name || value==null) return 'ok';
    const changed=o.issue.value!==value || o.issue.name!==M.key(name);
    const accepted=o.confirming && diff?.alias && diff.alias.id!==o.issue.alias;
    if(!changed && !accepted) return 'ok';
    if(M.status(state,!!M.sources(data).length || data.team?.group==='copy',error).mood!=='ok') return 'ok';
    if(display && !o.resolved) {
      o.resolved=true;
      cloud.classList.add('celebrate');
      clearTimeout(celebration);
      celebration=setTimeout(()=>cloud.classList.remove('celebrate'),1100);
    }
    return accepted?'accepted':'fixed';
  }
  function update(force=false) {
    if (picking || drag || !document.documentElement) return;
    const issues=[];
    const state = current(issues);
    if (!state) {
      if (pip) pip.close();
      if(!data?.config || !cardRoute(data.config.path)) transfer?.reset();
      observation=null;
      if(issues.length && !demo && document.readyState!=='loading') {
        if(!brokenSince) brokenSince=Date.now();
        if(Date.now()-brokenSince>=2000) return diagnose(issues,force);
      } else brokenSince=0;
      host.remove();
      previous = '';
      return;
    }
    brokenSince=0;
    checkResult(state,true);
    const {name, value, stat, diff, code} = state;
    const mismatch = diff?.supplier || diff?.markup;
    const isCopy=!!M.sources(data).length || data.team?.group==='copy';
    const changes=inspectChanges(state);
    const pending=changes?.active.map(e=>e.id+e.field).join();
    const status=M.status(state,isCopy,error);
    const compact=changes?.compact && status.mood!=='warn';
    if(compact) {
      status.mood='ok';
      status.badge='✓';
      status.title=!pending?'Перенос отмечен':
        changes.active.every(e=>e.field==='title')?'Название совпадает':'Поля совпадают';
    } else if(pending && status.mood!=='warn') {
      status.badge=changes.titles.length?'Название':changes.pending.length?'↗ '+changes.pending.length:'✓';
      status.title=changes.titles.length?'Изменено название':changes.pending.length?'Есть изменения в карточке':'Поля совпадают · сохрани копию';
      if(changes.pending.length) status.mood='learn';
    }
    const offline=!demo && (!navigator.onLine?'Нет сети. Работаю с локальными данными.':connection);
    if(offline && status.mood!=='warn') Object.assign(status,{mood:'offline',badge:'…',title:'Нет связи · '+status.title});
    cloud.classList.toggle('sleep',status.mood==='ok' && Date.now()-activity>90000);
    const pair = JSON.stringify([M.key(name),value,code,diff,M.sources(data),originals.length,stat.warn,pending,compact]);
    if(activePair!==pair) detailsFor=null;
    activePair=pair;
    if (dismissed !== pair) dismissed = null;
    const warn = status.mood==='warn';
    const expanded=opened || !!error || (!pip && dismissed!==pair &&
      !!(stat.warn || mismatch || pending || (isCopy && !M.codeId(code))));
    const signature = JSON.stringify([pair,!!state.raw,stat,warn,error,!!pip,release?.version,offline,ackUntil>Date.now(),
      state.sharedStats,state.sharedCard,data.team,data.outbox?.length,changes?.key]);
    // A visibility change alone doesn't require rebuilding the panel or
    // recalculating the character-level comparison and field menus.
    if (!force && previous === signature && host.isConnected && (!expanded || card.childElementCount)) {
      if(card.hidden===expanded) {
        paint(status,expanded);
        if(expanded) requestAnimationFrame(clamp);
      }
      return;
    }
    previous = signature;
    show();
    const {title}=status;
    paint(status,expanded);
    function content(parent) {
      if(compact) {
        parent.classList.add('complete');
        if(pending) node('div',parent,'Сохрани карточку на сайте.','saveHint');
        if(!diff) node('div',parent,'Нет оригинала для сверки наценки.','note');
        const more=node('details',parent,null,'moreChecks');
        node('summary',more,'Подробнее · 1С '+code);
        function populate() {
          if(more.childElementCount>1) return;
          values(more,state);
          transfer.render(more,changes);
        }
        more.ontoggle=()=>{
          if(!more.isConnected) return;
          detailsFor=more.open?pair:null;
          if(more.open) populate();
        };
        if(detailsFor===pair || changes.settings) {
          populate();
          more.open=true;
        }
        return;
      }
      if(changes?.titles.length && !warn) {
        transfer.renderTitles(parent,changes);
        if(diff && status.mood!=='offline') {
          const supplier=node('details',parent,null,'supplierInfo');
          node('summary',supplier,'Поставщик и наценка совпадают · '+M.percent(value));
          values(supplier,state);
        } else values(parent,state);
      } else {
        values(parent,state);
        if(changes?.titles.length) transfer.renderTitles(parent,changes);
      }
    }
    if (pip) {
      const body = pip.document.body;
      body.replaceChildren();
      const box = node('div',body,null,'card' + (warn?' warn':''));
      header(box,title);
      if(offline) node('div',box,offline,'note');
      content(box);
      if(changes && !compact) transfer.render(box,changes);
      differenceSteps(box);
    }
    if(!expanded) return;
    if (warn) card.classList.add('warn');
    const bar = header(card,title);
    if (window.documentPictureInPicture && !pip) {
      button(bar,'↗',floatCard,'icon').title = 'В отдельном окне поверх программ';
    }
    button(bar,'−',minimize,'icon').title = 'Свернуть';
    if(offline) node('div',card,offline,'note');
    content(card);
    if (warn) {
      const row = node('div',card,null,'row');
      if (!mismatch && !error) {
        const field=!name || name.length>150?'supplier':value==null || stat.warn?'markup':'code';
        button(row,'К полю',() => focusField(field),'primary');
      }
      if(canAccept(state)) button(row,'Оставить',e=>{if(e.isTrusted) supplierDecision(state);},'primary');
      else button(row,'Скрыть',minimize);
    }
    if(changes && !compact) transfer.render(card,changes);
    differenceSteps(card);
    if (release) {
      button(node('div',card,null,'row'),release.restore?'Вернуться на стабильную':`Обновить до ${release.label} →`,e=>{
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
  function beginPick() {
    picking=[];
    screen.hidden=false;
    window.addEventListener('keydown',escape,true);
    step();
  }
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
    paint({mood:'learn',title:'Настройка',badge:''},true);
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
    const original=picking.length===0 && underlying(el);
    const s = (original && identify(original)) || identify(el);
    if (!s || picking.includes(s)) return step('Не удалось однозначно определить элемент. Попробуй другой.');
    picking.push(s);
    if (picking.length < 4) return step();
    const [supplier,markup,code,save] = picking;
    const config = {supplier,markup,code,save,path:route(),version:Date.now()};
    try {
      const result = await chrome.runtime.sendMessage({op:'configure',config,origin:pickOrigin});
      if (result?.error) throw Error(result.error);
      data = (await chrome.storage.local.get(storeKey))[storeKey];
      opened = true;
      cancel();
    } catch (e) {
      if (picking) {picking.pop(); step(e.message);}
    }
  };
  let clickedForm=null;
  function saveCard(e) {
    if (!e.isTrusted || picking || e.target === host || !data?.config) return;
    const submit=e.type==='submit';
    if(submit ? e.target===clickedForm : !e.target.closest?.(buttons)) return;
    // Read the live fields even if a debounced preview is still pending.
    const state = current();
    if(!state) return;
    if(submit) {
      if(e.target!==state.form || (e.submitter && e.submitter!==state.save)) return;
    } else if(!state.save.contains(e.target)) return;
    const {name,value,code} = state;
    if(state.creating && !M.codeId(code)) {
      error = 'Запись пропущена: проверь код 1С новой карточки.';
      return update();
    }
    if (!name || name.length>150 || value == null) {
      error = 'Запись пропущена: проверь поставщика и формат наценки.';
      return update();
    }
    error = '';
    if(!submit && state.form) {
      // A native submit follows the click in the same task.
      clickedForm=state.form;
      setTimeout(()=>{clickedForm=null;},0);
    }
    if (demo) {
      M.record(data,name,value,code);
      document.getElementById('status').textContent = `В примере сохранено: ${name} · ${M.percent(value)}`;
      update();
      return;
    }
    const check=checkResult(state);
    observation=null;
    ackUntil=0;
    const change=transfer?.save(inspectChanges(state));
    chrome.runtime.sendMessage({op:'record',version:data.config.version,name,value,code,check,transfer:change}).then(r => {
      if (r?.error) throw Error(r.error);
      if(r?.value?.warning) {error=r.value.warning;update();}
    }).catch(e => {error = 'Запись не добавлена. ' + e.message;update();});
  }
  function start() {
    const face=shape.querySelector('.face');
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    if(transfer && document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>update(),{once:true});
    let frame=0,px,py;
    function wake() {
      activity=Date.now();
      if(cloud.classList.contains('sleep')) cloud.classList.remove('sleep');
    }
    function look(e) {
      wake();
      if(!host.isConnected || drag || picking || e.pointerType!=='mouse' || motion.matches) return;
      px=e.clientX;
      py=e.clientY;
      if(frame) return;
      frame=requestAnimationFrame(()=>{
        frame=0;
        const r=cloud.getBoundingClientRect();
        const x=limit((px-r.left-r.width/2)/165,-1.7,1.7);
        const y=limit((py-r.top-r.height/2)/210,-1.1,1.1);
        face.style.translate=`${x}% ${y}%`;
      });
    }
    window.addEventListener('pointermove',look,{passive:true});
    for(const type of ['keydown','pointerdown','scroll']) window.addEventListener(type,wake,{passive:true});
    window.addEventListener('resize',clamp);
    function fieldChanged(e) {
      if (picking || !data?.config || e.target === host) return;
      const c=data.config;
      if(!cardRoute(c.path)) return;
      const base=e.target.matches?.([c.markup,c.supplier,c.code].join(',')) ||
        (e.target.matches?.('select') && supplierField(c.supplier)===e.target);
      if(!base && !(transfer && e.target.closest?.('form'))) return;
      if(base) error = '';
      clearTimeout(timer);
      timer = setTimeout(()=>{timer=null;update();},e.type==='change'?0:180);
    }
    window.addEventListener('click',saveCard,true);
    window.addEventListener('submit',saveCard,true);
    window.addEventListener('input',fieldChanged,true);
    window.addEventListener('change',fieldChanged,true);
    const stopHoliday=globalThis.CloudHoliday?.watch(shape,()=>{
      if(pip) update(true);
      clamp();
    });
    // Frameworks sometimes change .value without dispatching input/change.
    const poll = setInterval(() => {
      if (!demo && !chrome.runtime?.id) {
        clearInterval(poll);
        cardSize.disconnect();
        transfer?.reset();
        stopHoliday?.();
        stopTheme();
        data = null;
        drag = null;
        cancel();
        window.removeEventListener('click',saveCard,true);
        window.removeEventListener('submit',saveCard,true);
        window.removeEventListener('input',fieldChanged,true);
        window.removeEventListener('change',fieldChanged,true);
        window.removeEventListener('pointermove',look);
        for(const type of ['keydown','pointerdown','scroll']) window.removeEventListener(type,wake);
        window.removeEventListener('resize',clamp);
      } else if (!timer && (!document.hidden || pip)) update();
    },650);
    update();
  }
  if (demo) {
    data = {config:{supplier:'#supplier',markup:'#markup',code:'#code',save:'#save',path:route()},rows:[],source:'https://original.example'};
    const source = {config:{},rows:[]};
    originals=[{origin:data.source,source}];
    M.record(source,'Авиатор',30,'00127');
    for (let i=0;i<10;i++) M.record(data,'Авиатор',30);
    for (let i=0;i<7;i++) M.record(data,'Восток',25);
    document.addEventListener('example',e=>{
      data.source=e.detail==='copy'?'https://original.example':'';
      originals=data.source?[{origin:data.source,source}]:[];
      error='';
      opened=false;
      dismissed=null;
      update(true);
    });
    start();
  } else {
    chrome.runtime.onMessage.addListener((m,_,reply) => {
      if(m.op==='diagnose') {
        const issues=[];
        const state=current(issues);
        const status=state && M.status(state,!!M.sources(data).length || data.team?.group==='copy',error);
        reply({valid:!!state,issues,warning:status?.mood==='warn'?status.title:''});
        return;
      }
      if(m.op==='synced') {
        const state=current();
        if(state && state.code===m.code && state.name===m.name && state.value===m.value) {
          ackUntil=Date.now()+3200;
          update(true);
        }
        return;
      }
      if (m.op !== 'pick') return;
      pickOrigin=m.origin;
      beginPick();
      reply(true);
    });
    let revision = 0;
    async function refresh() {
      const rev = ++revision;
      const all = await chrome.storage.local.get(null);
      if (rev !== revision) return;
      storeKey='site:'+TeamMemory.siteOrigin(location.origin,all);
      const local=all[storeKey];
      transfer?.load(all,storeKey.slice(5));
      data = local;
      connection=local?.team?.group && all.teamStatus?.error || '';
      team = local?.config && globalThis.TeamMemory && TeamMemory.groupOf(local) ? TeamMemory.view(all) : null;
      originals=local?.config?TeamMemory.originals(all,local,team):[];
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
      if (area === 'local' && (changes.cardChanges || changes.fieldAccess || changes['changeFields:'+storeKey.slice(5)] || changes.teamStatus || changes.templates || changes.sharedAliases || changes.sharedEntries || Object.keys(changes).some(k=>k.startsWith('site:')))) refresh();
    });
    refresh().then(start);
  }
})();
