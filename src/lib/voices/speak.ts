// Reading a paragraph aloud with a literature voice: its pieces (lib/voices/kokoro.ts) are made one
// after the other by the native engine and played back to back (Web Audio) while the next is being
// made; the next paragraph is made ahead while this one plays (prefetch), so the reading goes on
// without a gap. The words are followed (onboundary) from where each starts in its piece.
import{pieces,trim,SAMPLE_RATE,type Piece,type Voice}from'./kokoro'
import type{Phonemized}from'./g2p'

export type Synth=(ids:number[],voice:Voice,speed:number)=>Promise<Float32Array>
export type Handlers={onstart?:()=>void,onend?:()=>void,onerror?:(message:string)=>void,onboundary?:(charIndex:number,charLength:number)=>void}
type Made={audio:Float32Array,piece:Piece}

const PARAGRAPH_PAUSE=0.35

export class Narrator{
 private ctx:AudioContext|null=null
 private token=0
 private sources:AudioBufferSourceNode[]=[]
 private timers:any[]=[]
 // Pieces made or being made: "voice|speed|text" → each piece's sound, in order.
 private made=new Map<string,Promise<Made>[]>()
 private queue:Promise<unknown>=Promise.resolve()
 constructor(private phonemize:(text:string,voice:Voice)=>Promise<Phonemized>,private synth:Synth){}

 private audio(){
  if(!this.ctx||this.ctx.state==='closed'){const AC=(window as any).AudioContext||(window as any).webkitAudioContext;this.ctx=new AC({sampleRate:SAMPLE_RATE})}
  if(this.ctx!.state==='suspended')this.ctx!.resume().catch(()=>{})
  return this.ctx!}
 // One engine run at a time (they would only share the processor).
 private run<T>(job:()=>Promise<T>):Promise<T>{const p=this.queue.then(job,job);this.queue=p.catch(()=>{});return p}
 private plan(text:string,voice:Voice,speed:number):Promise<Made>[]|Promise<Promise<Made>[]>{
  const key=voice.id+'|'+speed+'|'+text,have=this.made.get(key)
  if(have)return have
  return this.phonemize(text,voice).then(ph=>{
   const again=this.made.get(key);if(again)return again
   const list=pieces(ph).map(piece=>{
    const p=this.run(async()=>{
     const raw=await this.synth(piece.ids,voice,speed)
     const sound=trim(raw),pause=Math.round(piece.pause/speed*SAMPLE_RATE)
     const audio=new Float32Array(sound.length+pause);audio.set(sound)
     return{audio,piece}})
    // (A piece that failed is made again next time.)
    p.catch(()=>{if(this.made.get(key)===list)this.made.delete(key)})
    return p})
   this.made.set(key,list)
   // (A few paragraphs kept: the one read, the next, one to go back to.)
   while(this.made.size>6)this.made.delete(this.made.keys().next().value!)
   return list})}

 /** Makes a paragraph ahead (the next one), to start it at once. */
 prefetch(text:string,voice:Voice,speed:number){if(text.trim())Promise.resolve(this.plan(text,voice,speed)).catch(()=>{})}

 /** Reads a paragraph: stops what was being read, then onstart, the words, onend. */
 speak(text:string,voice:Voice,speed:number,h:Handlers){
  this.cancel()
  const tok=this.token,ctx=this.audio()
  ;(async()=>{
   const list=await this.plan(text,voice,speed)
   if(tok!==this.token)return
   if(!list.length){h.onend?.();return}
   let at=0,started=false
   for(let k=0;k<list.length;k++){
    const{audio,piece}=await list[k]
    if(tok!==this.token)return
    const last=k===list.length-1,pad=last?Math.round(PARAGRAPH_PAUSE/speed*SAMPLE_RATE):0
    const buf=ctx.createBuffer(1,audio.length+pad,SAMPLE_RATE);buf.getChannelData(0).set(audio)
    const src=ctx.createBufferSource();src.buffer=buf;src.connect(ctx.destination)
    const when=Math.max(ctx.currentTime+0.03,at)
    src.start(when);this.sources.push(src);at=when+buf.duration
    if(!started){started=true;h.onstart?.()}
    // The words: where each starts in the piece's sound (without its pause).
    const spoken=(audio.length-Math.round(piece.pause/speed*SAMPLE_RATE))/SAMPLE_RATE
    for(const w of piece.words){const t=(when-ctx.currentTime+w.at*spoken)*1000;this.timers.push(setTimeout(()=>{if(tok===this.token)h.onboundary?.(w.start,w.end-w.start)},Math.max(0,t)))}
    if(last)src.onended=()=>{if(tok===this.token){this.sources=[];h.onend?.()}}}
  })().catch(e=>{if(tok===this.token)h.onerror?.(String(e?.message||e))})}

 /** Stops at once (what was made stays, to go on from there). */
 cancel(){
  this.token++
  for(const s of this.sources){try{s.onended=null;s.stop()}catch{}}
  this.sources=[]
  for(const t of this.timers)clearTimeout(t)
  this.timers=[]}

 /** Forgets what was made (another voice, the end of the reading). */
 forget(){this.made.clear()}
}
