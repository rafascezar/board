// Lettering is drawn in local coordinates. Strokes and counters scale together.
const line=(d,w=5,cap='round',join='round')=>`<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="${cap}" stroke-linejoin="${join}"/>`
const dot=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}"/>`
const sans=(text,x,y,size,weight=540,font='sw3')=>`<text x="${x}" y="${y}" style="font:${weight} ${size}px ${font};fill:currentColor">${text}</text>`
const studies=window.lassoStudies?.(line,dot,sans) ?? [
 ['Cutline','Chisel lettering','#181815','#db3a1a','#f5e8d8',
 'A marker turns a corner and folds back into an arrow. The same sharp turns connect the letters, like a path between objects.',
 '0 0 407 126',
 line('M9 76L43 19L27 10L13 91L57 49L50 90L79 54L107 46L79 54L69 84L83 87L108 48L95 111L40 117M118 92L143 8L157 21L130 62L158 48L154 89L190 46M191 18L177 91L226 48M228 18L215 90L248 55L270 48L248 55L237 83L251 88L272 49L268 90L302 12L284 87L315 70L311 49L296 56M337 8L322 89L384 60L361 46L346 74L358 92L399 82M165 43L246 37',9,'square','bevel')+'<path d="M54 17h11v13H54Z"/>',
 line('M6 7L5 33L34 13L20 9M34 13L30 29',5.7,'square','bevel')],
 ['Lasso','Looped initial + Inter Tight','#182a44','#214ed2','#e0eaff',
 'The opening L loops around a point, then sweeps under the name. On its own it becomes a lasso gathering an object on the board.',
 '0 0 391 106',
 line('M3 63C43 65 94 2 68 5C48 6 42 73 16 82C-4 89 6 60 33 70C57 79 66 94 92 86',5.4)+sans('ighttable',77,77,84,580,'sw0'),
 line('M7 35C24 32 40 11 31 5C23 0 1 12 5 23C8 32 23 27 36 35',3.8)+dot(18,16,4.7)],
 ['Thread','Continuous pen','#8a261c','#c9361f','#f8e9d9',
 'A single thread passes through two cards. The loops in the wordmark echo the way a drawn connector can turn separate thoughts into a sequence.',
 '-2 0 424 128',
 line('M2 80C40 57 77 2 54 6C32 10 11 91 28 91Q41 93 64 50Q45 117 86 59C110 24 112 61 89 82C63 106 74 45 108 48C97 93 81 135 64 119C53 104 115 85 140 46C179 -17 140 -4 127 54L116 91Q157 13 146 64Q131 120 182 48L201 13Q151 126 202 77L246 15Q191 127 242 73C277 17 293 60 257 86C230 106 248 44 280 48Q258 131 322 27C341 -6 316 -7 300 54Q277 115 319 79C352 37 306 39 315 63C326 90 390 -5 366 7C354 10 317 105 362 88C402 73 396 40 380 50C358 64 359 111 417 71M161 44Q215 37 256 41',4.4)+dot(70,31,4),
 line('M3 13H13V23H3ZM27 18H37V28H27ZM8 23C6 43 32 -2 32 18',3.6)],
 ['Crossbar','Custom tt + Inter','#201c22','#813969','#f2e3ef',
 'The two t stems share a crossbar. Pull them out of the name and the join becomes a pair of alignment guides with draggable ends.',
 '0 0 394 105',
 sans('Ligh',0,78,86,520)+line('M171 23L171 62Q171 82 191 73M204 23V62Q204 82 224 73M162 42C177 42 191 16 197 33S216 44 226 40',7.2,'butt')+sans('able',227,78,86,520),
 line('M11 5V34M29 5V34M3 23C13 23 16 8 21 18S29 25 37 16',3.8,'butt')+dot(11,5,4)+dot(29,34,4)],
 ['Margin','Brush script + Archivo','#153c30','#087550','#dff0dc',
 'A quick underline ends as the folded corner of a note. The drawn first half of the name gives way to a firm typeset baseline.',
 '-5 0 458 120',
 line('M5 47C51 11 74 -9 54 24L16 83Q34 74 63 77L78 43Q51 101 99 55C122 27 121 68 93 77C80 78 95 47 120 43C101 119 57 126 72 104Q84 91 117 76L160 12L127 81Q182 16 155 73L207 22L177 79L213 60M171 46L222 39M10 97L60 92',6,'round')+dot(83,28,5)+sans('TABLE',220,80,76,650,'sw2'),
 line('M6 9L34 5L32 24L21 35L5 36ZM21 35L22 24H32M1 23L26 15',3.6)],
 ['Hinge','Constructed capitals','#181819','#3735b9','#e6e5fb',
 'A hinged A opens between two frames. The icon takes the same pivot and shows a card rotating away from its starting position.',
 '0 0 484 90',
 line('M8 10V78H49M61 10V78M129 25C116 -3 79 7 79 45C79 81 111 91 129 66V48H107M145 10V78M145 43H190M190 10V78M203 10H304M226 10V78M280 10V78M291 78L339 10L337 78M309 54H338M354 10V78H378C404 78 405 44 379 43H354H376C400 43 402 10 378 10ZM410 10V78H439M478 10H449V78H479M449 43H474',7.6,'butt','miter'),
 line('M5 5H23V34H5ZM23 34L13 14L28 6L38 26Z',3.4,'butt','miter')+dot(23,34,4)]
]
const main=document.querySelector('main')
const idx=Number(new URLSearchParams(location.search).get('id'))-1
const vars=s=>'--ink:'+s[2]+';--mark:'+s[3]+';--paper:'+s[4]
const svg=(box,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" fill="currentColor" aria-hidden="true">${body}</svg>`
const word=s=>'<div class="word" role="img" aria-label="Lighttable">'+svg(s[6],s[7])+'</div>'
const icon=s=>svg('-2 -2 44 44',s[8])
const s=studies[idx]
if(!s){
 main.innerHTML=studies.map((v,i)=>`<a class="study" style="${vars(v)}" href="?id=${i+1}">
 <div class="row"><span><small>0${i+1}</small>${v[0]}</span><b>↗</b></div>${word(v)}
 <footer>${v[1]}<div class="strip">${v.slice(2,5).map(c=>'<i style="--c:'+c+'"></i>').join('')}</div><div class="badge">${icon(v)}</div></footer></a>`).join('')
}else{
 document.title='Lighttable / '+s[0]
 document.querySelector('header').innerHTML=`<h1><a href="lettering.html">← Lighttable</a></h1><span>0${idx+1} &nbsp; / &nbsp; ${s[0]}</span><nav><a href="?id=${(idx+5)%6+1}">Previous</a><a href="?id=${(idx+1)%6+1}">Next →</a></nav>`
 main.className='workspace'
 main.style.cssText=vars(s)
 main.innerHTML=`<div class="bar"><div><div class="badge">${icon(s)}</div>${word(s)}</div><span>Draw on the board to try the line</span><div class="actions"><button aria-pressed="true">Marker</button><button aria-pressed="false">Pen</button><button>Undo</button><button>Clear</button></div></div>
 <div class="pad"><div class="sheet4">${word(s)}</div><div class="tile4">${icon(s)}</div>
 <div class="info4"><strong>${s[0]}</strong><p>${s[5]}</p></div>
 <div class="sizes">16 / 24 / 48 px ${[16,24,48].map(n=>'<span style="font-size:'+n+'px">'+icon(s)+'</span>').join('')}</div><canvas aria-label="Drawing surface"></canvas></div>
 <div class="caption"><span>${s[1]}</span><span>${s.slice(2,5).join(' &nbsp; / &nbsp; ')}</span><a download="${s[0]}.svg">Icon SVG ↓</a></div>`
 main.querySelector('a').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(icon(s).replace('<svg ',`<svg color="${s[2]}" `))
 const canvas=main.querySelector('canvas'),ctx=canvas.getContext('2d')
 const buttons=main.querySelectorAll('button')
 let width=7,lines=[],pointer=null
 function render(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  ctx.clearRect(0,0,w,h)
  ctx.strokeStyle=s[3];ctx.lineCap=ctx.lineJoin='round'
  for(const l of lines){
   ctx.lineWidth=l.width;ctx.beginPath()
   for(const [x,y] of l.points)ctx.lineTo(w*x,h*y)
   ctx.stroke()
  }
 }
 new ResizeObserver(()=>{
  canvas.width=canvas.clientWidth*2;canvas.height=canvas.clientHeight*2
  ctx.scale(2,2);render()
 }).observe(canvas)
 canvas.onpointerdown=e=>{
  if(pointer!==null)return
  pointer=e.pointerId;canvas.setPointerCapture(pointer)
  lines.push({width,points:[[e.offsetX/canvas.clientWidth,e.offsetY/canvas.clientHeight]]})
 }
 canvas.onpointermove=e=>{
  if(pointer!==e.pointerId)return
  lines.at(-1).points.push([e.offsetX/canvas.clientWidth,e.offsetY/canvas.clientHeight]);render()
 }
 canvas.onlostpointercapture=()=>pointer=null
 buttons.forEach((b,i)=>b.onclick=()=>{
  if(i<2){width=i?2:7;for(let j=0;j<2;j++)buttons[j].setAttribute('aria-pressed',String(i===j))}
  else{pointer=null;if(i===2)lines.pop();else lines=[];render()}
 })
}
