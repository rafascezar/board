const q=new URLSearchParams(location.search)
const k=sets[q.get('set')]?Number(q.get('set')):0
const id=Number(q.get('id'))-1
const logos=q.has('logos')
const family=concepts[k],v=family[id]
const url='?set='+k+(logos?'&logos':'')
const main=document.querySelector('main')
const style=c=>'--face:sw'+c[6]+';--weight:'+c[7]+';--tracking:'+c[8]+'em;--ink:'+c[3]+';--accent:'+c[4]+';--paper:'+c[5]+';--scale:'+(k===0?18.6:k===1?17.6:k===2&&c[6]===2?12.4:15.3)+'cqw'
const svg=(body,cls='mark',view='-2 -2 44 44')=>`<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="${view}" fill="currentColor">${body}</svg>`
const mark=c=>svg(c[2])
const badge=c=>'<span class="badge8">'+mark(c)+'</span>'
const ink=(d,view)=>svg(d,'ink',view).replace('<svg ','<svg preserveAspectRatio="none" ')
function brand(c,i){
 let inside
 if(k===0)inside=[
  '<span>L'+ink(stroke('M26 13C-5 11 -12 44 3 48C27 53 43 3 13 11',2.3),'-1 0 28 54')+'</span>ighttable',
  'Light<span class="lift">t</span>able',
  '<span>Light'+ink(stroke('M1 54Q60 44 124 47L29 56',2.8),'0 0 125 53')+'</span>table',
  'Ligh<span class="edit">tt</span>able',
  'Ligh<span>tt'+ink(stroke('M-4 21C-2 2 37 36 38 14',2.6)+disk(-4,21,2.4)+disk(38,14,2.4),'0 0 35 56')+'</span>able',
  'L<span>ı'+ink(group('translate(-4 -4) scale(.49)',c[2]),'0 0 12 58')+'</span>ghttable'
 ][i]
 else if(k===1){
  const initials=[stroke(loop,2.6),stroke('M15 4L4 35L37 28',4.5),c[2],c[2],c[2],stroke('M3 29C26 14 28 -6 18 7Q0 40 14 34Q25 29 36 33',3.7)]
  inside=svg(initials[i],'initial','0 0 40 40')+'ighttable'
 }else inside=mark(c)+(k===2&&i===2?'LIGHTTABLE':k===3&&[1,3].includes(i)?'lighttable':'Lighttable')
 return '<div class="brand" role="img" aria-label="Lighttable">'+(k===0?'<span>'+inside+'</span>':inside)+'</div>'
}
const title=sets[k]
document.title='Lighttable / '+(v?v[0]:title+(logos?' logos':' icons'))
const header=document.querySelector('header')
header.innerHTML=`<h1>${v?'<a href="'+url+'">← '+v[0]+'</a>':'Lighttable'}</h1><span>0${k+1} &nbsp; / &nbsp; ${title}</span><nav>${v?'<a href="'+url+'&id='+((id+5)%6+1)+'">Previous</a><a href="'+url+'&id='+((id+1)%6+1)+'">Next →</a>':'<a href="?set='+k+(logos?'':'&logos')+'">'+(logos?'Icons':'Full logos')+' ↗</a><a href="?set='+((k+1)%4)+(logos?'&logos':'')+'">Next series →</a>'}</nav>`
if(!v){
 main.innerHTML=family.map((c,i)=>`<a class="study" href="${url}&id=${i+1}" style="${style(c)}">
 <div class="row"><span><small>0${i+1}</small>${c[0]}</span><b>↗</b></div>
 ${logos?brand(c,i):mark(c)}
 <footer>${logos?fonts[c[6]]+' &nbsp; '+c[7]+'<div class="strip">'+c.slice(3,6).map(color=>'<i style="--c:'+color+'"></i>').join('')+'</div>'+badge(c):brand(c,i)+'<div class="mini">'+mark(c)+mark(c)+'</div>'}</footer></a>`).join('')
}else{
 main.style.cssText=style(v)
 function specimen(){
  main.className='focus8'
  main.innerHTML=`<section class="large8"><div class="row">Primary logo</div>${brand(v,id)}<footer>${fonts[v[6]]} &nbsp; ${v[7]}<span>${v.slice(3,6).join('  /  ').toUpperCase()}</span></footer></section>
  <section class="dark8">Reversed symbol${mark(v)}</section>
  <section class="mono8">Monochrome${brand(v,id)}</section>
  <section class="apps8">App icon & toolbar<div>${badge(v)}${badge(v)}<span class="mini">${mark(v)}${mark(v)}</span></div></section>
  <section class="about8"><div><h2>${v[0]}</h2><p>${v[1]}</p></div><div class="tools8"><button>Home ↗</button><button>Canvas ↗</button><a download="Lighttable-${v[0]}.svg" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(mark(v).replace('<svg ','<svg color="'+v[4]+'" '))}">Icon SVG ↓</a></div></section>`
  main.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>preview(i))
  if(k===3){
   const replay=document.createElement('button')
   replay.textContent='Replay motion'
   main.querySelector('.tools8 a').before(replay)
   replay.onclick=()=>{
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
    for(const symbol of main.querySelectorAll('.dark8 .mark,.large8 .mark')){
     Array.from(symbol.children).forEach((piece,i)=>{
      piece.getAnimations().forEach(a=>a.cancel())
      const angle=i*Math.PI/2
      const start=[
       {rotate:(-24*i)+'deg'},
       {rotate:'-135deg',scale:'.6'},
       {translate:(Math.cos(angle)*16)+'px '+(Math.sin(angle)*16)+'px'},
       {scale:'.3'},
       {translate:'-12px -12px'},
       {rotate:'-90deg',scale:'.3'}
      ][id]
      piece.style.transformOrigin=id===0?'6px 35px':'20px 20px'
      piece.animate([reduced?{opacity:.45}:{...start,opacity:0},{opacity:1,rotate:'0deg',translate:'0px 0px',scale:'1'}],
       {duration:reduced?140:680,delay:reduced?0:i*85,fill:'backwards',easing:'cubic-bezier(.2,.78,.2,1)'})
     })
    }
   }
  }
 }
 function preview(board){
  main.className='preview8'
  main.innerHTML=`<div class="switch8"><button>← Identity</button><button aria-pressed="${!board}">Home</button><button aria-pressed="${!!board}">Canvas</button><span>Live Board preview · Changes to boards are saved</span></div><iframe title="Board application"></iframe>`
  const [back,home,canvas]=main.querySelectorAll('button')
  back.onclick=specimen;home.onclick=()=>preview(0);canvas.onclick=()=>preview(1)
  const frame=main.querySelector('iframe')
  frame.onload=()=>{
   const doc=frame.contentDocument
   if(!doc)return
   const sheet=doc.createElement('style')
   // Scope the preview to the logo, leaving the application layout untouched.
   sheet.textContent=Array.from(document.styleSheets[0].cssRules).filter(rule=>rule.selectorText?.startsWith('.brand')||rule.selectorText?.startsWith('.edit')).map(rule=>rule.cssText).join('\n')+
    `@font-face{font-family:sw${v[6]};src:url('/explorations/brand/fonts/${fonts[v[6]].toLowerCase().replaceAll(' ','-')}.woff2');font-weight:100 900}
     .x4-logo .brand{font-size:20px;--ink:currentColor}.x4-logo .brand svg,.home-button .mark{display:block;fill:currentColor;overflow:visible}
     .home-button:has(.mark)::before{display:none!important}.home-button .mark{width:21px;height:21px;color:${v[4]};display:block!important}
     .home-button:has(.mark)>svg:not(.mark){display:none!important}`
   doc.head.append(sheet)
   function apply(){
    const logo=doc.querySelector('.x4-logo')
    if(logo&&!logo.querySelector('.brand')){
     logo.innerHTML=brand(v,id);logo.setAttribute('style',style(v))
    }
    const btn=doc.querySelector('.home-button')
    if(btn&&!btn.querySelector('.mark'))btn.insertAdjacentHTML('afterbegin',mark(v))
   }
   apply()
   new MutationObserver(apply).observe(doc.body,{subtree:true,childList:true})
  }
  frame.src=board?'/?board=primary':'/?home'
 }
 specimen()
}
