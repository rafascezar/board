const faces=[
 ['Register','Inter Tight',610,'-.045em','3.9vw','#191918','#ed391d','#eae9e4',
 'M0 0H14V6H6V14H0ZM18 0H32V14H26V6H18ZM0 18H6V26H14V32H0ZM18 26H26V18H32V32H18ZM10 10H22V22H10Z',
 'Four registration corners hold a single frame. A red center of attention and a closely spaced wordmark keep the mark readable on a review monitor.'],
 ['Parallax','Public Sans',530,'-.075em','3.55vw','#172e40','#172e40','#dbe3e6',
 'M0 7L8 1V25L0 31ZM12 7L20 1V25L12 31ZM24 7L32 1V25L24 31Z',
 'Three offset planes suggest slides seen at an angle. The lowercase lettering carries the same rhythm across the name.'],
 ['Index','Archivo',680,'-.035em','2.83vw','#24231f','#24231f','#e6e1d4',
 'M0 0H9V23H32V32H0ZM12 0H21V11H32V20H12ZM24 0H32V8H24Z',
 'An L built on a modular grid doubles as a stack of nested frames. The capitals take their proportions from a film archive label.'],
 ['Optical','Inter',490,'-.065em','3.68vw','#291e1d','#8c342b','#efe5df',
 'M15 0A16 16 0 0 0 15 32ZM18 0A16 16 0 0 1 18 32V25A9 9 0 0 0 18 7Z',
 'A solid half-disc meets an open lens. The narrow seam between them is a visual reference to a split-screen comparison.'],
 ['Interval','Manrope',660,'-.065em','3.57vw','#1c241f','#415646','#e2e6dc',
 'M0 4H3V28H0ZM6 4H11V28H6ZM14 4H21V28H14ZM24 4H32V28H24Z',
 'Four exposures progress from thin to heavy. Their changing widths suggest the acceleration of a sequence without a play triangle.'],
 ['Reversal','IBM Plex Sans',540,'-.06em','3.58vw','#18191b','#18191b','#e1e2e6',
 'M0 0H32V15H17V7H7V15H0ZM0 17H15V25H25V17H32V32H0Z',
 'Positive and negative strips interlock across a horizontal cut. The square terminals in the lettering echo the edges of the film gate.']
]
const main=document.querySelector('main')
const idx=Number(new URLSearchParams(location.search).get('id'))-1
const style=(s,i)=>`--face:sw${i};--wt:${s[2]};--ls:${s[3]};--sz:${s[4]};--ink:${s[5]};--mark:${s[6]};--paper:${s[7]}`
const svg=s=>`<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${s[8]}"/></svg>`
const lock=(s,i)=>`<div class="lock">${svg(s)}${i===1?'lighttable':i===2?'LIGHTTABLE':'Lighttable'}</div>`
const colors=(s,i)=>[s[5],s[5]===s[6]?['','#7994a5','#a99e85','','','#888b90'][i]:s[6],s[7]]
const s=faces[idx]
if(!s){
 main.innerHTML=faces.map((v,i)=>`<a class="study" href="?id=${i+1}" style="${style(v,i)}">
 <div class="row"><span><small>0${i+1}</small>${v[0]}</span><b>↗</b></div>
 ${lock(v,i)}
 <footer>${v[1]} &nbsp; ${v[2]}<div class="strip">${colors(v,i).map(c=>'<i style="--c:'+c+'"></i>').join('')}</div></footer></a>`).join('')
}else{
 document.title='Lighttable / '+s[0]
 document.querySelector('header').innerHTML=`<h1><a href="swiss.html">← Lighttable</a></h1><span>0${idx+1} &nbsp; / &nbsp; ${s[0]}</span><nav><a href="?id=${(idx+5)%6+1}">Previous</a><a href="?id=${(idx+1)%6+1}">Next →</a></nav>`
 main.className='details'
 main.style.cssText=style(s,idx)
 main.innerHTML=`<section class="poster">${lock(s,idx)}
 <svg class="art" viewBox="0 0 400 400" aria-hidden="true">${Array.from({length:14},(_,j)=>`<path d="${s[8]}" fill="none" stroke="currentColor" stroke-width=".14" transform="translate(200 200) rotate(${j*(idx+2)}) scale(${8.7-j*.48}) translate(-16 -16)"/>`).join('')}</svg>
 <div><h2>Studies in<br>movement</h2><footer>Film series 0${idx+1}<span>24 fps &nbsp; / &nbsp; 16 mm</span></footer></div></section>
 <section class="hero">${lock(s,idx)}</section>
 <section class="spec"><h2>${s[1]} · ${s[2]}</h2><p>${s[9]}</p>
 <div class="palette">${colors(s,idx).map(c=>'<div style="--c:'+c+'">'+c.toUpperCase()+'</div>').join('')}</div>
 <footer><a download="Lighttable-${s[0]}.svg" id="download">Icon SVG ↓</a><a href="swiss.html">All studies ↗</a></footer></section>
 <section class="review"><div class="tools">${lock(s,idx)}<span>Review &nbsp; / &nbsp; 01</span></div><canvas width="840" height="396"></canvas>
 <footer><button>Play</button><input aria-label="Frame" type="range" min="0" max="119" value="36"><output></output></footer></section>`
 document.querySelector('#download').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg(s).replace('<svg ',`<svg xmlns="http://www.w3.org/2000/svg" fill="${s[6]}" `))
 const ctx=document.querySelector('canvas').getContext('2d')
 const slider=document.querySelector('input'),button=document.querySelector('button')
 function draw(n){
  slider.value=n
  document.querySelector('output').textContent='00:0'+Math.floor(n/24)+':'+String(n%24).padStart(2,'0')
  ctx.fillStyle=s[7];ctx.fillRect(0,0,840,396)
  ctx.save();ctx.translate(420,198);ctx.rotate(n*Math.PI/60)
  for(let j=0;j<48;j++){
   ctx.rotate(Math.PI/24)
   ctx.fillStyle=j===0?s[6]:s[5]
   ctx.fillRect(72+50*Math.sin(j*Math.PI/12+n*Math.PI/60),0,216,7)
  }
  ctx.restore()
 }
 let timer
 function stop(){clearInterval(timer);timer=null;button.textContent='Play'}
 button.onclick=()=>{if(timer)return stop();button.textContent='Pause';timer=setInterval(()=>draw((+slider.value+1)%120),1000/24)}
 slider.oninput=()=>{stop();draw(+slider.value)}
 draw(36)
}
