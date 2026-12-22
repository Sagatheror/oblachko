const path = require('path'), fs = require('fs'), os = require('os');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PW || 'playwright-core');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'obl-test-'));
const profile = path.join(temp,'profile');
const dir = path.join(temp,'extension');
fs.cpSync(path.join(__dirname,'extension'),dir,{recursive:true});
const manifest = require(path.join(dir,'manifest.json'));
manifest.host_permissions = ['https://a.example/*','https://b.example/*'];
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest));
const exe = process.argv.includes('--edge') ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' : 'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
async function run(){
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath:exe, headless: !process.env.GUI,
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
    await demo.waitForFunction(()=>document.documentElement.lastElementChild.offsetHeight>120 && document.documentElement.lastElementChild.offsetHeight<300,null,{timeout:3500});
    assert((await demoText()).includes('Проверь наценку'));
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
    await exercise(ctx,page);
  } finally {await ctx.close();}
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
  const store = (origin)=>popup.evaluate(async origin=>(await chrome.storage.local.get('site:'+origin))['site:'+origin],origin);
  async function until(fn) {
    const start = Date.now();
    while(!await fn()) {
      if (Date.now()-start>3500) throw Error('timeout '+fn.toString()+errors);
      await new Promise(resolve=>setTimeout(resolve,70));
    }
  }
  const sessions=new Map();
  async function text(p){
    if(!sessions.has(p))sessions.set(p,await ctx.newCDPSession(p));
    return (await sessions.get(p).send('Accessibility.getFullAXTree')).nodes.map(n=>n.name?.value).filter(Boolean).join(' ');
  }
  async function setup(origin) {
    const p = await ctx.newPage();
    await p.goto(origin+'/edit/123');
    await popup.evaluate(async origin=>{
      const tab = (await chrome.tabs.query({})).find(t=>t.url?.startsWith(origin));
      await chrome.scripting.executeScript({target:{tabId:tab.id},files:['core.js','releases.js','page.js']});
      await chrome.tabs.sendMessage(tab.id,{op:'pick'});
    },origin);
    for (const selector of ['select','input[name=markup]','input[name=code]','button']) {
      const r=await p.locator(selector).first().boundingBox();
      await p.mouse.click(r.x+8,r.y+8);
    }
    assert(!await p.evaluate(()=>window.saved));
    await until(async()=>!!(await store(origin))?.config);
    await until(async()=> (await text(p)).includes('Обучение'));
    return p;
  }
  const a=await setup(originA);
  await a.locator('#submit').click();
  await until(async()=>(await store(originA))?.last?.code==='00127');
  const b=await setup(originB);
  const send = async payload=>popup.evaluate(p=>chrome.runtime.sendMessage(p),payload);
  assert((await send({op:'source',origin:originB,source:originA})).ok);
  await b.goto(originB+'/edit/456');
  await b.locator('select').selectOption({label:'Восток'});
  await b.locator('[name=markup]').fill('25');
  await until(async()=> (await text(b)).includes('Копия отличается'));
  assert((await text(b)).includes('В оригинале: Авиатор'));
  assert((await text(b)).includes('В оригинале: 30 %'));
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
  await popup.locator('#check').click();
  await until(async()=>await popup.locator('#check').isEnabled());
  const live = await popup.evaluate(async()=> (await chrome.storage.local.get('release')).release);
  console.log('Live check:',live);
  const future = '2.10.0';
  await popup.evaluate(version=>chrome.storage.local.set({release:{version,notes:'Проверка',checked:Date.now()}}),future);
  await until(async()=>(await text(b)).includes(future));
  const next=ctx.waitForEvent('page',{timeout:3500});
  await popup.locator('#release').click({timeout:3000});
  const details=await next;
  await details.waitForSelector('#help:not([hidden])',{timeout:3500});
  assert(await details.locator('#install').isHidden());
  assert((await details.locator('#link').getAttribute('href')).endsWith('/tag/v'+future));
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({...manifest,version:future}));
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
