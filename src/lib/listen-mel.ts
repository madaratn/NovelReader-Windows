// The sound as Whisper hears it (whisper/audio.py, log_mel_spectrogram): 16 kHz mono, 30 s
// (480,000 samples, cut or completed with silence), a frame of 400 samples every 160 (the signal
// mirrored at both ends, as torch.stft does), a periodic Hann window, the power of 201 frequencies,
// 80 mel bands (Slaney's scale, the filters librosa makes and Whisper ships), log10, at most 8 below
// the loudest, then (x + 4) / 4. 3000 frames, band by band: the encoder's input [1, 80, 3000].
export const RATE=16000,SAMPLES=480000,FRAMES=3000,MELS=80
const N=400,HOP=160,BINS=N/2+1,PAD=N/2

// ---- FFT of 400 points (4·4·5·5), decimation in time ----
const FACTORS=[4,4,5,5]
const COS=new Float64Array(N),SIN=new Float64Array(N)
for(let j=0;j<N;j++){COS[j]=Math.cos(2*Math.PI*j/N);SIN[j]=-Math.sin(2*Math.PI*j/N)} // e^(-2πij/N)
const tr=new Float64Array(5),ti=new Float64Array(5)
/** y[yo..yo+n) = DFT of x[xo], x[xo+stride]… (n values). */
function fftRec(xr:Float64Array,xi:Float64Array,xo:number,stride:number,n:number,f:number,yr:Float64Array,yi:Float64Array,yo:number){
 if(n===1){yr[yo]=xr[xo];yi[yo]=xi[xo];return}
 const r=FACTORS[f],m=n/r,step=N/n
 for(let q=0;q<r;q++)fftRec(xr,xi,xo+q*stride,stride*r,m,f+1,yr,yi,yo+q*m)
 for(let k=0;k<m;k++){
  for(let q=0;q<r;q++){const w=(q*k*step)%N,a=yr[yo+q*m+k],b=yi[yo+q*m+k];tr[q]=a*COS[w]-b*SIN[w];ti[q]=a*SIN[w]+b*COS[w]}
  for(let s=0;s<r;s++){let sr=0,si=0
   for(let q=0;q<r;q++){const w=((q*s)%r)*(N/r);sr+=tr[q]*COS[w]-ti[q]*SIN[w];si+=tr[q]*SIN[w]+ti[q]*COS[w]}
   yr[yo+s*m+k]=sr;yi[yo+s*m+k]=si}}}
/** The DFT of 400 complex values (for the tests). */
export function fft400(re:Float64Array,im:Float64Array){const yr=new Float64Array(N),yi=new Float64Array(N);fftRec(re,im,0,1,N,0,yr,yi,0);return{re:yr,im:yi}}

// ---- The mel filters (librosa.filters.mel(sr=16000, n_fft=400, n_mels=80), Slaney) ----
const toMel=(f:number)=>f<1000?f*3/200:15+Math.log(f/1000)/(Math.log(6.4)/27)
const toHz=(m:number)=>m<15?m*200/3:1000*Math.exp(Math.log(6.4)/27*(m-15))
export function melFilters():Float32Array{
 const out=new Float32Array(MELS*BINS),top=toMel(RATE/2),f=new Float64Array(MELS+2)
 for(let i=0;i<MELS+2;i++)f[i]=toHz(top*i/(MELS+1))
 for(let i=0;i<MELS;i++){const norm=2/(f[i+2]-f[i])
  for(let k=0;k<BINS;k++){const hz=k*RATE/N,lo=(hz-f[i])/(f[i+1]-f[i]),hi=(f[i+2]-hz)/(f[i+2]-f[i+1]);out[i*BINS+k]=Math.max(0,Math.min(lo,hi))*norm}}
 return out}
let filters:{w:Float32Array,from:Int32Array,to:Int32Array}|null=null
function bands(){
 if(filters)return filters
 const w=melFilters(),from=new Int32Array(MELS),to=new Int32Array(MELS)
 for(let i=0;i<MELS;i++){let a=0,b=-1;for(let k=0;k<BINS;k++)if(w[i*BINS+k]>0){if(b<0)a=k;b=k}from[i]=a;to[i]=b+1}
 return filters={w,from,to}}

/** The encoder's input for [pcm] (16 kHz mono, the first 30 s): 80 × 3000 values. */
export function logMel(pcm:Float32Array):Float32Array{
 const x=new Float32Array(SAMPLES+2*PAD),n=Math.min(pcm.length,SAMPLES)
 x.set(pcm.subarray(0,n),PAD)
 for(let j=0;j<PAD;j++){x[PAD-1-j]=x[PAD+1+j];x[PAD+SAMPLES+j]=x[PAD+SAMPLES-2-j]} // mirrored ends
 const win=new Float64Array(N);for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N)
 const{w,from,to}=bands(),mel=new Float32Array(MELS*FRAMES)
 const re=new Float64Array(N),im=new Float64Array(N),yr=new Float64Array(N),yi=new Float64Array(N),pa=new Float64Array(BINS),pb=new Float64Array(BINS)
 // Two frames at once: one in the real part, the next in the imaginary part.
 for(let t=0;t<FRAMES;t+=2){
  const a=t*HOP,b=(t+1)*HOP
  for(let i=0;i<N;i++){re[i]=x[a+i]*win[i];im[i]=t+1<FRAMES?x[b+i]*win[i]:0}
  fftRec(re,im,0,1,N,0,yr,yi,0)
  for(let k=0;k<BINS;k++){const j=(N-k)%N
   const ar=(yr[k]+yr[j])/2,ai=(yi[k]-yi[j])/2,br=(yi[k]+yi[j])/2,bi=(yr[j]-yr[k])/2
   pa[k]=ar*ar+ai*ai;pb[k]=br*br+bi*bi}
  for(let m=0;m<MELS;m++){let sa=0,sb=0;for(let k=from[m];k<to[m];k++){const f=w[m*BINS+k];sa+=f*pa[k];sb+=f*pb[k]}
   mel[m*FRAMES+t]=sa;if(t+1<FRAMES)mel[m*FRAMES+t+1]=sb}}
 let max=-Infinity
 for(let i=0;i<mel.length;i++){const v=Math.log10(Math.max(mel[i],1e-10));mel[i]=v;if(v>max)max=v}
 for(let i=0;i<mel.length;i++)mel[i]=(Math.max(mel[i],max-8)+4)/4
 return mel}
