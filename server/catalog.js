// Built-in exercises: name | muscle | equipment | movement pattern | ratio | aliases
//
// `ratio` is the 1RM / body mass of an intermediate man, for dumbbells the weight of ONE. With free weights it comes from
// the standards of strengthlevel.com for 70 kg, read in December 2026; for machines, which differ from gym to gym, it is a
// rough figure. Used only to guess an exercise never done: with its own history it is ignored.
const ROWS = `
Panca piana|petto|bilanciere|spinta|1.21|panca,panca bilanciere,panca piana bilanciere,distensioni panca piana,bench press,chest press bilanciere,panca o horiz bench
Panca inclinata|petto|bilanciere|spinta|1.07|panca inclinata bilanciere,incline bench press
Panca declinata|petto|bilanciere|spinta|1.25|panca declinata bilanciere
Panca multipower|petto|bilanciere|spinta|1.2|panca mp,panca piana multipower,panca smith machine
Panca inclinata multipower|petto|bilanciere|spinta|1.05|p incl mp,panca incl multipower,power smith 40,power smith,smith inclinata,panca incl m power,p incl m power,panca incl mp
Panca piana manubri|petto|manubri|spinta|0.5|panca manubri,distensioni manubri,distensioni manubri panca piana,spinte manubri panca piana,panca man,distensione manubri
Panca inclinata manubri|petto|manubri|spinta|0.486|distensioni manubri panca inclinata,spinte manubri panca inclinata,panca 30 manubri,p incl man,p incl man dist,panca incl man
Chest press|petto|macchina|spinta|1.15|chest press macchina,pressa petto,chest,chest o super horiz bench
Horizontal bench press|petto|macchina|spinta|1.15|horiz bench,horizontal bench,super horiz bench,h bench
Croci manubri|petto|manubri|aperture|0.3|croci panca piana,croci con manubri,aperture manubri,croci p orizz,croci panca orizzontale,apert panca,aperture panca,croci panca
Croci panca inclinata|petto|manubri|aperture|0.3|croci inclinate,aperture panca inclinata,apert panca 30,aperture panca 30,p incl man apert,croci p incl
Pullover|petto|manubri|aperture|0.44|pull over,pullover manubrio,pullover con manubrio,pullover man
Croci ai cavi|petto|cavo|aperture|0.28|croci cavi,cavi incrociati,cable crossover,croci cavo alto,croci cavo basso,croci kinesis,croci alla kinesis
Low chest|petto|cavo|aperture|0.29|low chest cavi,croci cavi bassi
Pectoral machine|petto|macchina|aperture|0.86|pec deck,peck deck,pectoral,butterfly,pec fly,peck
Standing multi fly|petto|macchina|aperture|0.86|stand m fly,standing m fly,stand mf,croci stand m fly,stand m fly x petto,multi fly
Piegamenti|petto|corpo|spinta|0|push up,flessioni,pushup,piegamenti sulle braccia
Dip|petto|corpo|spinta|0|dips,dip parallele,parallele,dips parallele,parall,fless parall,flessioni parallele
Lat machine|schiena|macchina|tirata verticale|1.09|lat machine avanti,lat pulldown,lat machine presa larga,lat,lat machine presa stretta,lat machine triangolo,lat machine fr,lat mach fr,lat machine frontale,lat machine pr larga,lat mach,lat mach front,lat mach fr o traz sbarra,trazy bar,trazy bar fr,lat machine trazy bar
Pull down|schiena|macchina|tirata verticale|1.09|pulldown,pull down machine
Pull down inverso|schiena|macchina|tirata verticale|1.09|pull down inv,pulldown inverso,lat machine presa inversa,lat machine inversa
Trazioni|schiena|corpo|tirata verticale|0|trazioni alla sbarra,pull up,trazioni presa prona,traz sbarra,traz sb
Trazioni presa inversa|schiena|corpo|tirata verticale|0|chin up,trazioni presa supina,trazioni supine,traz pr inv,traz sb pr inv
Australian pull up|schiena|corpo|tirata orizzontale|0|austr pull up,traz sb austr pull up,rematore inverso,trazioni orizzontali,inverted row
High row|schiena|macchina|tirata verticale|0.75|super high row,high row machine
Iliac pull down|schiena|macchina|tirata verticale|1.49|iliac pulldown
Pulley|schiena|macchina|tirata orizzontale|1.03|pulley basso,low row,pulley triangolo,cable row,seated row
Rematore bilanciere|schiena|bilanciere|tirata orizzontale|1.1|rematore,barbell row,rematore con bilanciere,rem con bil,rem bil
Rematore bilanciere presa inversa|schiena|bilanciere|tirata orizzontale|1.26|rem bil pr inv,rematore presa inversa,rematore presa supina,yates row,reverse grip row
Rematore manubrio|schiena|manubri|tirata orizzontale|0.54|rematore manubri,rematore con manubrio,rematore un braccio,dumbbell row,rem con man,rem man,rem man o row sing
Row machine|schiena|macchina|tirata orizzontale|1.03|row,rowing,vogatore,rematore macchina
Row machine un braccio|schiena|macchina|tirata orizzontale|0.52|row sing,row singolo,row un braccio
T-bar row|schiena|macchina|tirata orizzontale|0.92|t bar,t row,tbar
Pulldown braccia tese|schiena|cavo|tirata verticale|0.4|trazioni tese,trazioni braccia tese,pullover cavo,pull down braccia tese,pullover ai cavi,traz tese,traz tese corda,trazioni tese corda,traz tese cavo
Stacco da terra|schiena|bilanciere|cerniera|1.96|stacco,stacchi,deadlift,stacchi da terra
Stacco rumeno|femorali|bilanciere|cerniera|1.57|stacchi rumeni,romanian deadlift,rdl,stacco rumeno bilanciere
Stacco rumeno manubri|femorali|manubri|cerniera|0.6|stacchi rumeni manubri,stacco manubri,stacco gambe tese man
Stacco gambe tese|femorali|bilanciere|cerniera|1.64|stacchi gambe tese,stacco g tese,stacchi g tese,stiff leg deadlift
Iperestensioni|lombari|corpo|cerniera|0|hyperextension,iperestensione,lombari,back extension
Squat|quadricipiti|bilanciere|accosciata|1.66|back squat,squat bilanciere,squat libero
Front squat|quadricipiti|bilanciere|accosciata|1.35|squat frontale
Squat multipower|quadricipiti|bilanciere|accosciata|1.6|squat smith machine,smith squat,multipower squat
Goblet squat|quadricipiti|manubri|accosciata|0.55|squat goblet,squat manubrio
Hack squat|quadricipiti|macchina|accosciata|1.95|hack squat macchina
Pendulum squat|quadricipiti|macchina|accosciata|1.38|pend squat,pendulum,super pend sq,super pendulum squat,pendolum squat
Belt squat|quadricipiti|macchina|accosciata|2.33|belt sq,squat con cintura
Squat machine|quadricipiti|macchina|accosciata|1.6|squat macchina,super squat,v squat
Leg press|quadricipiti|macchina|accosciata|3.22|pressa,pressa 45,leg press 45,pressa gambe
Vertical leg press|quadricipiti|macchina|accosciata|2.53|vert press,vertical press,pressa verticale
Leg extension|quadricipiti|macchina|estensione ginocchio|1.03|leg ext,leg extention,leg extens
Affondi|quadricipiti|manubri|accosciata|0.386|affondi manubri,affondi camminati,lunges,affondi con manubri,affondi sul posto,affondi alt,affondi alternati,affondi man
Affondi bulgari|quadricipiti|manubri|accosciata|0.41|bulgarian split squat,squat bulgaro,split squat,bulgarian squat
Affondi multipower|quadricipiti|bilanciere|accosciata|0.8|affondi mp,affondi smith machine
Step up|quadricipiti|manubri|accosciata|0.35|salite su panca,step up manubri
Leg curl|femorali|macchina|flessione ginocchio|0.69|leg curl macchina
Leg curl seduto|femorali|macchina|flessione ginocchio|0.75|seated leg curl,leg curl s
Leg curl sdraiato|femorali|macchina|flessione ginocchio|0.63|lying leg curl,leg curl sd,leg curl sdr,leg curl orizz,leg curl orizzontale
Leg curl verticale|femorali|macchina|flessione ginocchio|0.4|leg curl v,leg curl vert,standing leg curl,leg curl in piedi
Hip thrust|glutei|bilanciere|cerniera|1.84|hip thrust bilanciere,ponte glutei bilanciere
Ponte glutei|glutei|corpo|cerniera|0|glute bridge,ponte
Abductor machine|glutei|macchina|abduzione|1.03|abductor,abduttori,abduzioni
Adductor machine|adduttori|macchina|adduzione|1.03|adductor,adduttori
Kickback glutei|glutei|cavo|cerniera|0.29|glute kickback,slanci ai cavi,slanci glutei,gluteus machine
Calf in piedi|polpacci|macchina|polpacci|1.72|standing calf,calf,calf machine,calf raise
Calf seduto|polpacci|macchina|polpacci|1.03|seated calf,calf da seduto,calf seduti,calf seduto mp,calf seduto multipower
Calf alla pressa|polpacci|macchina|polpacci|2.53|calf pressa,calf leg press,calf press
Calf monopodalico|polpacci|corpo|polpacci|0|calf una gamba,calf a una gamba
Military press|spalle|bilanciere|spinta verticale|0.77|lento avanti,overhead press,shoulder press bilanciere,lento avanti bilanciere
Lento avanti manubri|spalle|manubri|spinta verticale|0.386|shoulder press manubri,spinte manubri spalle,lento manubri,military press manubri,distensioni manubri spalle,lento man,lento con man
Shoulder press|spalle|macchina|spinta verticale|0.86|shoulder press macchina,shoulder machine,shoulder
Arnold press|spalle|manubri|spinta verticale|0.33|arnold
Alzate laterali|spalle|manubri|alzate|0.214|alzate laterali manubri,lateral raise,laterali,alz laterale,alz lat,alz later,alz lat man,alz laterali,alz lat man o stand mf
Alzate laterali ai cavi|spalle|cavo|alzate|0.15|alzate laterali cavo,laterali ai cavi,alz lat sing cavo,alz lat cavo
Alzate laterali macchina|spalle|macchina|alzate|0.63|alz lat macchina,lateral raise machine
Alzate frontali|spalle|manubri|alzate|0.214|front raise,alzate frontali manubri,alz frontali,alz front,alz fr
Alzate frontali con disco|spalle|manubri|alzate|0.36|alz fr disco,alzate frontali disco,alz fr con disco,alz frontali disco,alz front disco
Alzate frontali ai cavi|spalle|cavo|alzate|0.29|alz fr asta cavo,alz fr cavo,alzate frontali cavo,alzate frontali asta cavo
Alzate posteriori|spalle|manubri|alzate|0.2|alzate a 90,alzate 90,reverse fly,alzate posteriori manubri,alzate busto flesso,croci 90 man,croci 90 man mart,croci a 90,alz lat 90 man,alz 90 man
Croci inverse ai cavi|spalle|cavo|alzate|0.1|croci inverse kinesis,croci inv kinesis,croci inverse,croci inverse cavi,croci inv cavi,croci inv cavi alti
Reverse pec deck|spalle|macchina|alzate|0.63|reverse butterfly,rear delt machine,pectoral inversa,peck back,pec back,pectoral inverso
Face pull|spalle|cavo|tirata orizzontale|0.46|facepull,face pull cavo
Tirate al mento|spalle|bilanciere|alzate|0.74|upright row,tirate al petto,traz mento,trazioni al mento,traz mento cavo
Scrollate|trapezio|manubri|scrollate|0.557|scrollate manubri,shrug,shrugs
Curl bilanciere|bicipiti|bilanciere|curl|0.586|curl con bilanciere,barbell curl,bic bil,bicipiti bilanciere
Curl bilanciere EZ|bicipiti|bilanciere|curl|0.6|curl ez,bic bil ang,bicipiti bilanciere angolato,curl bilanciere angolato,bic con bil ang
Curl manubri|bicipiti|manubri|curl|0.286|curl alternato,curl manubri alternati,curl con manubri,dumbbell curl,bicipiti manubri,bic 2 manubri,bic 2 man,bic man,bic man seduto,bic alt man,bic manubri
Curl a martello|bicipiti|manubri|curl|0.3|hammer curl,curl martello,hammer,bic 2 man mart,bicipiti manubri martello,bic alt mart,bic man mart
Curl panca Scott|bicipiti|bilanciere|curl|0.57|panca scott,scott curl,preacher curl,curl scott,bic p scott
Curl panca inclinata|bicipiti|manubri|curl|0.257|curl manubri panca inclinata,incline curl,bic 2 man p 60,bic man p 45,curl manubri panca 60
Spider curl|bicipiti|bilanciere|curl|0.43|bic bil spider curl,curl spider
Zottman curl|bicipiti|manubri|curl|0.22|bic 2 man esec zottman,curl zottman,zottman
Curl concentrato|bicipiti|manubri|curl|0.27|concentration curl,curl di concentrazione,bic conc man,bicipiti concentrato manubrio,bic conc,bic conc manubrio
Curl concentrato al cavo|bicipiti|cavo|curl|0.2|bic conc cavo,bicipiti concentrato cavo,cable concentration curl
Curl ai cavi|bicipiti|cavo|curl|0.52|curl cavo,curl cavo basso,cable curl,bic asta cavo,bicipiti asta cavo,bicipiti cavo
Curl corda cavo|bicipiti|cavo|curl|0.57|bic corda cavo,bicipiti corda cavo,bic corda,bicipiti corda,curl con corda,curl a martello ai cavi,rope hammer curl
Curl cavo dietro|bicipiti|cavo|curl|0.23|bic conc cavo dietro,bicipiti cavo dietro,bayesian curl
Curl alla macchina|bicipiti|macchina|curl|0.63|biceps machine,curl macchina,bicipiti macchina,bic machine
Curl polsi|avambracci|bilanciere|polsi|0.4|wrist curl,avambracci
French press|tricipiti|bilanciere|estensione gomito|0.54|skull crusher,french press bilanciere,french press ez,french press bil ang,french press angolato,tric bil ang,tric bil ang panca 30
French press manubri|tricipiti|manubri|estensione gomito|0.27|french press manubrio,estensioni manubrio sopra la testa,tric 2 man sdraiato,tricipiti 2 manubri sdraiato
French press ai cavi|tricipiti|cavo|estensione gomito|0.57|french press cavo,french press cavo p 30
Estensione tricipiti un manubrio|tricipiti|manubri|estensione gomito|0.27|tric 1 man 90,tric 1 man,tricipiti un manubrio,tric conc man,tric conc manubrio,tric conc man 90,tric manubrio sing dietro testa
Push down|tricipiti|cavo|estensione gomito|0.57|pushdown,push down corda,tricipiti ai cavi,pushdown corda,tricipiti corda,spinte in basso,tric corda,tric cavo,tric ai cavi,tric ang cavo,tric corda cavo,tricipiti corda cavo,tric ai cavi corda,tric cavi corda,tric cavo corda
Push down un braccio|tricipiti|cavo|estensione gomito|0.21|tric 1 cavo,tric 1 cavo mart,tric cavo sing
Estensioni tricipiti sopra la testa|tricipiti|cavo|estensione gomito|0.4|overhead extension,estensioni cavo sopra la testa
Panca presa stretta|tricipiti|bilanciere|spinta|1.14|panca stretta,close grip bench press,tric bil pr stretta mp,tric bil pr stretta,tricipiti bilanciere presa stretta,panca str x tric,panca stretta tricipiti,tric bil pr str
Kickback tricipiti|tricipiti|manubri|estensione gomito|0.17|kick back,kickback
Dip tricipiti|tricipiti|corpo|estensione gomito|0|tric parall,tricipiti parallele,fless parall x tric,parall x tric,dip x tric,triceps dip
Dip su panca|tricipiti|corpo|estensione gomito|0|bench dips,dip tra panche,tric tra 2 panche,fless tra 2 panche
Plank|addome|corpo|core|0|plank frontale,planck
Plank laterale|addome|corpo|core|0|side plank
Crunch|addome|corpo|core|0|crunch a terra,addominali,crunches,crunch g 90,crunch gambe 90
Crunch inverso|addome|corpo|core|0|reverse crunch,crunch inv,crunch inverso g 90,crunch inv g 90,crunch inverso gambe 90
Crunch incrociato|addome|corpo|core|0|crunch cross,cross crunch,crunch obliqui,cross
Ab wheel rollout|addome|corpo|core|0|ab wheel,roll out,rollout,roll out da box,ruota addominali,ab roller
Crunch ai cavi|addome|cavo|core|0.69|cable crunch,crunch cavo,addome al cavo,al cavo,addominali al cavo
Crunch macchina|addome|macchina|core|0.8|abdominal machine,abdominal crunch,ab crunch
Total abdominal|addome|macchina|core|0.57|total abd,total abs
Sollevamento gambe|addome|corpo|core|0|leg raise,alzate gambe,leg raises,sollevamento ginocchia,alz gambe parallele,alzate gambe parallele,alz gambe parall
Russian twist|addome|corpo|core|0|twist
Sit up|addome|corpo|core|0|situp,sit-up,sit up con peso
Mountain climber|addome|corpo|core|0|mountain climbers,mountain climb,munt klimb,mont klimb,mountain klimb
Crawl|addome|corpo|core|0|bear crawl
Tapis roulant|cardio|corpo|cardio|0|corsa,camminata,treadmill
Cyclette|cardio|corpo|cardio|0|bike,bici
Ellittica|cardio|corpo|cardio|0|elliptical
`

