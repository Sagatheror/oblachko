const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync:exec}=require('node:child_process');
const base=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const {version,version_name:label}=require('../extension/manifest.json');
const zip=path.join(base,`oblachko-${version}.zip`);
const setup=path.join(base,`Oblachko-Setup-${version}.exe`);
const root=fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.OBL_TEMP||os.tmpdir(),'Облачко тест ')));
const target=path.join(root,'extension'),test=path.join(root,'test.exe');
const csc=path.join(process.env.WINDIR,'Microsoft.NET','Framework','v4.0.30319','csc.exe');
async function browser() {
  const {chromium}=require(process.env.PW||'playwright-core');
  // Use a temporary profile. For release verification install the preceding
  // public ZIP and use its actual helper and GitHub release check.
  const manifest=path.join(target,'manifest.json');
  const prior=process.env.OBL_PREVIOUS;
  const rollbackOnly=process.argv.includes('--rollback');
  const release=process.env.OBL_RELEASE||'1.8.0';
  const previousVersion=process.env.OBL_PREVIOUS_VERSION||'1.8.0';
  let helper=setup;
  if(prior) {
    const previous=path.resolve(prior);
    if(!rollbackOnly) {
      fs.rmSync(target,{recursive:true});
      exec('tar',['-xf',path.join(previous,`oblachko-${previousVersion}.zip`),'-C',root,'extension']);
    }
    helper=path.join(previous,`Oblachko-Setup-${previousVersion}.exe`);
  } else {
    const old=JSON.parse(fs.readFileSync(manifest,'utf8'));
    old.version='1.5.0';
    fs.writeFileSync(manifest,JSON.stringify(old));
  }
  const id=exec(test,['register',root,helper],{encoding:'utf8'}).trim();
  const ctx=await chromium.launchPersistentContext(path.join(root,'profile'),{
    executablePath:'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe',
    headless:true,ignoreDefaultArgs:['--disable-extensions','--disable-component-extensions-with-background-pages'],
    args:[`--load-extension=${target}`,'--no-default-browser-check','--enable-unsafe-extension-debugging']
  });
  try {
    const ep=await ctx.newPage();
    await ep.goto('chrome://extensions/');
    const dev=ep.locator('extensions-toolbar').getByRole('switch');
    if(!await dev.isChecked({timeout:4000})) await dev.click({timeout:4000});
    if(!ctx.serviceWorkers().some(w=>w.url().includes(id))) {
      const session=await ctx.browser().newBrowserCDPSession();
      const loaded=await session.send('Extensions.loadUnpacked',{path:target});
      assert.equal(loaded.id,id);
    }
    const p=await ctx.newPage();
    p.setDefaultTimeout(10000);
    const url=`chrome-extension://${id}/updates.html`;
    await p.goto(url);
    const status=await p.evaluate(()=>chrome.runtime.sendNativeMessage('ru.oblachko.update.'+chrome.runtime.id,{op:'status'}));
    assert.equal(status.ok,true);
    assert.equal(status.version,rollbackOnly?version:prior?previousVersion:'1.5.0');
    console.log('Native messaging connected');
    const upgrade=prior && release===version;
    if(upgrade) await p.evaluate(()=>chrome.storage.local.set({
      appearance:{mode:'dark',accent:'teal'},
      'changeFields:https://example.org':{title:'name:f_Name'},
      cardChanges:[{code:'001',origin:'https://example.org',items:{title:{before:'Было',after:'Стало',done:[]},photos:{after:'old.png',done:[]}}}]
    }));
    await p.evaluate(async version=>{
      await chrome.storage.local.set({'site:https://example.org':{rows:[{name:'Test',list:[30]}],source:'https://test.example'},
        ...(version?{release:{version,checked:Date.now()}}:{})});
    },prior?null:release);
    if(rollbackOnly) return await checkRollback(p);
    await p.reload();
    if(process.env.OBL_CHANNEL) await p.selectOption('#channel',process.env.OBL_CHANNEL);
    else if(prior) await p.click('#check');
    await p.locator('#install').waitFor();
    if(upgrade) {
      assert.equal(await p.inputValue('#channel'),label?'beta':'stable');
      assert((await p.innerText('#title')).includes(label||version));
    }
    assert(await p.locator('#setup').isHidden());
    function restarting() {
      return ctx.waitForEvent('serviceworker',{predicate:w=>w.url()===`chrome-extension://${id}/worker.js`,timeout:60000}).catch(()=>null);
    }
    const installedWorker=restarting();
    const closed=p.waitForEvent('close',{timeout:60000});
    await p.click('#install',{noWaitAfter:true}).catch(e=>{if(!p.isClosed())throw e;});
    await Promise.race([closed,p.waitForSelector('#error:visible',{timeout:60000}).then(async()=>{
      throw Error(await p.textContent('#error'));
    }).catch(e=>{if(!p.isClosed()) throw e;})]);
    assert.equal(JSON.parse(fs.readFileSync(manifest)).version,release);
    assert(await installedWorker,'Worker did not restart after installation');
    const next=await ctx.newPage();
    await next.goto(url);
    assert.equal(await next.evaluate(()=>chrome.runtime.getManifest().version),release);
    if(upgrade) {
      await next.waitForFunction(async()=>!(await chrome.storage.local.get('cardChanges')).cardChanges[0].items.photos);
      const state=await next.evaluate(()=>chrome.storage.local.get(['cardChanges','changeFields:https://example.org','release']));
      assert.equal(state.cardChanges[0].items.title.after,'Стало');
      assert.equal(state['changeFields:https://example.org'].title,'name:f_Name');
      assert.equal(state.release.channel,label?'beta':'stable');
    }
    assert.deepEqual(await next.evaluate(async()=>(await chrome.storage.local.get('site:https://example.org'))['site:https://example.org']),
      {rows:[{name:'Test',list:[30]}],source:'https://test.example'});
    console.log('GitHub ZIP, automatic restart and storage preservation passed:',release);
    if(upgrade && label) {
      const stableVersion=process.env.OBL_STABLE_VERSION||previousVersion;
      await next.waitForSelector('html[data-theme=dark][data-accent=teal]');
      await next.selectOption('#channel','stable');
      await next.waitForSelector('#install:visible',{timeout:30000});
      assert((await next.innerText('#title')).includes('Возврат на '+stableVersion));
      const restoredWorker=restarting();
      const closed=next.waitForEvent('close',{timeout:60000});
      await next.click('#install',{noWaitAfter:true}).catch(e=>{if(!next.isClosed())throw e;});
      await closed;
      assert(await restoredWorker,'Worker did not restart after beta restore');
      const stable=await ctx.newPage();
      await stable.goto(url);
      assert.equal(await stable.evaluate(()=>chrome.runtime.getManifest().version),stableVersion);
      const state=await stable.evaluate(()=>chrome.storage.local.get(null));
      assert.equal(state.release.channel,'stable');
      assert.equal(state.cardChanges[0].items.title.after,'Стало');
      assert.equal(state['changeFields:https://example.org'].title,'name:f_Name');
      assert.equal(state['site:https://example.org'].rows[0].name,'Test');
      assert.deepEqual(state.appearance,{mode:'dark',accent:'teal'});
      console.log('Beta restore and storage preservation passed:',stableVersion);
    } else if(upgrade) await checkRollback(next);
    async function checkRollback(next) {
      await next.click('#recovery summary');
      await next.waitForSelector('#recoverySetup:visible');
      assert((await next.getAttribute('#recoverySetup','href')).includes(`Setup-${version}.exe`));
      assert(await next.isHidden('#rollback'));
      exec(test,['register',root,setup]);
      await next.goto(url+'?new-helper');
      await next.click('#recovery summary');
      await next.waitForSelector('#rollback:visible');
      next.once('dialog',d=>d.dismiss());
      await next.click('#rollback');
      assert.equal(JSON.parse(fs.readFileSync(manifest)).version,release);
      next.once('dialog',d=>d.accept());
      const rolled=next.waitForEvent('close',{timeout:15000});
      const restoredWorker=restarting();
      await next.click('#rollback',{noWaitAfter:true}).catch(e=>{if(!next.isClosed())throw e;});
      await rolled;
      assert(await restoredWorker,'Worker did not restart after rollback');
      const restored=await ctx.newPage();
      await restored.goto(url);
      assert.equal(await restored.evaluate(()=>chrome.runtime.getManifest().version),'2.0.2');
      const data=await restored.evaluate(()=>chrome.storage.local.get(null));
      assert.equal(data.cardChanges[0].items.title.after,'Стало');
      assert.equal(data['changeFields:https://example.org'].title,'name:f_Name');
      assert.deepEqual(data['site:https://example.org'].rows,[{name:'Test',list:[30]}]);
      console.log('Older helper fallback, cancel, explicit rollback to 2.0.2 and storage passed');
    }
  } finally { await ctx.close(); }
}
async function run() {
  exec(csc,['/nologo','/codepage:65001','/out:'+test,'/main:Tests','/resource:'+zip+',release.zip','/r:System.Web.Extensions.dll',
    '/r:System.IO.Compression.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll',
    ...['Setup.cs','Updater.cs','Tests.cs'].map(f=>path.join(__dirname,f))],{stdio:'inherit'});
  exec(test,['test',root,zip,setup],{stdio:'inherit'});
  if(process.argv.includes('--preview')) exec(test,['preview',base,path.resolve(__dirname,'../extension')],{stdio:'inherit'});
  if(process.argv.includes('--browser')) await browser();
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(fs.existsSync(path.join(root,'Updater'))) exec(test,['remove',root],{stdio:'inherit'});
  fs.rmSync(root,{recursive:true,force:true,maxRetries:5});
});
