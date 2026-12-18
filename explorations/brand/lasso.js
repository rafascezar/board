// Name, type weight, pen width, initial, selection gesture, enclosed point.
const loops=[
 ['Filament',350,3,
 'M4 57C29 69 98 -4 67 5C41 13 41 81 13 84C-7 86 10 60 34 70C55 80 70 97 92 87',
 'M4 34C24 35 44 2 27 4C9 6 -4 25 11 26Q24 26 36 35',[18,15,3.5]],
 ['Orbit',440,4.2,
 'M5 45C30 64 88 9 63 6C30 2 46 84 15 84C-5 84 10 59 34 69Q65 84 89 79',
 'M9 33C2 22 8 10 21 6C38 1 39 18 24 25C12 31 5 24 6 19C7 33 24 36 35 31',[20,16,4]],
 ['Sweep',540,5.6,
 'M3 63C41 65 94 1 67 5C45 9 41 74 16 83C-5 91 6 59 33 70C57 80 70 95 91 86',
 'M6 35C27 29 40 10 31 5C23 0 1 12 5 23C8 32 23 27 36 35',[18,16,4.7]],
 ['Ribbon',620,6.7,
 'M13 57C52 50 82 5 61 5C37 5 38 88 13 85C-5 83 12 57 40 73Q65 89 89 82',
 'M8 34C24 29 44 4 26 5C6 6 -3 23 13 24Q30 25 35 34',[18,14,3.4]],
 ['Knot',710,8.2,
 'M8 68C42 55 82 16 64 8C45 0 39 66 23 80C5 97 -1 69 18 64C41 58 54 94 89 83',
 'M6 34C20 29 43 7 28 5C11 3 -5 26 13 26C22 26 30 30 35 35',[18,15,4]],
 ['Marker',820,10,
 'M7 57C31 56 80 12 63 8C44 4 39 83 12 82C-1 81 13 60 31 68Q62 83 88 79',
 'M7 33C31 21 41 4 25 5C9 6 -2 25 13 26L34 34',[18,15,3.8]]
]
window.lassoStudies=(stroke,point,type)=>loops.map(([name,weight,pen,initial,mark,spot])=>[
 name,'Inter Tight '+weight+' · Pen '+pen,'#182a44','#214ed2','#e0eaff','',
 '-5 -3 411 110',stroke(initial,pen)+type('ighttable',77,77,84,weight,'sw0'),
 stroke(mark,pen*.46+1)+point(...spot)
])
document.addEventListener('DOMContentLoaded',()=>{
 const q=new URLSearchParams(location.search),icons=q.has('icons')
 const i=Number(q.get('id'))-1,variant=loops[i]
 const head=document.querySelector('header')
 if(!variant){
  document.title=icons?'Lighttable / Lasso icons':'Lighttable / Lasso logos'
  head.innerHTML='<h1>Lighttable</h1><span>Lasso &nbsp; / &nbsp; '+(icons?'Symbols':'Lettering')+'</span><nav><a href="lettering.html?id=2">Original ↗</a><a href="'+(icons?'lasso.html':'?icons')+'">'+(icons?'Full logos':'Icons')+' ↗</a></nav>'
  if(icons){
   document.body.classList.add('icons')
   document.querySelectorAll('.study').forEach(a=>{
    const footer=a.querySelector('footer')
    a.href+='&icons'
    footer.before(a.querySelector('.badge svg'))
    footer.replaceChildren(a.querySelector('.word'),footer.firstChild)
   })
  }
  return
 }
 head.querySelector('a').href=icons?'?icons':'lasso.html'
 if(icons)head.querySelectorAll('nav a').forEach(a=>a.href+='&icons')
 const [name,weight,pen]=variant
 const controls=document.querySelector('.info4')
 controls.innerHTML=`<div class="row"><strong>${name}</strong><button>Reset</button></div>
 <label>Lettering<input type="range" min="300" max="850" step="10" value="${weight}"><output></output></label>
 <label>Pen stroke<input type="range" min="2" max="11" step=".1" value="${pen}"><output></output></label>`
 const [type,stroke]=controls.querySelectorAll('input')
 function update(){
  type.nextElementSibling.value=type.value
  stroke.nextElementSibling.value=stroke.value
  document.querySelectorAll('.word text').forEach(el=>el.style.fontWeight=type.value)
  document.querySelectorAll('.word path').forEach(el=>el.setAttribute('stroke-width',stroke.value))
  document.querySelectorAll('.badge path,.tile4 path,.sizes path').forEach(el=>el.setAttribute('stroke-width',(+stroke.value*.46+1).toFixed(2)))
  document.querySelector('.caption span').textContent='Inter Tight '+type.value+' · Pen '+stroke.value
  const symbol=document.querySelector('.tile4 svg').cloneNode(true)
  symbol.setAttribute('color','#182a44')
  document.querySelector('.caption a').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(symbol.outerHTML)
 }
 controls.oninput=update
 controls.querySelector('button').onclick=()=>{type.value=weight;stroke.value=pen;update()}
 update()
})
