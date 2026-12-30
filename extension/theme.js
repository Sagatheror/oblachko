// Shared between extension pages, the isolated card panel and its detached window.
(() => {
  if(globalThis.CloudTheme) return;
  const modes={system:'Системная',light:'Светлая',dark:'Тёмная',pastel:'Пастельная',glass:'Стеклянная'};
  const accents={
    blue:['Синий','#3159cc','#9dbbff'],teal:['Бирюзовый','#076c66','#67dece'],
    violet:['Фиолетовый','#7041bb','#c6a9ff'],rose:['Розовый','#b3316d','#ff9fca'],
    amber:['Янтарный','#9c4e0a','#ffbb77']
  };
  const scheme=matchMedia('(prefers-color-scheme: dark)');
  const storage=globalThis.chrome?.storage;
  const subscribers=new Set();
  let mode='system',accent='blue',revision=0;
  function apply(root) {
    const dark=mode==='dark' || (mode==='system' && scheme.matches);
    const pastel=mode==='pastel',glass=mode==='glass';
    const [,base,light]=accents[accent];
    const vars={
      ink:dark?'#eff4ff':'#192944',muted:dark?'#b4c2db':'#536581',
      bg:dark?'#101724':pastel?'#f9f3fb':glass?'#daeafb':'#f3f6fc',
      surface:dark?'#1c2639':pastel?'#fffbfe':'#fff',
      panel:glass?'#ffffffdd':'var(--surface)',blur:glass?'blur(18px) saturate(135%)':'none',
      line:dark?'#38465f':pastel?'#eadbec':glass?'#ffffff':'#dce4f1',
      accent:dark?light:base,primary:base,
      soft:`color-mix(in srgb,var(--accent) ${dark?16:9}%,var(--surface))`,
      wash:`color-mix(in srgb,var(--accent) ${dark?24:16}%,var(--surface))`,
      good:dark?'#76dfbc':'#087155',positive:dark?'#153b39':'#e0f6ed',
      amber:dark?'#ffcc89':'#90450a',caution:dark?'#443126':'#fff1db',
      danger:dark?'#ffacb4':'#ac3047',negative:dark?'#4f2b39':'#ffe6e9',
      violet:dark?'#ceb1ff':'#7746b2',lilac:dark?'#382f54':'#f1eafe',
      sky:pastel?'#f6dced':glass?'#a7d8ff':'var(--wash)',
      glow:pastel?'#d9f1eb':glass?'#e7c9fa':'var(--soft)',
      shadow:dark?'#02081a38':'#304a7910'
    };
    root.dataset.theme=mode;
    root.dataset.accent=accent;
    root.style.colorScheme=dark?'dark':'light';
    for(const [key,value] of Object.entries(vars)) root.style.setProperty('--'+key,value);
  }
  function refresh() { for(const fn of subscribers) fn(); }
  function load(value) {
    revision++;
    mode=typeof value?.mode==='string' && Object.hasOwn(modes,value.mode)?value.mode:'system';
    accent=typeof value?.accent==='string' && Object.hasOwn(accents,value.accent)?value.accent:'blue';
    refresh();
  }
  function watch(fn) {
    subscribers.add(fn);
    fn();
    return ()=>subscribers.delete(fn);
  }
  scheme.addEventListener('change',()=>{if(mode==='system') refresh();});
  if(storage) {
    storage.onChanged.addListener((changes,area)=>{
      if(area==='local' && changes.appearance) load(changes.appearance.newValue);
    });
    storage.local.get('appearance').then(data=>{if(!revision) load(data.appearance);}).catch(()=>{});
  }
  function controls(box) {
    const choices=[];
    const error=document.createElement('p');
    error.setAttribute('role','alert');
    function group(label,values,key) {
      const field=document.createElement('fieldset'),title=document.createElement('legend');
      title.textContent=label;
      field.append(title);
      for(const [id,value] of Object.entries(values)) {
        const button=document.createElement('button');
        button.type='button';
        if(key==='mode') {
          button.dataset.mode=id;
          button.textContent=value;
        } else {
          button.dataset.color=id;
          button.title=value[0];
          button.setAttribute('aria-label',value[0]);
          button.style.setProperty('--sample',value[1]);
        }
        button.onclick=async()=>{
          error.textContent='';
          try {await storage.local.set({appearance:{mode,accent,[key]:id}});}
          catch {error.textContent='Не удалось сохранить оформление. Открой меню заново.';}
        };
        field.append(button);
        choices.push(()=>button.setAttribute('aria-pressed',String((key==='mode'?mode:accent)===id)));
      }
      box.append(field);
    }
    group('Тема',modes,'mode');
    group('Цвет кнопок',accents,'accent');
    box.append(error);
    watch(()=>choices.forEach(sync=>sync()));
  }
  globalThis.CloudTheme={watch,apply};
  // Never apply extension styles to a merchant's document.
  if(location.protocol==='chrome-extension:' || (location.protocol==='file:' && !storage)) {
    watch(()=>apply(document.documentElement));
    const box=document.querySelector('[data-appearance]');
    if(box) controls(box);
  }
})();
