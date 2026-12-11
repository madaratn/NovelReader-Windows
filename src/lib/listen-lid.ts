// Whisper's language step: after <|startoftranscript|>, the decoder's first token is the language.
// Only that step is kept (scripts/listen-model/build.py makes the file): 4 blocks whose weights are
// int8 with one scale per output, from the vector that block 0's self-attention always gives, through
// cross-attention over the encoder's keys and values, to the scores of the language tokens and of
// <|nospeech|>. A few million operations: plain JavaScript is enough.
export type Lid={langs:string[],state:number,heads:number,layers:number,t:Record<string,Float32Array|Int8Array>}
export type LidResult={langs:{lang:string,p:number}[],noSpeech:number}

export function parseLid(bytes:Uint8Array):Lid{
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 if(String.fromCharCode(...bytes.subarray(0,4))!=='NRLD'||dv.getUint32(4,true)!==1)throw new Error('not a language model file')
 const len=dv.getUint32(8,true),head=JSON.parse(new TextDecoder().decode(bytes.subarray(12,12+len)))
 const base=12+len+((4-(12+len)%4)%4),t:Lid['t']={}
 // (A copy on its own buffer, aligned for Float32Array.)
 const data=bytes.slice(base)
 for(const x of head.tensors){const n=x.shape.reduce((a:number,b:number)=>a*b,1)
  t[x.name]=x.type==='i8'?new Int8Array(data.buffer,x.offset,n):new Float32Array(data.buffer,x.offset,n)}
 return{langs:head.langs,state:head.state,heads:head.heads,layers:head.layers,t}}

function layerNorm(x:Float32Array,w:Float32Array,b:Float32Array){
 const n=x.length;let mu=0;for(let i=0;i<n;i++)mu+=x[i];mu/=n
 let v=0;for(let i=0;i<n;i++){const d=x[i]-mu;v+=d*d}
 const k=1/Math.sqrt(v/n+1e-5),out=new Float32Array(n)
 for(let i=0;i<n;i++)out[i]=(x[i]-mu)*k*w[i]+b[i]
 return out}
function linear(m:Lid,name:string,x:Float32Array){
 const w=m.t[name+'.w'] as Int8Array,s=m.t[name+'.s'] as Float32Array,b=m.t[name+'.b'] as Float32Array,n=x.length,out=new Float32Array(s.length)
 for(let j=0;j<s.length;j++){let acc=0;const o=j*n;for(let i=0;i<n;i++)acc+=w[o+i]*x[i];out[j]=acc*s[j]+b[j]}
 return out}
// erf, to 1.2e-7 (Numerical Recipes, erfc by Chebyshev fitting): GELU as PyTorch computes it.
function erf(x:number){const z=Math.abs(x),t=1/(1+0.5*z)
 const r=t*Math.exp(-z*z-1.26551223+t*(1.00002368+t*(0.37409196+t*(0.09678418+t*(-0.18628806+t*(0.27886807+t*(-1.13520398+t*(1.48851587+t*(-0.82215223+t*0.17087277)))))))))
 return x>=0?1-r:r-1}
const add=(x:Float32Array,y:Float32Array)=>{for(let i=0;i<x.length;i++)x[i]+=y[i]}

/** The language step, given the encoder's cross-attention keys and values ([layers, 1, frames, state] each). */
export function lidStep(m:Lid,ck:Float32Array,cv:Float32Array,frames:number):LidResult{
 const D=m.state,H=m.heads,hd=D/H,scale=1/Math.sqrt(hd)
 const x=new Float32Array(m.t.start as Float32Array),g=(n:string)=>m.t[n] as Float32Array
 const scores=new Float32Array(frames)
 for(let b=0;b<m.layers;b++){
  if(b){const h=layerNorm(x,g(`b${b}.attn_ln.w`),g(`b${b}.attn_ln.b`));add(x,linear(m,`b${b}.o`,linear(m,`b${b}.v`,h)))}
  const q=linear(m,`b${b}.cq`,layerNorm(x,g(`b${b}.cross_ln.w`),g(`b${b}.cross_ln.b`))),att=new Float32Array(D),base=b*frames*D
  for(let h=0;h<H;h++){const o=h*hd;let max=-Infinity
   for(let s=0;s<frames;s++){let acc=0;const k=base+s*D+o;for(let i=0;i<hd;i++)acc+=q[o+i]*ck[k+i];acc*=scale;scores[s]=acc;if(acc>max)max=acc}
   let sum=0;for(let s=0;s<frames;s++){const e=Math.exp(scores[s]-max);scores[s]=e;sum+=e}
   for(let s=0;s<frames;s++){const a=scores[s]/sum,v=base+s*D+o;for(let i=0;i<hd;i++)att[o+i]+=a*cv[v+i]}}
  add(x,linear(m,`b${b}.co`,att))
  const u=linear(m,`b${b}.m1`,layerNorm(x,g(`b${b}.mlp_ln.w`),g(`b${b}.mlp_ln.b`)))
  for(let i=0;i<u.length;i++)u[i]=0.5*u[i]*(1+erf(u[i]/Math.SQRT2))
  add(x,linear(m,`b${b}.m2`,u))}
 const y=layerNorm(x,g('ln.w'),g('ln.b')),out=g('out'),rows=out.length/D,logits=new Float64Array(rows)
 let max=-Infinity
 for(let r=0;r<rows;r++){let acc=0;for(let i=0;i<D;i++)acc+=out[r*D+i]*y[i];logits[r]=acc;if(acc>max)max=acc}
 let sum=0;for(let r=0;r<rows;r++){logits[r]=Math.exp(logits[r]-max);sum+=logits[r]}
 const noSpeech=logits[rows-1]/sum,langSum=sum-logits[rows-1]
 const langs=m.langs.map((lang,i)=>({lang,p:logits[i]/langSum})).sort((a,b)=>b.p-a.p)
 return{langs,noSpeech}}
