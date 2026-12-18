const frames=[
 ['Inset','The L holds the T inside its lower corner.',
 'M4 4H21V79H79V96H4Z','M30 4H96V21H71V70H54V21H30Z'],
 ['Slide','A narrow gap separates the T from the slide mounted behind it.',
 'M4 21H19V81H79V96H4Z','M27 27H96V42H69V73H54V42H27Z','M4 4H79V19H4ZM81 42H96V96H81Z'],
 ['Window','The foot of the L meets the T to close a small viewing window.',
 'M4 4H23V77H68V96H4Z','M32 4H96V23H74V96H55V23H32Z','M32 31H47V68H32Z'],
 ['Overpass','A long T passes through a cut in the L and drops below its baseline.',
 'M4 4H20V60H51V76H4ZM83 60H96V76H83Z','M28 13H96V30H75V96H59V30H28Z'],
 ['Dock','The T rests on the L like a card snapping to a guide.',
 'M4 4H24V76H96V96H4Z','M33 4H96V24H75V67H54V24H33Z','M33 33H45V67H33ZM84 33H96V67H84Z'],
 ['Split frame','The L sits on the front plane. The crossbar extends behind it to complete a second frame.',
 'M4 29H21V79H71V96H4Z','M4 4H96V21H59V71H42V21H4Z','M79 29H96V96H79Z']
]
const traces=[
 ['Flick','The first downstroke turns into the L’s foot. The second peak folds into a t with a short cross stroke.',
 'M39 16C43 20 22 78 30 86Q36 94 51 60','M51 60C77 -4 83 3 76 29L65 73Q61 96 91 59M53 43L88 37','M7 77C14 58 31 4 39 16',11],
 ['Loop','A tall loop writes the l. Its exit stroke rises straight into the crossed t.',
 'M7 71C47 39 54 0 38 11C26 19 10 90 29 87Q43 86 57 56','M57 56L77 12C63 45 44 119 91 64M49 39L92 34','',9],
 ['Switchback','The low turn is an L. The return stroke climbs into a broad, slanted T.',
 'M34 12L12 75Q8 89 24 83L51 71','M45 25L91 15M72 20L52 84','M52 84Q51 92 60 84L88 56',12],
 ['Tether','The tail of the L becomes a connector, crossing the second stem to form the t.',
 'M32 13C26 39 4 91 21 87C31 86 37 62 49 50','M49 50Q63 37 91 41M76 12C72 33 40 113 87 77','M7 53Q32 4 32 13',10],
 ['Underscore','The long L sweeps under the second stroke. A single crossbar completes the T.',
 'M10 63C25 21 49 -13 32 40L18 81Q15 91 32 86L85 78','M41 34Q58 17 92 17M73 20L52 67','',11],
 ['Relay','A rounded L hands off to a tight loop. The loop doubles as the crossbar of a handwritten t.',
 'M8 74L28 20Q40 -2 34 29L22 74Q18 101 43 74L56 51','M56 51C82 54 96 29 75 33C57 37 43 60 56 51M77 11L57 79Q55 97 90 65','',9]
]
// Each square has the same 96 × 96 outer bounds, with 90° corners.
const border=w=>'M2 2H98V98H2Z M'+(2+w)+' '+(2+w)+'V'+(98-w)+'H'+(98-w)+'V'+(2+w)+'Z'
const squares=[
 ['Frame','The L forms two sides of the frame. The T shares its top edge.',
 'M2 2H18V82H98V98H2Z','M26 2H98V18H70V74H54V18H26Z',border(4)],
 ['Inset','A continuous square border surrounds the original Inset proportions.',
 'M16 16H29V71H71V84H16Z','M36 16H84V29H67V64H54V29H36Z',border(6)],
 ['Full bleed','The L and T meet the edges of a single square, leaving two open panels.',
 'M2 2H18V82H98V98H2Z','M18 2H98V18H62V82H46V18H18Z',border(7)],
 ['Selection','Four square handles mark the editable corners of a selected frame.',
 'M20 20H32V68H68V80H20Z','M38 20H80V32H65V62H53V32H38Z',
 'M7 7H93V93H7Z M11 11V89H89V11Z M2 2H16V16H2Z M84 2H98V16H84Z M2 84H16V98H2Z M84 84H98V98H84Z'],
 ['Grid','The T divides a square into two columns above the foot of the L.',
 'M16 16H30V70H84V84H16Z','M36 16H84V30H67V64H53V30H36Z',border(9)],
 ['Keyline','A fine outer rule keeps the heavier letterforms clear of the frame.',
 'M12 12H30V70H88V88H12Z','M36 12H88V30H71V64H53V30H36Z',border(3)]
]
const q=new URLSearchParams(location.search)
const framed=q.has('frame'),trace=!framed&&q.has('trace'),list=framed?squares:trace?traces:frames,idx=Number(q.get('id'))-1
const logos=trace&&q.has('logos')
const url='lt.html?'+(framed?'frame&':trace?'trace&':'')+(logos?'logos&':'')
const main=document.querySelector('main'),s=list[idx]
document.body.classList.toggle('trace',trace)
document.body.classList.toggle('framed',framed)
const family=framed?'Board frame':trace?'Trace':'Slide mount'
document.title='Lighttable / '+family+' LT'
function icon(v,download=false){
 const attrs=trace?`fill="none" stroke="currentColor" stroke-width="${v[5]}" stroke-linecap="round" stroke-linejoin="round"`:'fill="currentColor"'
 return `<svg xmlns="http://www.w3.org/2000/svg" class="symbol5" viewBox="0 0 100 100" aria-hidden="true" ${download?'color="'+(trace?'#087550':'#2854ee')+'"':''} ${attrs}>${['ell','tee','extra'].map((c,i)=>v[2+i]?'<path class="'+c+'" d="'+v[2+i]+'"/>':'').join('')}</svg>`
}
const lock=v=>'<div class="signature">'+icon(v)+'Lighttable</div>'
document.querySelector('header').innerHTML=`<h1>${s?'<a href="'+url+'">← '+family+'</a>':'Lighttable'}</h1><span>${s?'0'+(idx+1)+' &nbsp; / &nbsp; '+s[0]:family+' &nbsp; / &nbsp; LT monograms'} <span class="key"> &nbsp; · &nbsp; <b>L</b> + <i>T</i></span></span><nav>${s?'<a href="'+url+'id='+((idx+5)%6+1)+'">←</a><a href="'+url+'id='+((idx+1)%6+1)+'">Next →</a>':'<a href="lt.html'+(trace?'':'?trace')+'">'+(trace?'Slide mount':'Trace')+' ↗</a>'}<button aria-pressed="false">Reveal LT</button></nav>`
if(logos&&!s){
 document.title='Lighttable / Trace logos'
 document.querySelector('header>span').firstChild.textContent='Trace  /  Full logos '
 const link=document.querySelector('nav a')
 link.href='lt.html?trace'
 link.textContent='Monograms ↗'
}
if(framed&&!s){
 const link=document.querySelector('nav a')
 link.href='lt.html?id=1'
 link.textContent='Original Inset ↗'
}
const button=document.querySelector('button')
button.onclick=()=>{
 const on=document.body.classList.toggle('reveal')
 button.setAttribute('aria-pressed',String(on));button.textContent=on?'Hide letters':'Reveal LT'
}
if(!s){
 main.classList.toggle('logos',logos)
 main.innerHTML=list.map((v,i)=>`<a class="study" href="${url}id=${i+1}"><div class="row"><span><small>0${i+1}</small>${v[0]}</span><b>↗</b></div>${logos?lock(v):icon(v)}<footer>${logos?icon(v):lock(v)}<div class="sizes5">${icon(v)}${icon(v)}</div></footer></a>`).join('')
}else{
 main.className='focus5'
 main.innerHTML=`<section class="big">${icon(s)}</section><section class="reverse5">${icon(s)}${lock(s)}</section><footer><span>${s[1]}</span><a download="Lighttable-${s[0]}.svg" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon(s,true))}">Download SVG ↓</a></footer>`
}
