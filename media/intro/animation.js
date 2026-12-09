(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
  const ease = x => { const p=clamp(x);return p*p*p*(p*(p*6-15)+10); };
  const ramp = (t,start,duration) => ease((t-start)/duration);
  const show = (el,alpha) => {el.style.opacity=clamp(alpha);el.style.visibility=alpha>.001?'visible':'hidden';};
  const svg = (name,attrs,parent) => {
    const el=document.createElementNS('http://www.w3.org/2000/svg',name);
    Object.entries(attrs).forEach(([key,value])=>el.setAttribute(key,value));parent.append(el);return el;
  };
  const chapters=[
    {start:4.5,end:13.5,label:'01 / 附近房源',title:'你想住的地方，<br><em>附近有什么房？</em>',body:'房源直接落在地图上。<br>位置与远近，一眼就明白。'},
    {start:13.5,end:23,label:'02 / 合区找房',title:'跨过区界，<br><em>好房一起看。</em>',body:'选择同一城市的多个区县，<br>把两边的房源放在一起比较。'},
    {start:23,end:32,label:'03 / 地铁展示',title:'点亮地铁，<br><em>出行更直观。</em>',body:'线路、站点与房源同图展示。<br>看房时，也看清周边地铁。'}
  ];
  let seed=4917;
  const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let y=-30;y<600;y+=68)for(let x=-30;x<1250;x+=68){
    if((x>940&&x<1110)||(x<240&&y>370)||random()<.22)continue;
    svg('rect',{x:x+9,y:y+8,width:22+random()*22,height:20+random()*21,rx:2,opacity:.4+random()*.25,class:'building'},$('buildings'));
  }
  for(let y=-70;y<640;y+=68)svg('path',{d:`M-60 ${y}Q500 ${y-50} 1300 ${y+30}`,class:'road-minor'},$('roads'));
  for(let x=-40;x<1280;x+=85)svg('path',{d:`M${x} -100Q${x+58} 250 ${x-20} 660`,class:'road-minor'},$('roads'));
  for(const d of ['M-60 170Q470 130 700 210T1280 170','M-60 430Q450 330 700 390T1280 430','M310 -60Q360 250 330 640','M826 -70Q760 270 850 650']){
    svg('path',{d,class:'road-edge'},$('roads'));svg('path',{d,class:'road-major'},$('roads'));
  }
  const colors=['#bf9df8','#ff8e9d','#ffdb8b'];
  const pinData=[
    [388,226,0,false],[208,276,1,false],[310,321,2,false],[480,110,0,false],
    [603,190,1,false],[595,465,0,false],[160,468,2,false],[443,465,1,false],
    [765,258,0,true],[887,240,2,true],[1080,412,1,true],[816,482,0,true],[724,91,2,true]
  ];
  const pins=pinData.map(([x,y,type,neighbor],i)=>{
    const group=svg('g',{},$('rental-pins'));
    svg('circle',{cx:x,cy:y,r:15,fill:colors[type],opacity:.12},group);
    const dot=svg('circle',{cx:x,cy:y,r:6.5,fill:colors[type],stroke:'#e9f5ff','stroke-width':1,'data-map-safe':`rental-${i}`},group);
    return {group,dot,x,y,type,neighbor,index:i};
  });
  const routes=[
    {color:'#f28ab0',label:'A',points:[[170,130],[430,175],[670,130],[850,160],[1060,125]]},
    {color:'#76dfba',label:'B',points:[[250,440],[400,400],[710,440],[890,350],[1050,300]]}
  ].map((line,index)=>{
    const group=svg('g',{},$('metro-network'));
    const path=svg('path',{d:line.points.map(([x,y],i)=>`${i?'L':'M'}${x} ${y}`).join(' '),stroke:line.color,class:'metro-path'},group);
    const length=path.getTotalLength();path.style.strokeDasharray=length;
    const stations=line.points.map(([x,y],i)=>{
      const g=svg('g',{},group);
      svg('circle',{cx:x,cy:y,r:8,fill:'#102b3b',stroke:line.color,'stroke-width':3},g);
      const text=svg('text',{x:x,y:y-23,'text-anchor':'middle',class:'station-name','data-map-safe':`station-${index}-${i}`},g);
      text.textContent=`站点 ${line.label}${i+1}`;return g;
    });return {group,path,length,stations};
  });
  const districtGroup=$('district-shapes');
  districtGroup.setAttribute('transform','translate(265 5) scale(.63)');
  window.PROMO_MAPS.hangzhou.forEach(f=>{
    svg('path',{d:f.d,class:'district-shape','data-code':f.code},districtGroup);
  });
  const duration=36;
  let lastChapter=-1;
  function renderAt(seconds){
    const t=clamp(seconds,0,duration);
    const intro=t<4.5?1-ramp(t,4.08,.42):0;
    const demo=t>=4.5&&t<32?ramp(t,4.5,.42)*(1-ramp(t,31.6,.4)):0;
    const outro=t>=32?ramp(t,32,.45):0;
    show($('intro'),intro);show($('demo'),demo);show($('outro'),outro);
    const chapter=t<13.5?0:t<23?1:2,c=chapters[chapter];
    if(chapter!==lastChapter){
      $('eyebrow').textContent=c.label;$('headline').innerHTML=c.title;$('description').innerHTML=c.body;
      $('chapter-number').textContent=String(chapter+1).padStart(2,'0');lastChapter=chapter;
    }
    const sectionAlpha=ramp(t,c.start,.35)*(1-ramp(t,c.end-.35,.35));
    show($('narrative'),sectionAlpha);show(document.querySelector('.map-panel'),sectionAlpha);
    show($('nearby-note'),chapter===0?1-ramp(t,9.4,.3):0);
    show($('listing-detail'),chapter===0?ramp(t,9.75,.35):0);
    show($('merge-control'),chapter===1?1:0);
    show($('metro-control'),chapter===2?1:0);
    const selecting=chapter===1&&t<19.2;
    show($('district-map'),selecting?1-ramp(t,18.75,.4):0);
    show($('street-map'),chapter===1?(t>=19.2?ramp(t,19.2,.45):0):1);
    districtGroup.querySelectorAll('path').forEach(p=>p.classList.toggle('selected',p.dataset.code==='330106'||p.dataset.code==='330110'&&t>=16.3));
    $('select-west').classList.add('selected');
    $('select-north').classList.toggle('selected',t>=16.3);
    $('select-north').textContent=t>=16.3?'✓ 余杭区':'＋ 余杭区';
    $('selection-count').textContent=t>=16.3?'已选 2 个区县':'已选 1 个区县';
    $('merge-confirm').classList.toggle('ready',t>=16.3);
    $('merge-confirm').textContent=t>=19.2?'✓ 已合区':'一起看房 →';
    const merged=t>=19.2;
    pins.forEach((pin,i)=>{
      const enter=pin.neighbor?(merged?ramp(t,19.3+(i-8)*.17,.7):0):ramp(t,5.3+i*.14,.65);
      show(pin.group,enter);
    });
    const selected=chapter===0?ramp(t,9.75,.25):0;
    show($('selected-ring'),selected);$('selected-ring').setAttribute('r',19+Math.sin(t*3)*2);
    $('neighbor-tint').setAttribute('opacity',merged?.075:.015);
    $('district-edge').setAttribute('stroke-opacity',merged?.38:.8);
    routes.forEach((line,i)=>{
      const draw=ramp(t,24.35+i*.45,2.15);
      show(line.group,draw>0?1:0);line.path.style.strokeDashoffset=line.length*(1-draw);
      line.stations.forEach((station,j)=>show(station,ramp(t,24.4+i*.45+j*.44,.25)));
    });
    $('metro-switch').classList.toggle('on',t>=24.35);
    $('map-title').textContent=chapter===0?'杭州 · 西湖区':selecting?'杭州 · 选择区县':'杭州 · 西湖区 + 余杭区';
    $('map-state').textContent=chapter===0?'附近房源':chapter===1?(selecting?'选择范围':'合区浏览'):'地铁图层';
    $('map-caption').textContent=chapter===0?(t>=9.75?'点击光点，左侧查看房源详情':'光点就是房源，先看清周边位置'):chapter===1?(selecting?'点选西湖区、余杭区 → 一起看房':'同一张地图，两边房源一起比较'):'房源与地铁同图展示 · 站点连线示意';
    show(document.querySelector('.rental-legend'),selecting?0:1);
    document.querySelectorAll('.steps span').forEach((el,i)=>el.classList.toggle('active',i===chapter));
    $('time-readout').textContent=`00:${Math.floor(t).toString().padStart(2,'0')} / 00:36`;
    $('seek').value=t;
    return {seconds:t,duration,chapter,camera:{x:0,y:0,z:1}};
  }
  window.renderAt=renderAt;window.PROMO_DURATION=duration;window.PROMO_PLAYBACK_RATE=1;

  // Validate independent text/card boxes at every exported frame. Parent-child
  // containment is intentional; no two visible peer content boxes may collide.
  window.validateLayout=()=>{
    const problems=[];
    const visible=el=>{
      for(let p=el;p&&p!==document.body;p=p.parentElement){
        const s=getComputedStyle(p);if(s.visibility==='hidden'||s.display==='none'||Number(s.opacity)<.02)return false;
      }return true;
    };
    for(const selector of ['[data-safe]','[data-map-safe]']){
      const elements=[...document.querySelectorAll(selector)].filter(visible).map(el=>({el,name:el.dataset.safe||el.dataset.mapSafe,r:el.getBoundingClientRect()}));
      for(let i=0;i<elements.length;i++){
        const a=elements[i];
        if(a.r.left<-1||a.r.top<-1||a.r.right>1921||a.r.bottom>1081)problems.push('Outside frame: '+a.name);
        for(let j=i+1;j<elements.length;j++){
          const b=elements[j];
          if(a.el.contains(b.el)||b.el.contains(a.el))continue;
          if(Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left)>1&&Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top)>1)problems.push('Overlap: '+a.name+' / '+b.name);
        }
      }
    }
    const introVisible=visible($('intro')),demoVisible=visible($('demo')),outroVisible=visible($('outro'));
    if([introVisible,demoVisible,outroVisible].filter(Boolean).length>1)problems.push('Full-screen scenes overlap');
    return problems;
  };
  const exporting=new URLSearchParams(location.search).has('export');
  if(exporting)document.body.classList.add('exporting');
  const resize=()=>{$('film').style.transform=`scale(${Math.min(innerWidth/1920,innerHeight/1080)})`;};
  addEventListener('resize',resize);resize();
  const music=exporting?null:new Audio('output/soundtrack-v7.wav');
  let paused=exporting,time=0,last=performance.now();
  $('toggle').onclick=()=>{
    if(time>=duration){time=0;paused=true;renderAt(time);}
    paused=!paused;last=performance.now();
    if(music){music.currentTime=time;if(paused)music.pause();else music.play().catch(()=>{});}
  };
  $('seek').oninput=e=>{time=Number(e.target.value);paused=true;renderAt(time);if(music){music.pause();music.currentTime=time;}};
  function tick(now){
    if(!paused){time=Math.min(duration,time+(now-last)/1000);renderAt(time);if(time>=duration){paused=true;music?.pause();}}
    last=now;requestAnimationFrame(tick);
  }
  renderAt(0);if(!exporting)requestAnimationFrame(tick);
})();
