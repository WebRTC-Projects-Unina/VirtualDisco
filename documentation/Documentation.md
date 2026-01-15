# Virtual Disco

## Introduzione

### Contesto e obiettivo

 Virtual Disco è un'applicazione web **single-page** (SPA) che mette in comunicazione più utenti per ascoltare musica insieme in tempo reale.
 
 Non si tratta di un'app Progressive, bensì è una **Responsive Web App**, in quanto l'utilizzo principale è stato pensato per PC. Tuttavia, è possibile accedervi anche da dispositivi mobili grazie a opportune *media queries*, nel foglio di stile `style.css`, che riformattano sezioni altrimenti darebbero problemi di visualizzazione su schermi piccoli.
 
 
 Le funzionalità principali di Virtual Disco sono:

 - Registrazione e login di utenti.
 - Autenticazione stateless di utenti loggati tramite JWT (JSON Web Token), inviato al server mediante cookie.
 - Creazione e accesso a *jam* (stanze condivise) con passkey e ruolo host/guest.
 - Condivisione e gestione di una coda di brani (aggiunta, rimozione, reorder, loop mode).
 - Riproduzione audio sincronizzata tra i partecipanti alla jam.
 - Chat persistente tra utenti di una jam.
 - Voiceover (DJ/Speaker mode) in real-time.

### Casi d'uso

Il sistema può trovarsi in vari stati, a seconda dell'utente che vi accede:

 - **Utente anonimo**: visualizza l'onboarding, può registrarsi o loggarsi.
 - **Utente autenticato**: può creare una jam (diventandone host), o entrare in una jam esistente come guest.

 Più nel dettaglio, i permessi dell'utente in una *jam session* sono:

| Permessi                         | Guest  | Host |
|----------------------------------|:------:|:-----:|
| Ascoltare brani                  |   ✅   |  ✅  |
| Inserire brani in coda           |   ✅   |  ✅  |
| Partecipare alla chat            |   ✅   |  ✅  |
| Promuovere utenti                |   ❌   |  ✅  |
| Rimuovere utenti                 |   ❌   |  ✅  |
| Terminare la sessione            |   ❌   |  ✅  |
| Voiceover (DJ/Speaker)           |   ❌   |  ✅  |

Dunque, il creatore della jam è un host, e può promuovere altri host durante il lifecycle della jam stessa, o terminare la sessione. Il guest è partecipe, invece, dell'aspetto audio. 

### Vincoli e scelte di progetto

 L'architettura è pensata per test locale: il server è HTTP (non HTTPS). Non vi sono, dunque, certificati né un dominio ufficiale.

 La tecnologia JWT ha permesso di gestire l’autenticazione in modalità stateless mediante token firmati, inviati dal client al server a ogni richiesta e verificabili senza la necessità di mantenere sessioni lato server. Il token viene memorizzato all’interno di un *cookie*. Questo approccio consente di evitare l’esecuzione di query al database a ogni accesso e di mantenere l’utente autenticato per una finestra temporale considerata accettabile in termini di usabilità.
 
Il JWT dell’utente, infatti, ha una scadenza fissata a 7 giorni, ritenuta una finestra temporale adeguata nel contesto analizzato, poiché non emergono particolari criticità dal punto di vista della sicurezza.
 
La sincronizzazione audio tra utenti è basata sull’utilizzo di verifica del minutaggio della traccia mediante *timestamp*, e su un sistema lato server che fornisce progressivamente le pending actions.
 
 ---

## Architettura del sistema

### Panoramica componenti

#### Frontend

La Responsive SPA è stata realizzata con **ReactJS**, tecnologia che consente l'aggiornamento dinamico della pagina senza ricaricarne l'intero contenuto.

Ciò è reso possibile in due modi:

