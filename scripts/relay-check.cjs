// Checks the relays a watch party can fall back on when two devices cannot reach each
// other directly (4G, strict home routers, company networks): for each relay address,
// whether it answers (a relayed address is obtained), and a real connection between two
// connections forced through it (time to connect, round trip, throughput).
//   node scripts/relay-check.cjs [--json out.json]
// Runs in Chromium (Playwright), like the app's WebRTC.
const http = require('http')
const fs = require('fs')
const { chromium } = require('@playwright/test')

const PEERJS = { username: 'peerjs', credential: 'peerjsp' }
const OPEN = { username: 'openrelayproject', credential: 'openrelayproject' }
const SERVERS = [
  ['PeerJS EU, UDP 3478', { urls: 'turn:eu-0.turn.peerjs.com:3478', ...PEERJS }],
  ['PeerJS US, UDP 3478', { urls: 'turn:us-0.turn.peerjs.com:3478', ...PEERJS }],
  ['PeerJS EU, TCP 3478', { urls: 'turn:eu-0.turn.peerjs.com:3478?transport=tcp', ...PEERJS }],
  ['PeerJS US, TCP 3478', { urls: 'turn:us-0.turn.peerjs.com:3478?transport=tcp', ...PEERJS }],
  ['PeerJS EU, TCP 443', { urls: 'turn:eu-0.turn.peerjs.com:443?transport=tcp', ...PEERJS }],
  ['PeerJS EU, TLS 443', { urls: 'turns:eu-0.turn.peerjs.com:443?transport=tcp', ...PEERJS }],
  ['PeerJS EU, TLS 5349', { urls: 'turns:eu-0.turn.peerjs.com:5349?transport=tcp', ...PEERJS }],
  ['PeerJS US, TLS 443', { urls: 'turns:us-0.turn.peerjs.com:443?transport=tcp', ...PEERJS }],
  ['Open Relay, UDP 80', { urls: 'turn:openrelay.metered.ca:80', ...OPEN }],
  ['Open Relay, TCP 443', { urls: 'turn:openrelay.metered.ca:443?transport=tcp', ...OPEN }],
  ['Open Relay, TLS 443', { urls: 'turns:openrelay.metered.ca:443?transport=tcp', ...OPEN }],
  ['PeerJS server, UDP 3478', { urls: 'turn:0.peerjs.com:3478', ...PEERJS }],
  ['freeturn, UDP 3478', { urls: 'turn:freeturn.net:3478', username: 'free', credential: 'free' }],
  ['freeturn, TCP 3478', { urls: 'turn:freeturn.net:3478?transport=tcp', username: 'free', credential: 'free' }],
  ['freeturn, TLS 5349', { urls: 'turns:freeturn.tel:5349', username: 'free', credential: 'free' }],
  ...(process.env.LOCAL_TURN ? [['Local coturn, UDP', { urls: 'turn:' + process.env.LOCAL_TURN + ':3478', username: 'test', credential: 'test' }], ['Local coturn, TCP', { urls: 'turn:' + process.env.LOCAL_TURN + ':3478?transport=tcp', username: 'test', credential: 'test' }]] : []),
  ['Google STUN', { urls: 'stun:stun.l.google.com:19302' }],
  ['Cloudflare STUN', { urls: 'stun:stun.cloudflare.com:3478' }],
]

