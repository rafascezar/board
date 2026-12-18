const stroke=(d,w=3)=>`<path d="${d}" stroke="currentColor" stroke-width="${w}" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`
const solid=d=>`<path fill-rule="evenodd" d="${d}"/>`
const disk=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}"/>`
const box=(x,y,w,h=w)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`
const group=(transform,body)=>`<g transform="${transform}">${body}</g>`
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const orbit='M31 7C17 1 -3 21 5 31C13 42 42 23 36 11C32 3 17 8 11 14'
const loop='M3 26C24 24 38 1 28 3C19 4 19 34 7 35C-1 36 6 25 15 29Q26 37 37 33'
const link='M4 29C4 4 36 36 36 11'
const sets=['Human Intervention','The Gesture','The Instrument','The Living Canvas']
const fonts=['Inter Tight','Public Sans','Archivo','Inter','Manrope','IBM Plex Sans']
// Name, concept, icon, ink, accent, paper, typeface, weight, tracking.
const concepts=[
 [
 ['Red pencil','A hand circles the first letter as if marking a keeper on a contact sheet. The circle alone picks out a single frame.',stroke(orbit,3.4)+box(15,15,10),'#1a1d1c','#e13d20','#f5e9df',0,620,-.055],
 ['Nudge','Lift one letter off the baseline. The separate square is a card being dragged out of alignment.',box(3,18,14,18)+group('rotate(-12 29 13)',box(22,4,14,18))+stroke('M22 34H36',2.6),'#102941','#225bd1','#e1eaff',4,690,-.073],
 ['Proof','Two fast strokes underline a choice. In the symbol, the line turns back into a check mark.',stroke('M4 17L14 28Q24 13 36 5M4 35Q16 30 35 30',4.4),'#192b20','#137550','#e0ecdf',1,550,-.065],
 ['Marquee','A selection box encloses the double t. The icon keeps the handles and the paired stems.',solid('M3 3H37V37H3ZM6 6V34H34V6Z')+box(0,0,9)+box(31,31,9)+box(12,12,6,16)+box(22,12,6,16),'#241c33','#7346c6','#ece6fb',3,540,-.06],
 ['Thread','A loose connector takes over the shared crossbar of the two t’s. The two ends become anchor points.',stroke(link,3.6)+disk(4,29,4)+disk(36,11,4),'#291b22','#b52851','#f4e2e8',0,580,-.045],
 ['Spark','A drawn asterisk replaces the dot on the i. It marks a frame worth returning to.',stroke('M20 3L18 37M2 19L38 17M7 6L32 33M6 32L34 6',4.1),'#1a1a18','#d04a13','#f8e8d3',2,650,-.055]
 ],
 [
 ['Lasso','One line forms an L, crosses itself and gathers a point. The dot stays visible at toolbar size.',stroke('M6 36C30 30 40 5 29 4C17 2 -1 17 6 25C12 32 24 26 36 35',3.6)+disk(18,15,4.5),'#182a44','#224cca','#e0eaff',0,565,-.055],
 ['Quick turn','A sharp turn joins the L and T. The small exit stroke keeps the speed of a marker on glass.',stroke('M15 4L4 33L22 27M18 12L37 7M30 9L19 36L34 26',4.2),'#132c25','#007452','#dceee3',3,600,-.06],
 ['Ribbon','A brush moves from a fine tip to a broad downstroke. The lower loop folds back underneath the name.',solid('M1 33C11 28 16 2 27 2C41 2 24 23 11 28Q22 26 38 32Q35 40 24 35Q11 29 1 36ZM17 22Q31 11 28 6Q25 5 17 22Z'),'#391d1a','#a63727','#f6e6dc',1,510,-.06],
 ['Pinpoint','The lower loop stops on a point, like the final anchor of a path.',stroke('M4 31C20 25 39 2 28 4C14 6 3 39 18 34L30 28',3.1)+disk(32,27,5),'#1d2533','#30568c','#dae5f0',4,620,-.065],
 ['Swoop','An uncrossed, open L ends in a rising underline. It can sit below a selected title or lead into the next shot.',stroke('M16 4C14 12 10 23 4 34Q26 22 37 28',5),'#2d2132','#913e70','#efe1eb',2,710,-.05],
 ['Twin stems','A tall loop and a short crossed stroke make a compact handwritten LT. Both strokes land on one baseline.',stroke('M3 28Q19 17 19 6C19 -3 0 35 10 35Q17 35 30 9Q16 45 36 28M19 18L37 15',3.6),'#17271e','#32714d','#e4ecda',0,660,-.055]
 ],
 [
 ['Datum','The L and T share the footprint of a square frame. The small gap separates its contents from the edges.',solid('M0 0H8V32H40V40H0ZM12 0H40V8H30V28H22V8H12Z'),'#181a18','#e34325','#f4ece2',0,650,-.055],
 ['Gate','Two crop gates face each other across a narrow opening. The width echoes a film strip.',solid('M0 3H17V11H8V29H17V37H0ZM40 3H23V11H32V29H23V37H40Z')+box(13,15,14,10),'#1a2430','#244158','#dee6ea',5,560,-.055],
 ['Offset','A shifted square leaves an L in negative space. The inset window remains clear in a single color.',solid('M0 0H30V7H7V30H0ZM11 11H40V40H11ZM18 18V33H33V18Z'),'#181919','#262725','#e5e5df',2,740,-.045],
 ['Splice','A diagonal cut separates the two halves of a film gate. Both halves keep the same outer radius.',solid('M3 30A20 20 0 0 1 30 3ZM10 37A20 20 0 0 0 37 10Z'),'#32201a','#a33d23','#efe0d6',3,490,-.065],
 ['Ruler','Three measured steps create a shared edge for type and image. The open side reads as an L.',box(1,1,8,38)+box(13,1,8,10)+box(13,15,17,9)+box(13,28,26,11),'#1d2723','#435d4b','#e3e8dc',1,640,-.057],
 ['Viewfinder','A centered opening carries the image. Four notches turn its outer square into an alignment target.',solid('M0 0H18V6H22V0H40V18H34V22H40V40H22V34H18V40H0V22H6V18H0ZM11 11V29H29V11Z'),'#191a22','#343c66','#e4e6f4',4,740,-.065]
 ],
 [
 ['Gather','Three loose cards gather into a stack around a common hinge. Their common edge holds the group together.',repeat(3,i=>group('rotate('+i*24+' 6 35)',box(2,3,8,32))),'#19283b','#275ae3','#dce7ff',4,690,-.07],
 ['Orbit','A point travels around a second object. The orbit becomes a loose boundary around a selection.',solid('M20 1A19 19 0 1 0 39 20H32A12 12 0 1 1 20 8Z')+disk(32,8,6)+disk(20,20,4),'#2e1922','#c73d69','#f6e1e6',0,610,-.055],
 ['Patchwork','Three references share a single frame. The fourth slot is left open for the next idea.',box(1,1,17,23)+box(22,1,17,10)+box(22,15,17,24)+box(1,28,10,11),'#1e3027','#197455','#dfeddf',3,555,-.055],
 ['Relay','A drawn connection becomes the shared edge of two objects. It stays attached as the objects move.',box(1,1,15)+box(24,24,15)+stroke('M8 16V24Q8 32 16 32H24M16 8H24Q32 8 32 16V24',3.6),'#281e37','#7647c7','#eae4f6',1,670,-.065],
 ['Ripple','Successive frames grow from one corner, like a board zooming outward to reveal its contents.',repeat(3,i=>group('translate('+i*10+' '+i*10+')',solid('M0 0H20V6H6V20H0Z'))),'#2e2018','#d85020','#fae8da',2,650,-.05],
 ['Cluster','Four moving pieces meet at a shared center. Their curved edges leave an open space for a new idea.',repeat(4,i=>group('rotate('+i*90+' 20 20)',solid('M2 2H19V10Q19 19 10 19H2Z'))),'#20261c','#596c2b','#e7edce',0,620,-.055]
 ]
]
