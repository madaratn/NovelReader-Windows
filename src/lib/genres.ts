// One genre classification for the video libraries and Discover (films, series, anime). Sources
// name genres in their own language and spelling ("Acción", "Action & Adventure", "كوميدي",
// "Super-héros", "Marvel"…): they become the same few names, the English keys of the labels in
// i18n.ts (Superhero → « Super-héros », Comedy → « Comédie »…). A genre no name fits is kept as
// the source wrote it, after the known ones.

export const CANON_GENRES=['Superhero','Action','Adventure','Comedy','Drama','Horror','Sci-Fi','Fantasy','Thriller','Crime','Mystery','Romance','Animation','Family','Documentary','History','War','Western','Music','Sport','Biography','Slice of Life','Supernatural','Psychological','Mecha','Mahou Shoujo','Martial Arts','School','Isekai','Reality-TV','Talk-Show','Game-Show'] as const

const ALIASES:Record<string,string[]>={
 Superhero:['superhero','superheroes','super hero','super heroes','super-hero','super-heroes','superheros','super heros','super-heros','superheroe','superheroes','superheroi','super heroi','super herois','super-heroi','supereroi','supereroe','super kahraman','супергерои','супергерой','супергеройский','بطل خارق','ابطال خارقين','أبطال خارقين','أبطال خارقون','marvel','marvel studios','mcu','dc','dc comics','dceu'],
 Action:['action','accion','acao','azione','aksiyon','экшен','боевик','أكشن','اكشن','حركة','actie'],
 Adventure:['adventure','aventure','aventura','avventura','macera','приключения','مغامرة','مغامرات','avontuur'],
 Comedy:['comedy','comedie','comedia','commedia','komedi','komedie','комедия','كوميدي','كوميديا','كوميدى'],
 Drama:['drama','drame','dramma','dram','драма','دراما'],
 Horror:['horror','horreur','terror','terreur','orrore','korku','ужасы','رعب'],
 'Sci-Fi':['sci-fi','scifi','sci fi','science fiction','science-fiction','ciencia ficcion','ficcao cientifica','fantascienza','bilim kurgu','научная фантастика','фантастика','خيال علمي','sf'],
 Fantasy:['fantasy','fantastique','fantasia','fantastik','fantasie','фэнтези','فانتازيا','خيال'],
 Thriller:['thriller','suspense','gerilim','триллер','إثارة','اثارة','تشويق'],
 Crime:['crime','crimes','policier','crimen','crimine','suc','криминал','جريمة','بوليسي','misdaad'],
 Mystery:['mystery','mystere','misterio','mistero','gizem','детектив','غموض','mysterie'],
 Romance:['romance','romantique','romantic','romantico','romantik','мелодрама','رومانسي','رومانسية','رومانسى'],
 Animation:['animation','animacion','animacao','animazione','animasyon','мультфильм','анимация','رسوم متحركة'],
 Family:['family','famille','familia','famiglia','aile','семейный','عائلي','kids','children','enfants','infantil','jeunesse','kinder'],
 Documentary:['documentary','documentaire','documental','documentario','belgesel','документальный','وثائقي','documentaires'],
 History:['history','historical','histoire','historique','historia','historico','storico','tarih','история','исторический','تاريخي','تاريخ'],
 War:['war','guerre','guerra','savas','военный','حرب','حربي','oorlog'],
 Western:['western','вестерн'],
 Music:['music','musical','musique','musica','muzik','музыка','мюзикл','موسيقى','موسيقي','muziek'],
 Sport:['sport','sports','deporte','deportes','esporte','esportes','spor','спорт','رياضة','رياضي'],
 Biography:['biography','biographie','biografia','biyografi','биография','سيرة ذاتية','سيرة'],
 'Slice of Life':['slice of life','tranche de vie','recuentos de la vida','повседневность'],
 Supernatural:['supernatural','surnaturel','sobrenatural','soprannaturale','dogaustu','сверхъестественное','خارق للطبيعة','خوارق'],
 Psychological:['psychological','psychologique','psicologico','psikolojik','психологический','نفسي'],
 Mecha:['mecha','meka','меха'],
 'Mahou Shoujo':['mahou shoujo','mahou shojo','magical girl','magical girls'],
 'Martial Arts':['martial arts','arts martiaux','artes marciales','artes marciais','arti marziali','боевые искусства','فنون قتالية'],
 School:['school','school life','ecole','escolar','scolaire','школа','مدرسي','مدرسة'],
 Isekai:['isekai'],
 'Reality-TV':['reality-tv','reality tv','reality','telerealite','reality show','تلفزيون الواقع'],
 'Talk-Show':['talk-show','talk show'],
 'Game-Show':['game-show','game show','jeu televise'],
}
// Lower case, without accents (Latin letters), single spaces.
export const genreKey=(s:string)=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[_]+/g,' ').replace(/\s+/g,' ').trim()
const LOOKUP=new Map<string,string>()
for(const[canon,list]of Object.entries(ALIASES)){LOOKUP.set(genreKey(canon),canon);for(const a of list)LOOKUP.set(genreKey(a),canon)}
// Not genres, though some sources list them as such: languages, quality, platforms.
const NOISE=/^(hindi|english|tamil|telugu|malayalam|kannada|bengali|punjabi|marathi|urdu|korean|japanese|chinese|spanish|french|arabic|turkish|dual audio|multi audio|dubbed|subbed|vostfr|vf|hd|full hd|4k|uhd|web-?dl|webrip|bluray|hdrip|480p|720p|1080p|2160p|x264|x265|hevc|netflix|amazon|prime video|disney\+?|hbo( max)?|hulu|apple tv\+?|bollywood|hollywood|tollywood|south|dubbed movies|movies|movie|films?|series|tv shows?|anime|tv|ongoing|completed|new|latest|trending|popular)$/i

// The canonical genres of a list of raw ones, known ones first (in CANON_GENRES order), then
// the others as written. Combined genres are split ("Action & Adventure", "Sci-Fi & Fantasy").
export function canonicalGenres(raw:any):string[]{
 const list=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/[,;|]+/):[]
 const known=new Set<string>(),other:string[]=[]
 for(const x of list){
  const s=String(x||'').trim();if(!s||s.length>40)continue
  const whole=LOOKUP.get(genreKey(s))
  if(whole){known.add(whole);continue}
  const parts=s.split(/\s*(?:&|\+|\/|\band\b|\bet\b|\by\b|\be\b|،)\s*/i).map(p=>p.trim()).filter(Boolean)
  const found=parts.map(p=>LOOKUP.get(genreKey(p))).filter(Boolean) as string[]
  if(found.length){for(const f of found)known.add(f);continue}
  if(NOISE.test(genreKey(s)))continue
  const v=s.replace(/\s+/g,' '),cap=v.charAt(0).toUpperCase()+v.slice(1)
  if(!other.some(o=>genreKey(o)===genreKey(cap)))other.push(cap)
 }
 return[...CANON_GENRES.filter(g=>known.has(g)),...other]
}
export const isCanonGenre=(g:string)=>(CANON_GENRES as readonly string[]).includes(g)
// A library title's genres: the source's, and those found in a public catalogue
// (src/lib/genre-enrich.ts).
export const titleGenres=(x:any)=>canonicalGenres([...(Array.isArray(x?.genres)?x.genres:[]),...(Array.isArray(x?.catalogGenres)?x.catalogGenres:[])])