- utilizzando un **Virtual DOM**, ovvero una rappresentazione del DOM che viene periodicamente confrontata con le versioni precedenti tramite un algoritmo di diffing, permettendo il rilevamento delle modifiche generate da stati e hook;
- formattando in JSX (Java Script XML), come `return` di metodi, dei **componenti** riutilizzabili e modificabili mediante le classiche logiche di coding (come l'if-else).

Le componenti principali si trovano in `../frontend/src/components/`.

#### Backend

Il server è realizzato con **Node.js** + **Express** per REST API (`backend/server.js`), e Socket.IO per il real-time (`backend/utils/serverSocketUtils.js`).

Node.js consente, tramite un server scritto in JavaScript, l’uso delle risorse di sistema per l’esecuzione dei compiti principali. Difatti, Node.js si basa su un’architettura *single-threaded* guidata da un **event loop**: il thread principale non esegue direttamente le operazioni costose o bloccanti (come I/O su file, richieste di rete, accesso al database), ma le delega al sistema operativo o a un thread pool interno.

Express, invece, è servito alla creazione delle routes, per istanziare richieste di tipo GET e POST tra client e server. Il server accoglie richieste dal client ed effettua le operazioni più sensibili, come l'accesso al database e la verifica di password, restituendo uno *status code* per segnalare l'esito dell'operazione. Le route sono gestite in modo *asincrono*, quindi il server può ricevere più richieste senza bloccare l’esecuzione del codice. Sul client, queste richieste asincrone vengono effettuate tramite AJAX, usando la funzione `fetch`, che permette di inviare e ricevere dati senza ricaricare la pagina e di gestire comodamente le risposte non appena il server le restituisce.

Socket.IO gestisce, infine, la componente di chat e di creazione di sessioni con rispettivi ruoli per i membri. Il sistema gestisce automaticamente fallback long-polling (una simulazione di una socket). Il client implementa una coda locale di eventi che *bufferizza* azioni critiche (es. invio messaggi, aggiunta/rimozione/riordino della coda); al `connect` il client chiama `flushPendingActions()` per ri-inviare gli eventi in ordine e risolvere o rigettare le promesse tramite gli ack del server, migliorando robustezza e sincronizzazione lato client-server.

#### Database

Come database per la persistenza dei dati, è stato scelto **MySQL**, con un opportuno wrapper di metodi CRUD (*Create, Read, Update, Delete*) contenuti in `backend/db/index.js`.

Lo schema relazionale del database è la seguente:

![DB Schema](img/db-schema.png)

##### Entità (Tabelle)

- `users`: Rappresenta gli utenti iscritti alla piattaforma. Contiene i dati anagrafici e di login (email, password, username). La password è criptata mediante hashing + salt integrato nella stringa.
- `jams`: Rappresenta la "Jam" vera e propria. Contiene i dati della stanza (nome, chiavi di accesso, orari di inizio/fine).
- `jam_sessions`: Questa è una tabella associativa. Serve a registrare chi sta partecipando a quale jam, il ruolo che ricopre e quando è entrato/uscito.
- `messages`: Contiene i messaggi di chat scambiati. Ogni messaggio deve sapere chi l'ha scritto e dove (in quale jam) è stato scritto.

##### Relazioni
Qui vediamo come interagiscono le tabelle. Nello schema ci sono tre dinamiche principali:

1. Relazione **Utenti - Jams** (Uno-a-Molti): un singolo utente può creare o partecipare a più jam; tuttavia, all’interno di ogni istanza di jam è sempre presente un unico identificativo dell’utente, opportunamente aggiornato in caso di variazioni, come il cambio di ruolo durante lo svolgimento della jam. Dunque, le jams raccolgono lo *stato* degli utenti per ogni singola sessione creata.

2. Relazione **Utente - Jam Sessions** (Molti-a-Molti): questa relazione non è diretta, ma passa attraverso la tabella intermedia jam_sessions. Un utente può partecipare a molte jams (quindi avrà più righe nella tabella jam_sessions con il suo ID); una jam può avere molti partecipanti (quindi avrà più righe nella tabella jam_sessions con il suo ID). La tabella jam_sessions risolve questa relazione complessa collegando un user_id a un jam_id specifico.

3. Relazione **Utenti - Messaggi** (Uno-a-Molti): un utente può scrivere infiniti messaggi, ma un singolo messaggio appartiene a un solo autore (user_id).

4. Relazione **Jams - Messaggi** (Uno-a-Molti): una jam contiene potenzialmente infiniti messaggi, ma un singolo messaggio appartiene a una sola jam specifica (jam_id).

#### Storage file

Un filesystem (struttura del disco del dispositivo) lato server è utilizzato in `backend/uploads/*` per audio, copertine, immagini profilo. Node.js, mediante il modulo `fs`, permette di creare, cancellare o spostare files e cartelle.

Nel progetto è stato utilizzato anche Multer, un middleware per gestire multipart/form-data: parsifica upload, salva file su disco/in memoria, fornisce req.file(s), applica a priori limiti di dimensione e filtri ai files ricevuti per motivi di sicurezza o di sistema (es. files di massimo 2MB).

Il multipart è uno schema che divide il corpo di una richiesta/risposta MIME (Multipurpose Internet Mail 
Extensions) in più "parti" separate da un boundary. Ciò permette di inviare dati binari insieme a campi testuali senza doverli codificare o inserire in JSON.

`<input type="file">` è la funzionalità HTML predefinita lato client per il caricamento della risorsa, ma per finalizzare e formattare la richiesta servirebbe inviare il file così com'è stato ricevuto. Invece, nel sistema, si utilizza una classe `FormData`, che consente di inviare tutto (compresi i media, come la foto profilo dell'utente) in formato binario e soprattutto in un'unica richiesta POST.

Il server non potrebbe leggere multipart senza una libreria di supporto, quindi è stato scelto di utilizzare `multer` per servire gli upload. Il controllo sui files prima della scrittura in filesystem è inoltre utile per inserire solo ciò che si desidera sulla macchina server.
 
#### Autenticazione

In `backend/utils/cookieUtils.js` è stata inserita la logica relativa all'autenticazione lato server basata su token e cookie. In particolare, il modulo si occupa della generazione e verifica dei token JWT, dell'impostazione, rimozione ed estrazione del cookie di autenticazione, e fornisce due middleware per proteggere le route (uno che richiede l'autenticazione e uno che la accetta in modo opzionale).

Il modulo gestisce inoltre le impostazioni di sicurezza e scadenza dei token e offre metodi per pulire i cookie non più validi.

#### Sicurezza

In `backend/utils/cryptoUtils.js` è stata inserita la logica relativa all'hashing e salting delle password lato server.

Il modulo offre metodi, utilizzati direttamente dal server, per hashare le password e utilizzare il salting per complicare la sequenza di caratteri "indovinabili" da utenti malintenzionati e hacker.

#### Voice / VoiceOver (Janus)

È presente infine un'integrazione per la funzionalità "voice-over" (parlare sopra la musica) basata su Janus Gateway.

Janus è un server WebRTC separato al sistema Virtual Disco, che si esegue tipicamente su una macchina o in un container. Fornisce signalling e instradamento dei flussi multimediali tramite plugin (es. audiobridge, videoroom, etc.). Nel caso in analisi, è stato utilizzato proprio il plugin audiobridge.

Janus espone API di controllo via HTTP o WebSocket e gestisce sessioni, handle/plugin, ICE, SDP (offer/answer) e i flussi RTP (Real Time Protocol) tra client e rete. In Virtual Disco viene utilizzata una connessione al server HTTP su WSL (Windows Subsystem for Linux).

Dunque, lato frontend, Janus è solo un endpoint: difatti, il browser negozia WebRTC mediante SDP (Session Description Protocol) con il server Janus prima di restituire la risposta.

### User Flow

#### Home / Onboarding

> Stato: utente anonimo, prima visita.
 
 - L'utente accede al sito.
- Il server restituisce sempre `index.html`, e React Router decide la vista (Home, Login o Registrazione).

#### Registrazione

> Stato: utente anonimo, creazione di un account per futura identificazione.

- L'utente compila il form, il client effettua validazioni e segnala eventuali errori.
- Opzionalmente, l'utente può effettuare un file upload per immagine profilo. Il file viene aggiunto al `FormData`, che viene inviato sulla route `/api/upload-image`, specifica per l'elaborazione e salvataggio dell'immagine e dei suoi metadati. Il file immagine è servito da `multer`.
- Il server riceve una richiesta di tipo POST sulla route `/api/register`, contenente l'intero form (ed eventualmente, anche il nome del file dell'immagine processata nella route precedente).
- Il server formatta correttamente i dati: l'username e l'e-mail dell'utente verranno salvati in *lowercase*, mentre nome e cognome verranno capitalizzati.
- L'utente viene salvato nel database, e la password viene criptata mediante `bcrypt`, che effettua hashing + aggiunta di un *salt* di N caratteri in un'unica stringa.