const PAGE = `<!doctype html><meta charset="utf-8"><title>relay check</title><script>
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)]||0}
window.gather=async(server,policy)=>{
 const pc=new RTCPeerConnection({iceServers:[server],iceTransportPolicy:policy}),errors=[]
 pc.onicecandidateerror=e=>{if(errors.length<4)errors.push((e.errorCode||'')+' '+(e.errorText||'')+' '+(e.url||''))}
 pc.createDataChannel('x');await pc.setLocalDescription(await pc.createOffer())
 const t0=performance.now()
 await new Promise(r=>{const t=setTimeout(r,9000);pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(t);r()}}})
 const st=await pc.getStats(),got=[]
 st.forEach(s=>{if(s.type==='local-candidate'&&s.candidateType!=='host')got.push(s.candidateType+'/'+(s.relayProtocol||s.protocol))})
 pc.close();return{got,ms:Math.round(performance.now()-t0),errors}}
window.loop=async(server)=>{
 const cfg={iceServers:[server],iceTransportPolicy:'relay'},a=new RTCPeerConnection(cfg),b=new RTCPeerConnection(cfg)
 a.onicecandidate=e=>{if(e.candidate)b.addIceCandidate(e.candidate).catch(()=>{})};b.onicecandidate=e=>{if(e.candidate)a.addIceCandidate(e.candidate).catch(()=>{})}
 const ch=a.createDataChannel('d');ch.binaryType='arraybuffer';let rch=null;b.ondatachannel=e=>{rch=e.channel;rch.binaryType='arraybuffer'}
 const t0=performance.now()
 const opened=new Promise((res,rej)=>{ch.onopen=res;setTimeout(()=>rej(new Error('no connection in 20 s')),20000)})
 await a.setLocalDescription(await a.createOffer());await b.setRemoteDescription(a.localDescription)
 await b.setLocalDescription(await b.createAnswer());await a.setRemoteDescription(b.localDescription)
 try{await opened}catch(e){const s=a.iceConnectionState;a.close();b.close();return{ok:false,why:e.message,state:s}}
 const connectMs=Math.round(performance.now()-t0)
 while(!rch||rch.readyState!=='open')await sleep(20)
 const rtts=[];rch.onmessage=e=>rch.send(e.data)
 for(let i=0;i<10;i++){const s=performance.now();await new Promise(r=>{ch.onmessage=()=>r();ch.send('p'+i)});rtts.push(performance.now()-s)}
 const N=3*1024*1024,chunk=new Uint8Array(16000);let got=0
 const done=new Promise(r=>{rch.onmessage=e=>{got+=e.data.byteLength||0;if(got>=N)r()}})
 const s=performance.now();let sent=0;ch.bufferedAmountLowThreshold=1<<20
 while(sent<N){if(ch.bufferedAmount>(4<<20))await new Promise(r=>{ch.onbufferedamountlow=r});ch.send(chunk);sent+=chunk.length}
 await Promise.race([done,sleep(30000)])
 const secs=(performance.now()-s)/1000
 const st=await a.getStats();let local=null
 st.forEach(x=>{if(x.type==='transport'&&x.selectedCandidatePairId){const p=st.get(x.selectedCandidatePairId);local=p&&st.get(p.localCandidateId)}})
 a.close();b.close()
 return{ok:got>=N,connectMs,rttMs:Math.round(median(rtts)),mbps:+(got*8/secs/1e6).toFixed(1),got,via:local?local.candidateType+'/'+(local.relayProtocol||local.protocol):''}}
</script>`

;(async () => {
  const out = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : ''
  const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE) })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  const results = []
  for (const [name, ice] of SERVERS) {
    const turn = /^turns?:/.test(ice.urls)
    const g = await page.evaluate(([s, p]) => window.gather(s, p), [ice, turn ? 'relay' : 'all']).catch(e => ({ got: [], errors: [String(e.message || e)] }))
    let l = null
    if (turn && g.got.some(x => x.startsWith('relay'))) l = await page.evaluate(s => window.loop(s), ice).catch(e => ({ ok: false, why: String(e.message || e) }))
    const r = { name, url: ice.urls, answers: g.got.length > 0, candidates: [...new Set(g.got)], gatherMs: g.ms, errors: g.errors, loop: l }
    results.push(r)
    console.log((r.answers ? (l ? (l.ok ? '✓' : '✗') : '✓') : '✗') + ' ' + name.padEnd(22) + ' ' +
      (r.answers ? r.candidates.join(',') : 'no answer ' + (g.errors || []).join(' | ')) +
      (l ? (l.ok ? `  connect ${l.connectMs} ms, round trip ${l.rttMs} ms, ${l.mbps} Mbit/s (${l.via})` : `  relayed connection failed: ${l.why} ${l.state || ''}`) : ''))
  }
  await browser.close(); server.close()
  if (out) fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), results }, null, 1))
  const usable = results.filter(r => r.loop && r.loop.ok).length
  console.log('RELAYS usable', usable, 'of', results.filter(r => /^turns?:/.test(r.url)).length)
})().catch(e => { console.error(e); process.exit(1) })