export const CATALOG = ROWS.trim().split('\n').map((line) => {
  const [name, muscle, equipment, pattern, ratio, aliases] = line.split('|')
  return { name, muscle, equipment, pattern, ratio: Number(ratio), aliases: aliases.split(',') }
})

/** The groups shown and chosen in the app: an exercise often works more than one muscle, so no finer than this. */
export const MUSCLES = ['addominali', 'petto', 'bicipiti', 'schiena', 'tricipiti', 'gambe', 'spalle']
const GROUP = {
  addome: 'addominali', quadricipiti: 'gambe', femorali: 'gambe', glutei: 'gambe', polpacci: 'gambe', adduttori: 'gambe', cardio: 'gambe',
  lombari: 'schiena', trapezio: 'schiena', avambracci: 'bicipiti',
}
/** "femorali" -> "gambe" */
export const groupOf = (muscle) => GROUP[muscle] ?? muscle

const EXACT = new Map(CATALOG.map((e) => [e.name, e.muscle]))
/**
 * The muscle of the list above, finer than its group: calves say nothing about a squat, and on a sheet they follow the
 * leg curl. Used to read sheets and to estimate weights, unless the owner chose another group.
 */
export function exactMuscle({ name, base = name, muscle }) {
  const exact = EXACT.get(base ?? name)
  if (exact && [exact, groupOf(exact)].includes(muscle)) return exact
  return { addominali: 'addome', gambe: 'quadricipiti' }[muscle] ?? muscle
}