*Nota*: ovviamente hashing e salt non risolvono il problema della comunicazione sicura, possibile solo con HTTPS. Tuttavia, mantenendo *server-side* la logica di crittografia con hashing, si riduce il possibile fenomeno di *pass-the-hash*, attraverso il quale malintenzionati possono accedere alla funzione di hashing e/o alla stringa già criptata, ottenendo di fatto la password per accedere.


#### Login

> Stato: utente anonimo, prova ad autenticarsi nel sistema.

 - L'utente compila il form, inserendo a suo piacimento username o e-mail, il client effettua validazioni e segnala eventuali errori.
 - Il server riceve una richiesta di tipo POST sulla route `/api/login`, e verifica con regex se è arrivato un username o un indirizzo e-mail.
 - Il server verifica la password con `bcrypt` e genera un JWT via `cookieUtils.generateToken()`, salva il token nel DB e imposta il cookie con `cookieUtils.setAuthCookie(res, token)`.

#### Logout

> Stato: utente autenticato, da qualsiasi schermata può uscire dal sistema.

 - L'utente clicca su "Logout", dopo aver cliccato sulla sua foto nella navbar.
 - Il server riceve una richiesta di tipo POST sulla route `/api/logout`.
 - Il server rimuove il token dal DB e cancella il cookie.

#### Dashboard

> Stato: utente autenticato, possibilità di creare o accedere a una jam.

- L'utente autenticato viene portato sulla Dashboard e vede due card: "Crea Jam" e "Accedi a Jam".
- L'utente compila Nome Jam e Passkey; il client esegue validazioni locali (immediate al submit; dinamiche solo in create).
- Se necessario (creazione di una nuova jam), viene inizializzato il socket per avviare la comunicazione via WebSocket.
- Viene restituita la jam richiesta.

#### Jam

> Stato: utente autenticato, sarà un host o un guest della jam.

- L'utente può interagire con questi componenti in base al suo ruolo (host/guest).
- Il server calcola il `currentTime` basato sul timestamp di inizio della riproduzione della traccia, e il playback dello stato (`playing`/`paused`), e lo invia al client per posizionare il player.
- Il server conserva lo stato logico della jam (queue, currentTrack, playback) e invia eventi per mantenere sincronizzati i client.

*Nota*: La schermata `Jam` agisce da controller, coordinando `Player`, `Queue`, `Chat`, `VoiceOver` e la lista utenti `Users`. 

#### Chat

> Stato: utente autenticato, può inviare e ricevere messaggi in tempo reale.

- L'utente digita un messaggio e clicca "Invia".
- Il client invia un evento socket al server.
- Il server persiste il messaggio in DB e ritrasmette il messaggio a tutti i partecipanti della jam.

#### Player

> Stato: utente autenticato, può ascoltare musica in sincronia con gli altri.

- L'utente può avviare o pausare la riproduzione.
- Il client invia lun evento socket al server.
- Il server aggiorna lo stato di playback e ritrasmette l'evento a tutti i partecipanti della jam.


#### Queue

> Stato: utente autenticato, può gestire la coda dei brani.

- L'utente può aggiungere, rimuovere o riordinare brani nella coda
- Il client invia un evento socket al server in base alla richiesta effettuata.
- Il server aggiorna lo stato della coda e ritrasmette l'evento a tutti i partecipanti della jam.


 #### VoiceOver

 > Stato: utente host, può parlare sopra la musica in riproduzione.

- L'host clicca sul pulsante microfono per attivare/disattivare il voice-over.
- Il componente `VoiceOver` crea una sessione Janus e si connette al plugin `audiobridge` in modalità mutata (muted) per stabilire la connessione WebRTC.
- Quando l'host decide di parlare, il componente invia una richiesta `configure` al plugin per togliere il `muted` server-side, permettendo la trasmissione dell'audio.

 *Nota*: la funzionalità di voice-over è integrata tramite il componente `VoiceOver` che si monta pigramente (lazy) solo quando l'host desidera intervenire, evitando di inizializzare Janus per tutti i partecipanti.

 ---

## Implementazione

### Componenti ReactJS

Le componenti principali del frontend, sviluppate con ReactJS, sono:

- [Onboarding.js](../frontend/src/components/Onboarding.js): schermata iniziale per utenti anonimi, con opzioni di login e registrazione.
- [Navbar.js](../frontend/src/components/Navbar.js): barra di navigazione con opzioni utente in base allo stato di autenticazione.
- [Footer.js](../frontend/src/components/Footer.js): footer della pagina con informazioni legali e link utili.
- [Register.js](../frontend/src/components/Register.js): form di registrazione per nuovi utenti.
- [Login.js](../frontend/src/components/Login.js): form di login per utenti esistenti.
- [FormWrapper.js](../frontend/src/components/FormWrapper.js): componente di layout per i form di login e registrazione.
- [Dashboard.js](../frontend/src/components/Dashboard.js): schermata principale per utenti autenticati, con opzioni per creare o accedere a una jam.
- [Jam.js](../frontend/src/components/Jam.js): componente principale della jam, che coordina Player, Queue, Chat, Users e VoiceOver.
- [Player.js](../frontend/src/components/Player.js): gestione della riproduzione audio sincronizzata.
- [Queue.js](../frontend/src/components/Queue.js): gestione della coda dei brani.
- [Chat.js](../frontend/src/components/Chat.js): gestione della chat in tempo reale.
- [Users.js](../frontend/src/components/Users.js): visualizzazione e gestione della lista utenti.
- [VoiceOver.js](../frontend/src/components/VoiceOver.js): gestione della funzionalità voice-over per l'host.

L'applicazione viene montata in [index.js](../frontend/src/index.js), che renderizza il componente **App** all'interno del DOM, cercando il div con id `root` e montando lì il componente. Dunque, App è il componente root che gestisce il routing e lo stato globale dell'applicazione.

[index.js](../frontend/src/index.js) utilizza React Router per gestire la navigazione tra le diverse schermate (Onboarding, Login, Register, Dashboard, Jam) in base allo stato di autenticazione dell'utente. Per farlo, formatta un elemento <Route> per ogni schermata, associando il percorso URL (`path` prop) al componente corrispondente. Ogni `navigate()` o `<Link>` aggiunge una voce allo stack della history del browser, quindi il tasto “indietro” funziona. Il server, quindi, è solo un fallback per consegnare la stessa SPA (Single-Page Application); la differenza di pagina è gestita interamente dal router lato client.

