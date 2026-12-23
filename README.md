# Palestra

La scheda della palestra al posto del foglio: PWA privata, per una persona sola. Fotografi la scheda
scritta a mano, l'app la trasforma in testo, tu controlli e poi segni i pesi serie per serie.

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
  esercizio intero in un tocco.
- **Fine recupero**: con l'app in vista basta il timer; a schermo bloccato o con un'altra app aperta arriva una notifica con la serie che segue. Il permesso
  viene chiesto alla prima serie salvata, si spegne da Profilo.
- **Progressi**: massimale stimato per esercizio, storico delle sedute. Ogni riga dell'elenco apre la sua scheda. Un esercizio fermo da più di
  4 settimane prosegue tratteggiato fino a oggi, con il numero in giallo: è la stima dagli altri esercizi. **Calcolatore**: esercizio, serie e
  ripetizioni danno il peso da usare, con gli altri esercizi dello stesso muscolo sotto. **Profilo**: massa corporea.

- **Installazione**: quando il browser la consente, una riga sopra le schede in basso apre la sua finestra. Chiusa o rifiutata non torna; resta la voce in
  Profilo. Mai durante un allenamento.

## Come è fatta

- `server/`: Node 22 senza dipendenze, SQLite con `node:sqlite`. API JSON su `/api/*`.
- `public/`: Preact + htm serviti come sono, nessuna compilazione. `js/notation.js` e `js/shared.js` sono usati
  anche dal server. Provenienza dei file di terzi: `public/vendor/NOTICE.txt`.
- `ocr/`: lettura delle foto in Python, su CPU, 5-14 secondi l'una. Nessun modello linguistico, la foto resta qui.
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
lettura e composizione usano quello, `called()` in `store.js` lo traduce nel nome scelto dal proprietario.

### Giorni da definire

`plan_days.todo`. Gli esercizi di quel giorno tengono in `plan_items.doubt` ciò che il lettore non ha capito, con le alternative, e "Modifica" li
ripresenta come nella bozza. Un nome non riconosciuto ha per ora un esercizio suo: quando viene corretto, le serie registrate nel frattempo passano
a quello giusto e il provvisorio sparisce.

### Caselle dei pesi e ordine

Una casella per serie se le ripetizioni cambiano, una per ogni scalo se il peso scende dentro la serie (`6+6+6`: 3, `+8 sc. 30%`: 2,
`2 a scalare`: 3). I pesi dopo il primo stanno in `finish.weights`, fuori da grafico e massimali; quelli vuoti sono calcolati (`lighter`).
Il "+" aggiunge uno scalo o, nelle serie uguali, il peso della serie dopo. Le tre barre spostano l'esercizio (`drag.js`), anche con
le frecce della tastiera; gli esercizi alternati restano insieme (`moveItem`).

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
5. esercizio mai fatto: stima da quelli dello stesso muscolo, prima i più simili (movimento, attrezzo), ridotta del 15%.

Editor, pagina della scheda e primo allenamento usano la stessa funzione (`withSuggestion`), quindi propongono lo stesso peso. I suggeriti non
vengono salvati come pesi usati: non entrano in storico e grafico finché non si registra un allenamento o non si scrivono a mano.

Misura: 13 schede vere (2022-2026), ognuna prevista solo con le precedenti, 202 esercizi già fatti. Scarto tipico dal peso usato 11%, entro uno
scatto nel 62% dei casi (70% nel 2025-2026); con le prime regole 25% e 36%. Esercizi mai fatti: scarto tipico 19%, con le prime regole 25%. Si ripete, su una copia
del database, con `node tools/replay.mjs ~/.local/share/palestra`.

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

## Sviluppo

```sh
python3 -m venv ocr/venv && ocr/venv/bin/pip install -r ocr/requirements.txt && ocr/venv/bin/python -I ocr/ocr.py --setup
npm test
PALESTRA_LISTEN=127.0.0.1:8890 PALESTRA_ORIGIN=http://127.0.0.1:8890 PALESTRA_DATA=/tmp/palestra npm start
```

In locale serve l'header `X-Auth-Request-Email` con un indirizzo autorizzato, che in produzione mette il proxy.

## Pubblicazione

Dopo una modifica, anche solo in `public/`, il server va riavviato. I file vengono letti all'avvio, così pagina
e server sono sempre della stessa versione. La pagina li chiede sotto `/v/<versione>/`, un indirizzo nuovo a ogni modifica:
un CDN davanti al sito può far tenere ai browser script e stili per 4 ore, qualunque cosa dica il server, e senza questo un aggiornamento
arriverebbe al telefono in ritardo. Una pagina rimasta aperta si ricarica da sola al cambio di schermata.

## Sicurezza e dati

- Il login lo fa il proxy; l'app ricontrolla l'email e accetta modifiche solo dalla propria
  origine.
- Il servizio non ha rete (`PrivateNetwork`): foto e dati non possono uscire dal server. L'unica uscita è la notifica di fine recupero, cifrata e
  spedita da un processo che non li vede.
- Dati in `~/.local/share/palestra`: `palestra.db`, `photos/` e `backup/`, con una copia del database al giorno (le ultime 14,
  poi una al mese per un anno). È sullo stesso disco: rimedia a un errore, non a un guasto.
