const test=require('node:test')
const assert=require('node:assert')
const {translate,batches,parse,HOSTS,WAITS}=require('../../electron/translate.cjs')

// A fake of the endpoint: answers with each q in capitals, or with the statuses given first.
function endpoint(statuses=[]){
 const calls=[],waits=[]
 const fetch=async(url,opt)=>{calls.push({url,body:opt.body});const s=statuses.shift();if(s)return{ok:false,status:s.status||s,headers:{get:k=>k==='retry-after'&&s.retryAfter?String(s.retryAfter):null}}
  const qs=new URLSearchParams(opt.body).getAll('q');return{ok:true,status:200,json:async()=>qs.map(q=>[q.toUpperCase(),'en'])}}
 return{calls,waits,fetch,sleep:async ms=>{waits.push(ms)}}
}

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
test('translate keeps order, skips blanks, caches; a failure goes to the other address',async()=>{
 const e=endpoint([503])
 const out=await translate({texts:['hello','',' world <b>x</b>'],to:'fr'},e.fetch,e.sleep)
 assert.deepEqual(out,['HELLO','',' WORLD <B>X</B>'])
 assert.match(e.calls[0].url,/^https:\/\/translate\.googleapis\.com\/translate_a\/t\?client=gtx&sl=auto&tl=fr&format=html$/)
 assert.match(e.calls[1].url,/^https:\/\/clients5\.google\.com\/translate_a\/t\?client=dict-chrome-ex&sl=auto&tl=fr&format=html$/)
 assert.equal(new URLSearchParams(e.calls[1].body).getAll('q').length,2)
 assert.deepEqual(e.waits,[WAITS[0]])
 const again=await translate({texts:['hello'],to:'fr'},e.fetch,e.sleep)
 assert.deepEqual(again,['HELLO']);assert.equal(e.calls.length,2)
 // The address that answered is used first from now on.
 const e2=endpoint()
 await translate({texts:['new text'],to:'fr'},e2.fetch,e2.sleep)
 assert.match(e2.calls[0].url,/clients5\.google\.com/)
})
test('too many requests: waits 2, 6 and 15 s (or what Google says, up to 30 s), then says "rate-limited"',async()=>{
 const e=endpoint([429,{status:429,retryAfter:20},429,429])
 await assert.rejects(translate({texts:['refused'],to:'de'},e.fetch,e.sleep),err=>err.code==='rate-limited'&&err.message==='rate-limited')
 assert.equal(e.calls.length,4)
 assert.deepEqual(e.waits,[2000,20000,15000])
 const hosts=e.calls.map(c=>new URL(c.url).host)
 assert.deepEqual(hosts.slice(0,2).sort(),HOSTS.map(h=>new URL(h.url).host).sort(),'both addresses are tried')
 // Refused twice, then it answers: no error.
 const e2=endpoint([429,429])
 assert.deepEqual(await translate({texts:['later'],to:'de'},e2.fetch,e2.sleep),['LATER'])
 assert.deepEqual(e2.waits,[2000,6000])
})