Le componenti sono organizzate in modo **modulare**, permettendo una facile manutenzione e riutilizzo del codice. Ogni componente gestisce il proprio stato e le proprie props, interagendo con gli altri componenti tramite callback e context quando necessario.

Grazie agli **hooks**, le componenti possono gestire stati locali, effetti collaterali e riferimenti in modo semplice e intuitivo, migliorando la leggibilità e la manutenibilità del codice. Gli stati possono essere utilizzati per operazioni semplici, come la validazione dei form, o per gestire stati più complessi, come la sincronizzazione della riproduzione audio tra i partecipanti della jam. La tecnologia sfruttata consente, ad ogni modo, di mantenere un'interfaccia utente reattiva e dinamica, migliorando l'esperienza complessiva dell'utente.

### REST API

Per **REST API** s'intende un'architettura di comunicazione tra client e server basata su risorse identificate da URL e operazioni standard HTTP (GET, POST, PUT, DELETE). Nel caso in analisi, mediante Express, sono state implementate le seguenti route:

- `GET /, /login, /register`: serve il file `index.html` per tutte le richieste non gestite dalle API (Single Page Application).
- `GET /api/check-username`: verifica se un username è già registrato in fase di registrazione, restituendo un errore in caso affermativo.
- `GET /api/check-email`: verifica se un'email è già registrata in fase di registrazione, restituendo un errore in caso affermativo.
- `POST /api/login`: autentica un utente esistente.
- `POST /api/register`: registra un nuovo utente.
- `POST /api/upload-image`: gestisce l'upload di immagini (profilo, copertine). C'è una callback middleware di `multer` che processa il file prima della route vera e propria.
- ` GET /api/me`: recupera i dettagli dell'utente autenticato (usata per validare il cookie all'avvio del client).
- `POST /api/logout`: disconnette l'utente corrente.
- `POST /api/jams/:jamSocketId/members/:userId/promote`: promuove un membro a host. :jamSocketId e :userId sono parametri dinamici nell'URL che vengono forniti per una ricerca specifica nel DB. Nonnostante sia una POST, passo parametri nell'URL per chiarezza semantica.
- `DELETE /api/jams/:jamSocketId/members/:userId`: rimuove un membro dalla jam.

Le richieste POST vengono utilizzate quando il client deve inviare dati al server, come nel caso della registrazione, login, creazione di una jam o upload di immagini. Le richieste GET, invece, sono utilizzate per recuperare dati dal server, come i dettagli di una jam o dell'utente autenticato. Infine, le richieste DELETE sono utilizzate per rimuovere risorse, come la rimozione di un membro da una jam.

### Login (frontend → backend)

La prima schermata a cui accedo è l'onboarding. Se sono loggato, entro 7 giorni dal login verrò reindirizzato direttamente alla dashboard e già loggato. Altrimenti, posso cliccare su "Login" per accedere alla schermata di login, e avverrà quanto segue.

#### Richiesta di login (client)

La richiesta di login è gestita nel file [Login.js](../frontend/src/components/Login.js) come segue, mediante una richiesta AJAX con `fetch`:

```javascript
// [../frontend/src/components/Login.js](../frontend/src/components/Login.js#L72-L110)
const response = await fetch("/api/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload)
});
const data = await response.json();

if (!response.ok) {
  // gestisce errori restituiti dal server (400/401/500)
  setServerError(data.error || `Errore HTTP: ${response.status}`);
  return { success: false, error: data.error };
}

// Reset dei campi e notifica al chiamante in caso di successo
setUsernameOrEmail("");
setPassword("");
setErrors({ usernameOrEmail: "", password: "" });
if (props.onLoginSuccess && data.success) props.onLoginSuccess(data.data);
return { success: true, data };
```

#### Handler di login (server)

 Nel server ([server.js](backend/server.js)) la route `/api/login` segue il seguente flow:

```javascript
// [backend/server.js](backend/server.js#L171-L260)
const { username, email, password } = req.body;
// Verifica presenza di credenziali e password e ricerca utente
const user = email ? await db.getUserByEmail(email) : await db.getUserByUsername(username);
// Verifica password (utils verifyPassword wrapper usato nel server)
const passwordMatch = await verifyPassword(password, user.password);
if (!passwordMatch) return res.status(401).json({ success: false, error: 'Credenziali non valide' });

const sessionId = uuidv4();
// Il token può contenere anche profile_picture e role
const token = cookieUtils.generateToken({
  userId: user.id,
  username: user.username,
  profile_picture: user.profile_picture,
  sessionId,
  role: 'user'
});
await db.updateSessionToken(user.id, token);
cookieUtils.setAuthCookie(res, token);
// Rimuove password dall'oggetto inviato al client
const { password: _, ...userWithoutPassword } = user;
res.status(200).json({ success: true, data: userWithoutPassword });
```

 Osservazioni:
 - Il token JWT è generato con `cookieUtils.generateToken(...)` e salvato come session token nel DB (`updateSessionToken`).
 - Il cookie viene impostato con flag `httpOnly` e `secure` condizionale a `NODE_ENV==='production'`.

 3.2 JWT: generazione e verifica (backend)

 File: `backend/utils/cookieUtils.js`

```javascript
// [backend/utils/cookieUtils.js](backend/utils/cookieUtils.js#L1-L40)
const JWT_SECRET = process.env.JWT_SECRET || 'virtualdisco-secret-key';
const JWT_EXPIRATION = process.env.JWT_EXPIRATION || '7d';

function generateToken(userData) {
  const payload = {
    userId: userData.userId,
    username: userData.username,
    sessionId: userData.sessionId,
    role: userData.role || 'user',
    iat: Math.floor(Date.now() / 1000) // issued at
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRATION });
}

function verifyToken(token) {
  try { return jwt.verify(token, JWT_SECRET); } catch (e) { return null; }
}
```

Si può verificare l'avvenuto salvayaggio del cookie da browser, visualizzando le informazioni specifiche del sito:

![Cookies](img/cookies.png)

Avvertenza di sicurezza: il valore di fallback di `JWT_SECRET` è debole; in produzione sarebbe meglio utilizzare una variabile d'ambiente forte.

### Middleware di autenticazione socket (server)

 All'handshake di Socket.IO il server estrae il token dai cookie/handshake e lo verifica:

```javascript
// [backend/utils/serverSocketUtils.js](backend/utils/serverSocketUtils.js#L1-L40)
io.use(async (socket, next) => {
  // Legge il token dall'handshake auth oppure dalle cookie HTTP
  let token = socket.handshake.auth && socket.handshake.auth.token;
  if (!token) {
    const cookieHeader = socket.handshake.headers && socket.handshake.headers.cookie;
    if (cookieHeader) {
      const parsedCookies = Object.fromEntries(cookieHeader.split(';').map(c => {
        const [name, ...rest] = c.trim().split('=');
        return [name, decodeURIComponent(rest.join('='))];
      }));
      const cookieName = cookieUtils.COOKIE_NAME || 'auth_token';
      token = parsedCookies[cookieName];
    }
  }

  if (!token) return next(new Error('Token non fornito'));
  const decoded = cookieUtils.verifyToken(token);
  if (!decoded) return next(new Error('Token non valido'));

  // Recupera utente completo dal DB e allega meta al socket
  const user = await db.getUserById(decoded.userId);
  socket.userId = user.id;
  socket.username = user.username;
  socket.profile_picture = user.profile_picture || null;
  socket.firstname = user.firstname || null;
  socket.lastname = user.lastname || null;
  socket.sessionId = decoded.sessionId;
  next();
});
```



### Registrazione (flow completo)

Questa sezione descrive come avviene la registrazione dell'utente, sia lato client (React) che lato server (Express).

#### Client (frontend)

La componente `Registration.js` usa gli **hooks** per gestire lo stato dei campi e le validazioni in tempo reale:

```javascript
// frontend/src/components/Registration.js (estratti)
const [username, setUsername] = useState("");
const [email, setEmail] = useState("");
const [password, setPassword] = useState("");
const [profilePicture, setProfilePicture] = useState(null);
```

- **Azione utente** (click, submit, input) → **Event handler** (`onClick`, `onSubmit`, `onChange`) che aggiornano lo stato.
- **Caricamento automatico o reazione a cambiamenti** → `useEffect` (es. validazione immediata quando un campo viene modificato o dopo il primo submit).

La validazione include controlli sincroni (regex) e richieste asincrone al server per verificare la disponibilità di username/email:

```javascript
// uso di useEffect per validazione e controllo asincrono
const res = await fetch(`/api/check-username?username=${encodeURIComponent(username)}`);
const data = await res.json();
if (data.exists) newErrors.username = "Username già in uso";
```

Al submit il form può caricare opzionalmente l'immagine profilo (`/api/upload-image`) e inviare i dati a `/api/register`:

```javascript
// handleSubmit (estratto)
if (profilePicture) {
  const formData = new FormData();
  formData.append("profilePicture", profilePicture);
  await fetch("/api/upload-image", { method: "POST", body: formData });
}
await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
```

> Nota: la componente esegue validazioni locali e asincrone (tramite `useEffect`) per fornire feedback immediati all'utente.

#### Server (backend)

La route `POST /api/register` (in `backend/server.js`) normalizza i campi, verifica l'unicità di email/username, hash della password e crea l'utente nel DB:

```javascript
// backend/server.js (estratto)
const { username, email, password, firstname, lastname, profilePicture } = req.body;
const usernameNorm = username ? String(username).toLowerCase() : username;
// controlli di esistenza
const existingUserByEmail = await db.getUserByEmail(emailNorm);
const existingUserByUsername = await db.getUserByUsername(usernameNorm);
const hashedPassword = await hashPassword(password);
const newUser = await db.createUser({ username: usernameNorm, email: emailNorm, password: hashedPassword, firstname: firstnameNorm, lastname: lastnameNorm, profile_picture: profilePicture || null });
```

La logica è dunque distribuita: il client si occupa dell'usabilità e dei controlli rapidi (con `useEffect`), il server garantisce coerenza e sicurezza (normalizzazione, controllo di unicità, hashing password).

#### Osservazioni e possibili futuri miglioramenti

- La mappatura tra eventi utente e handlers è chiara: **Azione utente** → **Event handler** (`onClick`, `onSubmit`, `onChange`).
- **Caricamento automatico e reazioni a cambiamenti** sono gestiti con `useEffect` per validazioni e chiamate asincrone (`/api/check-username`, `/api/check-email`).
- In futuro vale la pena valutare l'introduzione di un passo di **compressione immagine** e un semplice **crop** lato client prima dell'upload per ottimizzare storage e UX.

#### Nota: `FormWrapper`

Il componente `FormWrapper` (`frontend/src/components/FormWrapper.js`) raggruppa le schermate di **Login** e **Registrazione**. Mantiene un layout comune e cambia solo la sezione dei campi di testo e dei bottoni in base alla route o allo stato `isLogin`, gestendo inoltre lo switch tra le due viste tramite `useNavigate()` / `handleToggle()`.

- Formattazione differenziale: classi CSS come `auth-right--login` sono usate per adattare il layout quando si è in modalità login.
- Switch tra route: `handleToggle()` esegue `navigate('/register')` o `navigate('/login')` e modifica `isLogin` per decidere quale componente montare.
- Rendering condizionale: `FormWrapper` rende `<Login />` o `<Registration />` a seconda del valore booleano `isLogin`.

Snippet:

```javascript
// frontend/src/components/FormWrapper.js (estratti)
const [isLogin, setIsLogin] = useState(initialMode === 'login');
// ...
{isLogin ? <Login onLoginSuccess={...} /> : <Registration onRegistrationSuccess={...} />}
```

Questo approccio centralizza la UX di autenticazione, evita duplicazione di layout e semplifica la gestione della storia (history) del browser.

---

### Jam

