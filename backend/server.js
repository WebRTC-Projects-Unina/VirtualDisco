/*
* DIPENDENZE
*/
var path = require('path'); // Per gestire i path dei file
var express = require('express'); // Importazione di Express
var app = express(); // Creazione dell'app Express
var http = require('http').Server(app); // Creazione del server HTTP
var db = require('./db'); // Importazione delle funzioni del database
const bcrypt = require('bcryptjs'); // Per verificare password hashate con bcrypt
const { hashPassword, verifyPassword } = require('./utils/cryptoUtils'); // Funzioni di hashing e verifica password
const multer = require('multer'); // Per gestire il caricamento dei file
const fs = require('fs'); // Per operazioni sul filesystem
const cookieParser = require('cookie-parser'); // Per parsare i cookies
const cookieUtils = require('./utils/cookieUtils'); // Funzioni per gestire JWT e cookies
const socketIO = require('./utils/serverSocketUtils'); // Socket.IO configuration
const { v4: uuidv4 } = require('uuid'); // Per generare sessionId univoci per gli utenti loggati
require('dotenv').config(); // Carica variabili d'ambiente da .env



/*
* CONFIGURAZIONE
*/
const SERVER_PORT = 2026; // Porta del server
const BUILD_DIR = path.join(__dirname, '../frontend/build'); // Cartella build statica di React
const INDEX_PATH = path.join(BUILD_DIR, 'index.html'); // Path completo della build React
const UPLOADS_DIR = path.join(__dirname, 'uploads'); // Cartella per le immagini caricate



/*
* MIDDLEWARE STATICI
*/
app.use(express.static(BUILD_DIR)); // Serviamo i file statici della build React (JS, CSS, etc.)
app.use('/uploads', express.static(UPLOADS_DIR)); // Espone le risorse caricate (audio e immagini) come file statici
app.use(express.json()); // Middleware per parsare JSON nel body della richiesta
app.use(cookieParser()); // Middleware per parsare i cookies


/*
* CONFIGURAZIONE MULTER
*/

// Configurazione specifica per immagini profilo (salvate in uploads/profile_images)
const PROFILE_UPLOAD_DIR = path.join(UPLOADS_DIR, 'profile_images');

const profileStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, PROFILE_UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});

const uploadProfile = multer({
    storage: profileStorage,
    limits: { fileSize: 2 * 1024 * 1024 }, // Limite di 2MB
    fileFilter: (req, file, cb) => {
        const filetypes = /jpeg|jpg|png|webp/; // Tipi MIME consentiti
        const mimetype = filetypes.test(file.mimetype);
        const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
        if (mimetype && extname) {
            return cb(null, true);
        }
        cb(new Error('Errore: Solo file immagini sono consentiti!'));
    }
});

// Configurazione per upload audio (directory separata)
const AUDIO_UPLOAD_DIR = path.join(UPLOADS_DIR, 'audio');
if (!fs.existsSync(AUDIO_UPLOAD_DIR)) {
    fs.mkdirSync(AUDIO_UPLOAD_DIR, { recursive: true });
}

const audioStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, AUDIO_UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});

const uploadAudio = multer({
    storage: audioStorage,
    limits: { fileSize: 50 * 1024 * 1024 }, // 50MB per file
    fileFilter: (req, file, cb) => {
        // Accept common audio mime types and extensions
        if (/^audio\//.test(file.mimetype) || /\.(mp3|m4a|wav|ogg|webm)$/i.test(file.originalname)) {
            return cb(null, true);
        }
        cb(new Error('Errore: Solo file audio sono consentiti!'));
    }
});

// Route per upload file audio (usare field 'audioFile')
app.post('/api/upload-audio', uploadAudio.single('audioFile'), (req, res) => {
    try {
        if (req.file) {
            res.status(200).json({
                success: true,
                file: {
                    filename: req.file.filename,
                    originalname: req.file.originalname,
                    size: req.file.size,
                    mimetype: req.file.mimetype,
                    url: `/uploads/audio/${req.file.filename}`
                }
            });
        } else {
            res.status(400).json({ success: false, error: 'Nessun file ricevuto' });
        }
    } catch (err) {
        console.error('Errore upload audio:', err);
        res.status(500).json({ success: false, error: 'Errore server nel caricamento audio' });
    }
});


/*
* ROUTING
*/
app.get('/', (req, res) => {
    res.sendFile(INDEX_PATH); // Invia il file HTML principale
});

