// One holiday season, using the local calendar of the browser.
(() => {
  const start=new Date(2026,11,1).getTime(),end=new Date(2027,1,1).getTime();
  const active=(at=Date.now())=>at>=start && at<end;

  function decorate(parent) {
    parent.querySelector('.winter-hat')?.remove();
    if(!active()) return;
    const make=(root,tag,attributes)=>{
      const el=root.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [key,value] of Object.entries(attributes)) el.setAttribute(key,value);
      root.append(el);
      return el;
    };
    const svg=make(parent,'svg',{viewBox:'0 0 68 46',class:'winter-hat','aria-hidden':'true'});
    Object.assign(svg.style,{position:'absolute',width:'66%',height:'auto',left:'3%',top:'-34%',
      pointerEvents:'none',stroke:'none',filter:'drop-shadow(0 1px 1.5px #24447540)'});
    const defs=make(svg,'defs',{});
    function gradient(id,colors,attrs) {
      const g=make(defs,'linearGradient',{id,...attrs});
      colors.forEach((color,i)=>make(g,'stop',{offset:i/(colors.length-1),'stop-color':color}));
      return `url(#${id})`;
    }
    const red=gradient('cap-red',['#980f34','#df163c','#ff5856','#f8273d','#ab0a30'],{x2:'.92',y2:'.36'});
    const fur=gradient('cap-fur',['#fff','#fff','#eaf3ff','#b3c9f0'],{x2:'.12',y2:'1'});
    make(svg,'path',{d:'M8 28Q10 10 24 5C42 -2 53 7 61 24L24 37Q21 27 23 19Q15 20 12 30Z',fill:red});
    make(svg,'path',{d:'M13 21Q19 11 31 11Q23 15 24 29L22 24L23 19Q19 18 13 21',fill:'#93092b',opacity:'.48'});
    make(svg,'path',{d:'M28 9Q41 2 50 14Q39 7 28 9',fill:'#ffaea2',opacity:'.65'});
    make(svg,'path',{d:'M20 31Q24 27 29 27Q35 23 40 23Q46 20 51 21Q62 18 65 24Q68 33 58 34Q53 36 49 35Q44 38 39 38Q34 42 29 41Q20 46 18 38Q17 34 20 31Z',fill:fur});
    make(svg,'circle',{cx:10,cy:30,r:9,fill:fur});
    make(svg,'circle',{cx:8,cy:27,r:4,fill:'#fff'});
  }
  function watch(parent,onChange) {
    let timer;
    function refresh() {
      clearTimeout(timer);
      decorate(parent);
      onChange?.();
      const now=Date.now();
      if(now<end) timer=setTimeout(refresh,Math.min(86400000,(now<start?start:end)-now+1));
    }
    refresh();
    return ()=>clearTimeout(timer);
  }
  globalThis.CloudHoliday={active,decorate,watch};
})();
