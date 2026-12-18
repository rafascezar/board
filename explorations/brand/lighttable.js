const rays = Array.from({length:9},(_,i)=>'<path transform="rotate('+(-80+i*20)+' 20 30)" d="M18 20L17 5H23L22 20Z"/>').join('')
const petals = Array.from({length:6},(_,i)=>'<path transform="rotate('+i*60+' 20 20)" d="M19 17C6 14 8 2 20 0Q26 6 19 17Z"/>').join('')
const studies = [
 ['Exposure','Space Grotesk',650,'#191a19','#fff9ec','#ffb833','-.065em','3.65vw',
 rays+'<path d="M1 32H39V37H1Z"/>',
 'Nine rays rise from a flat strip of light. Amber picks out the selected shot against a dark viewing surface.'],
 ['Slide mount','Manrope',760,'#e6edff','#13347a','#2455f5','-.065em','3.5vw',
 '<path fill-rule="evenodd" d="M1 1H32V8H8V32H1ZM11 11H39V39H11ZM17 18V32H33V18Z"/>',
 'Two offset slides leave a clear window at the center. The cool blue and close spacing give the review tools a precise, technical feel.'],
 ['Iris','Fraunces',510,'#143d33','#f5efd9','#bcdf98','-.065em','3.65vw',
 petals,'Six curved blades surround an aperture. Soft serif lettering and botanical greens give an independent film archive a warmer voice.'],
 ['Film edge','Oswald',600,'#ff602f','#24160f','#fff2cf','-.035em','3.7vw',
 '<path fill-rule="evenodd" d="M2 1H18V24H38V39H2ZM6 5V10H11V5ZM6 15V20H11V15ZM6 29V34H11V29ZM16 29V34H21V29ZM26 29V34H31V29Z"/>',
 'The L follows the perforated edge of a film strip. Condensed capitals and safety orange borrow from camera cases and lab labels.'],
 ['Loupe','Bricolage Grotesque',700,'#ffdfdf','#591533','#a6194f','-.06em','3.67vw',
 '<path fill-rule="evenodd" d="M17 1A16 16 0 1 0 17 33A16 16 0 1 0 17 1ZM17 8A9 9 0 1 0 17 26A9 9 0 1 0 17 8Z"/><path d="M24 29L29 24L40 35L35 40ZM17 9Q18 16 25 17Q18 18 17 25Q16 18 9 17Q16 16 17 9"/>',
 'A glint inside a loupe calls attention to small details. Raspberry and blush suit a studio that spends time on texture and color.'],
 ['Contact sheet','IBM Plex Sans',550,'#242238','#edeaff','#b5a3ff','-.05em','3.62vw',
 '<path d="M1 1H12V12H1ZM15 1H26V12H15ZM29 1H39V12H29ZM1 15H12V26H1ZM1 29H12V39H1ZM15 15H39V39H15Z"/>',
 'Five thumbnails frame one enlarged shot. The grid reflects how editors compare a sequence, with violet reserved for the active frame.']
]
const main=document.querySelector('main')
const index=Number(new URLSearchParams(location.search).get('look'))-1
const icon=s=>'<svg viewBox="0 0 40 40" aria-hidden="true" fill="currentColor">'+s[8]+'</svg>'
const brand=(s,i)=>'<div class="brand">'+icon(s)+(i===3?'LIGHTTABLE':'Lighttable')+'</div>'
const vars=(s,i)=>'--paper:'+s[3]+';--ink:'+s[4]+';--accent:'+s[5]+';--mark:'+(i===3?s[4]:s[5])+';--tracking:'+s[6]+';--size:'+s[7]+';--font:t'+i+';--weight:'+s[2]
const s=studies[index]
if(!s){
 main.innerHTML=studies.map((v,i)=>`<a class="card" style="${vars(v,i)}" href="?look=${i+1}">
 <div class="row"><span>0${i+1} &nbsp; / &nbsp; ${v[0]}</span><span>↗</span></div>
 ${brand(v,i)}<footer>${v[1]} &nbsp; ${v[2]}<div class="colors">${v.slice(3,6).map(c=>'<i style="--color:'+c+'"></i>').join('')}</div></footer></a>`).join('')
}else{
 document.title='Lighttable · '+s[0]
 document.querySelector('header').innerHTML=`<h1><a href="lighttable.html">← Lighttable</a></h1><nav><a href="?look=${(index+5)%6+1}">← Previous</a>0${index+1} / 06<a href="?look=${(index+1)%6+1}">Next →</a></nav>`
 main.className='view'
 main.style.cssText=vars(s,index)
 const shots=['Dawn','Ridgeline','Transit','Haze','Last light','Blue hour']
 main.innerHTML=`<div class="panel">${brand(s,index)}<div class="symbol">${icon(s)}</div></div>
 <div class="lower"><div class="sheet">
 <div class="bar">${brand(s,index)}<span>Desert study &nbsp; / &nbsp; Selects</span></div>
 <div class="shots">${shots.map((name,i)=>'<button><canvas width="640" height="304"></canvas><span>0'+(i+1)+' &nbsp; '+name+'</span></button>').join('')}</div>
 <div class="transport"><button>Play</button><input type="range" min="0" max="5" value="1" aria-label="Selected shot"><output></output></div></div>
 <aside><h2>${s[0]}</h2><p>${s[9]}</p><div class="type">${s[1]} · ${s[2]}</div>
 <div class="swatches">${s.slice(3,6).map((c,i)=>'<div style="background:'+c+';color:'+(i===0?s[4]:i===1?s[3]:['#191a19','#fff','#143d33','#24160f','#fff','#242238'][index])+'">'+c.toUpperCase()+'</div>').join('')}</div>
 <footer><a download="Lighttable-${index+1}.svg" id="save">Download icon ↓</a><a href="lighttable.html">All six ↗</a></footer></aside></div>`
 document.querySelector('#save').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(icon(s).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ').replace('currentColor',index===3?s[4]:s[5]))
 const buttons=[...document.querySelectorAll('.shots button')]
 const slider=document.querySelector('input'),play=document.querySelector('.transport button')
 let timer
 function select(i){
  buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
  slider.value=i
  document.querySelector('output').textContent='0'+(i+1)+' / 06'
 }
 function stop(){clearInterval(timer);timer=null;play.textContent='Play'}
 play.onclick=()=>{if(timer)return stop();play.textContent='Pause';timer=setInterval(()=>select((+slider.value+1)%6),850)}
 slider.oninput=()=>{stop();select(+slider.value)}
 buttons.forEach((b,i)=>{b.onclick=()=>{stop();select(i)};landscape(b.firstChild,i)})
 select(1)
}

// Original, deterministic frames for the contact sheet.
function landscape(canvas,i){
 const c=canvas.getContext('2d')
 const [sky,light,land]=[['#82687c','#ffd299','#352339'],['#608896','#ffdab4','#132f36'],['#ca6444','#ffce81','#331d21'],['#88858d','#eedcc7','#303540'],['#af4640','#ffaf69','#281624'],['#192446','#ad94a2','#111426']][i]
 const g=c.createLinearGradient(0,0,0,260)
 g.addColorStop(0,sky);g.addColorStop(1,light)
 c.fillStyle=g;c.fillRect(0,0,640,304)
 c.fillStyle='#fff5ce';c.beginPath();c.arc([410,150,340,460,220,525][i],120-i*6,[45,16,62,34,53,14][i],0,Math.PI*2);c.fill()
 let seed=i+1
 function random(){seed=seed*16807%2147483647;return seed/2147483647}
 for(let l=0;l<6;l++){
  c.fillStyle=land;c.globalAlpha=.19+l*.15;c.beginPath();c.moveTo(0,304)
  let drift=0
  for(let x=0;x<=640;x++){
   drift=drift*.96+(random()-.5)*3
   const phase=l*7+i*13
   c.lineTo(x,138+l*25+Math.sin(x/95+phase)*34+Math.cos(x/46+phase)*12+drift)
  }
  c.lineTo(640,304);c.fill()
 }
 const pixels=c.getImageData(0,0,640,304)
 for(let k=0;k<pixels.data.length;k+=4){
  const n=(random()-.5)*20
  for(let j=0;j<3;j++)pixels.data[k+j]+=n
 }
 c.putImageData(pixels,0,0)
}