// La gestione della rotta /login e viene fatta dal frontend (React Router)
app.get('/login', (req, res) => {
    res.sendFile(INDEX_PATH); // Invia il file HTML principale
});

// La gestione della rotta /register e viene fatta dal frontend (React Router)
app.get('/register', (req, res) => {
    res.sendFile(INDEX_PATH); // Invia il file HTML principale
});

// API per validazione asincrona username/email
// GET /api/check-username?username=...
// Si usa GET perché è una richiesta di sola lettura
app.get('/api/check-username', async (req, res) => {
    const { username } = req.query;

    // Se l'utente non ha inserito username sollevo un errore
    if (!username) return res.status(400).json({ exists: false, error: 'Username richiesto' });

    // Se invece il campo non è vuoto, controllo nel DB
    try {
        const user = await db.getUserByUsername(username);
        res.json({ exists: !!user });
    } catch (e) {
        res.status(500).json({ exists: false, error: 'Errore server' });
    }
});

app.get('/api/check-email', async (req, res) => {
    const { email } = req.query;

    // Se l'utente non ha inserito email sollevo un errore
    if (!email) return res.status(400).json({ exists: false, error: 'Email richiesta' });

    // Se invece il campo non è vuoto, controllo nel DB
    try {
        const user = await db.getUserByEmail(email);
        res.json({ exists: !!user });
    } catch (e) {
        res.status(500).json({ exists: false, error: 'Errore server' });
    }
});

// Route LOGIN
app.post('/api/login', async (req, res) => {
    console.log('\n=== RICHIESTA LOGIN ===');
    console.log('Timestamp:', new Date().toISOString());
    console.log('Body ricevuto:', JSON.stringify(req.body, null, 2));
    
    try {
        const { username, email, password } = req.body;
        console.log('Credenziali estratte:');
        console.log('  Username:', username || 'non fornito');
        console.log('  Email:', email || 'non fornita');
        console.log('  Password presente:', password ? 'sì' : 'no');

        // Verifica che sia stato fornito username o email
        if (!username && !email) {
            console.log('Errore: Né username né email forniti');
            return res.status(400).json({ success: false, error: 'Username o email richiesti' });
        }

        // Verifica che sia stata fornita la password
        if (!password) {
            console.log('Errore: Password non fornita');
            return res.status(400).json({ success: false, error: 'Password richiesta' });
        }

        let user;

        // Cerca l'utente per email se fornita, altrimenti per username
        if (email) {
            console.log('Ricerca utente per email:', email);
            user = await db.getUserByEmail(email);
        } else {
            console.log('Ricerca utente per username:', username);
            user = await db.getUserByUsername(username);
        }

        // Se l'utente non esiste
        if (!user) {
            console.log('Utente non trovato nel database');
            // Errore 401: Unauthorized (client non autorizzato ad accedere alla risorsa)
            return res.status(401).json({ success: false, error: 'Credenziali non valide' });
        }
        
        console.log('Utente trovato:', user.username);
        console.log('  ID:', user.id);
        console.log('  Email:', user.email);

        // Verifica la password usando verifyPassword() dal modulo utils
        // verifyPassword() confronta la password in chiaro con l'hash salvato nel DB
        console.log('Verifica password in corso...');
        const passwordMatch = await verifyPassword(password, user.password);
        
        if (!passwordMatch) {
            console.log('Password non corretta');
            return res.status(401).json({ success: false, error: 'Credenziali non valide' });
        }
        
        console.log('Password corretta');

        // Genera sessionId univoco e JWT token
        const sessionId = uuidv4();
        console.log('SessionID generato:', sessionId);
        
        const token = cookieUtils.generateToken({
            userId: user.id,
            username: user.username,
            profile_picture: user.profile_picture,
            sessionId: sessionId,
            role: 'user'
        });
        console.log('JWT token generato');
        
        // Salva il session_token nel database
        await db.updateSessionToken(user.id, token);
        console.log('Session token salvato nel database');
        
        // Imposta il cookie di autenticazione
        cookieUtils.setAuthCookie(res, token);
        console.log('Cookie di autenticazione impostato');

        // Login riuscito
        //  destruttura l'oggetto utente scartando la password (rinominata in _) 
        // e copia tutte le altre chiavi (username, e-mail) in userWithoutPassword
        const { password: _, ...userWithoutPassword } = user;

        console.log('LOGIN RIUSCITO');
        console.log('Dati utente inviati al client:', JSON.stringify(userWithoutPassword, null, 2));
        console.log('======================\n');
        
        // Rispondi al client con l'utente privo del campo password
        res.status(200).json({ success: true, data: userWithoutPassword });
    } catch (error) {
        console.error('ERRORE DURANTE IL LOGIN:', error);
        console.error('Stack trace:', error.stack);
        console.log('======================\n');
        res.status(500).json({ success: false, error: 'Errore server' });
    }
});