[socket.io](http://socket.io) prova a creare una WebSocket (sovrapposta a TCP) quando possibile; se non riesce, utilizza HTTP long-polling come fallback, una tecnica che simula un comportamento "server → client spontaneo" tramite richieste HTTP ripetute:

Client → GET /events
(Server aspetta...)

Server → 200 OK + "nuovo messaggio"
(connessione chiusa)

Client → GET /events
(Server aspetta...)

| Caratteristica | Long polling | WebSocket |
| --- | --- | --- |
| Protocollo | HTTP | WebSocket |
| Connessione persistente | ❌ | ✅ |
| Server → client spontaneo | ❌ (simulato) | ✅ |
| Latenza | Media | Bassa |
| Overhead | Alto | Basso |
| Ideale per | Fallback | Realtime vero |

Come implementazione della **jam**:

- Una *jam* è una stanza di utenti (broadcast) identificata da un `name` e una `passkey`.
- Gli utenti hanno un ruolo: **admin** (creatore) o **guest** (partecipante). Un admin crea la jam (diventa host), chi accede diventa guest. In futuro è prevista la possibilità di promuovere guest ad admin (permesso dell'admin).

> NOTA: in contesti commerciali la gestione dell'accesso alla jam potrebbe essere rafforzata generando token temporanei (oltre a name/passkey) per garantire che l'utente entri nella jam giusta.

Per semplicità e sicurezza, se il browser viene "refrescato" mentre si è in una jam l'utente esce dalla stanza e deve ri-autenticarsi per rientrare (si è scelto di non creare token persistenti che consentano l'accesso automatico alla jam). Si poteva anche gestire diversamente usando cookie + JWT per mantenere l'accesso.

L'autenticazione lato socket avviene tramite verifica del JWT all'handshake: il server usa il token per autenticare l'utente nel contesto della socket (senza dover ricaricare l'intero utente dal DB ad ogni handshake).

Aggiornamenti di stato della partecipazione (entrate/uscite) vengono mantenuti persistenti con query del tipo `INSERT ... ON DUPLICATE KEY UPDATE`. Quando un utente rientra in una jam:

- Se il record non esiste viene creato;
- Se il record esiste viene aggiornato: `is_active = 1` e `joined_at` impostato al timestamp corrente.

Opzione futura: mantenere uno storico informativo delle jam (utilizzando il DB esistente) e permettere operazioni di pulizia della coda audio (es. rimozione di brani non più disponibili).

La jam è dinamica: gli utenti possono entrare e uscire liberamente. Se l'host (admin) abbandona la jam, il sistema promuove automaticamente un guest casuale a host per assicurare la continuità della moderazione (meccanismo semplice e robusto; in futuro è possibile implementare regole più sofisticate di promozione).


### Chat (flow completo)

#### Invio dal client

```javascript
// [../frontend/src/utils/clientSocketUtils.js](../frontend/src/utils/clientSocketUtils.js#L150-L200)
export const sendChatMessage = (text) => {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      // Se disconnesso, queue l'azione e la invio al reconnect
      _pendingActions.push({ type: 'jam:message:send', payload: { text }, resolve, reject });
      return;
    }

    // Usa l'ack del server: se mancano ack risolviamo comunque (fallback)
    socket.emit('jam:message:send', { text }, (response) => {
      if (!response) {
        resolve({ success: true });
        return;
      }
      if (response.success) resolve(response); else reject(new Error(response.error || 'Errore invio messaggio'));
    });
  });
};

> Nota: quando il socket è disconnesso le azioni critiche vengono accodate in `_pendingActions` e `flushPendingActions()` le invierà all'evento `connect`. Questo mantiene l'ordine delle operazioni e migliora la robustezza in presenza di disconnessioni.

```

**MIME types:** la chat supporta attualmente messaggi di tipo `text` e `image`. In futuro si potrebbero aggiungere `video` e `audio`, ma questi sono stati esclusi dal design poiché la jam ha già sorgenti sonore dedicate.

**Persistenza:** prima di emettere il messaggio ai client, il server salva il messaggio nella tabella `messages` (quando la jam è persistente). Questo garantisce che ogni messaggio sia parte della cronologia persistente: si paga un piccolo ritardo (tipicamente ordine di grandezza ~10–20 ms) per la scrittura/lettura su DB, considerato accettabile per l'esperienza utente.

### Handler server

```javascript
// [backend/utils/serverSocketUtils.js](backend/utils/serverSocketUtils.js#L452-L520)
const handleChatMessage = (socket) => {
  return async (data = {}, callback) => {
    const text = data && typeof data.text === 'string' ? data.text : null;
    const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
    if (!text) { if (callback) callback({ success: false, error: 'Messaggio mancante' }); return; }
    if (!jamId || !jams.has(jamId)) { if (callback) callback({ success: false, error: 'Jam non trovata' }); return; }

    const jam = jams.get(jamId);
    const member = jam.members.get(socket.userId);
    if (!member) { if (callback) callback({ success: false, error: 'Non sei membro di questa jam' }); return; }

    // Persisti il messaggio in DB se la jam è persistente
    let savedRecord = null;
    try {
      if (jam.db_id) {
        savedRecord = await db.createMessage({ jam_id: jam.db_id, user_id: socket.userId, content: text, message_type: 'text' });
      }
    } catch (e) {
      console.error('Error saving message to DB:', e);
    }

    const message = {
      id: savedRecord && savedRecord.id ? savedRecord.id : generateMessageId(),
      userId: socket.userId,
      username: socket.username,
      profile_picture: socket.profile_picture || null,
      text,
      role: member.role,
      timestamp: savedRecord && savedRecord.created_at ? savedRecord.created_at : new Date()
    };

    jam.messages.push(message);
    io.to(`jam:${jamId}`).emit('jam:message:receive', message);
    if (callback) callback({ success: true, message });
  };
};
```

#### Ricezione client

```javascript
// [../frontend/src/utils/clientSocketUtils.js](../frontend/src/utils/clientSocketUtils.js#L120-L160)
 export const onChatMessage = (callback) => {
   socket.on('jam:message:receive', (message) => callback(message));
 };
 ```

### Player sync (algoritmo e chiamate)

 Il server mantiene `jam.currentTrack.startedAt` e `jam.playback`. Quando un client entra o segnala `client:ready`, il server restituisce `currentTime` calcolato come:

 ```text
 currentPlaybackTime = floor((Date.now() - jam.currentTrack.startedAt) / 1000)
 ```

 Il client usa questo valore per posizionare `audio.currentTime` e sincronizzare la riproduzione. L'endpoint socket coinvolto è `jam:client:ready`.

### Queue e drag&drop (snippet)

```javascript
// [../frontend/src/components/Queue.js](../frontend/src/components/Queue.js#L82-L116)
const newQueue = [...queue];
const draggedSong = newQueue[draggedItem];
newQueue.splice(draggedItem, 1);
newQueue.splice(newDropIndex, 0, draggedSong);
onReorder(newQueue);
```

#### Riproduzione e shuffle

La riproduzione avviene in ordine sequenziale, ma l'host può attivare lo shuffle. In tal caso, il server rimescola `jam.queue` usando l'algoritmo di Fisher-Yates.

