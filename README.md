# Palestra

La scheda della palestra al posto del foglio. Fotografi la scheda scritta a mano, l'app la trasforma in testo, tu controlli e poi
segni i pesi serie per serie. È una PWA per una persona sola, sul proprio server, e un'[app Android](#app-android) per chiunque.

## Cosa fa

- **Schede**: carichi anche molte foto insieme, l'app abbina fronte e retro e riconosce due foto dello stesso foglio. Una sola
  scheda in uso; quando arriva la nuova, la vecchia passa nello storico con gli ultimi pesi.
- **Ricerca**: in cima alle schede si cerca un esercizio per nome del trainer, nome standard, sinonimo o muscolo. I risultati sono divisi
  per scheda, dalla più recente, con ripetizioni e pesi usati; un tocco apre la scheda su quell'esercizio.
- **Da completare**: ogni foto caricata resta visibile finché la scheda non è salvata o la bozza eliminata. Ogni esercizio ha
  accanto la sua riga del foglio, dove leggere i pesi scritti a matita, e il campo per copiarli. La verifica si riprende da
  dove era rimasta, su qualsiasi dispositivo.
- **Da definire**: un giorno non ancora fatto si lascia per dopo, dalla verifica o dalla scheda. Non va verificato per salvare, i suoi dubbi restano
  segnati, ed è il prossimo proposto in Allenamento. Il segno sparisce da solo quando ogni esercizio ha un peso, scritto o registrato.
- **Allenamento**: peso proposto per ogni serie, recupero, esercizi alternati, scarichi. `Tutte` segna un
  esercizio intero in un tocco. Finisce con l'ultima serie, anche se `Termina` si tocca dopo; lasciato aperto, si chiude da solo dopo 6 ore.
  Finito, dalla seduta in Progressi si tocca una serie per correggerla, eliminarla o aggiungerne un'altra.
- **Ordine ed esercizi**: le tre barre accanto a ogni esercizio lo spostano sopra o sotto, prima di iniziare o durante l'allenamento; quelli alternati si
  spostano insieme. `Aggiungi esercizio` chiede serie e ripetizioni e propone il peso: da fare subito o in fondo. Vale solo per quell'allenamento, la scheda
  resta com'è. Si può aggiungere anche a una seduta finita, se un esercizio non era stato segnato.
- **Senza rete**: l'app si apre lo stesso e l'allenamento si fa dall'inizio alla fine. Le serie restano sul dispositivo e partono da sole, in ordine,
  quando la rete torna o alla prossima apertura; una riga dice quante sono. Schede e progressi già visti si rileggono, il resto aspetta la rete.
- **Più dispositivi**: tornando sull'app si vede ciò che è cambiato altrove, dalla scheda all'allenamento in corso.
- **Fine recupero**: con l'app in vista basta il timer; a schermo bloccato o con un'altra app aperta arriva una notifica con la serie che segue. Il permesso
  viene chiesto alla prima serie salvata, si spegne da Profilo.
- **Progressi**: massimale stimato per esercizio, storico delle sedute. Ogni riga dell'elenco apre la sua scheda. Un esercizio fermo da più di
  4 settimane prosegue tratteggiato fino a oggi, con il numero in giallo: è la stima dagli altri esercizi. **Calcolatore**: esercizio, serie e
  ripetizioni danno il peso da usare, con gli altri esercizi dello stesso muscolo sotto. **Profilo**: massa corporea.

- **Pause**: in Schede, accanto a Storico, si segna un periodo senza palestra. Compare tra le schede, nel grafico e nello storico; la scheda di prima finisce
  quando la pausa inizia, e al ritorno i pesi proposti ripartono più leggeri.

- **Installazione**: quando il browser la consente, una riga sopra le schede in basso apre la sua finestra. Chiusa o rifiutata non torna; resta la voce in
  Profilo. Mai durante un allenamento.

## Come è fatta

- `server/`: Node 22 senza dipendenze, SQLite con `node:sqlite`. API JSON su `/api/*`. `app.js` è l'app, senza nulla del server attorno: la usano
  `index.js`, il server web, e la pagina dell'app Android.
- `public/`: Preact + htm serviti come sono, nessuna compilazione. `js/notation.js` e `js/shared.js` sono usati
  anche dal server. Provenienza dei file di terzi: `public/vendor/NOTICE.txt`. Senza rete: `sw.js`, `js/api.js` e `js/workouts.js`.
