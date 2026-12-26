// The cover that was pressed travels to its place at the top of the title's page, instead of
// vanishing with the list and reappearing there: the page reads as one place the person moved
// through. Done by hand (a copy of the cover moved across the screen), not with the browser's
// view transitions: those freeze the page while they run and swallow what is pressed meanwhile,
// and a page that feels slower to answer is the opposite of what this is for.
// Nothing here changes what the app does: without it (less motion asked for, a cover that was
// not pressed, a page that took too long) the title's page simply appears, as before.

type Pressed={at:number,rect:DOMRect,src:string,bg:string,radius:string}
let pressed:Pressed|null=null
const CARDS='.libcard,.librow,.resultcard,.row-card,.home-card,.listitem,.billboard'
const calm=()=>typeof window==='undefined'||!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
// (A page opened from the keyboard was not opened by the cover pressed before.)
if(typeof window!=='undefined')window.addEventListener('keydown',()=>{pressed=null},true)
if(typeof window!=='undefined')window.addEventListener('pointerdown',e=>{
 pressed=null
 const card=(e.target as HTMLElement|null)?.closest?.(CARDS) as HTMLElement|null
 const el=card?.querySelector<HTMLElement>('.libcover');if(!el)return
 const rect=el.getBoundingClientRect();if(rect.width<8||rect.height<8)return
 const cs=getComputedStyle(el)
 pressed={at:Date.now(),rect,src:el instanceof HTMLImageElement&&el.complete&&el.naturalWidth>0?el.currentSrc||el.src:'',bg:el.style.background||cs.backgroundImage||'',radius:cs.borderRadius}},true)

/** The cover's place on a title's page (a ref on it): the cover last pressed, if it was pressed a
 *  moment ago, flies there from where it was. */
export function landCover(place:HTMLElement|null){
 const from=pressed;if(!place||!from)return
 pressed=null
 if(calm()||Date.now()-from.at>8000||typeof place.animate!=='function')return
 // (The cover that arrives by flying does not also come in the way the page's own does: measured
 // without that entrance, and never played after the flight.)
 place.classList.add('flown')
 const to=place.getBoundingClientRect()
 // (Nowhere to land, already there, or off the screen: nothing to show, the page comes in as usual.)
 if(to.width<8||to.height<8||Math.abs(to.left-from.rect.left)<4&&Math.abs(to.top-from.rect.top)<4||to.bottom<0||to.top>window.innerHeight){place.classList.remove('flown');return}
 const fly=document.createElement(from.src?'img':'div') as HTMLElement
 if(from.src){(fly as HTMLImageElement).src=from.src;(fly as HTMLImageElement).alt='';(fly as HTMLImageElement).referrerPolicy='no-referrer'}else fly.style.background=from.bg
 fly.setAttribute('aria-hidden','true');fly.className='cover-flight'
 Object.assign(fly.style,{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px'})
 const dx=from.rect.left-to.left,dy=from.rect.top-to.top,sx=from.rect.width/to.width,sy=from.rect.height/to.height
 document.body.appendChild(fly)
 place.classList.add('landing')
 const done=()=>{fly.remove();place.classList.remove('landing')}
 try{
  const a=fly.animate([{transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`,borderRadius:from.radius},{transform:'none',borderRadius:getComputedStyle(place.querySelector('.libcover')||place).borderRadius}],{duration:380,easing:'cubic-bezier(.2,.7,.2,1)'})
  a.onfinish=done;a.oncancel=done
  // (Whatever happens to the animation, the copy never stays.)
  setTimeout(done,700)
 }catch{done()}}
