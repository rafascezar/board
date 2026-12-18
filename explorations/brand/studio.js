// Geometry is drawn on a 48-unit square. Each family has six optical studies.
const rect=(x,y,w,h)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`
const path=d=>`<path d="${d}"/>`
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const families=[
 ['Framing','Inter Tight',640,'-.05em','15.4cqw','#191917','#e53b20','#f0e9e2','Lighttable',
 'Two crop corners hold a movable square. It sits just off center, like a reference being positioned inside a frame.',
 n=>{
  const [w,l,x,y,d]=[[7,34,13,17,18],[6,29,10,19,19],[9,36,14,14,20],[6,40,12,20,16],[8,29,14,14,20],[5,38,9,16,23]][n]
  return `<g transform="rotate(-90 24 24)">`+path(`M0 0H${l}V${w}H${w}V${l}H0ZM48 48H${48-l}V${48-w}H${48-w}V${48-l}H48Z`)+rect(x,y,d,d)+'</g>'
 }],
 ['Contact','Public Sans',550,'-.072em','14.8cqw','#182832','#284e64','#dae4e7','lighttable',
 'A fan of cards opens around one fixed corner. The overlapping edges recall a stack of references spread across a light table.',
 n=>{
  const [count,angle,width]=[[4,21,8],[3,29,10],[5,17,6],[3,35,8],[4,24,6],[5,15,7]][n]
  return repeat(count,i=>`<g transform="rotate(${angle*i} 4 44)">${rect(0,2,width,42)}</g>`)
 }],
 ['Baseline','Archivo',720,'-.04em','11.8cqw','#262520','#393931','#e6e2d5','LIGHTTABLE',
 'An L forms the left and bottom guides. A T snaps into the remaining space, with a small square marking the open corner.',
 n=>{
  const [w,g,b]=[[10,4,10],[8,5,8],[12,3,8],[9,3,12],[7,4,12],[11,5,6]][n]
  const a=w+g,x=(48+a-w)/2
  return path(`M0 0H${w}V${48-w}H${48-w-g}V48H0ZM${a} 0H48V${w}H${x+w}V${48-a}H${x}V${w}H${a}Z`)+rect(48-b,48-b,b,b)
 }],
 ['Wipe','Inter',510,'-.065em','15cqw','#291e1b','#963725','#efe3db','Lighttable',
 'A diagonal wipe reveals a second image. The split circle keeps the comparison gesture recognizable at toolbar size.',
 n=>{
  const [angle,g,r]=[[37,2,12],[0,2,14],[45,3,9],[-34,2,12],[65,2,15],[90,3,11]][n]
  const y=Math.sqrt(576-g*g),z=Math.sqrt(r*r-g*g)
  return `<g transform="rotate(${angle} 24 24)">${path(`M${24-g} ${24-y}A24 24 0 0 0 ${24-g} ${24+y}ZM${24+g} ${24-y}A24 24 0 0 1 ${24+g} ${24+y}V${24+z}A${r} ${r} 0 0 0 ${24+g} ${24-z}Z`)}</g>`
 }],
 ['Sequence','Manrope',690,'-.07em','14.9cqw','#18251d','#425f4d','#e2e8dd','Lighttable',
 'A stepped run of frames turns a horizontal timeline into a spatial arrangement. The gaps hold the rhythm as the blocks change size.',
 n=>{
  const rows=[[0,10,20],[20,10,0],[12,0,12],[0,16,0],[0,5,18],[18,0,8]][n]
  return rows.map((y,i)=>rect(i*17,y,14,48-Math.max(...rows))).join('')
 }],
 ['Join','IBM Plex Sans',580,'-.055em','14.8cqw','#191a1b','#202126','#e4e5e6','Lighttable',
 'Two opposing tabs turn separate pieces into one group. The channel between them stays open so the join reads in reverse, too.',
 n=>{
  const [width,depth,gap,angle]=[[13,9,5,0],[10,10,6,90],[16,7,4,0],[12,12,4,90],[9,8,8,0],[14,10,5,45]][n]
  const scale=angle===45?.7:1
  const half=path(`M-24 -24H24V${-depth}H${-gap/2}V${depth-gap}H${-gap/2-width}V${-depth}H-24Z`)
  return `<g transform="translate(24 24) rotate(${angle}) scale(${scale})">${half}<g transform="rotate(180)">${half}</g></g>`
 }]
]
const q=new URLSearchParams(location.search)
const idx=Number(q.get('id'))-1,marks=q.has('marks'),main=document.querySelector('main')
const vars=(f,i)=>`--face:sw${i};--wt:${f[2]};--ls:${f[3]};--size:${f[4]};--ink:${f[5]};--mark:${f[6]};--paper:${f[7]}`
const icon=(f,n=0,save=false)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 52 52" fill="${save?f[6]:'currentColor'}" aria-hidden="true">${f[10](n)}</svg>`
const logo=(f,n=0)=>`<div class="lock">${icon(f,n)}${f[8]}</div>`
const swatches=f=>'<div class="strip">'+f.slice(5,8).map(c=>'<i style="--c:'+c+'"></i>').join('')+'</div>'
const head=document.querySelector('header')
const f=families[idx]
if(!f){
 document.title=marks?'Lighttable / Swiss marks':'Lighttable / Swiss logos'
 head.innerHTML=`<h1>Lighttable</h1><span>Studio series &nbsp; / &nbsp; ${marks?'Symbols':'Visual identity'}</span><nav><a href="swiss.html">Series 02 ↗</a><a href="${marks?'studio.html':'?marks'}">${marks?'Full logos':'Symbols'} ↗</a></nav>`
 main.innerHTML=families.map((v,i)=>`<a class="study" style="${vars(v,i)}" href="?id=${i+1}${marks?'&marks':''}">
 <div class="row"><span><small>0${i+1}</small>${v[0]}</span><b>↗</b></div>
 ${marks?icon(v):logo(v)}
 <footer>${marks?logo(v)+'<div class="mini">'+icon(v)+icon(v)+'</div>':v[1]+' &nbsp; '+v[2]+swatches(v)}</footer></a>`).join('')
}else{
 const suffix=marks?'&marks':''
 document.title='Lighttable / '+f[0]
 head.innerHTML=`<h1><a href="studio.html${marks?'?marks':''}">← Lighttable</a></h1><span>0${idx+1} &nbsp; / &nbsp; ${f[0]}</span><nav><a href="?id=${(idx+5)%6+1}${suffix}">Previous</a><a href="?id=${(idx+1)%6+1}${suffix}">Next →</a></nav>`
 main.className='showcase'
 main.style.cssText=vars(f,idx)
 main.innerHTML=`<section class="reverse"></section><section class="identity"></section>
 <section class="description"><h2>${f[0]}</h2><p>${f[9]}</p><footer>${f[1]} &nbsp; ${f[2]}${swatches(f)}</footer></section>
 <section class="options"><footer><span id="label"></span><a id="save">Download SVG ↓</a></footer><div>${repeat(6,i=>'<button aria-label="Variation '+(i+1)+'">'+icon(f,i)+'</button>')}</div></section>`
 const buttons=main.querySelectorAll('button')
 function choose(n){
  main.querySelector('.reverse').innerHTML=icon(f,n)
  main.querySelector('.identity').innerHTML=logo(f,n)
  buttons.forEach((el,i)=>el.setAttribute('aria-pressed',String(n===i)))
  main.querySelector('#label').textContent='Variation 0'+(n+1)+' / 06'
  const save=main.querySelector('#save')
  save.download='Lighttable-'+f[0]+'-0'+(n+1)+'.svg'
  save.href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(icon(f,n,true))
  history.replaceState(null,'','?id='+(idx+1)+suffix+'&v='+(n+1))
 }
 buttons.forEach((el,i)=>el.onclick=()=>choose(i))
 choose(buttons[Number(q.get('v'))-1]?Number(q.get('v'))-1:0)
}