// Route REGISTRAZIONE
app.post('/api/register', async (req, res) => {
    console.log('\n=== RICHIESTA REGISTRAZIONE ===');
    console.log('Timestamp:', new Date().toISOString());
    console.log('Body ricevuto:', JSON.stringify(req.body, null, 2));
    
    try {
        const { username, email, password, firstname, lastname, profilePicture } = req.body;

        // Normalizzazione dei campi ricevuti dal client
        // username -> tutto minuscolo
        // email -> tutto minuscolo
        // firstname -> prima lettera maiuscola, resto minuscolo
        // lastname -> prima lettera maiuscola, resto minuscolo
        const usernameNorm = username ? String(username).toLowerCase() : username;
        const emailNorm = email ? String(email).toLowerCase() : email;
        const firstnameNorm = firstname ? String(firstname).charAt(0).toUpperCase() + String(firstname).slice(1).toLowerCase() : firstname;
        const lastnameNorm = lastname ? String(lastname).charAt(0).toUpperCase() + String(lastname).slice(1).toLowerCase() : lastname;

        console.log('Dati estratti (normalizzati):');
        console.log('  Username:', usernameNorm || 'non fornito');
        console.log('  Email:', emailNorm || 'non fornita');
        console.log('  Password presente:', password ? 'sì' : 'no');
        console.log('  Nome:', firstnameNorm || 'non fornito');
        console.log('  Cognome:', lastnameNorm || 'non fornito');
        console.log('  Immagine profilo:', profilePicture ? 'presente' : 'non presente');

        // Validazione dei campi richiesti
        if (!username || !email || !password || !firstname || !lastname) {
            console.log('Errore: Campi obbligatori mancanti');
            return res.status(400).json({ success: false, error: 'Username, email, password, nome e cognome sono richiesti' });
        }

        // Verifica se l'utente esiste già
        console.log('Verifica esistenza utente...');
        const existingUserByEmail = await db.getUserByEmail(emailNorm);
        const existingUserByUsername = await db.getUserByUsername(usernameNorm);

        if (existingUserByEmail) {
            console.log('Email già registrata:', email);
            return res.status(409).json({ success: false, error: 'Email già registrata' });
        }

        if (existingUserByUsername) {
            console.log('Username già in uso:', username);
            return res.status(409).json({ success: false, error: 'Username già in uso' });
        }
        
        console.log('Username ed email disponibili');

        // Crea il nuovo utente
        // Hash della password server-side (il client invia la password in chiaro)
        console.log('Creazione nuovo utente in corso... (hashing password server-side)');
        const hashedPassword = await hashPassword(password);
        const newUser = await db.createUser({
            username: usernameNorm,
            email: emailNorm,
            password: hashedPassword,
            firstname: firstnameNorm,
            lastname: lastnameNorm,
            profile_picture: profilePicture || null
        });
        
        console.log('REGISTRAZIONE RIUSCITA');
        console.log('Nuovo utente creato:', JSON.stringify(newUser, null, 2));
        console.log('===============================\n');

        // Registrazione riuscita
        res.status(201).json({ success: true, data: newUser });
    } catch (error) {
        console.error('ERRORE DURANTE LA REGISTRAZIONE:', error);
        console.error('Stack trace:', error.stack);
        console.log('===============================\n');
        res.status(500).json({ success: false, error: 'Errore server' });
    }
});

