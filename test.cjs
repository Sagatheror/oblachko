const path = require('path'), fs = require('fs'), os = require('os');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PW || 'playwright-core');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'obl-test-'));
const profile = path.join(temp,'profile');
const dir = path.join(temp,'extension');
fs.cpSync(path.join(__dirname,'extension'),dir,{recursive:true});
const manifest = require(path.join(dir,'manifest.json'));
manifest.host_permissions = ['https://*.a.example/*','https://*.b.example/*','https://c.example/*'];
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest));
// Exercise the real service worker, storage, permissions and UI against a
// temporary in-memory Firebase endpoint. Never send test cards to production.
function fakeFirebase() {
  const live=globalThis.fetch;
  const accounts={},members={},reports={},activity={},team={entries:{},templates:{},aliases:{}};
  const moderators={},feedback={};
  globalThis.testUploaded=()=>JSON.stringify({reports,activity,team});
  globalThis.testVersion=(uid,version)=>writeReport(uid,'version',version);
  globalThis.rejectNextWrite=false;
  globalThis.publishTestButton=(origin,save,changeFields)=>{
    for(const [id,raw] of Object.entries(team.templates)) {
      const t=JSON.parse(raw);
      if(t.origin!==origin) continue;
      t.config.save=save;
      if(changeFields) t.changeFields=changeFields;
      team.templates[id]=JSON.stringify(t);
      team.revision=crypto.randomUUID();
      return;
    }
    throw Error('Missing test template');
  };
  function writeReport(user,key,v) {
    const data=reports[user]??={checks:{}};
    if(key==='at') data.at=Date.now();
    else if(key==='version') data.version=v;
    else if(key.startsWith('checks/')) {
      if(v===null) delete data.checks[key.slice(7)];
      else data.checks[key.slice(7)]=v;
    } else throw Error('Unexpected report path');
  }
  globalThis.fetch=async (url,options={})=>{
    const u=new URL(url);
    if(u.hostname==='identitytoolkit.googleapis.com') {
      const {email}=JSON.parse(options.body),uid=email.split('@')[0];
      accounts[uid]=true;
      return Response.json({localId:uid,idToken:uid,email,refreshToken:'test',expiresIn:3600});
    }
    if(!u.hostname.endsWith('.firebasedatabase.app')) return live(url,options);
    const uid=u.searchParams.get('auth'),owner=uid==='owner',path=u.pathname;
    const manager=owner || moderators[uid]===true;
    if(!accounts[uid] || (!owner && (!members[uid] || ['/reports.json','/activity.json'].includes(path))) ||
      (!manager && ['/moderators.json','/feedback.json','/members.json'].includes(path)) ||
      (!owner && path==='/members.json' && u.searchParams.get('orderBy')!=='"$value"')) {
      return new Response(null,{status:401});
    }
    if(path==='/moderators.json') return Response.json(moderators);
    if(path==='/feedback.json') return Response.json(feedback);
    if(path.startsWith('/feedback/')) {
      const [user,id]=path.slice(10,-5).split('/');
      if(uid!==user && !manager) return new Response(null,{status:401});
      const box=feedback[user]??={};
      if(options.method!=='PATCH') return Response.json(box);
      const body=JSON.parse(options.body);
      if(id && manager) box[id].reply={...body.reply,at:Date.now()};
      else if(!id && uid===user) for(const [key,item] of Object.entries(body)) box[key]={...item,at:Date.now()};
      else throw Error('Forbidden feedback write');
      return new Response(null,{status:204});
    }
    if(path.endsWith('/version.json') && manager) return Response.json(reports[path.split('/')[2]]?.version||null);
    if(options.method==='PATCH') {
      if(globalThis.rejectNextWrite && path==='/.json') {
        globalThis.rejectNextWrite=false;
        return new Response(null,{status:403});
      }
      const changes=JSON.parse(options.body);
      if(path==='/members.json') Object.assign(members,changes);
      else if(path===`/reports/${uid}.json`) {
        for(const [k,v] of Object.entries(changes)) writeReport(uid,k,v);
      } else for(let [k,v] of Object.entries(changes)) {
        if(path==='/.json') {
          if(k.startsWith('moderators/') && owner) {
            if(v===null) delete moderators[k.slice(11)];
            else moderators[k.slice(11)]=v;
            continue;
          }
          if(k.startsWith('members/') && manager) {
            if(v===null) delete members[k.slice(8)];
            else members[k.slice(8)]=v;
            continue;
          }
          if(k.startsWith('activity/')) {
            const id=k.slice(9);
            if(!v || v.uid!==uid || !v.at || !v.detail || (activity[id] && JSON.stringify(activity[id])!==JSON.stringify(v))) throw Error('Invalid event');
            activity[id]=v;
            continue;
          }
          if(k.startsWith('reports/'+uid+'/')) {writeReport(uid,k.slice(('reports/'+uid+'/').length),v);continue;}
          if(!k.startsWith('team/')) throw Error('Unexpected multi-path write');
          k=k.slice(5);
        }
        const [field,id]=k.split('/');
        if(field==='templates' && !owner) throw Error('Forbidden template write');
        if(field==='revision') team.revision=v;
        else if(v===null) delete team[field][id];
        else team[field][id]=v;
      }
      return new Response(null,{status:204});
    }
    if(path==='/reports.json') return Response.json(reports);
    if(path==='/activity.json') {
      if(u.searchParams.get('orderBy')!=='"at"' || u.searchParams.get('limitToLast')!=='500') throw Error('Unbounded journal');
      return Response.json(activity);
    }
    if(path==='/team/entries.json') return Response.json(team.entries);
    if(path==='/team/templates.json') return Response.json(team.templates);
    return Response.json(path==='/members.json'?members:path==='/team/revision.json'?team.revision:team);
  };
}
const workerPath=path.join(dir,'worker.js');
fs.writeFileSync(workerPath,`(${fakeFirebase})();\n`+fs.readFileSync(workerPath,'utf8'));
const exe = process.argv.includes('--edge') ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' : 'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
async function position(page) {
  return page.evaluate(()=>{
    const r=document.documentElement.lastElementChild.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,width:r.width};
  });
}
async function preview(page,name) {
  if(!process.env.OBL_PREVIEW) return;
  await page.screenshot({path:path.join(process.env.OBL_PREVIEW,'cloud-'+name+'.png')});
}
async function run(){
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath:exe, headless: !process.env.GUI,slowMo:15,
    ignoreDefaultArgs:['--disable-extensions','--disable-component-extensions-with-background-pages'],
    args:[`--load-extension=${dir}`, '--no-default-browser-check','--enable-unsafe-extension-debugging'],
    timeout:15000
  });
  try {
    if (!process.argv.includes('--edge')) {
      const extensions = await ctx.newPage();
      await extensions.goto('chrome://extensions/');
      const developer = extensions.locator('extensions-toolbar').getByRole('switch');
      if (!await developer.isChecked({timeout:3000})) await developer.click({timeout:3000});
    }
    const demo = await ctx.newPage();
    demo.on('pageerror',err=>console.log('demo error',err.message));
    await demo.goto(require('url').pathToFileURL(path.join(dir,'demo.html')).href);
    const ax = await ctx.newCDPSession(demo);
    async function demoText(){return (await ax.send('Accessibility.getFullAXTree')).nodes.map(n=>n.name?.value).join('\n');}
    assert((await demoText()).includes('Копия отличается'));
    await demo.locator('#usual').click();
    assert((await demoText()).includes('Проверь наценку'));
    const start=await position(demo);
    assert.equal(start.width,100);
    await demo.mouse.click(start.x,start.y);
    assert((await demoText()).includes('Проверь наценку · Показать подробности'));
    assert(!(await demoText()).includes('Оставить'));
    await demo.locator('#learn').click();
    assert((await demoText()).includes('7 / 10'));
    for(let i=0;i<3;i++) await demo.locator('#save').click();
    assert((await demoText()).includes('Наценка в норме'));
    await demo.locator('#copy').click();
    assert((await demoText()).includes('Копия отличается'));
    await demo.locator('#ok').click();
    assert((await demoText()).includes('Наценка в норме'));
    let id;
    if (!ctx.serviceWorkers().some(w=>w.url().endsWith('/worker.js'))) {
      const session = await ctx.browser().newBrowserCDPSession();
      ({id}=await session.send('Extensions.loadUnpacked',{path:dir}));
      console.log('test extension',id);
      await ctx.waitForEvent('serviceworker',{predicate:w=>w.url().endsWith('/worker.js'),timeout:3500}).catch(()=>{});
    }
    const worker = ctx.serviceWorkers().find(w=>w.url().endsWith('/worker.js'));
    const page = await ctx.newPage();
    await page.goto(worker ? worker.url().replace('worker.js','popup.html') : 'chrome-extension://'+id+'/popup.html');
    console.log(await page.evaluate(()=>[document.title, typeof documentPictureInPicture, !!chrome.scripting]));
    // At first measurement Chromium can give an action popup a very narrow
    // viewport. Its content must still request the full width.
    const viewport=page.viewportSize();
    await page.setViewportSize({width:140,height:560});
    await page.waitForSelector('#version:not(:empty)');
    assert.equal(await page.evaluate(()=>document.body.offsetWidth),400);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),400);
    await page.setViewportSize(viewport);
    if(process.argv.includes('--popup')) return await toolbarTest(ctx,page);
    await exercise(ctx,page);
  } finally {await ctx.close();}
}
async function toolbarTest(ctx,page) {
  // --edge --popup: use the actual toolbar, with no viewport emulation.
  await page.evaluate(async()=>{
    const rows=Array.from({length:10},(_,i)=>({name:'Поставщик '+i,list:[25]}));
    const cardChanges=['001','002','003'].map(code=>({id:code,origin:'https://a.example',code,at:Date.now(),
      items:{title:{before:'Было',after:'Стало',done:[]}}}));
    await chrome.storage.local.set({appearance:{mode:'dark',accent:'blue'},guideDone:true,cardChanges,
      'site:https://b.example':{rows,config:{path:'/edit',supplier:'#vendor',markup:'#rate',code:'#code',save:'#save',version:1}}});
  });
  const tab=await ctx.newPage();
  await tab.route('https://b.example/edit',route=>route.fulfill({contentType:'text/html',body:'<p>Test</p>'}));
  await tab.goto('https://b.example/edit');
  await tab.bringToFront();
  await page.evaluate(()=>chrome.action.openPopup());
  await page.waitForFunction(()=>chrome.extension.getViews({type:'popup'})[0]?.document.querySelector('#version')?.textContent,null,{timeout:5000});
  const sizes=await page.evaluate(async()=>{
    const win=chrome.extension.getViews({type:'popup'})[0];
    const doc=win.document;
    await doc.fonts.ready;
    const result=[];
    for(const button of doc.querySelectorAll('nav button')) {
      button.click();
      await new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
      const main=doc.querySelector('main');
      result.push({tab:button.textContent,width:win.innerWidth,height:win.innerHeight,
        body:doc.body.offsetWidth,overflow:main.scrollWidth-main.clientWidth,nav:doc.querySelector('nav').offsetHeight});
    }
    return result;
  });
  console.table(sizes);
  assert.equal(sizes.length,4);
  for(const s of sizes) {
    assert.equal(s.body,400);
    assert(s.width>=400 && s.height<=600 && s.overflow===0 && s.nav<80);
  }
}
async function exercise(ctx,popup) {
  const originA='https://a.example',originB='https://b.example';
  const errors=[];
  ctx.on('weberror',err=>errors.push(err.error().message));
  await ctx.route('https://*.example/**', route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!DOCTYPE html>
    <select id="vendor"><option>Авиатор</option><option>Восток</option></select>
    <input name="markup" value="30">
    <input name="code" value="00127">
    <button id="submit" onclick="window.saved=true">Сохранить</button>`}));
  // Read through a stable extension page while the popup reloads after edits.
  let storagePage=popup;
  const store = (origin)=>storagePage.evaluate(async origin=>(await chrome.storage.local.get('site:'+origin))['site:'+origin],origin);
  async function until(fn) {
    const start = Date.now();
    while(!await fn()) {
      if (Date.now()-start>8000) throw Error('timeout '+fn.toString()+errors);
      await new Promise(resolve=>setTimeout(resolve,70));
    }
  }
  const sessions=new Map();
  async function text(p){
    if(!sessions.has(p))sessions.set(p,await ctx.newCDPSession(p));
    return (await sessions.get(p).send('Accessibility.getFullAXTree')).nodes.map(n=>n.name?.value).filter(Boolean).join(' ');
  }
  async function clickCloudButton(p,label) {
    await p.bringToFront();
    await until(async()=>(await text(p)).includes(label));
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const session=sessions.get(p);
    const button=(await session.send('Accessibility.getFullAXTree')).nodes.find(n=>['button','DisclosureTriangle'].includes(n.role?.value) && n.name?.value===label);
    assert(button,label);
    const backendNodeId=button.backendDOMNodeId;
    await session.send('DOM.scrollIntoViewIfNeeded',{backendNodeId});
    const {model}=await session.send('DOM.getBoxModel',{backendNodeId});
    const [x,y,,,right,bottom]=model.content;
    await p.mouse.click((x+right)/2,(y+bottom)/2);
  }
  async function toggleTest(p) {
    await p.bringToFront();
    const count=Number(process.env.OBL_BENCH_FIELDS||500);
    await p.evaluate(count=>{
      const box=document.createElement('div');
      box.hidden=true;
      box.innerHTML=Array.from({length:count},(_,i)=>`<label for="extra${i}">Поле ${i}</label><input id="extra${i}" name="extra${i}">`).join('');
      document.querySelector('form').append(box);
      window.timings=[];
      let start;
      window.addEventListener('click',()=>{start=performance.now();},true);
      window.addEventListener('click',()=>window.timings.push(performance.now()-start));
    },count);
    const r=await position(p);
    for(let i=0;i<12;i++) await p.mouse.click(r.x,r.y);
    const samples=await p.evaluate(()=>window.timings);
    assert.equal(samples.length,12);
    console.log(`Toggle handler time (ms), ${count} extra labelled inputs:`,samples.map(n=>n.toFixed(1)).join(', '));
    samples.sort((a,b)=>a-b);
    console.log('Median:',((samples[5]+samples[6])/2).toFixed(1));
  }
  async function setup(origin,expected='Обучение') {
    const p = await ctx.newPage();
    await p.goto(origin+'/edit/123');
    await popup.evaluate(async ([origin,files])=>{
      const tab = (await chrome.tabs.query({})).find(t=>t.url?.startsWith(origin));
      await chrome.scripting.executeScript({target:{tabId:tab.id},files});
      await chrome.tabs.sendMessage(tab.id,{op:'pick'});
    },[origin,['core.js','releases.js','memory.js','holiday.js','theme.js','changes.js','transfer.js','page.js']]);
    let step=0;
    for (const selector of ['select','input[name=markup]','input[name=code]','button']) {
      step++;
      await until(async()=>(await text(p)).includes(`${step} из 4`));
      const r=await p.locator(selector).first().boundingBox();
      await p.mouse.click(r.x+8,r.y+8);
    }
    assert(!await p.evaluate(()=>window.saved));
    await until(async()=>!!(await store(origin))?.config).catch(async e=>{console.log(await text(p));throw e;});
    await until(async()=> (await text(p)).includes(expected));
    return p;
  }
  const fresh='https://new.a.example',replica='https://new.b.example';
  const worker=ctx.serviceWorkers().find(w=>w.url().endsWith('/worker.js'));
  const send = async payload=>popup.evaluate(p=>chrome.runtime.sendMessage(p),payload);
  const team=await ctx.newPage();
  if(process.argv.includes('--transfer')) {
    await team.goto(popup.url().replace('popup.html','team.html'));
    await configureTransfer();
    for(const origin of [fresh,replica]) assert((await send({op:'restoreAccess',origin})).ok);
    await transferTests();
    assert.deepEqual(errors,[]);
    return;
  }
  await popup.waitForSelector('#startGuide');
  const openedGuide=ctx.waitForEvent('page',{timeout:3500});
  await popup.click('#startGuide');
  const guide=await openedGuide;
  guide.setDefaultTimeout(4000);
  await guide.click('#next');
  await guide.click('#next');
  assert.match(await guide.textContent('#feedback'),/Проверь/);
  await guide.selectOption('#supplier',{label:'Авиатор'});
  await guide.fill('#markup','30');
  await guide.click('#next');
  await guide.click('#setMin');
  await guide.click('#save');
  assert.match(await guide.textContent('#status'),/минималка 7000/);
  await until(async()=> (await text(guide)).includes('22% и минималка 7000 рублей'));
  await preview(guide,'guide');
  await guide.click('#next');
  await guide.click('#next');
  await guide.waitForSelector('#finish:visible');
  await until(()=>popup.evaluate(async()=>!!(await chrome.storage.local.get('guideDone')).guideDone));
  assert(!await popup.evaluate(async()=>Object.keys(await chrome.storage.local.get(null)).some(k=>k.startsWith('site:'))));
  await guide.close();
  await popup.reload();
  assert(await popup.isHidden('#welcome'));
  console.log('Isolated onboarding passed');
  const a=await setup(originA);
  await a.locator('#submit').click();
  await until(async()=>(await store(originA))?.last?.code==='00127');
  const b=await setup(originB);
  assert((await send({op:'source',origin:originB,source:originA})).ok);
  await b.goto(originB+'/edit/456');
  await b.locator('select').selectOption({label:'Восток'});
  await b.locator('[name=markup]').fill('25');
  await until(async()=> (await text(b)).includes('Копия отличается'));
  assert((await text(b)).includes('В оригинале: Авиатор'));
  await until(async()=>(await text(b)).includes('В оригинале: 30 %'));
  await clickCloudButton(b,'Следующее расхождение');
  await until(async()=>(await text(b)).includes('Расхождения · 2 из 2'));
  await popup.setViewportSize({width:400,height:600});
  await popup.click('[data-tab=design]');
  await popup.click('[data-mode=dark]');
  await popup.click('[data-color=violet]');
  await popup.waitForSelector('html[data-theme=dark][data-accent=violet]');
  assert.equal(await b.evaluate(()=>document.documentElement.dataset.theme),undefined);
  const cardTheme=()=>popup.evaluate(async origin=>{
    const tab=(await chrome.tabs.query({})).find(t=>t.url?.startsWith(origin));
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
      const sample=document.createElement('div');
      CloudTheme.apply(sample);
      return {...sample.dataset};
    }});
    return result.result;
  },originB);
  await until(async()=>(await cardTheme()).accent==='violet');
  assert.equal((await cardTheme()).theme,'dark');
  await preview(popup,'appearance');
  await preview(b,'compare-dark');
  await popup.reload();
  await popup.waitForSelector('html[data-theme=dark][data-accent=violet]');
  await b.locator('[name=markup]').fill('');
  await until(async()=> (await text(b)).includes('пусто'));
  await b.locator('[name=markup]').fill('25');
  await b.locator('#submit').click();
  await until(async()=>(await store(originB))?.last?.value===25);
  assert.equal((await store(originA)).last.value,30);
  await b.locator('[name=code]').fill('127');
  await until(async()=> !(await text(b)).includes('Копия отличается'));
  await b.locator('[name=code]').fill('00127');
  await until(async()=> (await text(b)).includes('Копия отличается'));
  assert((await send({op:'undo',origin:originA,at:(await store(originA)).last.at})).ok);
  await until(async()=> !(await text(b)).includes('Копия отличается'));
  const updatesPage=ctx.waitForEvent('page',{timeout:3500});
  await popup.locator('#manage').click();
  const updates=await updatesPage;
  await updates.waitForSelector('#check:enabled');
  await until(async()=>!!(await updates.textContent('#heading')));
  await updates.close();
  assert.equal(await popup.locator('#error').textContent(),'');
  const live = await popup.evaluate(async()=> (await chrome.storage.local.get('release')).release);
  console.log('Live check:',live);
  const go=view=>team.click(`[data-view="${view}"]`);
  team.setDefaultTimeout(15000);
  team.on('dialog',d=>d.accept());
  await team.goto(popup.url().replace('popup.html','team.html')+'#site='+encodeURIComponent(originB));
  await team.waitForSelector('html[data-theme=dark][data-accent=violet]');
  await team.click('#themeButton');
  for(const mode of ['glass','pastel','light','system']) {
    await team.click(`[data-mode=${mode}]`);
    await popup.waitForSelector(`html[data-theme=${mode}]`);
  }
  await team.click('[data-color=blue]');
  await team.keyboard.press('Escape');
  await popup.emulateMedia({colorScheme:'dark'});
  await until(async()=>await popup.evaluate(()=>document.documentElement.style.colorScheme==='dark'));
  await popup.emulateMedia({colorScheme:'light'});
  await until(async()=>await popup.evaluate(()=>document.documentElement.style.colorScheme==='light'));
  console.log('Live profile appearance, system theme, persistence and difference navigation passed');
  storagePage=team;
  async function login(name) {
    await team.fill('#email',name+'@example.com');
    await team.fill('#password','example-only');
    await team.click('#enter');
    await team.waitForSelector('#profile:visible');
  }
  await popup.evaluate(async()=>{
    const k='site:https://a.example',data=(await chrome.storage.local.get(k))[k];
    for(let i=0;i<10;i++) MarkupMemory.record(data,'Авиатор',30,'00127');
    await chrome.storage.local.set({[k]:data});
  });
  await login('owner');
  await go('owner');
  await team.click('#invite');
  await team.fill('#name','Анна');
  await team.fill('#member','employee');
  await team.click('#allow');
  await team.waitForSelector('#people button');
  await go('home');
  const site=origin=>team.locator(`[data-origin="${origin}"]`);
  assert.equal(await team.locator('#sites article').first().getAttribute('data-origin'),originB);
  assert.equal(await site(originB).locator('.role').textContent(),'Копии');
  assert.equal(await site(originB).locator('.badge').textContent(),'Только чтение');
  await team.selectOption('#siteFilter','copy');
  assert(await site(originA).isHidden());
  assert(await site(originB).isVisible());
  await team.fill('#findSite','absent.example');
  assert(await team.isVisible('#noSites'));
  await team.click('#resetSites');
  await site(originA).locator('.edit').click();
  await site(originA).locator('.toggle').click();
  await until(async()=>!!(await store(originA)).team?.write);
  await site(originA).locator('.edit').click();
  await site(originA).locator('.publish').click();
  await until(async()=>await team.evaluate(async()=> (await chrome.storage.local.get('templates')).templates.length===1));
  assert.equal(await team.textContent('#vendors'),'0');
  assert.equal(await site(originB).locator('.count').textContent(),'1');
  // Point the popup at our test card while the settings tab is in front.
  await popup.evaluate(async origin=>{
    const query=chrome.tabs.query;
    chrome.tabs.query=async()=>[{url:origin+'/edit/123'}];
    try {await init();} finally {chrome.tabs.query=query;}
  },originB);
  assert.match(await popup.textContent('#description'),/Копии/);
  assert.match(await popup.textContent('#connection'),/Только чтение/);
  assert.match(await popup.textContent('#rows'),/у команды пока нет записей/i);
  await popup.click('#vendors');
  assert(await popup.isVisible('#rows'));
  await popup.fill('#find','нет поставщика');
  assert(await popup.isVisible('#noResults'));
  await popup.click('#showChanges');
  assert(await popup.isVisible('#transfers'));
  await popup.click('[data-tab=main]');
  if(process.env.OBL_PREVIEW) {
    await popup.setViewportSize({width:400,height:600});
    await popup.screenshot({path:path.join(process.env.OBL_PREVIEW,'popup.png'),fullPage:true});
    await site(originA).locator('.edit').click();
    await team.setViewportSize({width:1260,height:760});
    await team.evaluate(()=>notice(''));
    await team.screenshot({path:path.join(process.env.OBL_PREVIEW,'team.png'),fullPage:true});
    await team.setViewportSize({width:385,height:840});
    await team.screenshot({path:path.join(process.env.OBL_PREVIEW,'team-mobile.png'),fullPage:true});
    await team.setViewportSize({width:1100,height:840});
    await site(originA).locator('.edit').click();
  }
  for(const origin of [originA,originB]) {
    if(await site(origin).locator('.editor').isHidden()) await site(origin).locator('.edit').click();
    await site(origin).locator('.history').click();
    await until(async()=>await site(origin).locator('.history').isHidden());
    assert.equal((await store(origin)).team?.write||false,origin===originA);
  }
  assert.equal(await team.textContent('#vendors'),'2');
  assert.equal(await team.textContent('#originals'),'1');
  assert.equal(await team.textContent('#copies'),'1');
  if(process.env.OBL_PREVIEW) {
    for(const origin of [originA,originB]) await site(origin).locator('.edit').click();
    await team.evaluate(()=>notice(''));
    await preview(team,'overview');
    await site(originB).locator('.edit').click();
  }
  await site(originB).locator('.toggle').click();
  await until(async()=>!!(await store(originB)).team?.write);
  await team.click('#profile summary');
  await team.click('#logout');
  await team.waitForSelector('#login:visible');
  await popup.evaluate(async()=>{
    await chrome.storage.local.remove(['site:https://a.example','site:https://b.example']);
    await chrome.scripting.unregisterContentScripts();
  });
  await login('employee');
  await team.waitForSelector('#install:visible');
  await team.waitForSelector('#myRole:text("Сотрудник")');
  assert(await team.locator('[data-view="owner"]').isHidden());
  assert(await team.locator('#owner').isHidden());
  assert(await team.locator('#dashboard').isHidden());
  assert(await team.locator('#journal').isHidden());
  assert((await team.evaluate(()=>chrome.runtime.sendMessage({op:'journal'}))).error);
  assert((await team.evaluate(()=>chrome.runtime.sendMessage({op:'dashboard',days:7}))).error);
  await go('feedback');
  await team.fill('#message','После смены поставщика не вижу подсказку. Как её вернуть?');
  await team.click('#submitFeedback');
  await team.waitForSelector('#tickets article');
  await team.click('#compose');
  await team.selectOption('#type','idea');
  await team.fill('#message','Можно добавить поиск по сайтам?');
  await team.click('#submitFeedback');
  await team.waitForSelector('#tickets article:nth-child(2)');
  await go('home');
  await team.click('#install');
  await until(async()=>!!(await store(originA))?.config);
  assert.equal((await store(originA)).rows.length,0);
  assert.equal((await store(originB)).source,originA);
  await a.reload();
  await b.reload();
  await until(async()=>(await text(a)).includes('Наценка в норме'));
  await until(async()=>(await text(b)).includes('Копия совпадает'));
  await preview(a,'ok');
  const origin=await position(a);
  await a.mouse.move(origin.x,origin.y);
  await a.mouse.down();
  await a.mouse.move(origin.x-135,origin.y-80,{steps:8});
  await a.mouse.up();
  const moved=await position(a);
  assert(Math.abs(moved.x-origin.x+135)<2 && Math.abs(moved.y-origin.y+80)<2);
  assert(!(await text(a)).includes('Общая статистика'));
  await a.mouse.click(moved.x,moved.y);
  await until(async()=>(await text(a)).includes('Общая статистика'));
  await a.mouse.click(moved.x,moved.y);
  await until(async()=>!(await text(a)).includes('Общая статистика'));
  await a.locator('select').selectOption({label:'Восток'});
  await until(async()=>(await text(a)).includes('Обучение'));
  await preview(a,'learn');
  await a.locator('select').selectOption({label:'Авиатор'});
  await a.locator('[name=markup]').fill('25');
  await until(async()=>(await text(a)).includes('Проверь наценку'));
  assert((await text(a)).includes('Общая статистика'));
  await preview(a,'warn');
  await a.bringToFront();
  await a.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const warning=await position(a);
  await a.mouse.click(warning.x,warning.y);
  await until(async()=>(await text(a)).includes('Проверь наценку · Показать подробности'));
  assert(!(await text(a)).includes('Наценка в норме'));
  await a.locator('[name=markup]').fill('30');
  await until(async()=>(await text(a)).includes('Наценка в норме'));
  console.log('Cloud states, drag, click and warning dismissal passed');
  await a.bringToFront();
  await until(async()=>!!(await store(originA)).position);
  await a.reload();
  await until(async()=> (await text(a)).includes('Наценка в норме'));
  const restored=await position(a);
  assert(Math.abs(restored.x-moved.x)<2 && Math.abs(restored.y-moved.y)<2);
  await a.locator('#submit').evaluate(el=>el.remove());
  await until(async()=>(await text(a)).includes('История не записывается'));
  assert((await text(a)).includes('Кнопка сохранения'));
  await a.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<button id="submit">Сохранить</button>'));
  await until(async()=> (await text(a)).includes('Наценка в норме'));
  await ctx.setOffline(true);
  await until(async()=> (await text(a)).includes('Нет связи'));
  await ctx.setOffline(false);
  await until(async()=> !(await text(a)).includes('Нет связи'));
  console.log('Position, diagnostic warning, automatic recovery and offline state passed');
  await b.bringToFront();
  await b.locator('[name=markup]').fill('25');
  await until(async()=>(await text(b)).includes('Копия отличается'));
  await b.locator('#submit').click();
  await until(async()=>await popup.evaluate(async()=>(await chrome.storage.local.get('sharedEntries')).sharedEntries.length===1));
  assert.equal((await store(originB)).outbox.length,0);
  await team.click('#refresh');
  await until(async()=>await team.locator('#refresh').isEnabled());
  assert.equal((await store(originB)).last.value,25);
  await b.locator('[name=markup]').fill('30');
  await until(async()=> (await text(b)).includes('Копия совпадает'));
  await b.locator('#submit').click();
  await until(async()=>{
    const last=(await store(originB)).last;
    return last?.value===30 && last.syncedAt;
  });
  await until(async()=> (await text(b)).includes('Записано в Firebase'));
  assert((await store(originB)).last.syncedAt);
  console.log('Shared settings, training and card sync passed');
  const updateRemote=async save=>{
    await worker.evaluate(save=>globalThis.publishTestButton('https://b.example',save),save);
    const r=await team.evaluate(()=>chrome.runtime.sendMessage({op:'syncTeam'}));
    assert(r.ok,r.error);
  };
  const before=await store(originB);
  assert(before.autoTemplate);
  await b.locator('#submit').evaluate(el=>el.id='changed');
  await updateRemote('button[id="changed"]');
  const updated=await store(originB);
  assert.equal(updated.config.save,'button[id="changed"]');
  assert.deepEqual(updated.rows,before.rows);
  assert.deepEqual(updated.team,before.team);
  await b.locator('[name=code]').fill('00131');
  await b.locator('#changed').click();
  await until(async()=> (await store(originB)).last?.code==='00131' && !(await store(originB)).outbox.length);
  await site(originB).locator('.edit').click();
  await site(originB).locator('.pause').click();
  await until(async()=> (await store(originB)).autoTemplate===false);
  await updateRemote('button[id="submit"]');
  assert.equal((await store(originB)).config.save,'button[id="changed"]');
  await site(originB).locator('.restore').click();
  await until(async()=> (await store(originB)).autoTemplate===true);
  assert.equal((await store(originB)).config.save,'button[id="submit"]');
  console.log('Live template sync, pause and restore passed');
  const cityA='https://orel57.a.example',cityB='https://orel.b.example';
  const card=await ctx.newPage();
  async function showPopup(url) {
    await popup.reload();
    await popup.waitForSelector('#version:not(:empty)');
    await popup.evaluate(async url=>{
      const query=chrome.tabs.query;
      const tab=(await query({})).find(t=>t.url===url);
      chrome.tabs.query=async()=>[tab||{url}];
      try {await init();} finally {chrome.tabs.query=query;}
    },url);
  }
  for(const [city,root] of [[cityA,originA],[cityB,originB]]) {
    await card.goto(city+'/edit/123');
    await showPopup(card.url());
    assert.match(await popup.textContent('#state'),/Город ещё не подключён/);
    if(city===cityA) await preview(popup,'city');
    await popup.click('#adjust');
    await Promise.all([popup.waitForEvent('load',{timeout:15000}),popup.click('#enableCities',{timeout:12000})]);
    await until(async()=>!!(await store(root)).subdomains);
    await until(async()=> (await text(card)).includes('Облачко'));
    await card.locator('[name=code]').fill('00771');
    if(city===cityB) {
      await card.locator('[name=markup]').fill('31');
      await until(async()=> (await text(card)).includes('Копия отличается'));
    }
    await card.locator('#submit').click();
    await until(async()=> (await store(root)).last?.code==='00771' && !(await store(root)).outbox.length);
    assert.equal(await store(city),undefined);
    await showPopup(card.url());
    assert.match(await popup.textContent('#state'),city===cityA?/Проверка работает/:/Копия отличается/);
    assert.match(await popup.textContent('#code'),/00771/);
    if(city===cityB) await preview(popup,'city-enabled');
  }
  await card.goto('https://new-city.b.example/edit/575');
  await card.locator('[name=code]').fill('00771');
  await until(async()=> (await text(card)).includes('Копия совпадает'));
  await showPopup(card.url());
  assert.equal(await popup.textContent('#state'),'Проверка работает');
  await preview(popup,'city-match');
  // The headless fixture uses required host permissions. Simulate only the
  // permission removal; verify that the actual registration is torn down.
  await worker.evaluate(()=>{
    chrome.permissions.remove=async ({origins})=>{
      if(origins.length!==1 || origins[0]!=='https://*.b.example/*') throw Error('Wrong permission');
      return true;
    };
  });
  assert((await send({op:'cities',origin:originB,enable:false})).ok);
  assert.equal((await store(originB)).last.code,'00771');
  assert.equal((await store(originB)).subdomains,false);
  await until(async()=>!(await text(card)).includes('Копия совпадает'));
  await card.reload();
  assert(!(await text(card)).includes('Облачко'));
  await showPopup(b.url());
  await popup.click('[data-tab=sitePanel]');
  await Promise.all([popup.waitForEvent('load',{timeout:15000}),popup.click('#enableCities')]);
  await until(async()=>!!(await store(originB)).subdomains);
  await until(async()=> (await text(card)).includes('Облачко'));
  await card.close();
  console.log('City permission, live attachment, shared originals and copy history passed');
  // Recreate old Select2 templates with a per-load ID, a removal control
  // and a save button whose class is also used for other actions.
  const originC='https://c.example';
  let suffix=10;
  await ctx.route('https://*.example/form**',route=>{
    const copy=route.request().url().startsWith(originB);
    const supplier=copy?`<ul class="select2-selection__rendered"><li class="select2-selection__choice">
      <span class="select2-selection__choice__remove">×</span>Карло</li></ul>`:
      `<select hidden name="provider"><option value="1">Карло (С НДС)</option></select>
       <span class="select2-container"><span class="select2-selection__rendered" id="select2-provider-${++suffix}-container">Карло (С НДС)</span></span>`;
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!DOCTYPE html>
      <form onsubmit="return false">${supplier}
      <select name="price"><option value="1">30 %</option><option value="2">25 %</option></select>
      <input name="number" value="00127">
      <button class="btn-sm" type="button">Отмена</button>
      <button class="btn-sm" type="submit"><span>Сохранить</span></button></form>`});
  });
  async function switchUser(name) {
    await team.click('#profile summary');
    await team.click('#logout');
    await team.waitForSelector('#login:visible');
    await login(name);
    await team.waitForSelector('#workspace:visible');
  }
  const teamSend=async payload=>{
    const r=await team.evaluate(m=>chrome.runtime.sendMessage(m),payload);
    assert(r.ok,r.error);
  };
  await switchUser('owner');
  await go('dashboard');
  await team.waitForSelector('#reportResult:visible');
  const employee=team.locator('#reportRows tr').filter({hasText:'Анна'});
  const results=await employee.locator('td').allTextContents();
  assert.deepEqual(results.slice(1,6),['4','5','3','1',manifest.version]);
  assert.notEqual(results[6],'—');
  assert.match(await team.textContent('#vendorRanks'),/Авиатор/);
  if(process.env.OBL_PREVIEW) await team.locator('#dashboard').screenshot({path:path.join(process.env.OBL_PREVIEW,'dashboard.png')});
  await go('home');
  const c=await setup(originC,'Наценка в норме');
  await popup.evaluate(async()=>{
    for(const letter of ['b','c']) {
      const key='site:https://'+letter+'.example',data=(await chrome.storage.local.get(key))[key];
      data.config={path:'/form',supplier:letter==='c'?'span[id="select2-provider-aa-container"]':'ul.select2-selection__rendered',
        markup:'select[name="price"]',code:'input[name="number"]',save:'button.btn-sm',version:Date.now()};
      await chrome.storage.local.set({[key]:data});
    }
  });
  await teamSend({op:'teamSettings',origin:originC,group:'original',write:true});
  await teamSend({op:'publish',origin:originC,group:'original'});
  await c.goto(originC+'/form?i=1');
  await until(async()=>(await text(c)).includes('Обучение'));
  await c.getByText('Отмена',{exact:true}).click();
  assert.equal((await store(originC)).rows.length,0);
  await c.locator('button span').click();
  await until(async()=> (await store(originC)).last?.name==='Карло (С НДС)');
  await c.goto(originC+'/form?i=2');
  await until(async()=>(await text(c)).includes('Обучение'));
  await c.locator('input').fill('00128');
  await c.locator('button span').click();
  await until(async()=> (await store(originC)).rows[0].list.length===2);
  await popup.evaluate(async origin=>{
    const query=chrome.tabs.query;
    chrome.tabs.query=async()=>[{url:origin+'/form'}];
    try {await init();} finally {chrome.tabs.query=query;}
  },originB);
  await popup.bringToFront();
  await popup.click('[data-tab=sitePanel]');
  assert(await popup.locator(`#sources input[value="${originA}"]`).isChecked());
  await popup.locator(`#sources input[value="${originC}"]`).check({timeout:3000});
  await popup.click('#applySources');
  await until(async()=> (await store(originB)).sources?.length===2);
  await teamSend({op:'publish',origin:originB,group:'copy'});
  await b.goto(originB+'/form');
  await until(async()=> (await text(b)).includes('Поставщик в копии: Карло'));
  await switchUser('employee');
  await teamSend({op:'install',origins:[originB,originC],write:true});
  assert.deepEqual((await store(originB)).sources,[originA,originC]);
  await c.reload();
  await until(async()=>(await text(c)).includes('Обучение'));
  await c.locator('input').fill('00129');
  await c.locator('button span').click();
  await until(async()=> (await store(originC)).rows[0].list.length===3);
  await b.locator('button span').click();
  await until(async()=> (await store(originB)).last?.name==='Карло');
  await until(async()=> !(await store(originB)).outbox.length);
  assert.doesNotMatch(await text(b),/Оставить/);
  await clickCloudButton(b,'c.example · Карло (С НДС) · 30 %');
  await clickCloudButton(b,'Оставить');
  await until(async()=> (await text(b)).includes('Копия совпадает'));
  await until(async()=> (await team.textContent('#pairCount'))==='1');
  await b.reload();
  await b.locator('input').fill('00129');
  await until(async()=> (await text(b)).includes('Копия совпадает'));
  await b.locator('select').selectOption('2');
  await until(async()=> (await text(b)).includes('В оригинале: 30 %'));
  assert.doesNotMatch(await text(b),/Оставить/);
  for(const p of [c,b]) {
    await p.locator('select[name=price]').evaluate(el=>{
      el.add(new Option('22% и минималка 7000 рублей','3'));
      el.add(new Option('фикс. 2000р за ед.','4'));
      el.add(new Option('22 % и минимум 7 000 руб.','5'));
    });
    await p.locator('input').fill('00155');
  }
  await c.selectOption('select[name=price]','3');
  await c.locator('button span').click();
  await until(async()=> (await store(originC)).last.value==='min:22:7000' && !(await store(originC)).outbox.length);
  await b.selectOption('select[name=price]','4');
  await until(async()=> (await text(b)).includes('В оригинале: 22% и минималка 7000 рублей'));
  await until(async()=> (await text(b)).includes('Наценка: фикс. 2000р за ед.'));
  await preview(b,'special');
  await worker.evaluate(()=>{globalThis.rejectNextWrite=true;});
  await b.locator('button span').click();
  await until(async()=>await team.evaluate(async()=>{
    const {teamStatus}=await chrome.storage.local.get('teamStatus');
    return teamStatus.at && teamStatus.error?.includes('отклонила запись');
  }));
  assert.equal((await store(originB)).outbox.length,1);
  assert(await team.locator('#waiting').isHidden());
  await teamSend({op:'syncTeam'});
  await until(async()=> (await store(originB)).last.value==='unit:2000' && !(await store(originB)).outbox.length);
  await b.selectOption('select[name=price]','5');
  await until(async()=> (await text(b)).includes('Копия совпадает'));
  const specialLast=(await store(originB)).last;
  assert((await send({op:'undo',origin:originB,at:specialLast.at})).ok);
  await until(async()=>!(await store(originB)).outbox.length);
  await b.locator('input').fill('00129');
  await b.selectOption('select[name=price]','2');
  console.log('Mixed rates, dropdown labels, comparison and undo passed');
  await switchUser('owner');
  await go('journal');
  await team.waitForSelector('#events>div');
  assert.match(await team.textContent('#events'),/Шаблон опубликован/);
  await team.fill('#searchJournal','00155');
  assert.match(await team.textContent('#events'),/Отмена записи/);
  assert.match(await team.textContent('#events'),/Анна/);
  assert.match(await team.textContent('#events'),/фикс. 2000р за ед./);
  await team.selectOption('#kind','save');
  assert.equal(await team.locator('#events>div').count(),2);
  await team.fill('#searchJournal','');
  await team.selectOption('#kind','access');
  assert.match(await team.textContent('#events'),/Доступ выдан/);
  await team.selectOption('#kind','');
  if(process.env.OBL_PREVIEW) await team.locator('#journal').screenshot({path:path.join(process.env.OBL_PREVIEW,'journal.png')});
  await go('home');
  console.log('Owner-only journal, filtering and permissions passed');
  await b.locator('select').selectOption('1');
  await until(async()=> (await text(b)).includes('Копия совпадает'));
  await go('aliases');
  await team.click('#pairs button');
  await until(async()=> (await text(b)).includes('Копия отличается'));
  await clickCloudButton(b,'Оставить');
  await until(async()=> (await text(b)).includes('Копия совпадает'));
  assert.equal((await store(originB)).aliases.length,1);
  assert.equal(await team.textContent('#pairCount'),'0');
  const cloud=await position(b);
  await b.mouse.click(cloud.x,cloud.y);
  await clickCloudButton(b,'Отменить соответствие');
  await until(async()=> (await text(b)).includes('Копия отличается'));
  assert.equal((await store(originB)).aliases.length,0);
  await b.locator('select').selectOption('2');
  await b.locator('button span').click();
  await until(async()=> (await store(originB)).last?.value===25);
  console.log('Select2 reopens, multiple sources, shared supplier approval and revocation passed');
  await go('owner');
  await team.click('#invite');
  await team.fill('#name','Алексей');
  await team.fill('#member','moderator');
  await team.click('#allow');
  const alex=team.locator('#people article').filter({hasText:'Алексей'});
  await alex.waitFor().catch(async e=>{console.log(await team.innerText('#owner'),await team.innerText('#status'),errors);throw e;});
  await alex.getByText('Изменить',{exact:true}).click();
  await alex.getByText('Назначить модератором').click();
  await alex.locator('small:text("Модератор")').waitFor();
  await switchUser('moderator');
  await go('owner');
  assert(await team.locator('[data-view="dashboard"]').isHidden());
  assert(await team.locator('[data-view="journal"]').isHidden());
  await team.waitForSelector('#people article');
  assert.equal(await team.locator('#people button').count(),0);
  assert((await team.textContent('#people')).includes(manifest.version));
  await team.click('#invite');
  await team.fill('#name','Мария');
  await team.fill('#member','newstaff');
  await team.click('#allow');
  await team.waitForSelector('#people b:text("Мария")');
  await worker.evaluate(()=>globalThis.testVersion('newstaff','1.9.0'));
  await team.evaluate(async version=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}});
    await chrome.storage.local.set({release:{version,checked:Date.now()}});
  },manifest.version);
  await team.click('#refresh');
  await team.waitForSelector('#people button.badge');
  await team.check('#outdated');
  assert.equal(await team.locator('#people article:visible').count(),1);
  await team.click('#people button.badge');
  const reminder=await team.evaluate(()=>window.copied);
  assert.match(reminder,/Мария.*1\.9\.0/);
  assert(reminder.includes(manifest.version));
  await team.uncheck('#outdated');
  await team.evaluate(()=>notice(''));
  await preview(team,'moderator');
  await go('feedback');
  const problem=team.locator('#tickets article').filter({hasText:'Проблема'});
  await problem.getByText('Ответить').click();
  await problem.locator('textarea').fill('Обнови вкладку с карточкой. Если подсказка не появится, проверь выбранные поля.');
  await problem.locator('select').selectOption('working');
  await problem.getByText('Сохранить').click();
  await problem.locator('.reply').waitFor();
  await team.selectOption('#filter','working');
  assert.equal(await team.locator('#tickets article:visible').count(),1);
  await team.selectOption('#filter','');
  await team.evaluate(()=>notice(''));
  await preview(team,'inbox');
  await switchUser('newstaff');
  await go('feedback');
  await team.waitForSelector('#inboxStatus:text("Обращений пока нет")');
  assert.equal(await team.locator('#tickets article').count(),0);
  await switchUser('employee');
  await go('feedback');
  await problem.locator('.reply').waitFor();
  assert.equal(await team.locator('#tickets button').count(),0);
  await preview(team,'feedback');
  await switchUser('owner');
  await go('feedback');
  await problem.locator('.reply').waitFor();
  await go('owner');
  await alex.getByText('Изменить',{exact:true}).click();
  await preview(team,'staff');
  await alex.getByText('Снять роль модератора').click();
  await alex.locator('small:text("Сотрудник")').waitFor();
  await switchUser('moderator');
  await team.waitForSelector('#myRole:text("Сотрудник")');
  assert(await team.locator('[data-view="owner"]').isHidden());
  await go('feedback');
  await team.waitForSelector('#inboxStatus:text("Обращений пока нет")');
  console.log('Moderator role, delegation, version list, feedback privacy and demotion passed');
  await switchUser('owner');
  async function configureTransfer() {
    await team.evaluate(async ([fresh,replica])=>{
    const config={path:'/netcat/message.php',supplier:'span[id="select2-f_Provider-zz-container"]',
      markup:'select[name="rate"]',code:'input[name="f_ItemID"]',save:'button.btn-sm',version:Date.now()};
    await chrome.storage.local.set({
      ['site:'+fresh]:{config,rows:[]},
      ['site:'+replica]:{config:{...config,supplier:'ul.select2-selection__rendered'},rows:[],source:fresh}
    });
    },[fresh,replica]);
  }
  await configureTransfer();
  await teamSend({op:'teamSettings',origin:fresh,group:'original',write:true});
  await teamSend({op:'publish',origin:fresh,group:'original'});
  await teamSend({op:'teamSettings',origin:replica,group:'copy',write:false});
  await teamSend({op:'publish',origin:replica,group:'copy'});
  await teamSend({op:'install',origins:[fresh],write:true});
  await teamSend({op:'install',origins:[replica],write:false});
  await ctx.route('https://new.*.example/netcat/**',route=>{
    const copy=route.request().url().startsWith(replica);
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!DOCTYPE html>
      <form onsubmit="event.preventDefault();this.reset()">
        <input name="f_ItemID">
        ${copy?'<ul class="select2-selection__rendered"><li class="select2-selection__choice">Восток</li></ul>':
          '<select name="f_Provider"><option value="">Не выбран</option><option>Парус</option><option>Восток</option></select>'}
        <select name="rate"><option value="">—</option>
          <option value="1">25 %</option><option value="2">22% и минималка 7000 рублей</option></select>
        <button type="button" class="btn-sm">Отмена</button>
        <button type="submit" class="btn-sm"><span>Добавить</span></button>
      </form>`});
  });
  const create=await ctx.newPage();
  create.setDefaultTimeout(5000);
  await create.goto(fresh+'/netcat/add.php?classID=1');
  await until(async()=>(await text(create)).includes('Проверь поставщика'));
  await create.selectOption('[name=f_Provider]','Восток');
  await create.selectOption('[name=rate]','1');
  await until(async()=>(await text(create)).includes('Проверь код 1С'));
  await create.click('button span');
  assert.equal((await store(fresh)).rows.length,0);
  await create.fill('input','00101');
  await create.selectOption('[name=f_Provider]','Парус');
  await create.selectOption('[name=rate]','1');
  await until(async()=>(await text(create)).includes('Обучение'));
  await create.click('button[type=button]');
  assert.equal((await store(fresh)).rows.length,0);
  await create.fill('input','00102');
  await create.selectOption('[name=f_Provider]','Восток');
  await create.selectOption('[name=rate]','2');
  await create.click('button span');
  await until(async()=>!!(await store(fresh)).last?.syncedAt);
  const saved=await store(fresh);
  assert.equal(saved.rows.length,1);
  assert.deepEqual(saved.rows[0].list,['min:22:7000']);
  assert.deepEqual(saved.copies,{'code:00102':{name:'Восток',value:'min:22:7000'}});
  assert.equal(await create.inputValue('input'),'');
  assert.equal(await team.evaluate(async origin=>(await chrome.storage.local.get('sharedEntries')).sharedEntries
    .filter(r=>r.origin===origin && r.code==='00102').length,fresh),1);
  const copyPage=await ctx.newPage();
  copyPage.setDefaultTimeout(5000);
  await copyPage.goto(replica+'/netcat/add.php');
  await copyPage.fill('input','00102');
  await copyPage.selectOption('select','2');
  await until(async()=>(await text(copyPage)).includes('Копия совпадает'));
  await copyPage.selectOption('select','1');
  await until(async()=>(await text(copyPage)).includes('Копия отличается'));
  await create.fill('input','00103');
  await create.selectOption('[name=f_Provider]','Парус');
  await create.selectOption('[name=rate]','1');
  await create.evaluate(()=>document.querySelector('form').requestSubmit());
  await until(async()=>(await store(fresh)).last.code==='00103');
  await create.goto(fresh+'/netcat/other.php');
  await create.fill('input','00104');
  await create.selectOption('[name=f_Provider]','Парус');
  await create.selectOption('[name=rate]','1');
  await create.click('button span');
  assert.equal((await store(fresh)).last.code,'00103');
  await create.close();
  await copyPage.close();
  console.log('Empty create form, changes after 1C input, first save, submit, sync, copy comparison and route isolation passed');
  await transferTests();
  async function transferTests() {
  const connected=!process.argv.includes('--transfer');
  const apply=connected?'Применить для команды':'Применить поля';
  await ctx.route(/https:\/\/new\.[ab]\.example\/[12]\.png/,route=>route.abort());
  await ctx.route(/https:\/\/new\.[ab]\.example\/netcat\/(message|add)\.php\?transfer/,route=>route.fulfill({
    contentType:'text/html; charset=utf-8',body:`<!DOCTYPE html>
      <form onsubmit="event.preventDefault()">
        <input name="f_ItemID" value="007">
        ${route.request().url().startsWith(replica)?'<ul class="select2-selection__rendered"><li class="select2-selection__choice">Восток</li></ul>':
          '<select name="f_Provider"><option>Восток</option></select>'}
        <select name="rate"><option>25 %</option></select>
        <input name="f_Name" value="Старое">
        ${route.request().url().endsWith('-model')?'<input name="f_Seria"><input name="f_Model">':
          route.request().url().endsWith('-labels')?`<div><label>Серия:</label><div><input name="f_Field12"></div></div>
          <div><div><b>Модель:</b></div><div><input name="f_Field13"><small>Полное наименование товара</small></div></div>`:
          route.request().url().startsWith(fresh)||route.request().url().endsWith('-three')?`<input name="${route.request().url().endsWith('-custom')?'f_Custom':'f_Name2'}"><input name="f_Name3">`:''}
        <textarea name="f_Description">Старый текст</textarea>
        <input name="f_Length" value="10"><input name="f_Width" value="20"><input name="f_Height" value="30">
        <input type="password" name="password" value="private">
        <div class="gallery"><img src="/1.png?token=private"><img src="/2.png"></div>
        <input type="file" name="f_Photo"><button class="btn-sm" type="submit">Сохранить</button>
      </form>`}));
  const original=await ctx.newPage(),target=await ctx.newPage();
  original.setDefaultTimeout(12000);
  target.setDefaultTimeout(12000);
  const changes=()=>team.evaluate(async()=>(await chrome.storage.local.get('cardChanges')).cardChanges||[]);
  await original.goto(fresh+'/netcat/message.php?transfer');
  await until(async()=>(await text(original)).includes('Обучение'));
  await original.fill('[name=f_Name]','Новое');
  await original.fill('[name=f_Name2]','   белое  ');
  await original.fill('[name=f_Name3]','малое');
  await original.fill('textarea','<b>Локальный текст</b>');
  for(const [key,n] of [['Length',11],['Width',22],['Height',33]]) await original.fill(`[name=f_${key}]`,String(n));
  await original.evaluate(()=>document.querySelector('.gallery').append(document.querySelector('img')));
  assert.equal((await changes()).length,0);
  await original.click('.btn-sm');
  await until(async()=>(await changes()).length===1);
  const row=(await changes())[0];
  assert.equal(row.code,'007');
  assert.equal(Object.keys(row.items).length,5);
  assert.equal(row.items.title.before,'Старое');
  assert.equal(row.items.title.after,'Новое белое малое');
  assert.deepEqual(row.items.title.parts,['Новое','белое','малое']);
  assert.deepEqual(row.items.title.beforeParts,['Старое','','']);
  assert.equal(row.items.photos,undefined);
  assert.equal(row.items.description.before,'Старый текст');
  assert.equal(row.items.description.after,'<b>Локальный текст</b>');
  assert(!JSON.stringify(row).includes('private'));
  if(!process.argv.includes('--transfer')) {
    await until(async()=>!!(await store(fresh)).last?.syncedAt);
    assert.doesNotMatch(await worker.evaluate(()=>globalThis.testUploaded()),/Локальный текст|2\.png/);
  }
  await target.goto(replica+'/netcat/message.php?transfer');
  await until(async()=>(await text(target)).includes('К переносу: 5'));
  await target.fill('[name=f_ItemID]','7');
  await until(async()=>!(await text(target)).includes('К переносу: 5'));
  await target.fill('[name=f_ItemID]','007');
  await target.fill('[name=f_Name]','Новое');
  await until(async()=>(await text(target)).includes('Изменено название'));
  await clickCloudButton(target,'Полное название и части');
  await until(async()=>(await text(target)).includes('Копировать часть 3'));
  await target.fill('[name=f_Name]','Новое белое малое');
  await until(async()=>(await text(target)).includes('Совпадают или отмечены · 1'));
  assert.doesNotMatch(await text(target),/Название · ✓ совпадает|Название: Новое/);
  assert.match(await text(target),/Описание · перенести/);
  await clickCloudButton(target,'Совпадают или отмечены · 1');
  await until(async()=>(await text(target)).includes('Название · ✓ совпадает'));
  await target.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.done.includes(replica));
  await original.fill('[name=f_Length]','12');
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].items.length.after==='12');
  assert.equal((await changes())[0].items.title.done[0],replica);
  await until(async()=>(await text(target)).includes('К переносу: 4'));
  await clickCloudButton(target,'Настроить поля');
  await until(async()=>(await text(target)).includes(apply));
  assert.doesNotMatch(await text(target),/Фото|f_Photo/);
  await clickCloudButton(target,apply);
  await until(async()=>!(await text(target)).includes(apply));
  await clickCloudButton(target,'Ширина · перенести');
  await clickCloudButton(target,'Готово вручную');
  await until(async()=>(await changes())[0].items.width.done.includes(replica));
  await target.reload();
  await clickCloudButton(target,'Совпадают или отмечены · 2');
  await until(async()=>(await text(target)).includes('Ширина · ✓ готово'));
  await clickCloudButton(target,'Ширина · ✓ готово');
  await clickCloudButton(target,'Вернуть в список');
  await until(async()=>!(await changes())[0].items.width.done.length);
  await original.fill('[name=f_Name2]','');
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.after==='Новое малое');
  assert.equal((await changes())[0].items.title.before,'Новое белое малое');
  assert.deepEqual((await changes())[0].items.title.done,[]);
  await original.fill('[name=f_Name]','');
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.after==='малое');
  await original.fill('[name=f_Name3]','');
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.after==='');
  const mapSite=(origin,share,mapping)=>team.evaluate(async ([origin,share,mapping])=>{
    const tab=(await chrome.tabs.query({})).find(t=>t.url?.startsWith(origin+'/netcat/message.php?transfer'));
    const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:async (origin,share,mapping)=>{
      const key='site:'+origin;
      const {config}= (await chrome.storage.local.get(key))[key];
      return chrome.runtime.sendMessage({op:'mapChanges',version:config.version,share,mapping});
    },args:[origin,share,mapping]});
    return result;
  },[origin,share,mapping]);
  const fields={title:'name:f_Name3',title2:'name:f_Custom',title3:'name:f_Name'};
  const map=await mapSite(fresh,connected,{...fields,photos:'f_Photo',values:'private'});
  assert.ok(map.ok,map.error);
  await until(async()=>await team.evaluate(async origin=>(await chrome.storage.local.get('changeFields:'+origin))['changeFields:'+origin]?.title3==='name:f_Name',fresh));
  await original.goto(fresh+'/netcat/message.php?transfer-custom');
  await until(async()=>(await text(original)).includes('Обучение'));
  await original.fill('[name=f_Name3]','Первое');
  await original.fill('[name=f_Custom]','Второе');
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.after==='Первое Второе Старое');
  if(connected) {
    assert.deepEqual((await store(fresh)).changeFields,fields);
    await teamSend({op:'publish',origin:fresh,group:'original'});
    const uploaded=await worker.evaluate(()=>globalThis.testUploaded());
    assert.doesNotMatch(uploaded,/Локальный текст|2\.png|f_Photo|private|Первое Второе Старое/);
    assert.match(uploaded,/name:f_Custom/);
  }
  assert.ok((await mapSite(fresh,connected,{})).ok);
  await original.goto(fresh+'/netcat/add.php?transfer');
  await until(async()=>(await text(original)).includes('Обучение'));
  await original.fill('[name=f_ItemID]','008');
  await original.setInputFiles('[type=file]',{name:'added.jpg',mimeType:'image/jpeg',buffer:Buffer.from('test')});
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].code==='008');
  assert.equal((await changes())[0].items.photos,undefined);
  assert(!JSON.stringify(await changes()).includes('added.jpg'));
  assert.equal((await changes())[0].items.title.before,'');
  assert.equal((await changes())[0].items.title.after,'Старое');
  // A new original and a copy use different field names. Keep the model
  // in the third slot even when the middle input is empty.
  await original.goto(fresh+'/netcat/add.php?transfer');
  await until(async()=>(await text(original)).includes('Обучение'));
  await original.fill('[name=f_ItemID]','009');
  await original.fill('[name=f_Name]','Фигура');
  await original.fill('[name=f_Name3]','Белый медведь');
  await original.fill('textarea','Другое описание');
  for(const field of ['Length','Width','Height']) await original.fill(`[name=f_${field}]`,'');
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].code==='009');
  assert.deepEqual((await changes())[0].items.title.parts,['Фигура','','Белый медведь']);
  assert.deepEqual(Object.keys((await changes())[0].items).sort(),['description','title']);
  for(const [suffix,series,model] of [['model','f_Seria','f_Model'],['labels','f_Field12','f_Field13']]) {
    await target.goto(replica+'/netcat/message.php?transfer-'+suffix);
    await target.fill('[name=f_ItemID]','009');
    await target.fill('[name=f_Name]','Фигура');
    await target.fill(`[name=${model}]`,'Белый медведь');
    await until(async()=>(await text(target)).includes('К переносу: 1 · 1С 009'));
    await clickCloudButton(target,'Совпадают или отмечены · 1');
    await until(async()=>(await text(target)).includes('Название · ✓ совпадает'));
    assert.doesNotMatch(await text(target),/Изменено название|К полю 1/);
    assert.match(await text(target),/Описание · перенести/);
    await target.fill(`[name=${series}]`,'Зима');
    await until(async()=>(await text(target)).includes('Название · часть 2'));
    await target.fill(`[name=${series}]`,'');
    await target.fill(`[name=${model}]`,'Белый медведь1');
    await until(async()=>(await text(target)).includes('Название · часть 3'));
    await clickCloudButton(target,'К полю 3');
    assert.equal(await target.evaluate(()=>document.activeElement.name),model);
    await target.fill(`[name=${model}]`,'Белый медведь');
    if(suffix==='model') {
      // Some existing templates explicitly use Model as the second part.
      // Automatic detection must not add the same input again in slot 3.
      assert.ok((await mapSite(replica,connected,{title:'name:f_Name',title2:'name:f_Model'})).ok);
      await target.fill('[name=f_Seria]','Не учитывать');
      await until(async()=>(await text(target)).includes('К переносу: 1 · 1С 009'));
      assert.doesNotMatch(await text(target),/Одно поле выбрано дважды|Изменено название/);
      assert.ok((await mapSite(replica,connected,{title:'name:f_Name',title2:'-',title3:'-'})).ok);
      await until(async()=>(await text(target)).includes('К переносу: 2 · 1С 009'));
      assert.ok((await mapSite(replica,connected,{})).ok);
    }
  }
  await target.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.done.includes(replica));
  assert.deepEqual((await changes())[0].items.description.done,[]);
  console.log('New original, empty series, named and labelled model fields and true differences passed');
  // A page title for SEO and a product name may both look like title inputs.
  // Editors serialize identical HTML differently on the two sites.
  const html='<p> <strong>Характеристики</strong></p><p>Материал: металл<br>Размеры: 700×500×885 мм<br><br></p>';
  const formatted='<p><strong>Характеристики</strong></p>\n<p>Материал:&nbsp;металл<br />Размеры: 700×500×885 мм<br/><br /></p>';
  await original.goto(fresh+'/netcat/add.php?transfer');
  await until(async()=>(await text(original)).includes('Обучение'));
  await original.fill('[name=f_ItemID]','T0010');
  await original.fill('[name=f_Name]','Садовая фигура');
  await original.fill('[name=f_Name3]','Белый медведь');
  await original.fill('textarea',html);
  await original.click('.btn-sm');
  await until(async()=>(await changes())[0].code==='T0010');
  await target.goto(replica+'/netcat/message.php?transfer-model');
  await target.evaluate(formatted=>{
    const form=document.querySelector('form');
    form.insertAdjacentHTML('beforeend','<label>SEO Title<input name="f_Title" value="Заголовок страницы"></label>');
    form.querySelector('[name=f_Name]').setAttribute('aria-label','Название товара');
    form.querySelector('[name=f_Name]').value='Садовая фигура';
    form.querySelector('[name=f_Model]').value='Белый медведь';
    form.querySelector('textarea').value=formatted;
  },formatted);
  await target.fill('[name=f_ItemID]','T0010');
  await until(async()=>(await text(target)).includes('Поля совпадают'));
  assert.doesNotMatch(await text(target),/Изменено название|Описание · перенести/);
  await target.evaluate(()=>{
    const form=document.querySelector('form');
    form.querySelector('label').remove();
    form.insertAdjacentHTML('beforeend','<input name="f_Title" value="Заголовок страницы">');
    form.querySelector('[name=f_Name]').removeAttribute('aria-label');
    form.querySelector('[name=f_Name]').readOnly=true;
    form.querySelector('[name=f_Title]').value='Другая строка';
  });
  assert.ok((await mapSite(replica,connected,{title:'name:f_Title',title2:'name:f_Seria',title3:'name:f_Model'})).ok);
  await until(async()=>(await text(target)).includes('Название · часть 1'));
  await clickCloudButton(target,'Полное название и части');
  await until(async()=>(await text(target)).includes('1. f_Title: Другая строка'));
  assert.ok((await mapSite(replica,connected,{})).ok);
  await until(async()=>(await text(target)).includes('Поля совпадают'));
  await target.evaluate(()=>document.querySelector('[name=f_Name]').readOnly=false);
  await target.fill('[name=f_Name]','');
  await until(async()=>(await text(target)).includes('Название · часть 1'));
  await target.fill('[name=f_Name]','Садовая фигура');
  await target.fill('textarea',formatted.replace('металл','<a href="/detail">металл</a>'));
  await until(async()=>(await text(target)).includes('Описание · перенести'));
  await clickCloudButton(target,'Описание · перенести');
  await until(async()=>/В копии:.*href="\/detail".*Оригинал:/s.test(await text(target)));
  await target.fill('textarea',formatted.replace('885','886'));
  await until(async()=>/В копии:.*886.*Оригинал:.*885/s.test(await text(target)));
  assert.doesNotMatch(await text(target),/Было: пусто/);
  await preview(target,'description-live');
  await target.fill('textarea',formatted.replace('885','887'));
  await until(async()=>/В копии:.*887.*Оригинал:.*885/s.test(await text(target)));
  await target.evaluate(formatted=>{
    const el=document.querySelector('textarea');
    const frame=document.createElement('iframe');
    frame.id=el.name+'_ifr';
    el.after(frame);
    const body=frame.contentDocument.body;
    body.contentEditable=true;
    body.innerHTML=formatted;
  },formatted);
  await until(async()=>(await text(target)).includes('Поля совпадают'));
  await target.click('.btn-sm');
  await until(async()=>(await changes())[0].items.description.done.includes(replica));
  assert.equal((await changes())[0].items.description.after,html);
  assert.ok((await changes())[0].items.title.done.includes(replica));
  console.log('Product name with SEO title, equivalent editor markup and live copy comparison passed');
  // A Beta 2 record has no beforeParts. A one-digit change in part 3
  // should still be obvious without opening any details.
  await team.evaluate(async origin=>chrome.storage.local.set({cardChanges:[{
    id:'test-change',at:Date.now(),origin,code:'007',items:{title:{
      before:'Модель А-120',after:'Модель А-1201',parts:['Модель','','А-1201'],done:[]
    }}
  }]}),fresh);
  await target.goto(replica+'/netcat/message.php?transfer-three');
  await target.fill('[name=f_Name]','Модель');
  await target.fill('[name=f_Name3]','А-120');
  await until(async()=>(await text(target)).includes('Добавлено в конце: «1»'));
  const alert=await text(target);
  assert.match(alert,/Изменено название/);
  assert.match(alert,/Название · часть 3/);
  assert.doesNotMatch(alert,/Копия совпадает|Копировать часть 1/);
  await preview(target,'title-change');
  await clickCloudButton(target,'К полю 3');
  assert.equal(await target.evaluate(()=>document.activeElement.name),'f_Name3');
  await target.fill('[name=f_Name3]','А-1201');
  const hint='Сохрани карточку на сайте.';
  await until(async()=>(await text(target)).includes(hint));
  const compact=await text(target);
  assert.match(compact,/Название совпадает/);
  assert.doesNotMatch(compact,/Изменено название|Память изменений|Настроить поля|К переносу|Название · ✓/);
  await preview(target,'title-fixed');
  if(process.argv.includes('--toggle')) await toggleTest(target);
  await clickCloudButton(target,'Подробнее · 1С 007');
  await until(async()=>(await text(target)).includes('Название · ✓ совпадает'));
  await clickCloudButton(target,'Настроить поля');
  await until(async()=>(await text(target)).includes(apply));
  await clickCloudButton(target,'Закрыть настройку');
  await until(async()=>!(await text(target)).includes(apply));
  await clickCloudButton(target,'Подробнее · 1С 007');
  await until(async()=>!(await text(target)).includes('Настроить поля'));
  // Dynamic forms can replace an input without dispatching an input event.
  await target.evaluate(()=>{
    const el=document.querySelector('[name=f_Name3]');
    const next=el.cloneNode();
    next.value='А-120';
    el.replaceWith(next);
  });
  await until(async()=>(await text(target)).includes('Добавлено в конце: «1»'));
  await target.fill('[name=f_Name3]','А-1201');
  await until(async()=>(await text(target)).includes(hint));
  await target.evaluate(()=>document.querySelector('[name=rate]').selectedIndex=-1);
  await until(async()=>(await text(target)).includes('Проверь наценку') || (await text(target)).includes('Копия отличается'));
  assert(!(await text(target)).includes(hint));
  await target.evaluate(()=>document.querySelector('[name=rate]').selectedIndex=0);
  await until(async()=>(await text(target)).includes(hint));
  await target.click('.btn-sm');
  await until(async()=>(await changes())[0].items.title.done.includes(replica));
  await until(async()=>(await text(target)).includes('Перенос отмечен'));
  assert(!(await text(target)).includes(hint));
  if(connected) {
    const mapping={title:'name:f_Name3',title2:'-',title3:'name:f_Name'};
    assert.ok((await mapSite(replica,true,mapping)).ok);
    await switchUser('employee');
    await team.evaluate(origin=>chrome.storage.local.set({['changeFields:'+origin]:{title:'-'}}),replica);
    await teamSend({op:'install',origins:[replica],write:false});
    assert.deepEqual((await store(replica)).changeFields,mapping);
    assert.ok((await mapSite(replica,true,{})).error);
    assert.ok((await mapSite(replica,false,{})).error);
    await target.bringToFront();
    const r=await position(target);
    if(!(await text(target)).includes('Подробнее · 1С 007')) await target.mouse.click(r.x,r.y);
    await clickCloudButton(target,'Подробнее · 1С 007');
    await until(async()=>(await text(target)).includes('Поля настроены владельцем'));
    assert.match(await text(target),/Название: А-1201 Модель/);
    await worker.evaluate(origin=>globalThis.publishTestButton(origin,'button.btn-sm',{title:'name:f_Name',title2:'-',title3:'name:f_Name3'}),replica);
    await teamSend({op:'syncTeam'});
    await until(async()=>(await text(target)).includes('Название: Модель А-1201'));
    assert.equal((await store(replica)).team.write,false);
    console.log('Owner-only field publication, employee template install and live mapping updates passed');
  }
  assert((await send({op:'clearChanges'})).ok);
  assert.equal((await changes()).length,0);
  await original.close();
  await target.close();
  console.log('Local edits, create, merge, HTML, dimensions, ignored photos, exact code, matching and clear passed');
  }
  const future = '2.10.0';
  await popup.evaluate(version=>chrome.storage.local.set({release:{channel:'stable',version,notes:'Проверка',checked:Date.now()}}),future);
  await until(async()=>(await text(b)).includes(future));
  const next=ctx.waitForEvent('page',{timeout:3500});
  await popup.locator('#release').click({timeout:3000});
  const details=await next;
  await details.waitForSelector('#help:not([hidden])',{timeout:3500});
  assert(await details.locator('#install').isHidden());
  assert((await details.locator('#link').getAttribute('href')).endsWith('/tag/v'+future));
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({...manifest,version_name:undefined,version:future}));
  await details.reload();
  await details.waitForSelector('#install:not([hidden])',{timeout:3500});
  const restarted=ctx.waitForEvent('serviceworker',{predicate:w=>w.url().endsWith('/worker.js'),timeout:6000}).catch(()=>null);
  const popupURL=popup.url();
  await details.locator('#install').click({timeout:3000,noWaitAfter:true}).catch(e=>{
    if(!e.message.includes('closed')) throw e;
  });
  await restarted;
  const after = await ctx.newPage();
  await after.goto(popupURL);
  await until(async()=> (await after.locator('#version').textContent()).includes(future));
  assert.equal(await after.evaluate(()=>chrome.runtime.getManifest().version),future);
  assert.equal(await after.evaluate(async()=> (await chrome.storage.local.get('site:https://b.example'))['site:https://b.example'].last.value),25);
  assert.deepEqual(errors,[]);
  console.log('Tests passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:3}));