Il tasto loop, invece, scatena il seguente comportamento:

| Modalità | Prev | Next | Comportamento |
| --- | --- | --- | --- |
| **Mode 0** (No loop) | ❌ Disabilitato | ✅ Avanza (rimuove canzone) | Playlist normale, una volta finita è finita |
| **Mode 1** (Loop playlist) | ✅ Torna indietro | ✅ Avanza (circolare) | Coda circolare infinita |
| **Mode 2** (Loop canzone) | ❌ Disabilitato | ❌ Disabilitato | Bloccato sulla canzone corrente |

Gli stati del loop sono gestiti con un intero `jam.playback.loopMode` (0, 1, 2) e il client mostra l'icona corretta in base a questo stato.

```javascript
loopMode === 0  // Nessun loop
loopMode === 1  // Loop playlist (coda circolare)
loopMode === 2  // Loop canzone corrente
```

### Server-side: gestione aggiunta traccia alla coda

```javascript
// [backend/utils/serverSocketUtils.js](backend/utils/serverSocketUtils.js#L527-L620)
const handleQueueAdd = (socket) => {
  return async (data = {}, callback) => {
    // Validazioni: jamId, permessi, fileUrl
    // Estrazione metadati con music-metadata (duration/title/artist/cover)
    // Scrittura cover su disk se presente
    // Costruzione oggetto track con id, title, artist, cover, url, filename, addedBy, addedAt, duration, duration_sec
    // Aggiunta alla jam.queue e notifica con 'jam:queue:update'
    // Se non esiste currentTrack, imposta la prima traccia e invia 'jam:play' + 'jam:playback:update'
  };
};
```


### Upload file audio (flow)

 Client: `Queue` richiama `/api/upload-audio` con `FormData` (campo `audioFile`). Server (route `/api/upload-audio`) salva il file con `multer` e risponde con un oggetto `file` contenente `url`, `filename`, `originalname`, `size`, `mimetype` (utile per validazioni e UI).

```javascript
// [backend/server.js](backend/server.js#L80-L108)
const uploadAudio = multer({
  storage: audioStorage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (req, file, cb) => {
    if (/^audio\//.test(file.mimetype) || /\.(mp3|m4a|wav|ogg|webm)$/i.test(file.originalname)) return cb(null, true);
    cb(new Error('Solo file audio consentiti'));
  }
});

app.post('/api/upload-audio', uploadAudio.single('audioFile'), (req, res) => {
  if (req.file) {
    res.status(200).json({ success: true, file: { filename: req.file.filename, originalname: req.file.originalname, size: req.file.size, mimetype: req.file.mimetype, url: `/uploads/audio/${req.file.filename}` } });
  } else {
    res.status(400).json({ success: false, error: 'Nessun file ricevuto' });
  }
});
```

### Esempio: verifica sessione `/api/me`

```javascript
// [backend/server.js](backend/server.js#L360-L404)
const token = cookieUtils.getTokenFromCookie(req);
if (!token) return res.status(401).json({ success: false, error: 'Non autenticato' });
const decoded = cookieUtils.verifyToken(token);
if (!decoded) {
  cookieUtils.clearAuthCookie(res);
  return res.status(401).json({ success: false, error: 'Token scaduto o non valido' });
}
const user = await db.getUserById(decoded.userId);
if (!user) {
  cookieUtils.clearAuthCookie(res);
  return res.status(401).json({ success: false, error: 'Utente non trovato' });
}
res.status(200).json({ success: true, data: user });
```

### VoiceOver & Janus (voice-over)

Questa sezione documenta l'integrazione della funzionalità "voice-over" basata su Janus Gateway e il componente React `VoiceOver`.

