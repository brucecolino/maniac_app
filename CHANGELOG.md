# Changelog

Tutte le versioni pubblicate di Maniac. L'app controlla questa lista dalla
scheda **Info → Controlla aggiornamenti**.

## 2.1.0 — 2026-12-29

### Libreria: analizza, riorganizza, analisi continua
- **Analisi continua**: quando in una cartella della Libreria arriva un video nuovo,
  Maniac aspetta che il file sia completo (anche per i torrent), riconosce scena,
  performer e categoria e lo porta dalla cartella da smistare a quella giusta. Di
  base sposta solo i riconoscimenti sicuri; si regola o si spegne cartella per
  cartella. Il registro delle attività dice cosa ha fatto e perché, con Annulla.
  I video che c'erano già non vengono toccati. I volti si cercano solo se i modelli
  sono già sul PC: si scaricano alla prima analisi dei performer.
- **Analizza** i video scelti, una cartella o tutto quello che vedi: scena,
  categoria e performer dai volti in un solo passaggio.
- **Riorganizza nelle cartelle**: dal pulsante o col tasto destro su un video o su
  una cartella. Prima mostra dove andrebbe ogni video e perché, poi sposta solo
  quello che confermi; si annulla con un clic.
- **Anteprime con zoom continuo**, da una sola a tutta larghezza fino al mosaico:
  Ctrl+rotella, pizzico sul touchpad, + e −, o il cursore in alto. Il video sotto
  il puntatore resta al suo posto; lo spazio tra le anteprime è sempre di 3 pixel.
- **Selezione trascinando**: in modalità Seleziona si passa sopra ai video, come
  sull'iPhone; arrivati al bordo la griglia scorre da sola.
- Le **Cartelle** sono la prima cosa nella barra laterale, poi filtri e raccolte.
- Libreria è la terza voce in alto. Le schede Analizza e Organizer non ci sono più:
  tutte le loro funzioni sono nel menu **Strumenti** della Libreria.

### Correzioni
- La scheda laterale non si stringe più fino a tagliare i pulsanti; nelle finestre
  strette i comandi di Analizza e del Downloader vanno a capo.
- Downloader: si legge di nuovo il testo del pulsante rosso che manda i file nel
  Cestino.

### Performer riconosciuti dai video
- Dalla Libreria si possono **analizzare i performer nei video**: uno, quelli
  scelti, una cartella o tutti. Maniac legge i volti e li confronta con le foto
  StashDB dei performer che hai già in catalogo, con le cartelle che portano il
  loro nome e con i volti che confermi tu. Circa un secondo a video con la scheda
  video; si può fermare quando si vuole e quello che ha trovato resta.
- La scheda del video mostra i volti trovati e **i momenti in cui ogni performer
  compare**: un clic sulla striscia apre il video in quel punto.
- Nuova vista **Volti**: da confermare, senza nome (lo stesso volto in più video
  si nomina una volta sola) e "forse la stessa persona", per unire i performer
  finiti in catalogo con due nomi. Conferme, nomi e scarti si annullano; l'unione
  dei performer no, e lo dice prima.
- Entrano da soli in catalogo solo i riconoscimenti certi; gli altri aspettano la
  tua conferma. Volti, foto e confronti restano sul PC.
- Alla prima analisi Maniac scarica i modelli (circa 500 MB), dopo averlo detto.