- `ocr/`: lettura delle foto in Python, su CPU, 5-14 secondi l'una. Nessun modello linguistico, la foto resta qui.
- `android/`: la stessa app in un APK, tutta sul telefono. Vedi [App Android](#app-android).
- Prodotto: `PRODUCT.md`. Sistema visivo: `DESIGN.md`.

### Lettura della scheda

1. `ocr/page.py` ritaglia il foglio (via barre degli screenshot e sfondo), lo raddrizza, toglie la matita quando la penna ha
   un colore suo e unisce le parole trovate (PP-OCRv6) in righe. Se il bordo non è certo, o il taglio lascerebbe fuori
   qualcosa di scritto, l'immagine resta intera. La foto caricata non viene mai modificata: il foglio ritagliato è un file a parte.
2. `ocr/hand.py` legge ogni riga con la rete PP-OCRv6 senza l'ultimo strato, sostituito da `hand.npz`: lettere imparate dalla
   grafia dei trainer. Non cerca lettere ma parole intere: per ogni riga, quanto è probabile ciascun nome e ciascuna notazione
   di `server/lexicon.js` (catalogo, sigle, nomi già usati nelle schede salvate).
3. `server/compose.js` decide guardando la scheda intera: dopo i bicipiti viene la schiena, nessun esercizio due volte di fila
   (`server/habits.js`). Ciò che resta incerto è segnato da verificare, con le alternative.
4. `server/sheets.js` mette insieme le foto: fronte e retro con lo stesso inchiostro, esercizi che proseguono dall'uno all'altro,
   scatti vicini; foto ripetute dello stesso lato; anno dalla data della foto se sul foglio manca.

5. Per ogni riga `page.py` prepara anche un'immagine pulita: tutta la riga, dritta, con i pesi a matita accanto e sopra e senza le
   righe vicine. Stanno una sotto l'altra in un solo file per foto (`righe-*.jpg`) e compaiono nella verifica.

I pesi a matita non vengono letti (deciso: li copia il proprietario); quelli accanto a "KG", scritti dal trainer, sì. Una
correzione resta nella tabella `readings`: la stessa grafia viene riconosciuta la volta dopo.

Misure su 9 schede vere di trainer diversi, 243 righe (dicembre 2026). Con la grafia già vista: 243 esercizi e 235
notazioni giusti, 25 righe da confermare, 1 errore non segnalato. Con una scheda mai vista prima (prova ripetuta escludendone
una alla volta): 235 e 226, 55 da confermare, 1 non segnalato.

### Bozze

Ogni foto appartiene a una bozza (`drafts`) o a una scheda: nessun file resta sul server senza comparire nell'app. La
lettura parte al caricamento, una foto alla volta, e il risultato resta in `photos.rows`. Finite le foto in coda, quelle non
ancora aperte vengono raggruppate in schede; una bozza aperta cambia solo a mano, e una foto aggiunta o spostata porta con
sé i propri esercizi, correzioni comprese. Eliminare la bozza elimina anche le foto. All'avvio un file sconosciuto in
`photos/` diventa una bozza: il server non cancella mai foto di sua iniziativa.

### Nomi degli esercizi

Ogni riga ha due nomi: `label`, quello scritto dal trainer, l'unico mostrato, e l'esercizio standard associato, che compare
toccando il nome. "Pull down" e "Lat machine fr" possono puntare a "Lat machine": due righe e due pesi nella scheda, un solo
storico e un solo grafico. Il suggerimento parte dallo stesso nome e, se manca, dall'altro nome dello stesso
esercizio. La ricerca trova nomi del trainer, nomi standard e sinonimi. I suggerimenti
della verifica mostrano un solo nome, quello standard; `sameName` evita di ripetere due grafie dello stesso nome.

Notazioni capite: `4x6-8`, `8-6-4-8`, `12+20`, `12-20` (due serie o intervallo, a scelta), `3x8+8 sc. 30%`, `3x8+ES+ES`, `4x8 pausa 30" max`,
`2 set a scalare`, `4x6+6+6`, `3x6+1 set 21`, `6-4-2x2`, `3x isomix`, `3x45"`, graffe `x3 alt`, `x lato` / `xp`, giorni `A)`, `B:`, `Addome A`.
Dopo ognuna `iso 2"` (isohold): ogni ripetizione tenuta 2 secondi in contrazione, nel campo `hold`.

L'elenco standard si modifica da Schede > Elenco esercizi o dalla matita nella scelta dell'esercizio associato: nome, muscolo,
attrezzo e nomi associati (`aliases`), che valgono più di quelli di base. `exercises.base` conserva il nome del catalogo:
lettura e composizione usano quello, `called()` in `store.js` lo traduce nel nome scelto dal proprietario. Una voce nuova in
`server/catalog.js` con lo stesso nome di un esercizio aggiunto a mano ne prende il posto al riavvio (`setUp` in `db.js`), con le sue
schede e i suoi pesi: nessun doppione, né qui né sui telefoni.

### Giorni da definire

`plan_days.todo`. Gli esercizi di quel giorno tengono in `plan_items.doubt` ciò che il lettore non ha capito, con le alternative, e "Modifica" li
ripresenta come nella bozza. Un nome non riconosciuto ha per ora un esercizio suo: quando viene corretto, le serie registrate nel frattempo passano
a quello giusto e il provvisorio sparisce.

### Caselle dei pesi e ordine

Una casella per serie se le ripetizioni cambiano, una per ogni scalo se il peso scende dentro la serie (`6+6+6`: 3, `+8 sc. 30%`: 2,
`2 a scalare`: 3). I pesi dopo il primo stanno in `finish.weights`, fuori da grafico e massimali; quelli vuoti sono calcolati (`lighter`).
Il "+" aggiunge uno scalo o, nelle serie uguali, il peso della serie dopo. Le tre barre spostano l'esercizio (`drag.js`), anche con
le frecce della tastiera; gli esercizi alternati restano insieme (`moveItem`). Un tocco più breve di 0,15 secondi non sposta niente: era per scorrere.

### Allenamenti e rete (`public/js/workouts.js`, `saveWorkout` in `server/store.js`)

Ogni cosa fatta in allenamento cambia prima la copia sul dispositivo (`localStorage`), poi parte. C'è una sola richiesta, `POST /api/workouts`: dice le serie
nuove o corrette, quelle tolte, i giorni della scheda, se è finito. Allenamenti e serie hanno un codice (`uid`) e un orario dati dal dispositivo, quindi
ripeterla non fa danni e può arrivare ore dopo. Parte una richiesta alla volta con tutto ciò che manca, perciò l'ordine è quello delle serie; dopo un
errore di rete riprova dopo 1, 2, 4, 8 e poi ogni 15 secondi, e subito quando la rete o la pagina tornano.

- L'ordine degli esercizi e quelli aggiunti (`workout_items`) partono solo se cambiati, con l'elenco intero: vale l'ultimo arrivato. Un esercizio aggiunto ha
  serie, ripetizioni e peso come uno della scheda (`suggestFor`); senza rete il peso viene dalle forze dell'ultima volta (`GET /api/strengths`), con la formula del
  calcolatore. La volta dopo vengono proposte le stesse serie e ripetizioni. Ciò che si sposta prima di iniziare resta sul dispositivo finché non si inizia.
- I pesi proposti non cambiano durante l'allenamento, in qualunque ordine si faccia: le sue serie contano dalla volta dopo (`except` in `lifted`).
- Un allenamento iniziato altrove prosegue qui. Eliminato altrove sparisce, ma le serie fatte dopo ne formano uno nuovo. Iniziarne un altro chiude quello aperto.
- Una serie che il server non accetta resta segnata e non blocca le altre.
- `sw.js` conserva una versione intera delle pagine per volta: se un aggiornamento si interrompe resta quella di prima. Con poco segnale, dopo 3 secondi
  si apre quella conservata.
- `api.js` tiene l'ultima risposta delle domande utili senza rete. `GET /api/state` basta per allenarsi: ha i giorni della scheda in uso con i pesi proposti.
- Login scaduto: l'allenamento continua, con "Accedi" quando si vuole. "Esci" cancella dal dispositivo dati e serie, e avvisa se qualcuna non è ancora partita.

### Peso per lato (`server/side.js`)

Il grafico converte tutto nella notazione della seduta più recente: totale = 2 × lato + bilanciere (20 kg, 10 per EZ).
Se un peso inserito senza "per lato" torna solo come peso di un lato, confrontato con la forza stimata in quel periodo
(`forecast.js`), o è inferiore al bilanciere vuoto, l'editor attiva il pulsante "per lato", senza altri messaggi. Senza peso vale la
notazione dell'ultima volta. Una scelta manuale non viene cambiata. Sulle schede vere: 34 riconosciuti su 38, 1 falso allarme su 164.

### Pesi di partenza di una scheda nuova (`server/forecast.js`)

Nessuna AI. Con la scheda "In uso" l'editor mostra in verde, nelle caselle vuote, il peso per le ripetizioni richieste:

1. ogni peso passato diventa una forza: formula di Epley, più il costo della tecnica (scarico 10%, a scalare 20%, esaurimento e isomix 25%,
   alternato 10%, lento 10%, isohold 5% per ogni secondo, fino a 5);
2. la forma di ogni periodo, generale e di ogni muscolo, si ricava dagli esercizi in comune tra le schede: un esercizio fermo da un anno segue i
   progressi degli altri, un po' di più quelli dello stesso muscolo;
3. la forza di oggi è la media di quelle passate portate alla forma attuale: contano di più le recenti, quasi nulla quelle fuori scala.
   È una sola per esercizio: con meno ripetizioni il peso non è mai più basso. Mai oltre il 15% dall'ultima volta, e mai sotto se l'esercizio era nella scheda precedente;
4. nelle piramidi la serie più pesante segue la formula, le altre scendono di più; arrotondamento agli scatti usati su quell'attrezzo,
   al più vicino ma mai oltre il 10% sopra il calcolo;
5. esercizio mai fatto: stima da quelli dello stesso muscolo, prima i più simili (movimento, attrezzo), ridotta del 15%;
6. dopo una pausa segnata, meno 10% se è durata più di un mese, meno 20% oltre i tre: vedi [Pause](#pause).

Editor, pagina della scheda e primo allenamento usano la stessa funzione (`withSuggestion`), quindi propongono lo stesso peso. I suggeriti non
vengono salvati come pesi usati: non entrano in storico e grafico finché non si registra un allenamento o non si scrivono a mano.

Misura: 13 schede vere (2022-2026), ognuna prevista solo con le precedenti, 202 esercizi già fatti. Scarto tipico dal peso usato 11%, entro uno
scatto nel 62% dei casi (70% nel 2025-2026); con le prime regole 25% e 36%. Esercizi mai fatti: scarto tipico 19%, con le prime regole 25%. Si ripete, su una copia
del database, con `node tools/replay.mjs ~/.local/share/palestra`.

### Pause

`pauses`: dal giorno in cui ci si è fermati a quello in cui si è ripreso. Una pausa che arriva fino alla scheda dopo, o a meno di due settimane, dice quando la
vecchia è stata lasciata (`LEFT` in `store.js`): i suoi ultimi pesi hanno quella data. Se dopo la pausa ci sono allenamenti con quella scheda, è durata fino alla
nuova. Non si salva se si sovrappone a un'altra, o se nel periodo ci sono allenamenti o una scheda intera.

Al ritorno il peso è più leggero come dopo una lunga assenza dalla stessa scheda (10% oltre 28 giorni, 20% oltre 90) e torna quello di prima in metà
del tempo della pausa, al massimo in 8 settimane. Ciò che si solleva in quel periodo non abbassa la stima degli altri esercizi (`rust` in `forecast.js`). Perché:

- la forza resta per circa 4 settimane, poi cala, sempre di più ([metanalisi](https://www.researchgate.net/publication/235369521_Effect_of_training_cessation_on_muscular_performance_A_meta-analysis));
- dopo 10 settimane di pausa bastano 5 settimane per tornare alla forza di prima ([Halonen 2024](https://pubmed.ncbi.nlm.nih.gov/39364857/));
- sulle schede vere, dopo l'intervallo tra il 2024 e il 2025, alla fine della prima scheda i pesi erano già quelli di prima: -3% in media su 23 esercizi.

Il 10 e il 20% sono prudenti, non misurati: nessuna scheda dice con quali pesi si è ripreso il primo giorno.

### Stima di oggi e calcolatore

Grafico, tabella, suggerimenti e calcolatore usano la stessa forza (`strengthOf`, `today` in `forecast.js`): il massimale del grafico tiene conto di
tecnica e bilanciere, e il calcolatore con 1 × 1 dà lo stesso numero. `GET /api/exercises/:id/history` aggiunge `guess`: un punto per ogni scheda
successiva all'ultima volta e uno di oggi, più lo stesso lavoro di allora con i pesi di oggi. `GET /api/strengths` dà la forza di oggi di ogni
esercizio; il peso si calcola nella pagina (`share`, `plates` in `shared.js`), senza altre richieste. Corpo libero escluso.

Perché così, e quanto conta sulle schede vere:

- la forza passa a movimenti simili non allenati: dopo 10 settimane di altre distensioni la panca piana sale dell'11-17%, contro il 23-39%
  dell'esercizio allenato ([Saeterbakken 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7347144/), [Mang 2022](https://www.nsca.com/contentassets/3c0357cb66b54c6b9a598b0ca578600a/scj-transfer-between-lifts-2022.pdf));
  il carico di panca prevede gli altri esercizi per la parte alta con il 7-9% di errore ([Wong 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3761768/)). Sulle schede il passaggio è intorno al 95% (± 19%);
- 115 esercizi saltati per almeno una scheda: scarto tipico 16% ripetendo l'ultimo peso, 10% con la stima. Fermi da oltre un anno (35): 20% e 10%.
  Il guadagno viene dalla forma generale; la parte del singolo muscolo è piccola e, con 2-4 esercizi per scheda, non si distingue dal caso;
- meno di 4 settimane di pausa non tolgono forza ([metanalisi](https://www.researchgate.net/publication/235369521_Effect_of_training_cessation_on_muscular_performance_A_meta-analysis)): fino ad allora nessuna stima;
- ripetizioni: la formula di Epley sbaglia quanto quella più recente, dipendente dal carico ([Marzagão 2026](https://arxiv.org/abs/2603.17495)); con percentuali diverse per esercizio
  ([Nuzzo 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10933212/)) il risultato non migliora;
- isohold: a parità di carico, ripetizioni di 8 secondi invece di 4 sono un terzo in meno ([Wilk 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6006544/)). Tenerne
  10 per 2 secondi vale quindi 13-14 ripetizioni normali: l'8-9% di peso in meno, arrotondato a 10. È una stima da studi: nelle schede i casi sono ancora pochi;
- serie: ognuna toglie circa 0,8 ripetizioni alle successive, con 2 minuti di recupero ([Willardson 2006](https://paulogentil.com/pdf/The%20Effect%20of%20Rest%20Interval%20Length%20on%20the%20Sustainability%20of%20Squat%20and%20Bench%20Press%20Repetitions.pdf)). Tra 3 e 4 serie i pesi delle schede non cambiano: conta solo
  sotto le 3 e sopra le 4;
- esercizi mai fatti: i rapporti tra pesi liberi sono gli standard di [strengthlevel.com](https://strengthlevel.com/strength-standards/male/kg) per 70 kg, simili a quelli dei preparatori ([Thibaudeau](https://thibarmy.com/know-your-ratios-destroy-weaknesses/)).
  Per le macchine, diverse da palestra a palestra, valori indicativi: è la stima meno sicura (22%, pesi liberi 15%).

### Peso suggerito dopo il primo allenamento (`server/suggest.js`)

Sotto il peso compare solo ciò che cambia da un allenamento all'altro della stessa scheda, o che si tratta di una stima; non da quali schede viene.

Progressione doppia sull'ultima seduta della stessa scheda: tutte le ripetizioni fatte, uno scatto in più; troppo sotto, il peso più vicino a
quello giusto; altrimenti stesso peso. Lo scatto si fa solo se la forza mostrata basta per le ripetizioni minime con il peso nuovo (Epley sul
carico totale, bilanciere compreso, con il 6% di margine): da 100 a 105 kg subito, da 20 a 25 kg dopo aver fatto più ripetizioni, e il
suggerimento dice quante. Senza questo controllo i pesi piccoli salivano e scendevano a ogni seduta: in una simulazione di 20 allenamenti
su 14 esercizi le sedute non riuscite passano dal 28% al 7%. Più leggero dopo una pausa lunga. Senza storico: massa corporea.

### Notifica di fine recupero (`server/push.js`, `public/js/push.js`)

A telefono bloccato il timer della pagina si ferma, quindi avvisa il server, con Web Push. All'inizio del recupero la pagina manda quanto dura e cosa segue; se è
in vista quando mancano 2 secondi lo annulla, e non parte niente. Il messaggio è cifrato per quel solo browser (RFC 8291): il servizio che lo consegna,
Google per Chrome, vede un indirizzo e un blocco illeggibile. Le chiavi dell'app sono in `push-key.json`, accanto al database; nessun contatto
viene indicato. L'app resta senza rete: consegna il messaggio a `server/sender.mjs`, un processo a parte che ha la rete ma non vede
né dati né foto, e inoltra al massimo 4 KB e solo ai servizi push dei browser.

## App Android

Per chiunque, senza login e senza server: https://gym.lkev.in/apk/palestra.apk. Parte vuota; schede, pesi e foto restano sul telefono. Android 8 o
successivo, processori a 64 e 32 bit. È indipendente dal sito: i dati dell'uno non passano all'altra.

- **Pagine** (`android/pages.mjs`): sono quelle del sito, mostrate in una WebView. Quattro moduli cambiano (`android/web/js/`: `api`, `push`, `install`, `account`):
  al posto di chiamare il server, la pagina esegue `server/app.js` e `server/store.js` da sé. Una modifica a `public/` o `server/` vale quindi per
  entrambi. La WebView non ha rete: ogni richiesta è servita dall'app (`Pages.java`), le altre non partono.
- **Dati** (`Database.java`): SQLite dentro l'APK, la stessa versione su ogni Android. Ogni domanda attraversa il confine tra pagina e app, perciò
  `database.js` ricorda le risposte finché non si scrive, e `store.js` legge una scheda intera con una domanda sola.
- **Lettura delle foto** (`ocr/native/`): lo stesso metodo di `ocr/*.py`, riscritto in C++ perché sul telefono Python e i suoi pacchetti peserebbero 500 MB.
  Usa la rete piccola per trovare il testo e pesi a 16 bit: 11 MB invece di 84. Gira in un processo isolato, senza rete né accesso ai file: se si
  rompe, l'app continua. Chi cambia `ocr/hand.py` o `ocr/page.py` deve cambiare anche qui. In più, per i fogli di altri: legge anche il testo
  scritto al computer (ogni foglio è letto con e senza ciò che è stato imparato dai trainer, e vale la lettura che spiega meglio le parole), trova il
  verso del foglio dalle parole, capisce serie e ripetizioni in due colonne e gli anni di quattro cifre.
- **Fotocamera** (`Camera.java`): con poca memoria Android può chiudere l'app mentre si scatta. La foto non si perde: alla riapertura diventa una scheda
  da completare.
- **Fine recupero** (`Rest.java`): una sveglia di Android, senza rete né server.
- **Copie di sicurezza** (`Copies.java`, `CloudCopy.java`), tutte facoltative:
  - in una cartella scelta, automatica: uscendo dall'app se qualcosa è cambiato, a metà allenamento solo se l'ultima ha più di 12 ore. Restano le ultime
    due e l'ultima di ognuno degli ultimi tre giorni;
  - nel backup Google del telefono: solo i dati, senza foto;
  - a mano, con Esporta. Il file è lo stesso della cartella, `Palestra AAAA-MM-GG HH.MM.zip`: database e foto. Si riapre con Ripristina.

  Nel passaggio da un telefono a un altro Android copia tutto da sé.

### Aggiornamenti

`node android/publish.mjs` pubblica una versione nuova nella cartella `PALESTRA_APK`, servita a tutti senza login. L'app guarda `versions.json` all'apertura, al
massimo ogni 4 ore, e non manda altro.

- Se sono cambiate solo le pagine, scarica circa 200 KB: attive dalla schermata successiva, senza domande. Se non partono, subito, dopo 30 secondi
  o al terzo tentativo tornano quelle di prima, con i dati di prima.
- Se è cambiata la parte in Java, il lettore o una libreria serve un APK nuovo: compare "Nuova versione" con "Scarica", che apre il browser. Finito lo
  scaricamento si apre il file e Android lo installa sopra, con i dati al loro posto.

**L'app non deve chiedere il permesso di installare app** (`REQUEST_INSTALL_PACKAGES`). Fino alla versione 2 si aggiornava da sola, e Play Protect la bloccava
come "App dannosa": fuori dal Play Store un'app che ne scarica e installa altre somiglia a quelle che portano malware. `publish.mjs` rifiuta un APK che lo
chiede. Se il blocco torna senza quel permesso resta il ricorso a Google: https://support.google.com/googleplay/android-developer/contact/protectappeals

L'elenco è firmato con `updates.pem`, l'APK con `palestra.p12`: stanno fuori dal repo, in `PALESTRA_KEYS`, con la password. **Senza `palestra.p12` chi ha già
l'app non può più aggiornarla**: va tenuta una copia altrove.

Un'app derivata da questa ha bisogno di chiavi sue, della chiave pubblica corrispondente in `Updates.java`, del suo indirizzo in `PALESTRA_UPDATES` e di un altro
`applicationId`: altrimenti prenderebbe gli aggiornamenti di questa.

### Costruirla

```sh
ocr/native/build.sh            # solo la prima volta, o se cambia il lettore: un quarto d'ora
node android/publish.mjs       # pagine, e APK se serve; --app per rifarlo comunque
node android/phone.mjs 8875 /tmp/telefono    # le pagine in un browser, con un telefono finto
```

Servono Java 21 e l'SDK di Android in `~/Android/Sdk` (`platforms;android-36`, `build-tools;36.0.0`). `android/` si apre anche con Android Studio.
Il lettore si confronta con quello in Python costruendolo per il computer: `ocr/native/build.sh host`. Sulle stesse 243 righe scritte a mano: 239 esercizi
e 233 notazioni, come `ocr.py` con la rete piccola (240 e 235 con quella grande), in 3-4 secondi a foto. Su fogli al computer solo prove con tre
fogli finti, tutti giusti: mancano esempi veri.

## Sviluppo

```sh
python3 -m venv ocr/venv && ocr/venv/bin/pip install -r ocr/requirements.txt && ocr/venv/bin/python -I ocr/ocr.py --setup
npm test
cp .env.example .env    # le proprie impostazioni, fuori dal repo
npm start
```

Ogni richiesta deve avere l'header `X-Auth-Request-Email` con un indirizzo ammesso: in produzione lo mette il proxy, in locale chi prova.

## Installazione

Serve Node 22.13 o successivo e, per leggere le foto, Python come in [Sviluppo](#sviluppo). Le impostazioni sono variabili d'ambiente, tutte in `.env.example`.

L'app è per una persona sola e non ha un login suo: va messa dietro un proxy che lo faccia, per esempio con oauth2-proxy. Il proxy deve:

- togliere da ogni richiesta l'header `X-Auth-Request-Email` che arriva da fuori, e metterlo solo dopo il login, con l'indirizzo verificato: **l'app si fida di quello**;
- essere l'unico a raggiungere il server: un socket Unix con i permessi giusti, o una porta solo locale;
- lasciar passare senza login `/manifest.webmanifest` e `/icons/*`, o la PWA non si può installare.

Il server non ha bisogno della rete e può girare senza (con systemd, `PrivateNetwork=yes`). Le notifiche di fine recupero le spedisce `server/sender.mjs`, da avviare a
parte. `TZ` dice quando cambia il giorno.

Dopo una modifica, anche solo in `public/`, il server va riavviato. I file vengono letti all'avvio, così pagina
e server sono sempre della stessa versione. La pagina li chiede sotto `/v/<versione>/`, un indirizzo nuovo a ogni modifica:
un CDN davanti al sito può far tenere ai browser script e stili per ore, qualunque cosa dica il server, e senza questo un aggiornamento
arriverebbe al telefono in ritardo. Una pagina rimasta aperta si ricarica da sola al cambio di schermata, dopo aver saputo della versione nuova:
all'apertura, tornando sull'app o alla fine di un allenamento.

## Sicurezza e dati

- Il login lo fa il proxy; l'app ricontrolla l'email a ogni richiesta e accetta modifiche solo dalla propria origine.
- Senza rete, foto e dati non possono uscire dal server. L'unica uscita è la notifica di fine recupero, cifrata e
  spedita da un processo che non li vede.
- Sul dispositivo restano le ultime risposte viste e gli allenamenti da inviare, fino a "Esci". Le foto non vengono conservate per l'uso senza rete.
- Dati in `~/.local/share/palestra`: `palestra.db`, `photos/` e `backup/`, con una copia del database al giorno (le ultime 14,
  poi una al mese per un anno). È sullo stesso disco: rimedia a un errore, non a un guasto.

## Licenza

Copyright © 2026 Kevin Liu. [GNU AGPL versione 3](LICENSE): chiunque può usare, modificare e ridistribuire l'app, anche a pagamento. Chi ne distribuisce una copia, o
offre in rete una versione modificata, deve darne anche il codice, con questa stessa licenza.

Librerie, icone e carattere di altri autori hanno le loro: `public/vendor/NOTICE.txt` e `android/web/licenze.txt`, con i testi in `ocr/native/notices/`.
