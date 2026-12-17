// Numbers in words, as the voices say them (lib/voices/g2p.ts): what num2words (Python, used by
// misaki) gives in English, without its "and"s and commas (misaki drops them).
const ONES=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen']
const TENS=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety']
const SCALES=['','thousand','million','billion','trillion','quadrillion','quintillion']

function below1000(n:number):string[]{
 const w:string[]=[],h=Math.floor(n/100),r=n%100
 if(h)w.push(ONES[h],'hundred')
 if(r){if(r<20)w.push(ONES[r]);else{const t=Math.floor(r/10),o=r%10;w.push(o?TENS[t]+'-'+ONES[o]:TENS[t])}}
 return w}

/** "1234" → one thousand two hundred thirty-four (the words, hyphens kept inside tens). */
export function cardinal(n:number|bigint):string[]{
 let v=BigInt(n);if(v===0n)return['zero']
 const neg=v<0n;if(neg)v=-v
 const groups:number[]=[];while(v>0n){groups.push(Number(v%1000n));v/=1000n}
 if(groups.length>SCALES.length)return String(n).split('').map(d=>ONES[Number(d)]||'')
 const w:string[]=neg?['minus']:[]
 for(let i=groups.length-1;i>=0;i--){if(!groups[i])continue;w.push(...below1000(groups[i]));if(SCALES[i])w.push(SCALES[i])}
 return w}

const ORD:Record<string,string>={one:'first',two:'second',three:'third',five:'fifth',eight:'eighth',nine:'ninth',twelve:'twelfth'}
/** 21 → twenty-first. */
export function ordinal(n:number):string[]{
 const w=cardinal(n),last=w.pop()!,parts=last.split('-'),end=parts.pop()!
 const o=ORD[end]||(end.endsWith('y')?end.slice(0,-1)+'ieth':end+'th')
 return[...w,[...parts,o].join('-')]}

/** 1984 → nineteen eighty-four, 1905 → nineteen oh-five, 2005 → two thousand five, 2010 → twenty ten. */
export function year(n:number):string[]{
 const high=Math.floor(n/100),low=n%100
 if(high===0||high%10===0&&low<10||high>=100)return cardinal(n)
 return[...cardinal(high),...(low===0?['hundred']:low<10?['oh-'+ONES[low]]:cardinal(low))]}

/** 3.14 → three point one four (the digits after the point one by one). */
// (As a float: trailing zeros go, "3.10" is three point one, "3.0" three point zero.)
export function decimal(s:string):string[]{
 const[i,f0='']=s.split('.'),f=f0.replace(/0+$/,'')||'0'
 return[...(i?cardinal(BigInt(i)):['zero']),'point',...f.split('').map(d=>ONES[Number(d)])]}