- File principali:
  - `../frontend/src/components/VoiceOver.js` — implementa la logica Janus: `Janus.init()`, creazione della sessione, attach del plugin `janus.plugin.audiobridge`, gestione degli eventi `onmessage` e `onremotestream`, e la gestione dell'offerta WebRTC (`createOffer`) sia per host che per listener.
  - `../frontend/src/components/Jam.js` — monta il `VoiceOver` in modalità lazy (solo quando l'host decide di parlare), espone un riferimento (`ref`) per esporre `toggle()` / `isEnabled()` via `useImperativeHandle`, e gestisce lo stato UI del microfono (toggle) in modo ottimistico.

- Comportamento chiave:
  - Host vs Listener: l'host entra nella stanza con `muted: true` per stabilire la PeerConnection senza trasmettere audio immediatamente; quando vuole parlare il client invia un `configure` al plugin per togliere il `muted` server-side.
  - Stabilità della connessione: il componente chiede il permesso al microfono (`getUserMedia`) solo quando necessario (host) e mantiene lo stream locale per la durata della sessione; lo stream remoto ricevuto viene assegnato a un elemento `<audio>` che riproduce il parlato con `autoPlay`.
  - Segnali SDP/JSEP: il componente gestisce l'offer/answer tramite `handleRemoteJsep` sui messaggi di Janus e invia `jsep` nelle chiamate `join`/`createOffer`.
  - UX e performance: il componente è memorizzato con `React.memo` per evitare re-render non necessari (viene rimosso/creato solo quando cambiano `roomId`, `role` o `janusServer`), e Jam monta il componente pigramente per non inizializzare Janus su tutti i client.

- Note pratiche per il testing locale:
  - La variabile `JANUS_SERVER` nel file `VoiceOver.js` punta a `http://localhost:8088/janus` per setup locale; il repository contiene istruzioni nel `README.md` per eseguire Janus in Docker (porta WebSocket, range RTP, ecc.).

- Riferimenti rapidi (snippet):
  - Creazione stanza / join mutato (host): in `VoiceOver.js` viene inviata una `create` e poi una `join` con `{ muted: true }` per evitare di trasmettere immediatamente.
  - Toggle microfono (host): il metodo `toggle()` invoca `pluginRef.current.send({ message: { request: 'configure', muted: <boolean> } })` per via server-side.

Questa integrazione consente di avere una traccia voce a bassa latenza separata dalla riproduzione musicale sincronizzata, migliorando l'esperienza di moderazione e comunicazione durante la jam.

### Coda eventi client: `_pendingActions` e `flushPendingActions()`

Per migliorare la robustezza e la sincronizzazione, il client mantiene una coda locale di azioni pendenti (`_pendingActions`) implementata in `../frontend/src/utils/clientSocketUtils.js`.

- Struttura: ogni voce è un oggetto { type, payload, resolve, reject } dove `type` è il nome logico dell'azione (es. `jam:queue:add`, `jam:message:send`), `payload` contiene i parametri da inviare al server, e `resolve`/`reject` sono callback delle promesse create dal chiamante.
- Comportamento: quando il socket non è connesso, operazioni critiche (aggiunta/rimozione/riordino della coda, invio messaggi) vengono accodate invece di fallire immediatamente. Al successivo evento `connect`, il client esegue `flushPendingActions()`, che invia ogni azione in ordine con un `socket.emit` e usa l'ack del server per chiamare `resolve(resp)` o `reject(error)`.
- Vantaggi:
  - Ordine preservato: le azioni vengono inviate nell'ordine originario, evitando riassegnazioni di priorità involontarie al reconnect.
  - Affidabilità: l'uso degli ack consente al client di sapere se un'azione è stata effettivamente processata dal server o se deve riprovare o notificare l'utente.
  - UX coerente: combinato con aggiornamenti UI ottimistici (es. aggiornamento locale della coda prima dell'ack), questo approccio mantiene l'interazione fluida anche durante intermittenze di connettività.

- Eventi coperti: la coda è usata per `jam:queue:add`, `jam:queue:remove`, `jam:queue:reorder`, `jam:message:send` (vedi le chiamate a `_pendingActions.push(...)`) ma il pattern è facilmente estendibile.

- Note implementative:
  - `flushPendingActions()` controlla `socket.connected` e usa loop FIFO per processare la coda, gestendo correttamente eventuali eccezioni e chiamando `action.reject(e)` quando necessario.
  - `initializeSocket()` richiama `flushPendingActions()` nel callback `socket.on('connect')` per assicurare che le azioni accumulate siano inviate appena possibile.

Snippet rilevante (semplificato):

```javascript
// push in caso di disconnessione
_pendingActions.push({ type: 'jam:message:send', payload: { text }, resolve, reject });

// al connect
socket.on('connect', () => { flushPendingActions(); });

// flushPendingActions invia e usa l'ack per risolvere/rettificare
socket.emit('jam:message:send', action.payload, (resp) => { if (resp && resp.success) action.resolve(resp); else action.reject(new Error(resp && resp.error)); });
```

Questo pattern è centrale per garantire che le modifiche alla coda e i messaggi della chat siano applicati in modo coerente e affidabile anche in presenza di disconnessioni intermittenti, e contribuisce significativamente alla qualità della sincronizzazione tra client e server.
 ---

## Sicurezza, configurazioni e warning build

### Configurazioni sensibili

 - `JWT_SECRET`: definito in `backend/utils/cookieUtils.js` come `process.env.JWT_SECRET || 'virtualdisco-secret-key'`. Raccomandazione: impostare una variabile d'ambiente sicura in produzione (es. `openssl rand -hex 32`).
 - `COOKIE_NAME`: `auth_token` per default; cookie impostato con `httpOnly: true`, `secure` condizionale.
 - `NODE_ENV`: in sviluppo alcuni flag (cookie secure, log) sono disabilitati; in produzione abilitare HTTPS.

### Warnings dalla build (ESLint)

 Warning rilevati durante la build (output di `npm run build`):

 - `src/components/Dashboard.js`: escape character inutile `\[` alle linee indicate.
 - `src/components/FormWrapper.js`: `anchor-is-valid` per un `<a>` senza href valido (accessibility).
 - `src/components/Jam.js` e `Player.js`: `react-hooks/exhaustive-deps` missing dependencies in `useEffect` hooks.

 Suggerimenti: correggere gli hook dependencies, rimuovere escape non necessari e migliorare accessibilità (usare `button` in place di `<a>` se non è un link).

 ---

## Design decisions e note di progetto

### DASH vs HTML5 Audio

Si è deciso di evitare DASH + transcoding server-side (ffmpeg) per semplificare l'architettura; si è scelto di servire file statici e sincronizzare i client via timestamp. Questo riduce costi CPU server e complessità di streaming.

Un testing preliminare con DASH ha mostrato latenza di avvio più elevata e difficoltà di sincronizzazione precisa tra client, a causa del buffering e della natura segmentata del protocollo DASH. Il flusso audio non era continuo e fluido come avviene nell'implementazione attuale con file audio standard.

### Persistenza chat

Salvataggio messaggi in DB prima di emettere riduce rischio di perdita dati su crash.

### Context management lato socket

Il server mantiene contesto (es. `socket.currentJamId`) per rendere le emissioni lato client più semplici e ridurre la superficie di errore.

## Conclusioni

Il progetto integra una SPA React con un backend Node.js/Express, utilizza Socket.IO per gli eventi real-time e MySQL per la persistenza dei dati; le scelte implementative privilegiano semplicità ed osservabilità per l'ambiente di sviluppo.

Dal punto di vista tecnico, la sincronizzazione audio si basa su timestamp condivisi (campo `startedAt`) con logica di posizionamento del player lato client, unito a una coda di eventi aggiornati con un rate limit abbastanza basso durante il lifecycle della socket. Questo approccio evita la complessità del transcoding e di sistemi segmentati, pur richiedendo strategie di compensazione della latenza per aumentare la precisione.

Sono emersi limiti e aree di miglioramento: la configurazione corrente è orientata al testing locale (HTTP, fallback per il secret JWT, token a lunga scadenza), la sincronizzazione può beneficiare di compensazione RTT e misurazione continua della qualità, e mancano estesi test automatici e meccanismi di scalabilità pronti per carichi elevati.

## Lavori futuri raccomandati

- Migliorare la sincronizzazione (compensazione RTT, ri-sincronizzazione periodica e metriche di latenza).
- Aggiungere notifiche, migliorare accessibilità e correggere i warning rilevati da ESLint.
- Rafforzare la sicurezza per la produzione (HTTPS, gestione sicura dei segreti, refresh token).
- Valutare soluzioni di streaming e ottimizzazioni per la gestione di grandi volumi di utenti e dati multimediali.

In chiusura, Virtual Disco rappresenta un valido esercizio didattico sulle tecnologie web real-time: mette in pratica aspetti architetturali, di sincronizzazione e di gestione degli eventi in tempo reale, fornendo una solida base su cui effettuare evoluzioni mirate verso una piattaforma più robusta e scalabile.