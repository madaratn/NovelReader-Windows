// Staying in a watch party (features/watch-party.tsx): when a silent friend is given up, and who
// takes over the code when the host is gone. Kept apart to be tested (tests/unit/party-link.test.cjs).

/** The connection itself: 'up' while packets go through (the other device's network answers, even
 * when its app says nothing), 'down' once they stopped, '' not known (not connected yet, a test). */
export type LinkState='up'|'down'|''

/** How long a silent friend is waited for before the link is called lost: a guest about its host
 * (it then reconnects), the host about a guest (it then lets them go). Silence over a link that
 * still answers is an app that is only quiet for a while (a phone in the background, a window the
 * system slows down): it comes back by itself, so it is given much longer. */
export function quietLimit(role:'host'|'guest',link:LinkState):number{
 if(role==='guest')return link==='up'?45000:12000
 return link==='up'?60000:15000}

/** This device's own timers stopped for a while (asleep, in the background): above this gap
 * between two checks, the silence of the others is counted from the moment it woke up. */
export const ASLEEP=4000

/** The order in which the guests take over the code when the host is gone: the friend the host
 * named when leaving (if any), then the others in the order they joined. */
export function takeOverOrder(members:string[],hostId:string,next=''):string[]{
 const guests=members.filter(id=>id!==hostId)
 return next?[next,...guests.filter(id=>id!==next)]:guests}

/** During a reconnection, may this device take over the code now? rank: its place in
 * takeOverOrder (-1: never, the old host itself for one); fails: joins that failed in a row;
 * handedOver: the host named a friend when leaving. The first one takes over after two failed
 * joins (at once when it was named), the next ones later, in case the first one is gone too. */
export function mayTakeOver(rank:number,fails:number,handedOver=false):boolean{
 if(rank<0)return false
 if(rank===0&&handedOver)return true
 return fails>=2+3*rank}

/** How long a reconnection goes on before giving up: a network out for a few minutes (a train,
 * a router that restarts) still finds the party again. */
export const RECOVER_FOR=10*60000

/** The wait between two tries: quick at first, then calmer. */
export function retryWait(elapsed:number):number{return elapsed<60000?1000:elapsed<180000?3000:5000}
