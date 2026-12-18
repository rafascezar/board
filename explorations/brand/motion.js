const studies = [
 ['Phasecut','Editing','Space Grotesk',700,'#ff593c','#201410','#ffcfab',
 'M0 3H16L6 29H0ZM20 3H32L22 29H10Z',
 'A hard cut splits the frame into two advancing shapes. The orange and tight lettering suit a fast editorial room.'],
 ['Inbetween','Animation','Manrope',650,'#202339','#c8bcff','#7061ec',
 'M0 16Q0 3 12 2Q4 16 12 30Q0 29 0 16ZM32 16Q32 3 20 2Q28 16 20 30Q32 29 32 16ZM16 4Q8 16 16 28Q24 16 16 4Z',
 'Three poses carry a circle through a stretch. Soft lavender and rounded lettering give animators a quieter space to compare timing.'],
 ['RUSHES','Dailies','Oswald',600,'#f4ebd6','#22241d','#e34b27',
 'M0 3H7L16 16L7 29H0L9 16ZM11 3H18L27 16L18 29H11L20 16ZM27 3H32V29H27V23L31 16L27 9Z',
 'Fast-forward meets a stop bar. Condensed titles borrow from film can labels and leave room for shot numbers and take names.'],
 ['Keyform','Motion design','Sora',650,'#222720','#d4fa60','#83916f',
 'M0 16L15 1V11L10 16L15 21V31ZM17 1L32 16L17 31V21L22 16L17 11Z',
 'A keyframe opens around a second diamond. Lime picks out the active frame against charcoal, like a selected key in a timeline.'],
 ['Aftertone','Color grading','Bricolage Grotesque',700,'#f7b5c2','#481427','#ff7054',
 'M0 16A16 16 0 0 1 32 16ZM2 18H30A14 14 0 0 1 2 18ZM7 18A9 9 0 0 0 25 18Z',
 'A sun and its reflection share a horizon. The rose and wine pairing feels suited to a finishing studio reviewing stills and grades.'],
 ['Reelgrid','Storyboarding','Archivo',800,'#204ce7','#f4f7ff','#86d7ff',
 'M1 1H14V10H1ZM18 1H31V19H18ZM1 14H14V31H1ZM18 23H31V31H18Z',
 'Four shots form a contact sheet. A sturdy wordmark and electric blue give a storyboard library a clear identity at thumbnail size.']
]
const main = document.querySelector('main')
const style = (s,i) => '--face:f'+i+';--weight:'+s[3]+';--bg:'+s[4]+';--ink:'+s[5]+';--accent:'+s[6]
const lock = s => '<div class="lock"><svg aria-hidden="true" viewBox="0 0 32 32"><path fill-rule="evenodd" d="'+s[7]+'"/></svg>'+s[0]+'</div>'
const index = Number(new URLSearchParams(location.search).get('study'))-1
const s = studies[index]
if (!s) {
 main.innerHTML = studies.map((v,i)=>`<a class="tile" href="?study=${i+1}" style="${style(v,i)}">
 <div class="line"><span>0${i+1} &nbsp; / &nbsp; ${v[1]}</span><span>↗</span></div>
 ${lock(v)}
 <footer>${v[2]} &nbsp; ${v[3]}<div class="chips">${v.slice(4,7).map(c=>'<i style="--c:'+c+'"></i>').join('')}</div></footer></a>`).join('')
} else {
 document.title = s[0]+' · Motion studies'
 document.querySelector('h1').innerHTML='<a href="motion.html">← Motion identities</a>'
 document.querySelector('nav').textContent='0'+(index+1)+' / 06'
 main.className='stage'
 main.style.cssText=style(s,index)
 main.innerHTML=`<section><div class="line">Title sequence &nbsp; / &nbsp; v01 <small>24 fps</small></div>
 <div class="screen"><canvas width="1280" height="720"></canvas>${lock(s)}</div>
 <div class="controls"><button>Play</button><input aria-label="Frame" type="range" min="0" max="119" value="60"><output>00:02:12</output></div></section>
 <aside><div class="line">${s[1]}</div><h2>${s[0]}</h2><p>${s[8]}</p>
 <div class="spec">Typography<strong>${s[2]}</strong>Weight ${s[3]}</div>
 <div>${s.slice(4,7).map((c,i)=>`<div class="swatch" style="background:${c};color:${i===0?s[5]:i===1?s[4]:['#171717','#fff','#171717','#171717','#171717','#171717'][index]}">${['Ground','Lettering','Accent'][i]} <code>${c.toUpperCase()}</code></div>`).join('')}</div>
 <footer><a href="?study=${(index+5)%6+1}">← Previous</a><a href="?study=${(index+1)%6+1}">Next →</a></footer></aside>`
 const ctx=document.querySelector('canvas').getContext('2d')
 const slider=document.querySelector('input'), button=document.querySelector('button'), title=document.querySelector('.lock')
 function draw(frame){
  slider.value=frame
  document.querySelector('output').textContent='00:0'+Math.floor(frame/24)+':'+String(frame%24).padStart(2,'0')
  const t=frame/119, a=t*2*Math.PI
  ctx.clearRect(0,0,1280,720)
  ctx.save()
  ctx.translate(640,360)
  ctx.strokeStyle=ctx.fillStyle=s[6]
  ctx.lineWidth=3
  for(let j=0;j<24;j++){
   ctx.save()
   const x=j*68-780, y=j%2?1:-1
   ctx.beginPath()
   switch(index){
    case 0:ctx.transform(1,0,-.38,1,0,0);ctx.fillRect(x+136*t,y*190,32,y*230);break
    case 1:ctx.ellipse(x,330*y,44+25*Math.sin(a+j*.4),142,Math.sin(a+j*.4),0,Math.PI*2);ctx.stroke();break
    case 2:ctx.fillRect(x+136*t,y*276,42,y*64);break
    case 3:ctx.rotate(a+j*Math.PI/12);ctx.translate(414+32*Math.sin(a*2+j),0);ctx.rotate(Math.PI/4);ctx.strokeRect(-34,-34,68,68);break
    case 4:ctx.arc(0,y*540,220+j*6+36*Math.sin(a),0,Math.PI*2);ctx.stroke();break
    case 5:ctx.translate(x+136*t,y*310);ctx.rotate(.32*Math.sin(a+j));ctx.fillRect(-25,-50,50,100);break
   }
   ctx.restore()
  }
  ctx.restore()
  const progress=Math.min(1,t*5)
  title.style.opacity=progress
  title.style.transform='translateY('+(1-progress)**3*42+'px)'
  title.querySelector('svg').style.transform='rotate('+(1-progress)**2*(index%2?90:-45)+'deg)'
 }
 let timer, poster=true
 function stop(){clearInterval(timer);timer=null;button.textContent='Play'}
 slider.oninput=()=>{poster=false;stop();draw(+slider.value)}
 button.onclick=()=>{
  if(timer)return stop()
  if(poster || +slider.value===119)draw(0)
  poster=false
  button.textContent='Pause'
  const start=performance.now()-slider.value*1000/24
  timer=setInterval(()=>{const frame=Math.round((performance.now()-start)*24/1000);draw(Math.min(119,frame));if(frame>=119)stop()},1000/24)
 }
 draw(60)
}