// Route per il caricamento delle immagini (profilo)à
// chiamo uploadFile.single() per gestire un singolo file con campo 'profilePicture'
// il secondo parametro è la funzione di callback che gestisce la richiesta
app.post('/api/upload-image', uploadProfile.single('profilePicture'), (req, res) => {
    console.log('\n=== RICHIESTA UPLOAD IMMAGINE ===');
    console.log('Timestamp:', new Date().toISOString());
    
    if (req.file) {
        console.log('File caricato con successo:');
        console.log('  Nome originale:', req.file.originalname);
        console.log('  Nome salvato:', req.file.filename);
        console.log('  Dimensione:', (req.file.size / 1024).toFixed(2), 'KB');
        console.log('  MIME type:', req.file.mimetype);
        console.log('  Path:', req.file.path);
        console.log('==================================\n');
        res.status(200).json({ message: 'File caricato con successo!', file: { filename: req.file.filename, path: req.file.path, url: `/uploads/profile_images/${req.file.filename}` } });
    } else {
        console.log('Errore: Nessun file ricevuto');
        console.log('Body:', req.body);
        console.log('==================================\n');
        res.status(400).json({ message: 'Errore nel caricamento del file.' });
    }
});

// Route VERIFICA SESSIONE - Restituisce i dati utente se il cookie JWT è valido
app.get('/api/me', async (req, res) => {
    console.log('\n=== RICHIESTA VERIFICA SESSIONE ===');
    console.log('Timestamp:', new Date().toISOString());
    
    try {
        // Estrai e verifica il token dal cookie
        const token = cookieUtils.getTokenFromCookie(req);
        
        if (!token) {
            console.log('Nessun token trovato nel cookie');
            return res.status(401).json({ success: false, error: 'Non autenticato' });
        }
        
        // Verifica il token
        const decoded = cookieUtils.verifyToken(token);
        
        if (!decoded) {
            console.log('Token non valido o scaduto');
            cookieUtils.clearAuthCookie(res);
            return res.status(401).json({ success: false, error: 'Token scaduto o non valido' });
        }
        
        console.log('Token valido per userId:', decoded.userId);
        
        // Recupera i dati utente dal database (escludiamo la password)
        const user = await db.getUserById(decoded.userId);
        
        if (!user) {
            console.log('Utente non trovato nel database');
            cookieUtils.clearAuthCookie(res);
            return res.status(401).json({ success: false, error: 'Utente non trovato' });
        }
        
        console.log('Sessione valida per:', user.username);
        console.log('=====================================\n');
        
        // Restituisci i dati utente
        res.status(200).json({ success: true, data: user });
    } catch (error) {
        console.error('ERRORE DURANTE LA VERIFICA DELLA SESSIONE:', error);
        console.error('Stack trace:', error.stack);
        console.log('=====================================\n');
        res.status(500).json({ success: false, error: 'Errore server' });
    }
});

// Route LOGOUT - Rimuove il cookie di autenticazione
app.post('/api/logout', (req, res) => {
    console.log('\n=== RICHIESTA LOGOUT ===');
    console.log('Timestamp:', new Date().toISOString());
    
    try {
        // Rimuovi il cookie
        cookieUtils.clearAuthCookie(res);
        
        console.log('Logout completato');
        console.log('===================\n');
        
        res.status(200).json({ success: true, message: 'Logout completato' });
    } catch (error) {
        console.error('ERRORE DURANTE IL LOGOUT:', error);
        console.log('===================\n');
        res.status(500).json({ success: false, error: 'Errore server' });
    }
});

// PROMOTE MEMBER -> host (solo host può promuovere)
app.post('/api/jams/:jamSocketId/members/:userId/promote', cookieUtils.authenticateRequest, async (req, res) => {
    console.log('\n=== RICHIESTA PROMOTION ===');
    console.log('Timestamp:', new Date().toISOString());
    try {
        const jamSocketId = req.params.jamSocketId;
        const targetUserId = req.params.userId;
        const requesterId = req.user && req.user.userId;

        if (!jamSocketId || !targetUserId) {
            return res.status(400).json({ success: false, error: 'Parametri mancanti' });
        }

        // Recupera la jam dal DB tramite socket_id per ottenere l'ID persistente
        const jamRecord = await db.getJamBySocketId(jamSocketId);
        if (!jamRecord) {
            return res.status(404).json({ success: false, error: 'Jam non persistente o non trovata' });
        }

        const dbJamId = jamRecord.id;

        // Verifica che il richiedente sia host in questa jam (ruolo verificato sul DB)
        const requesterRole = await db.getUserJamRole(dbJamId, requesterId);
        if (requesterRole !== 'host') {
            return res.status(403).json({ success: false, error: 'Permessi insufficienti' });
        }

        // Verifica ruolo target
        const targetRole = await db.getUserJamRole(dbJamId, targetUserId);
        if (!targetRole) {
            return res.status(400).json({ success: false, error: 'Utente non membro della jam' });
        }

        if (targetRole === 'host') {
            return res.status(400).json({ success: false, error: 'Utente già host' });
        }

        // Aggiorna il DB (persistente)
        const updated = await db.updateJamMemberRole(dbJamId, targetUserId, 'host');
        if (!updated) {
            return res.status(500).json({ success: false, error: 'Impossibile aggiornare il ruolo nel DB' });
        }

        // Aggiorna lo stato in-memory (se la jam è attiva) e notifica via socket
        try {
            const serverSocketUtils = require('./utils/serverSocketUtils');
            serverSocketUtils.setMemberRole(jamSocketId, targetUserId, 'host');
            serverSocketUtils.emitMemberPromoted(jamSocketId, { userId: Number(targetUserId), promotedBy: requesterId });
        } catch (socketErr) {
            console.error('Errore notifica socket dopo promozione:', socketErr);
        }

        console.log(`Utente ${targetUserId} promosso ad host nella jam (db id: ${dbJamId}) da ${requesterId}`);
        res.status(200).json({ success: true, userId: targetUserId, role: 'host' });

    } catch (error) {
        console.error('ERRORE PROMOTION:', error);
        res.status(500).json({ success: false, error: 'Errore server' });
    }
});

