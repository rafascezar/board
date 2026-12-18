const dots=Array.from({length:9},(_,i)=>`<circle cx="${5+i%3*15}" cy="${5+Math.floor(i/3)*15}" r="${[3,4,5,4,5,6,5,6,7][i]}"/>`).join('')
const studies=[
 ['Point','Inter Tight','sw0',720,'-.055em','3.92vw','#171811','#f1411b','#ffdfca',
 '<path d="M0 0L39 15L23 21L16 39Z"/><path d="M22 25L26 21L39 34L35 38Z"/>','Lighttable'],
 ['Gather','Manrope','sw4',710,'-.075em','3.7vw','#101c33','#214ee9','#cfdeff',
 '<path d="M0 9L11 2V31L0 38ZM14 9L25 2V31L14 38ZM28 9L39 2V31L28 38Z" transform="rotate(18 20 20)"/>','<span class="lean">lighttable</span>'],
 ['Anchor','Archivo','sw2',740,'-.055em','3.35vw','#241924','#9f225f','#f7c5db',
 '<path d="M2 2H16V16H2ZM24 24H38V38H24ZM2 24H16V38H2ZM24 2H38V16H24Z"/><path d="M8 13L13 8L32 27L27 32ZM8 27L27 8L32 13L13 32Z"/>','<span class="stack">Light<br>table</span>'],
 ['Trace','Space Grotesk','space',620,'-.07em','3.76vw','#112a25','#007451','#bcefd2',
 '<path d="M3 31L12 8Q15 1 18 8L13 32Q14 39 19 31L30 6Q34 1 34 8L28 30Q28 35 33 30L38 22" fill="none" stroke="currentColor" stroke-width="5.2" stroke-linejoin="round"/>','Lighttable'],
 ['Field','Inter','sw3',730,'-.07em','3.65vw','#2b2232','#6335ce','#dfd4ff',dots,'<span>Light<em>table</em></span>'],
 ['Shift','Archivo','sw2',780,'-.045em','2.94vw','#1c2024','#202429','#d9f956',
 '<path d="M0 0H25V10H10V25H0ZM15 15H40V40H15Z"/><path fill="#d9f956" d="M19 19H36L19 36Z"/>','LIGHTTABLE']
]
const main=document.querySelector('main')
const idx=Number(new URLSearchParams(location.search).get('id'))-1
const style=s=>`--face:${s[2]};--wt:${s[3]};--ls:${s[4]};--sz:${s[5]};--ink:${s[6]};--mark:${s[7]};--paper:${s[8]}`
const icon=s=>`<svg aria-hidden="true" viewBox="-2 -2 44 44">${s[9]}</svg>`
const lock=s=>`<div class="lock">${icon(s)}${s[10]}</div>`
const s=studies[idx]
if(!s){
 main.innerHTML=studies.map((v,i)=>`<a class="study" style="${style(v)}" href="?id=${i+1}">
 <div class="row"><span><small>0${i+1}</small>${v[0]}</span><b>↗</b></div>${lock(v)}
 <footer>${v[1]} &nbsp; ${v[3]}<div class="strip">${v.slice(6,9).map(c=>'<i style="--c:'+c+'"></i>').join('')}</div></footer></a>`).join('')
}else{
 document.title='Lighttable / '+s[0]
 document.querySelector('header').innerHTML=`<h1><a href="canvas.html">← Lighttable</a></h1><span>0${idx+1} &nbsp; / &nbsp; ${s[0]}</span><nav><a href="?id=${(idx+5)%6+1}">Previous</a><a href="?id=${(idx+1)%6+1}">Next →</a></nav>`
 main.className='board'
 main.style.cssText=style(s)
 main.innerHTML=`<div class="tools">${lock(s)}<span>Motion references &nbsp; / &nbsp; Opening sequence</span><nav><button id="add">+ Note</button><button id="reset">Reset</button><a href="canvas.html">All six ↗</a></nav></div>
 <div class="caption"><span>${s[1]} · ${s[3]} &nbsp; / &nbsp; ${s.slice(6,9).join(' &nbsp; ')}</span><span>Drag references · Edit note text</span><a download="Lighttable-${s[0]}.svg" id="download">Icon SVG ↓</a></div>`
 document.querySelector('#download').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(icon(s).replace('<svg ',`<svg xmlns="http://www.w3.org/2000/svg" color="${s[7]}" fill="currentColor" `))
 let z=0,count=0
 function item(kind,x,y,html){
  const el=document.createElement('article')
  el.className='item '+kind;el.tabIndex=0;el.innerHTML=html
  main.append(el)
  function place(left,top){
   el.style.left=Math.max(0,Math.min(main.clientWidth-el.offsetWidth,left))+'px'
   el.style.top=Math.max(68,Math.min(main.clientHeight-el.offsetHeight-42,top))+'px'
  }
  place(main.clientWidth*x/100,main.clientHeight*y/100)
  el.onpointerdown=e=>{
   if(e.target.isContentEditable)return
   el.style.zIndex=++z
   el.setPointerCapture(e.pointerId)
   const dx=e.clientX-el.offsetLeft,dy=e.clientY-el.offsetTop
   el.onpointermove=ev=>place(ev.clientX-dx,ev.clientY-dy)
   el.onlostpointercapture=()=>el.onpointermove=null
  }
  el.onkeydown=e=>{
   if(e.target.isContentEditable)return
   const v={ArrowUp:[0,-8],ArrowDown:[0,8],ArrowLeft:[-8,0],ArrowRight:[8,0]}[e.key]
   if(v){e.preventDefault();place(el.offsetLeft+v[0],el.offsetTop+v[1])}
  }
  return el
 }
 function note(x,y,text){
  return item('note',x,y,`<span>Direction &nbsp; / &nbsp; 0${++count}</span><p contenteditable="plaintext-only" aria-label="Direction note">${text}</p>`)
 }
 function build(){
  main.querySelectorAll('.item').forEach(el=>el.remove());z=count=0
  const small=main.clientWidth<600
  item('poster3',small?3:7,18,`<strong>Form in<br>motion</strong>${icon(s)}<footer>Study 01<span>24 fps</span></footer>`)
  const print=item('print',small?54:36,small?22:16,'<canvas width="900" height="480"></canvas><footer>01 &nbsp; / &nbsp; Establishing shot<span>00:00:02:14</span></footer>')
  still(print.firstChild)
  item('motion3',small?4:53,small?60:61,`<footer>02 &nbsp; / &nbsp; Rhythm</footer><svg viewBox="0 0 400 140">${Array.from({length:24},(_,i)=>`<ellipse cx="${38+i*14}" cy="70" rx="33" ry="63" transform="rotate(${i*7} ${38+i*14} 70)" stroke="currentColor" stroke-width="2" fill="none"/>`).join('')}</svg>`)
  note(small?53:74,small?49:23,'Hold the first frame. Cut on the second beat.')
 }
 document.querySelector('#reset').onclick=build
 document.querySelector('#add').onclick=()=>{const n=note(31+count%4*3,54+count%4*3,'');n.style.zIndex=++z;n.querySelector('p').focus()}
 build()
}
function still(canvas){
 const c=canvas.getContext('2d'),g=c.createLinearGradient(0,0,0,480)
 g.addColorStop(0,'#585957');g.addColorStop(.66,'#eeeae1');g.addColorStop(1,'#aaa')
 c.fillStyle=g;c.fillRect(0,0,900,480)
 c.fillStyle='#fffdf2';c.beginPath();c.arc(605,186,94,0,Math.PI*2);c.fill()
 let seed=11
 function rand(){seed=seed*16807%2147483647;return seed/2147483647}
 for(let l=0;l<6;l++){
  c.fillStyle='#101110';c.globalAlpha=.22+l*.145;c.beginPath();c.moveTo(0,480)
  let d=0
  for(let x=0;x<=900;x++){
   d=.96*d+(rand()-.5)*4
   c.lineTo(x,237+l*36+Math.sin(x/147+l*8)*62+Math.cos(x/65+l*5)*18+d)
  }
  c.lineTo(900,480);c.fill()
 }
 const img=c.getImageData(0,0,900,480)
 for(let i=0;i<img.data.length;i+=4){const n=(rand()-.5)*32;for(let j=0;j<3;j++)img.data[i+j]+=n}
 c.putImageData(img,0,0)
}
