// Who answers the system's media controls (the keyboard's media keys, the Windows media overlay,
// the phone's notification and lock screen): the music or a video, whichever started last.
// The other one leaves them alone, so a key never plays both (src/lib/music.ts,
// src/features/media-session.ts).
export type MediaOwner='music'|'video'|''
let who:MediaOwner=''
export const mediaOwner=()=>who
export function claimMedia(w:MediaOwner){who=w}
export function leaveMedia(w:MediaOwner){if(who===w)who=''}