// KICK / REMOVE MEMBER -> host (solo host può rimuovere guest)
app.delete('/api/jams/:jamSocketId/members/:userId', cookieUtils.authenticateRequest, async (req, res) => {
    console.log('\n=== RICHIESTA KICK MEMBER ===');
    console.log('Timestamp:', new Date().toISOString());
    try {
        const jamSocketId = req.params.jamSocketId;
        const targetUserId = req.params.userId;
        const requesterId = req.user && req.user.userId;

        if (!jamSocketId || !targetUserId) {
            return res.status(400).json({ success: false, error: 'Parametri mancanti' });
        }

        const jamRecord = await db.getJamBySocketId(jamSocketId);
        if (!jamRecord) {
            return res.status(404).json({ success: false, error: 'Jam non persistente o non trovata' });
        }

        const dbJamId = jamRecord.id;

        // Verifica che il richiedente sia host
        const requesterRole = await db.getUserJamRole(dbJamId, requesterId);
        if (requesterRole !== 'host') {
            return res.status(403).json({ success: false, error: 'Permessi insufficienti' });
        }

        // Verifica ruolo target
        const targetRole = await db.getUserJamRole(dbJamId, targetUserId);
        if (!targetRole) {
            return res.status(400).json({ success: false, error: 'Utente non membro della jam' });
        }

        if (targetRole === 'host') {
            return res.status(400).json({ success: false, error: 'Impossibile rimuovere l\'host' });
        }

        // Rimuovi dal DB (deactivate session)
        const removed = await db.removeJamMember(dbJamId, targetUserId);
        if (!removed) {
            return res.status(500).json({ success: false, error: 'Impossibile rimuovere l\'utente dal DB' });
        }

        // Aggiorna in-memory e notifica via socket
        try {
            const serverSocketUtils = require('./utils/serverSocketUtils');
            await serverSocketUtils.kickMember(jamSocketId, targetUserId, requesterId);
        } catch (socketErr) {
            console.error('Errore notifica socket dopo kick:', socketErr);
        }

        console.log(`Utente ${targetUserId} rimosso dalla jam (db id: ${dbJamId}) da ${requesterId}`);
        res.status(200).json({ success: true, userId: targetUserId });

    } catch (error) {
        console.error('ERRORE KICK MEMBER:', error);
        res.status(500).json({ success: false, error: 'Errore server' });
    }
});


/*
* AVVIO SERVER
*/
// Creazione della cartella uploads se non esiste
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR);
}
// Creazione della cartella per le immagini profilo se non esiste
if (!fs.existsSync(PROFILE_UPLOAD_DIR)) {
    fs.mkdirSync(PROFILE_UPLOAD_DIR, { recursive: true });
}

// Inizializza Socket.IO per gestire le jam e chat in tempo reale
// La logica di Socket.IO è gestita in utils/serverSocketUtils.js
const io = socketIO.initializeSocketIO(http);

// Con 0.0.0.0 accetta connessioni da tutte le interfacce di rete
http.listen(SERVER_PORT, '0.0.0.0', () => {
    console.log(`\nServer in ascolto su http://localhost:${SERVER_PORT} e http://192.168.1.13:${SERVER_PORT}\n`);
});