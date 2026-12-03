const test=require('node:test')
const assert=require('node:assert')
const {translate,batches,parse,HOSTS,WAITS,DOWN_FOR,reset}=require('../../electron/translate.cjs')

const [API,WEB,EXT]=HOSTS.map(h=>new URL(h.url).host)
// A fake of the three addresses. plan(host, n) gives, for the n-th request to that host, a
// status (429…), an Error (thrown, like a network failure), or nothing (answers each q in
// capitals). Waits are recorded instead of slept; the clock is ours.
function endpoint(plan=()=>null){
 const calls=[],waits=[],count={};let clock=1e12
 const fetch=async(url,opt)=>{const host=new URL(url).host;calls.push({url,host,body:opt.body});count[host]=(count[host]||0)+1
  const s=plan(host,count[host])
  if(s instanceof Error)throw s
  if(s)return{ok:false,status:s.status||s,headers:{get:k=>k==='retry-after'&&s.retryAfter?String(s.retryAfter):null}}
  const qs=new URLSearchParams(opt.body).getAll('q');return{ok:true,status:200,json:async()=>qs.map(q=>[q.toUpperCase(),'en'])}}
 return{calls,waits,fetch,sleep:async ms=>{waits.push(ms)},now:()=>clock,later:ms=>{clock+=ms},hosts:()=>calls.map(c=>c.host)}
}
const run=(e,texts,to='fr')=>translate({texts,to},e.fetch,e.sleep,e.now)
// Node's fetch on a name the network does not know.
const notFound=host=>Object.assign(new TypeError('fetch failed'),{cause:Object.assign(new Error('getaddrinfo ENOTFOUND '+host),{code:'ENOTFOUND'})})

test('parse accepts the answer shapes of the endpoint',()=>{
 assert.deepEqual(parse(['a','b'],2),['a','b'])
 assert.deepEqual(parse([['a','en'],['b','en']],2),['a','b'])
 assert.deepEqual(parse('a',1),['a'])
 assert.throws(()=>parse(['a'],2))
})
test('batches: a chapter in one request (up to 50 KB of text and 150 paragraphs)',()=>{
 assert.deepEqual(batches(['x'.repeat(30000),'y'.repeat(30000),'z']),[[0],[1,2]])
 assert.equal(batches(Array(310).fill('a')).length,3)
 const chapter=Array.from({length:100},(_,i)=>'Sunny felt the strain of the battle growing heavier with every passing second, number '+i+'.'.repeat(120))
 assert.equal(batches(chapter).length,1)
})
test('three addresses, in this order: the API, translate.google.com, the Chrome extension one',()=>{
 assert.deepEqual([API,WEB,EXT],['translate.googleapis.com','translate.google.com','clients5.google.com'])
 assert.deepEqual(HOSTS.map(h=>h.client),['gtx','gtx','dict-chrome-ex'])
})
test('translate keeps order, skips blanks, caches; a refusal goes straight to the next address',async()=>{
 reset()
 const e=endpoint((host,n)=>host===API&&n===1?503:null)
 const out=await run(e,['hello','',' world <b>x</b>'])
 assert.deepEqual(out,['HELLO','',' WORLD <B>X</B>'])
 assert.match(e.calls[0].url,/^https:\/\/translate\.googleapis\.com\/translate_a\/t\?client=gtx&sl=auto&tl=fr&format=html$/)
 assert.match(e.calls[1].url,/^https:\/\/translate\.google\.com\/translate_a\/t\?client=gtx&sl=auto&tl=fr&format=html$/)
 assert.equal(new URLSearchParams(e.calls[1].body).getAll('q').length,2)
 assert.deepEqual(e.waits,[],'no wait while another address is left to ask')
 assert.deepEqual(await run(e,['hello']),['HELLO']);assert.equal(e.calls.length,2,'from the cache')
 // The address that answered is used first from now on.
 await run(e,['new text'])
 assert.equal(e.calls[2].host,WEB)
})
test('too many requests everywhere: two rounds, 4 s apart, then "rate-limited" with what each address said',async()=>{
 reset()
 const e=endpoint(()=>429)
 await assert.rejects(run(e,['refused'],'de'),err=>{
  assert.equal(err.code,'rate-limited')
  assert.match(err.message,/^rate-limited — /)
  for(const h of [API,WEB,EXT])assert.ok(err.details.includes(h+' 429'),err.details)
  return true})
 assert.equal(e.calls.length,6)
 assert.deepEqual(e.waits,WAITS)
 // Google gives a time: it is waited (up to 30 s).
 reset()
 const e2=endpoint((host,n)=>host===API&&n===1?{status:429,retryAfter:20}:host===API?null:429)
 assert.deepEqual(await run(e2,['later'],'de'),['LATER'])
 assert.deepEqual(e2.waits,[20000])
 assert.deepEqual(e2.hosts(),[API,WEB,EXT,API])
})
test('an address this network cannot find is left aside for 10 minutes, while another one answers',async()=>{
 reset()
 const e=endpoint((host,n)=>host===EXT?notFound(EXT):n===1?429:null)
 assert.deepEqual(await run(e,['first']),['FIRST'])
 assert.deepEqual(e.hosts(),[API,WEB,EXT,API])
 // Refused again: the next round skips it.
 const e2=endpoint((host,n)=>host===EXT?notFound(EXT):429)
 e2.later(60000)
 await assert.rejects(run(e2,['second']),err=>err.code==='rate-limited'&&/clients5/.test(err.details)===false)
 assert.ok(!e2.hosts().includes(EXT),'not asked again so soon: '+e2.hosts())
 assert.equal(e2.calls.length,4)
})
test('nothing answers (offline): "unreachable", every address is asked again next time',async()=>{
 reset()
 const e=endpoint(host=>notFound(host))
 await assert.rejects(run(e,['offline']),err=>{
  assert.equal(err.code,'unreachable')
  assert.match(err.message,/^unreachable — translate\.googleapis\.com fetch failed ENOTFOUND · translate\.google\.com fetch failed ENOTFOUND · clients5\.google\.com fetch failed ENOTFOUND$/)
  return true})
 assert.equal(e.calls.length,6)
 const e2=endpoint()
 assert.deepEqual(await run(e2,['online']),['ONLINE'])
 assert.deepEqual(e2.hosts(),[API])
})
test('left aside for 10 minutes only',async()=>{
 reset()
 const e=endpoint((host,n)=>host===EXT?notFound(EXT):429)
 await assert.rejects(run(e,['a']))
 assert.equal(e.hosts().filter(h=>h===EXT).length,1)
 const e2=endpoint((host)=>host===EXT?null:429)
 e2.later(DOWN_FOR+1000)
 assert.deepEqual(await run(e2,['b']),['B'])
 assert.deepEqual(e2.hosts(),[API,WEB,EXT])
})
