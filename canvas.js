(()=>{
 'use strict';
 const canvas=document.querySelector('#sheet'),ctx=canvas.getContext('2d'),status=document.querySelector('#status'),save=document.querySelector('#save');
 // Version the coordinates using a reserved ID prefix; the worker accepts hexadecimal UUID-shaped IDs.
 const WALL_V2_PREFIX='a9f1c2d3-',WALL_V3_PREFIX='b8e2d4c6-';
 const uuid=()=>{const raw=typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(18)),b=>b.toString(16).padStart(2,'0')).join('');return WALL_V3_PREFIX+raw.slice(9);};
 const API=document.querySelector('meta[name="canvas-api"]').content;
 let color='#252525',shared=[],draft=[],active=null,pointer=null,sheet=null,cursor=0,nextReset=0,clockOffset=0,pending=null,saving=false,syncing=false,resetTimer;
 const overview=document.querySelector('#overview'),hint=document.querySelector('#view-hint');
 let zoom=1,viewX=0,viewY=0,viewMode='overview',centerX=.5,centerY=.5;const PAPER_RATIO=1,AREA_SCALE=Math.SQRT2*2;
 const wall=document.querySelector('#wall'),instruction=document.querySelector('#wall-instruction'),intro=document.querySelector('#gesture-intro');
 const INTRO_KEY='youmore.wall.expandedIntro.v1';let introSeen=false,introTimer=0;
 try{introSeen=localStorage.getItem(INTRO_KEY)==='1';}catch{}
 function dismissIntro(){clearTimeout(introTimer);if(intro)intro.hidden=true;}
 function maybeShowIntro(){if(introSeen||!intro)return;introSeen=true;try{localStorage.setItem(INTRO_KEY,'1');}catch{}intro.hidden=false;introTimer=setTimeout(dismissIntro,4700);}
 
 const fingers=new Map();let gesture=null;const TAP_DISTANCE=6;
 const centroid=()=>{const p=[...fingers.values()];return [p.reduce((n,v)=>n+v.x,0)/p.length,p.reduce((n,v)=>n+v.y,0)/p.length];};
 function pan(dx,dy){const r=canvas.getBoundingClientRect(),w=r.width*zoom,h=w/PAPER_RATIO;centerX=viewX+r.width/(2*w)-dx/w;centerY=viewY+r.height/(2*h)-dy/h;layoutView(r);render();}
 function cancelStroke(){active=null;pointer=null;render();}
 function layoutView(r){
  if(viewMode==='overview'){zoom=1;viewX=0;viewY=0;return;}
  zoom=Math.max(3.2,PAPER_RATIO*r.height/r.width*1.08,2800/r.width);
  const w=1/zoom,h=r.height/(r.width*zoom/PAPER_RATIO);
  viewX=Math.max(0,Math.min(1-w,centerX-w/2));viewY=Math.max(0,Math.min(1-h,centerY-h/2));
 }
 function setView(mode,center=null){
  if(active)end();if(center){centerX=center[0];centerY=center[1];}
  const changed=viewMode!==mode;viewMode=mode;wall.classList.toggle('overview',mode==='overview');
  if(instruction)instruction.hidden=mode!=='overview';
  if(mode==='overview')dismissIntro();else if(changed)maybeShowIntro();
  canvas.setAttribute('aria-label',mode==='overview'?'壁全体。描きたい場所をタップすると拡大します。':'共有の壁。タップで全体表示。指1本で描き、2本で移動。');
  overview.textContent=mode==='overview'?'描く':'全体';
  overview.setAttribute('aria-label',mode==='overview'?'描画に戻る':'壁全体を見る');
  overview.setAttribute('aria-pressed',String(mode==='overview'));
  hint.textContent=mode==='overview'?'描きたい場所をタップ。':'指1本で描く、2本で移動、タップで全体。';
  size();
 }
 overview.addEventListener('click',()=>setView(viewMode==='overview'?'draw':'overview'));
 canvas.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();setView(viewMode==='overview'?'draw':'overview');}if(viewMode==='draw'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();pan(e.key==='ArrowLeft'?100:e.key==='ArrowRight'?-100:0,e.key==='ArrowUp'?100:e.key==='ArrowDown'?-100:0);}if(e.key==='Escape'){e.preventDefault();setView(viewMode==='overview'?'draw':'overview');}});
 const pointCount=()=>draft.reduce((n,s)=>n+s.points.length,0)+(active?.points.length||0);
 function controls(){save.disabled=saving||sheet===null||(!draft.length&&!pending);document.querySelector('#undo').disabled=saving||!!pending||!draft.length;document.querySelector('#clear').disabled=saving||!!pending||!draft.length;}
 // Keep existing 3:1 and 2:1 drawings in their original aspect ratio, centered on the square wall.
 function stroke(s,sourceRatio=PAPER_RATIO){const mapY=y=>(y-.5)*(PAPER_RATIO/sourceRatio)+.5;const w=canvas.clientWidth*zoom,h=w/PAPER_RATIO;ctx.strokeStyle=ctx.fillStyle=s.color==="#ad2334"?"#E94D32":s.color;ctx.lineWidth=w/(1800*AREA_SCALE)*4.4;ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();s.points.forEach((p,i)=>i?ctx.lineTo((p[0]-viewX)*w,(mapY(p[1])-viewY)*h):ctx.moveTo((p[0]-viewX)*w,(mapY(p[1])-viewY)*h));if(s.points.length===1){ctx.arc((s.points[0][0]-viewX)*w,(mapY(s.points[0][1])-viewY)*h,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();}else ctx.stroke();}
 function render(){ctx.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);shared.forEach(e=>e.strokes.forEach(s=>stroke(s,e.id.startsWith(WALL_V3_PREFIX)?1:e.id.startsWith(WALL_V2_PREFIX)?2:3)));draft.forEach(s=>stroke(s));if(active)stroke(active);controls();}
 function size(){const r=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);if(!r.width||!r.height)return;layoutView(r);canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);render();}
 function point(e){const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(1,viewX+(e.clientX-r.left)/(r.width*zoom))),Math.max(0,Math.min(1,viewY+(e.clientY-r.top)/(r.width*zoom/PAPER_RATIO)))].map(v=>Math.round(v*10000)/10000);}
 function end(){if(active)draft.push(active);active=null;pointer=null;render();}
 canvas.addEventListener('pointerdown',e=>{
  if(viewMode==='draw')dismissIntro();
  if(e.pointerType==='mouse'&&e.button!==0)return;
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);
  if(fingers.size>1){
   cancelStroke();gesture={kind:viewMode==='draw'?'pan':'blocked',last:centroid()};wall.classList.toggle('panning',viewMode==='draw');return;
  }
  gesture={kind:e.shiftKey&&viewMode==='draw'?'pan':'tap',id:e.pointerId,x:e.clientX,y:e.clientY,start:point(e),last:centroid()};
  if(gesture.kind==='pan')wall.classList.add('panning');
 });
 canvas.addEventListener('pointermove',e=>{
  if(!fingers.has(e.pointerId)||!gesture)return;
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(gesture.kind==='pan'){const p=centroid();if(viewMode==='draw')pan(p[0]-gesture.last[0],p[1]-gesture.last[1]);gesture.last=p;return;}
  if(gesture.kind==='blocked'||gesture.id!==e.pointerId)return;
  if(gesture.kind==='tap'){
   if(Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<TAP_DISTANCE)return;
   if(viewMode==='overview'||saving||pending){gesture.kind='blocked';return;}
   if(draft.length>=40||pointCount()>=1600){gesture.kind='blocked';status.textContent='いったん「残す」を押してから、続きをどうぞ。';return;}
   gesture.kind='draw';pointer=e.pointerId;active={color,points:[gesture.start]};
  }
  if(gesture.kind!=='draw'||e.pointerId!==pointer||!active)return;
  if(active.points.length>=300||pointCount()>=1600){end();gesture.kind='blocked';status.textContent='いったん「残す」を押してから、続きをどうぞ。';return;}
  const p=point(e),last=active.points.at(-1);if(Math.hypot(p[0]-last[0],p[1]-last[1])>.0006)active.points.push(p);render();
 });
 function release(e){
  if(!fingers.has(e.pointerId))return;fingers.delete(e.pointerId);
  if(gesture?.kind==='pan'||gesture?.kind==='blocked'){
   if(fingers.size>=2){gesture.last=centroid();return;}
   if(fingers.size){gesture.kind='blocked';return;}
  }else if(gesture?.id===e.pointerId){
   if(gesture.kind==='draw'){if(e.type==='pointerup')end();else cancelStroke();}
   else if(gesture.kind==='tap'&&e.type==='pointerup'&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<TAP_DISTANCE){setView(viewMode==='overview'?'draw':'overview',viewMode==='overview'?point(e):null);}
  }
  if(!fingers.size){gesture=null;wall.classList.remove('panning');}
 }
 for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,release);
 document.querySelectorAll('[data-color]').forEach(b=>b.addEventListener('click',()=>{color=b.dataset.color;document.querySelectorAll('[data-color]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));}));
 document.querySelector('#undo').addEventListener('click',()=>{if(!saving&&!pending){draft.pop();render();}});
 document.querySelector('#clear').addEventListener('click',()=>{if(!saving&&!pending){draft=[];active=null;pointer=null;render();status.textContent='まだ残していない線だけを消しました。';}});
 async function request(url,options={}){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{const r=await fetch(url,{...options,signal:controller.signal,cache:'no-store',credentials:'omit'});let data;try{data=await r.json();}catch{throw Error('通信に失敗しました。');}if(!r.ok){const e=Error(data.error||'network');e.code=r.status;throw e;}return data;}finally{clearTimeout(timer);}}
 function expire(){shared=[];draft=[];active=null;pointer=null;pending=null;sheet=null;cursor=0;render();status.textContent='新しい週の壁に切り替えています。';sync();}
 function armReset(){clearTimeout(resetTimer);resetTimer=setTimeout(expire,Math.max(1,nextReset-(Date.now()+clockOffset)));}
 async function sync(){if(syncing||saving||!API)return;syncing=true;try{let more=true;while(more){const data=await request(`${API}?sheet=${sheet??''}&after=${cursor}`);if(sheet!==null&&sheet!==data.sheet){shared=[];draft=[];active=null;pointer=null;pending=null;cursor=0;status.textContent='新しい週の壁になりました。';}sheet=data.sheet;nextReset=data.nextReset;clockOffset=data.serverTime-Date.now();for(const e of data.entries){if(!shared.some(x=>x.id===e.id))shared.push(e);if(pending?.id===e.id){draft=[];pending=null;status.textContent='壁に残しました。';}}cursor=data.cursor;more=data.more;render();}armReset();}catch(e){if(e.code===409){sheet=null;cursor=0;shared=[];draft=[];active=null;pointer=null;pending=null;render();}status.textContent=e.code===429?'少し時間をおいて再接続します。':'接続できません。書きかけは保持しています。';}finally{syncing=false;controls();}}
 save.addEventListener('click',async()=>{if(saving||sheet===null||(!draft.length&&!pending))return;end();saving=true;pending??={id:uuid(),sheet,strokes:structuredClone(draft)};controls();status.textContent='残しています…';try{await request(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});draft=[];pending=null;status.textContent='壁に残しました。';}catch(e){if(e.code===409&&e.message==='week_changed'){expire();}else if(e.code===507){pending=null;status.textContent='今週の壁は保存容量に達しました。月曜0時に新しくなります。';}else if(e.code===429){status.textContent='保存が続いたため、1分ほど待って「残す」を押してください。';}else{status.textContent='保存を確認できません。「残す」で同じ線を重複なく再確認できます。';}}finally{saving=false;render();await sync();}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(nextReset&&Date.now()+clockOffset>=nextReset)expire();else sync();}});
 setInterval(()=>{if(!document.hidden)sync();},10000);
 window.addEventListener('beforeunload',e=>{if(draft.length||pending){e.preventDefault();e.returnValue='';}});
 new ResizeObserver(size).observe(canvas);size();
 if(API)sync();else status.textContent='共有機能の接続準備中です。';
})();