### Playlist e cronologia
- Una scheda sola: sopra le **playlist salvate**, con anteprima a scelta
  (automatica, un'immagine o un momento di un video), sotto la cronologia.
- Tasto destro sul player: **svuota la playlist** di quel player o di tutti, con
  Annulla. I file non vengono toccati.
- Tolta la scheda Esplora.

## 2.0.0 — 2026-12-29

### Libreria
- Nuova voce **Libreria** nella barra in alto: aggiungi le cartelle dei video
  (con tutte le sottocartelle) e Maniac le cataloga, anche con decine di migliaia
  di file. Riconosce le categorie e i performer dalle cartelle che hai già e usa
  i riconoscimenti StashDB fatti dall'Organizer. Le cartelle restano sorvegliate:
  i video nuovi, spostati o tolti compaiono da soli.
- Ricerca per titolo, performer, studio, tag e cartella; filtri combinabili
  (durata, risoluzione, peso, data di aggiunta, formato, anno, stato), 12
  ordinamenti e raggruppamenti per categoria, performer, studio, cartella,
  anno, risoluzione, durata e mese di aggiunta. Griglia, elenco e muro dei
  performer.
- Passando sopra la barra dell'anteprima il video scorre, anche per AVI, WMV e
  FLV. La scheda del video mostra scena StashDB, performer, categorie e duplicati.
- Tasto destro su un video: riproduci o metti in coda in uno dei 4 player, apri
  la cartella, sposta, rinomina, converti, preferiti, elimina. Con **Seleziona**
  si spuntano più video e si fanno le stesse cose su tutti insieme.
- Gli spostamenti avvengono davvero nelle cartelle e si annullano subito.
  L'eliminazione manda i file nel Cestino di Windows (o in una cartella
  `.maniac-cestino` sui dischi che non ce l'hanno) e chiede sempre conferma.
- **Rinomina dai dati**: il nome nasce da un modello (studio, data, titolo,
  performer, anno, codice scena, categoria, risoluzione) e vale per i video
  scelti, una cartella, quelli che vedi o tutta la Libreria. Anteprima prima di
  confermare, nomi uguali risolti con (2), (3), annulla subito dopo.
- **Converti in MP4** (H.264 + AAC): se basta si cambia solo il contenitore,
  senza perdita; altrimenti si ricodifica con la scheda video (AMD), con il
  processore come ripiego. Qualità, limite a 1080p o 720p, originale nel Cestino
  o tenuto accanto; performer, categorie e preferiti passano al file nuovo.
- **Cartelle nascoste**: nella sezione Cartelle, ora ad albero, una cartella si
  nasconde dalla vista senza toglierla dal catalogo e si rimostra da "Nascoste".
- Modalità TV con caratteri grandi e controller (A apri, B indietro, X
  riproduci, Y menu del video, dorsali per le sezioni).

### Maniac Vision
- Doppio clic su un video: solo quello, a tutto schermo, mentre gli altri
  continuano. Un altro doppio clic (o Esc) riporta alla vista di prima, nella
  finestra o a schermo intero com'era. F mette a schermo intero tutti i riquadri.
- La dissolvenza tra un file e l'altro ora si vede anche in Maniac Vision.

### Finestre affiancate
- Con i layout di ancoraggio di Windows riduci, ingrandisci e chiudi restano
  sempre visibili: Maniac ora si stringe fino a 400 pixel e le voci che non ci
  stanno passano in un menu "Altre voci". Anche la Libreria e i pannelli si
  adattano: in poco spazio le cartelle si aprono dal pulsante Cartelle.

### Stile
- Un solo stile per tutta l'app: grigi neutri, meno linee e bordi, un solo
  colore per ciò che è attivo, ombre solo su menu e finestre. Tema chiaro e
  scuro dagli stessi colori.

### Download
- YouTube: yt-dlp usa Deno per i controlli del sito (scaricato da solo la prima
  volta che serve).
- Impostazioni → Downloader → **Accesso ai siti dentro Maniac**: Chrome non lascia
  più leggere i suoi cookie, quindi ci si collega al sito una volta dentro Maniac
  e i download da quel sito usano quell'accesso. Per X resta l'account X.

### Sotto il cofano
- Electron 45, finestra principale isolata (sandbox e regole di sicurezza dei
  contenuti). Le istanze 2-4 usano lo stesso catalogo della Libreria ma non
  sorvegliano le cartelle.

## 1.2.4 — 2026-11-28

### Fino a 4 istanze
- Rilanciando Maniac dall'icona si apre un'altra istanza, fino a 4. La prima resta
  la principale: riceve i link dal browser, sorveglia gli appunti, sta nel tray e
  aggiorna yt-dlp. Le istanze 2, 3 e 4 hanno il numero nella barra in alto e nel
  titolo, e ognuna ha la sua configurazione, la sua lista di download e il suo
  login a X (copiati dalla principale la prima volta). Non sorvegliano gli appunti
  e non fanno lavori automatici. Con 4 aperte, un nuovo avvio porta in primo piano
  la principale.

### Nome del file nella barra di ogni player
- Nello spazio libero della barra compare il nome del file, con l'estensione,
  tagliato con "…" se è lungo; passandoci sopra si vede il percorso. In Maniac
  Vision non compare nessuna scritta. Quando la barra è troppo stretta
  (per esempio con 3 riquadri) il nome sale sopra i controlli. Si spegne da
  Impostazioni → Generale → Icone barra player → Nome del file.

## 1.2.3 — 2026-11-26

### Più leggera all'avvio
- Il controllo dei moduli di intelligenza artificiale, fatto a ogni avvio,
  importava davvero TensorFlow, PyTorch, DeepFace e gli altri solo per sapere se
  c'erano: **8-9 secondi e ~600 MB di RAM**. Ora guarda solo se sono installati e
  con che versione: **mezzo secondo e 18 MB**. Il controllo completo resta per il
  pulsante "Ricontrolla".
- La cronologia salvava a ogni voce una copia intera delle playlist di tutti i
  riquadri: il file di configurazione era arrivato a **7,4 MB**, letto all'avvio e
  riscritto a ogni video che parte. Ora ogni playlist si salva una volta sola:
  **610 KB**, con la cronologia identica. Lettura da 62 a 5 ms, ogni salvataggio da
  75 a 9 ms.

### Downloader
- **Svuota lista** e **Rimuovi terminati** in alto. I file già scaricati restano
  sul disco.
- **Selezione dinamica**: clic su una riga per selezionarla, trascina per
  selezionarne tante, Maiusc+clic per un intervallo, Ctrl+A per tutte, Esc per
  togliere la selezione. Con una selezione compare una barra con Pausa, Riprendi,
  **Rimuovi dalla lista** e **Sposta i file nel Cestino** (recuperabili).
- **Avvisi di sistema** quando Maniac non è in primo piano: quando un link copiato
  viene preso (attivo di default) e, se lo accendi in Impostazioni → Downloader,
  quando un download finisce. A raffica ne arrivano due e poi uno col totale.

### Riproduzione
- Con la **riproduzione casuale** attiva, anche il primo video di una cartella o di
  un gruppo di file aggiunti (apri, trascina, importa, riempimento dei riquadri
  vuoti) è scelto a caso.
- I **recenti** tornano a riempirsi: prima li registrava solo "Apri file", e i video
  trascinati sui riquadri non comparivano mai. Ora entra ogni file che parte.

## 1.2.2 — 2026-11-26

### Maniac Vision nella finestra
- Maniac Vision ora parte **nella finestra così com'è**: i video la riempiono,
  senza interfaccia, ma senza prendersi tutto lo schermo. **F** o il **doppio
  clic** mettono e tolgono lo schermo intero restando in Vision; **Esc** toglie
  prima lo schermo intero e poi esce; **V** entra ed esce.

## 1.2.1 — 2026-11-25

### Maniac Vision
- I video si vedono **interi** di default, senza tagli. "Riempi" (niente bande
  nere, bordi del video tagliati) è un'opzione in **Impostazioni → Riproduzione
  → Maniac Vision**, e resta anche il tasto **C**.
- **Riquadri sfumati**: niente più bordi netti fra un video e l'altro. I riquadri
  si sovrappongono un poco e lì uno svanisce mentre l'altro compare, in
  orizzontale e in verticale; nell'incrocio centrale si fondono tutti e quattro.
  La fusione è per somma, quindi nella zona comune la luce resta al 100%. La
  sfumatura si regola (nessuna, leggera, media, ampia, molto ampia); i lati sul
  bordo dello schermo restano netti.

## 1.2.0 — 2026-11-25

### Maniac Vision
- Nuova modalità che toglie tutta l'interfaccia e mostra solo i video, a
  schermo intero, senza bordi né spazi: con 1, 2, 3 o 4 riquadri. Si attiva
  con **V** o col pulsante a forma di occhio in alto; si esce con **Esc**, **V**
  o un doppio clic. **C** alterna "riempi" (nessuna banda nera, i bordi del
  video si tagliano) e "adatta" (video interi). Le scorciatoie di
  riproduzione continuano a funzionare e il cursore sparisce da solo.
- In Maniac Vision un file che non si apre non mostra finestre: si passa al
  successivo e l'errore resta nei log.

## 1.1.9 — 2026-11-25

### File con # o % nel nome
- Video con `#` o `%` nel titolo ("#tag", "top 11%", tipici dei post di X)
  davano "Formato/codec non supportato" se aperti trascinandoli su un
  riquadro, da una cartella o dall'esplora file: l'indirizzo non veniva
  codificato, si spezzava al `#` e il lettore cercava un file inesistente.
  Ora si aprono, e si sistemano da sole anche le voci già in playlist.
- La conversione di riserva con ffmpeg (per i formati che il lettore non
  legge) non funzionava mai: finiva sempre con "Error opening output files:
  Invalid argument". Corretta.

## 1.1.8 — 2026-11-24

### Crossfade fra un file e l'altro
- Nuova impostazione **Riproduzione → Dissolvenza tra un file e l'altro**
  (da 0,5 a 8 secondi, spenta di default). Il file successivo entra sfumando,
  immagine e volume insieme, invece di tagliare. Vale per video, audio e
  immagini, in ogni riquadro: a fine file la dissolvenza parte qualche secondo
  prima della fine, così i due si sovrappongono senza passare per il nero; con
  Avanti/Indietro parte subito. Gli altri riquadri non vengono toccati: con più
  video piccoli insieme il passaggio stanca meno l'occhio.

### Downloader che non si blocca più
- Con tanti download insieme l'app si fermava per secondi interi: a ogni
  avanzamento ridisegnava l'intera lista con tutte le anteprime, e quelle di X
  arrivano a piena risoluzione. Ora gli aggiornamenti si applicano a lotti
  (quattro volte al secondo), si ridisegnano solo le righe cambiate e le
  anteprime di X si chiedono piccole. Nella stessa prova (106 righe, 50
  download) il blocco più lungo è sceso da 2,5 secondi a meno di mezzo.
- **Link copiati a raffica**: si analizzano al massimo due alla volta e, dal
  terzo in poi, senza una notifica per ognuno; alla fine ne arriva una sola col
  totale. Il riquadro "Link rilevato" ora li somma ("50 link rilevati ·
  Scarica tutti (50)") invece di mostrare solo l'ultimo.
- Gli avanzamenti rispettano i filtri attivi della lista.

### Filtri dei profili X
- Durata minima e massima con un numero qualsiasi, in **secondi o minuti**
  (1 s, 10 s, 2,5 minuti…).

## 1.1.7 — 2026-11-24

### Download da X
- **I link di X funzionano anche con Chrome aperto.** Prima yt-dlp provava a
  leggere i cookie di Chrome, trovava il file bloccato e si fermava prima ancora
  di contattare X: niente video e nemmeno il titolo. I post pubblici ora si
  scaricano senza cookie.
- **Account X dentro Maniac**, per i post segnati come sensibili (X li mostra
  solo a chi ha fatto login). Da **Impostazioni → Downloader → Account X**, o dal
  link "Collega account X e riprova" sulla riga in errore, si apre la pagina di
  login di X: la password la scrivi a X, Maniac non la legge e non la salva. I
  cookie di quella sessione vanno a yt-dlp solo per i link di X, in un file
  temporaneo cancellato appena il download finisce.
- **Tutti i video di un profilo.** Incolla il link di un profilo
  (`x.com/nome`): Maniac scorre la scheda Media con il tuo account, ti mostra i
  video con anteprima, durata e data, salta quelli già scaricati e mette in coda
  quelli che scegli, nella cartella «X @nome».
- **Filtri per scaricare tanti video insieme**: fino a quando (ultima settimana,
  mese, 3/6 mesi, anno o da una data), durata minima e massima, parole chiave
  (ne basta una, hashtag compresi), parole da escludere, GIF sì o no. Si
  scelgono prima di leggere il profilo, e il periodo ferma anche la lettura;
  sull'elenco restano modificabili e Maniac li ricorda.

### Coda dei download
- **"Download concorrenti" è un limite vero**, per tutti i download (fino a 10,
  predefinito 10): oltre il limite la riga resta "In attesa di un posto
  libero" e parte appena un altro finisce. Annullarla mentre aspetta la toglie
  dalla coda.
- La coda sopravvive a un riavvio: i download rimasti a metà o in attesa
  ripartono da soli, sempre dentro il limite.
- L'elenco non perde più righe: era salvato tagliato a 100, e una coda più
  lunga (un profilo grande) perdeva in silenzio i video oltre il centesimo.
- "Riprendi" e "Riavvia" usano la qualità preferita salvata invece di
  richiederla ogni volta.
- Errori di X spiegati: post sensibile, account protetto, post senza video,
  sessione scaduta.

### Correzioni
- I titoli con emoji o simboli davano "file non trovato" a fine download: yt-dlp
  scriveva il nome del file nella codifica della console di Windows, che le emoji
  non le ha. Ora il nome letto coincide con quello su disco.
- A fine download la riga mostra il nome del file finale, non quello della
  traccia audio scaricata per ultima.
- Organizer: un video illeggibile dalle immagini si riprova dopo una settimana
  invece di restare escluso per sempre.

## 1.1.6 — 2026-09-18

### Organizer: riconosce anche quello che vede
- Nuova opzione **Tipologia dalle immagini**. Guarda otto fotogrammi per video e
  impara le *tue* tipologie anche dall'immagine, così finiscono in cartella pure
  i file col nome che non dice niente (`68c4eb094c99….mp4`). Risponde solo
  quando è abbastanza sicura: sotto la soglia tace e il video resta dov'è. Il
  modello (335 MB) si scarica al primo uso e i risultati restano in cache, quindi
  la prima analisi è lenta (circa mezzo secondo a video) e le successive no.
  Quando nome e immagini dicono la stessa cosa, la proposta sale a "probabile".
- **Doppioni**. Trova lo stesso video due volte in libreria — copia identica,
  ricodifica (impronta visiva) o stessa scena su StashDB — tiene quello già
  smistato o il più grande e segnala gli altri, con la spunta per mandarli tutti
  in una cartella a parte.
- **Sistemazione automatica**. Ogni tanto ricontrolla le cartelle da smistare e
  mette a posto da solo quello che riconosce con certezza. Spento di default, non
  tocca mai i doppioni e lascia sempre lo snapshot per annullare.

### Correzioni
- Il controllo aggiornamenti confronta i numeri di versione uno per uno: non
  propone più di "aggiornare" alla 1.1.3 quando hai già la 1.1.4.
- Nell'organizer classico la barra dice quanti file sono in tutto, non più solo
  quanti ne ha letti finora.

## 1.1.5 — 2026-09-18

### Organizer: si decide meglio cosa fare di ogni video
- Ogni riga dell'anteprima mostra un **fotogramma del video**, così i file senza
  indizi si riconoscono a occhio. L'interruttore **Anteprime** le accende e le
  spegne.
- Le righe **senza destinazione ora si selezionano**, e con **Manda i selezionati
  in…** scegli la cartella per tutto il gruppo in un colpo solo.
- **Tipologie gestibili a mano**: puoi aggiungere una cartella che esiste già
  oppure crearne una nuova, che nasce solo quando confermi gli spostamenti.
- Due nuove spunte: **tagga anche i file che restano dove sono** e **aggiungi a
  Maniac i performer che non ha ancora**, con la foto presa da StashDB.

## 1.1.4 — 2026-09-17

### Organizer: performer e tipologia, in automatico
- Nuovo wizard **Organizer → Organizza per performer e tipologia**. Legge la
  libreria, riconosce chi c'è nel video e di che tipo è, e propone dove
  spostarlo. Niente si muove finché non confermi l'anteprima, e lo spostamento
  si annulla con un clic.
- Riconoscimento in cinque passaggi, dal segnale più solido al più debole:
  impronta del file e **impronta visiva** su StashDB (regge le ricodifiche),
  codice scena nel nome (GIO2408, SZ2380…), titolo accettato solo se la durata
  coincide, nomi scritti nel file confrontati con le tue cartelle performer e
  con StashDB.
- La tipologia la impara dalle **tue** cartelle già smistate, e calibra le
  soglie sulla libreria stessa: "probabile" vuol dire davvero nove volte su
  dieci.
- Struttura finale a scelta: il tuo schema attuale, Tipologia › Performer,
  Performer › Tipologia, oppure solo tag senza spostare niente. Il ruolo di
  ogni cartella si può correggere prima di partire.
- Performer e tipologia diventano tag nel player, e seguono i file quando
  vengono spostati o riportati indietro.
- Impronte e risposte di StashDB restano in cache: la seconda analisi della
  stessa libreria è questione di secondi.
- Misurato su una libreria di 5.900 video: sui 2.256 file da smistare,
  performer riconosciuto per 1.398 e tipologia per 2.154.

## 1.1.3 — 2026-08-24

### Wizard download: si incolla e basta
- Via la griglia dei siti da scegliere. I link arrivano dagli appunti o
  incollati a mano, quindi al suo posto ci sono tre pulsanti diretti:
  **Incolla dagli appunti**, **Ricerca approfondita**, **Cerca per titolo**.

### Ricerca approfondita: i video che prima non si prendevano
- Per le pagine dove il video non è nel sorgente ma lo costruisce il lettore,
  l'app apre la pagina in una finestra nascosta e guarda cosa chiede alla
  rete. Tre problemi risolti, tutti misurati su una pagina reale:
- Il manifesto spesso **non ha estensione** (`/playlist/<id>?token=…`):
  cercare `.m3u8` non trovava nulla. Ora contano anche il percorso e il tipo
  di contenuto dichiarato dalla risposta.
- Certi siti, appena la pagina è pronta, la **sostituiscono con quella di
  login** e così spengono il lettore prima che chieda il video. Bloccando
  quella singola richiesta il flusso arriva in **1 secondo** invece di non
  arrivare mai.
- Il traffico è pieno di frammenti, anteprime e sottotitoli: restano fuori
  dall'elenco. Il flusso completo — tutte le qualità e tutte le lingue — va
  in testa, contrassegnato.
- Verificato da capo a fondo: il flusso trovato si scarica, con qualità fino
  a 1080p e traccia audio italiana e inglese.

### Correzioni
- Il controllo aggiornamenti non dichiara più «sei aggiornato» quando in
  realtà non è riuscito a leggere la versione pubblicata: ora dice che il
  controllo è fallito.
- Su finestre basse l'elenco dei flussi trovati veniva schiacciato a una
  fetta di riga illeggibile. Ora il dialogo scorre.
- Una scheda del wizard mostrava frammenti di codice al posto dell'icona.

## 1.1.2 — 2026-08-23

### Riconoscimento più preciso
- **Quando il riconoscimento era incerto usciva quasi sempre lo stesso nome.**
  Due cause, entrambe misurate sull'archivio reale.
- Alcune impronte salvate somigliano a moltissimi volti diversi — nascono da
  ritagli sfocati o parziali e vincono qualsiasi confronto, a prescindere da
  chi si sta cercando. L'app ora le riconosce da sola e smette di proporle:
  su un archivio di 26 nomi ne ha escluse 9, lasciando i 17 affidabili.
- I performer con pochissime foto nel database entravano fra le proposte con
  una sola conferma. Con due o tre foto il punteggio è il migliore di pochi
  tentativi, quindi capita facilmente per caso: misurato, chi ha 2 foto segna
  in media 0.31 contro volti estranei, chi ne ha 49 si ferma a 0.13. Ora
  servono due conferme indipendenti, oppure una somiglianza netta.

## 1.1.1 — 2026-08-23

### Correzioni
- **Il riconoscimento volti non funzionava nell'app installata**, mentre in
  sviluppo andava: l'installer escludeva tutte le cartelle chiamate `test`,
  ma in TensorFlow una di queste fa parte dell'API vera e propria
  (`tensorflow/_api/v2/__internal__/test`). Senza quella cartella l'intero
  motore AI non si avviava e l'analisi terminava con un errore di import.
  L'installer ora include il venv completo.

## 1.1.0 — 2026-08-23

### Riconoscimento persone
- **Attori, musicisti, sportivi e volti pubblici** ora vengono riconosciuti.
  Prima era impossibile: l'unica fonte attiva era StashDB, che copre solo
  contenuti adult, e i provider generalisti erano disattivati nel codice.
  Si affiancano Wikidata e Wikipedia (gratuiti, nessuna chiave) e TMDB, se
  inserisci la tua chiave in Impostazioni.
- Corretto l'errore che rendeva inutilizzabili Wikidata e Wikipedia: le loro
  API rifiutano le richieste prive di User-Agent, quindi rispondevano sempre
  con un errore.
- Le foto dei database vengono ora analizzate con lo stesso rilevatore di
  volti usato sui fotogrammi del video. Confrontare ritagli prodotti da
  rilevatori diversi falsava il risultato: una foto identica al volto cercato
  poteva segnare 0.31 di somiglianza.
- Nelle foto di gruppo viene scelto il volto principale e non il primo
  rilevato: negli scatti dal vivo veniva confrontato il pubblico sullo sfondo.
- Migliora anche il riconoscimento dei performer StashDB: sugli stessi file le
  foto concordi passano da 4 su 10 a 7 su 10, e da 3 su 10 a 10 su 10.

### Aggiornamenti automatici
- **Controlla aggiornamenti funziona davvero.** Prima rispondeva sempre "sei
  aggiornato" senza controllare nulla.
- Nuova finestra con numero di versione, note della release, dimensione del
  download, barra di avanzamento e velocità.
- Il download parte solo se lo chiedi, e l'installazione avviene quando
  decidi tu: nessun riavvio a sorpresa mentre stai guardando qualcosa.

### Interfaccia
- La scheda Info mostra la firma **Apice** con collegamento ad apicesite.com.
- Il numero di versione è letto dall'app, non più scritto a mano: non può
  più mostrare una versione diversa da quella installata.

---

## 1.0.1 e precedenti

Sviluppo iniziale: player multi-finestra, playlist, equalizzatore e
regolazioni audio per player, webcam e IP cam, registrazione, sottotitoli
automatici con traduzione, downloader (YouTube, link diretti, torrent,
clipboard), organizer, riconoscimento volti su StashDB, oggetti, animali e
luoghi.
