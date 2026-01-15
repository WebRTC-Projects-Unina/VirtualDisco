const cookieUtils = require('./cookieUtils');
const db = require('../db/index');
const path = require('path');
const fs = require('fs');


/*
* SOCKET.IO - SERVER
* Implementazione della comunicazione real-time
*/

let io = null;
const jams = new Map(); // Map<jamId, { title, passkey_hash, host_user_id, members: Map }>
const userSockets = new Map(); // Map<userId, socket.id>

// Inizializza Socket.IO sul server HTTP
const initializeSocketIO = (httpServer) => {
  // var io = require('socket.io')(http);
  io = require('socket.io')(httpServer);

  // Middleware per autenticare la connessione
  io.use(async (socket, next) => {
    // Estrae il token dall'handshake: prima da auth, poi dai cookie HTTP
    let token = socket.handshake.auth && socket.handshake.auth.token;

    if (!token) {
      // Prova a estrarlo dai cookie HTTP
      const cookieHeader = socket.handshake.headers && socket.handshake.headers.cookie;

      // Parsing dei cookie
      if (cookieHeader) {
        const parsedCookies = Object.fromEntries(
          cookieHeader.split(';').map((c) => {
            const [name, ...rest] = c.trim().split('=');
            return [name, decodeURIComponent(rest.join('='))];
          })
        );

        const cookieName = cookieUtils.COOKIE_NAME || 'auth_token';
        token = parsedCookies[cookieName];
      }
    }

    if (!token) {
      return next(new Error('Token non fornito'));
    }

    // Verifica il JWT
    const decoded = cookieUtils.verifyToken(token);
    if (!decoded) {
      return next(new Error('Token non valido'));
    }

    // RECUPERA I DATI UTENTE DAL DATABASE (inclusa la foto profilo)
    // Serve per allegare tutti i dati degli ALTRI utenti al socket
    // Nel JWT ho solo i dati dell'utente corrente
    try {
      const user = await db.getUserById(decoded.userId);
      if (!user) {
        return next(new Error('Utente non trovato'));
      }

      // Allega l'utente al socket con TUTTI i suoi dati
      socket.userId = user.id;
      socket.username = user.username;
      socket.profile_picture = user.profile_picture || null; // Foto dal DB
      socket.firstname = user.firstname || null;
      socket.lastname = user.lastname || null;
      socket.sessionId = decoded.sessionId;

      console.log(`Utente ${user.username} connesso con foto: ${user.profile_picture || 'nessuna'}`);
      
      next();
    } catch (error) {
      console.error('Errore nel recupero dati utente:', error);
      return next(new Error('Errore nel recupero dati utente'));
    }
  });

  // Gestisci le connessioni
  // io.on('connection', function(socket){ console.log('a user connected'); });
  io.on('connection', (socket) => {
    console.log(`Utente connesso: ${socket.username} (ID: ${socket.userId})`);
    userSockets.set(socket.userId, socket.id);

    // === JAM EVENTS ===
    // socket.on(type, callback)
    socket.on('jam:join', handleJamJoin(socket));
    socket.on('jam:leave', handleJamLeave(socket));
    socket.on('jam:message:send', handleChatMessage(socket));
    // Permette al client di verificare se è ancora membro di una jam (utilizzato al reconnect / mount)
    socket.on('jam:check', handleJamCheck(socket));

    // Queue management
    socket.on('jam:queue:add', handleQueueAdd(socket));
    socket.on('jam:queue:remove', handleQueueRemove(socket));
    socket.on('jam:queue:reorder', handleQueueReorder(socket));

    // Track playback events (clients notify when a track ended)
    socket.on('jam:track:ended', handleTrackEnded(socket));

    // Playback updates: play/pause/seek state propagated to all members
    socket.on('jam:playback:update', handlePlaybackUpdate(socket));
    socket.on('jam:client:ready', handleClientReady(socket));
    socket.on('jam:terminate', handleJamTerminate(socket));

    socket.on('disconnect', handleDisconnect(socket));
  });

  return io;
};

/*
* JAM JOIN HANDLER
* Gestisce l'evento 'jam:join' dal client
*/

const handleJamJoin = (socket) => {
  return async (data, callback) => {
    try {
      const { mode, jamTitle, passkey } = data;
      
      if (!jamTitle || !passkey) {
        return callback({ success: false, error: 'Titolo e passkey richiesti' });
      }

      let jamId = null;
      let userRole = null;

      if (mode === 'create') {
        // Controllo se il nome esiste già
        for (const [existingId, existingJam] of jams.entries()) {
            if (existingJam.title === jamTitle) {
                return callback({ success: false, error: 'Esiste già una Jam con questo nome. Scegline un altro.' });
            }
        }

        // Crea una nuova jam
        jamId = generateJamId();
        const bcrypt = require('bcryptjs');
        const passkeyHash = bcrypt.hashSync(passkey, 10);

        // Salva nel DB e conserva la PK (chiave primaria) per i riferimenti in jam_sessions
        let dbJamRecord = null;
        try {
          dbJamRecord = await db.createJam({
            socket_id: jamId,
            title: jamTitle,
            host_user_id: socket.userId,
            passkey
          });
        } catch (dbError) {
          console.error('Error saving jam to database:', dbError);
          // Continua con storage in-memory come fallback
        }

        jams.set(jamId, {
          title: jamTitle,
          passkey_hash: passkeyHash,
          host_user_id: socket.userId,
          members: new Map(),
          created_at: new Date(),
          messages: [],
          queue: [],
          // Chiave primaria intera dal DB (se disponibile)
          db_id: dbJamRecord && dbJamRecord.id ? dbJamRecord.id : null
        });

        userRole = 'host';
        console.log(`JAM CREATA: ${jamTitle} (ID: ${jamId}) da ${socket.username}`);
      } else if (mode === 'join') {
        // Accedi a una jam esistente
        let foundJam = null;
        let foundJamId = null;

        for (const [id, jam] of jams.entries()) {
          if (jam.title === jamTitle) {
            foundJam = jam;
            foundJamId = id;
            break;
          }
        }

        if (!foundJam) {
          return callback({ success: false, error: 'Jam non trovata' });
        }

        // Verifica passkey
        const bcrypt = require('bcryptjs');
        const passkeyMatch = bcrypt.compareSync(passkey, foundJam.passkey_hash);
        if (!passkeyMatch) {
          return callback({ success: false, error: 'Passkey non corretta' });
        }

        jamId = foundJamId;
        userRole = 'guest';
        console.log(`ACCESSO JAM: ${jamTitle} (ID: ${jamId}) da ${socket.username} (id: ${socket.userId})`);
      } else {
        return callback({ success: false, error: 'Mode non valido' });
      }

      // Aggiungi il membro alla jam
      const jam = jams.get(jamId);
      jam.queue = jam.queue || [];
      jam.members.set(socket.userId, {
        username: socket.username,
        userId: socket.userId,
        firstname: socket.firstname,
        lastname: socket.lastname,
        profile_picture: socket.profile_picture,
        role: userRole,
        joined_at: new Date()
      });

      // Save member to database using DB jam PK
      try {
        if (jam.db_id) {
          await db.addJamMember(jam.db_id, socket.userId, userRole);
        }
      } catch (dbError) {
        console.error('Error adding jam member to database:', dbError);
        // Continua con storage in-memory come fallback
      }

      // Unisci il socket alla room Socket.IO
      socket.join(`jam:${jamId}`);
      socket.currentJamId = jamId;
      socket.currentJamRole = userRole;

      // Notifica gli altri nella jam
      // io.emit(type, data) - invia a tutti i client
      io.to(`jam:${jamId}`).emit('jam:user:joined', {
        username: socket.username,
        userId: socket.userId,
        firstname: socket.firstname,
        lastname: socket.lastname,
        profile_picture: socket.profile_picture,
        role: userRole
      });

      // Invia la lista completa degli utenti al nuovo membro
      const usersList = Array.from(jam.members.values());
      // Carica i messaggi della jam dal DB se disponibile
      let messages = [];
      try {
        if (jam.db_id) {
          const rows = await db.getMessagesByJamId(jam.db_id);
          // Mappa i record DB al formato atteso dal client
          messages = rows.map(r => ({
            id: r.id,
            userId: r.user_id,
            username: r.username,
            profile_picture: r.profile_picture,
            text: r.content,
            message_type: r.message_type,
            timestamp: r.created_at
          }));
          // Popola anche l'array in-memory per coerenza
          jam.messages = messages.map(m => ({
            id: m.id,
            userId: m.userId,
            username: m.username,
            profile_picture: m.profile_picture,
            text: m.text,
            role: null,
            timestamp: m.timestamp
          }));
        } else {
          // Fallback se non c'è nessun DB id: usa messaggi in-memory
          messages = jam.messages || [];
        }
      } catch (err) {
        console.error('Error loading messages for jam:', err);
        messages = jam.messages || [];
      }

      // Restituisci al client (include messages, queue, stato di riproduzione corrente e playback)
      // Calcola il minutaggio corrente se una traccia è in riproduzione
      let currentPlaybackTime = 0;
      if (jam.currentTrack && jam.currentTrack.startedAt) {
        // Se la jam è in play, calcola il tempo trascorso dal startedAt
        if (jam.playback && jam.playback.isPlaying) {
          currentPlaybackTime = Math.floor((Date.now() - jam.currentTrack.startedAt) / 1000);
        } else if (jam.playback && typeof jam.playback.currentTime === 'number') {
          currentPlaybackTime = Math.floor(jam.playback.currentTime);
        } else {
          currentPlaybackTime = 0;
        }
      } else if (jam.playback && typeof jam.playback.currentTime === 'number') {
        currentPlaybackTime = Math.floor(jam.playback.currentTime);
      }

      // Se esiste una traccia corrente, cerca i suoi dettagli nella coda per includere il fileUrl e metadata
      let currentTrackPayload = null;
      if (jam.currentTrack && jam.queue && Array.isArray(jam.queue)) {
        const ct = jam.queue.find(t => t.id === jam.currentTrack.id);
        if (ct) {
          currentTrackPayload = {
            id: ct.id,
            startedAt: jam.currentTrack.startedAt,
            fileUrl: ct.url,
            title: ct.title,
            artist: ct.artist,
            cover: ct.cover,
            duration_sec: ct.duration_sec
          };
        }
      }

      // Stato di playback
      const playbackPayload = jam.playback ? {
        isPlaying: Boolean(jam.playback.isPlaying),
        currentTime: (typeof jam.playback.currentTime === 'number') ? Math.floor(jam.playback.currentTime) : currentPlaybackTime,
        updatedAt: jam.playback && jam.playback.updatedAt ? jam.playback.updatedAt : null,
        serverTime: Date.now()
      } : { isPlaying: false, currentTime: 0, updatedAt: null, serverTime: Date.now() };

      callback({
        success: true,
        jamId,
        userRole,
        users: usersList,
        messages,
        queue: jam.queue || [],
        currentTrack: currentTrackPayload,
        playback: playbackPayload
      });

    } catch (error) {
      console.error('Errore durante jam:join:', error);
      callback({ success: false, error: error.message });
    }
  };
};

/*
* JAM LEAVE HANDLER
* Gestisce l'evento 'jam:leave' dal client
*/

const handleJamLeave = (socket) => {
  return async (data = {}) => {
    try {
      // Fallback: se jamId non è passato, usa quello corrente del socket
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      if (!jamId || !jams.has(jamId)) {
        return;
      }

      const jam = jams.get(jamId);
      // Se l'utente che esce era host, segnalo prima che venga rimosso
      const wasHost = (jam.host_user_id === socket.userId);

      // Rimuovi il membro dalla mappa in-memory
      jam.members.delete(socket.userId);

      // Remove member from database using DB jam PK
      try {
        if (jam.db_id) {
          await db.removeJamMember(jam.db_id, socket.userId);
        }
      } catch (dbError) {
        console.error('Error removing jam member from database:', dbError);
      }

      // Se l'host è uscito, promuovi un guest a host (non lasciare la room senza host)
      if (wasHost && jam.members.size > 0) {
        // Preferisci un guest (role !== 'host'), altrimenti prendi il primo disponibile
        const candidates = Array.from(jam.members.values()).filter(m => m.role !== 'host');
        const newHostMember = candidates.length > 0 ? candidates[0] : Array.from(jam.members.values())[0];
        const newHostId = newHostMember.userId;

        // Aggiorna in-memory
        jam.host_user_id = newHostId;
        setMemberRole(jamId, newHostId, 'host');

        // Persisti il cambiamento nel DB se la jam è persistente
        try {
          if (jam.db_id) {
            await db.updateJamMemberRole(jam.db_id, newHostId, 'host');
          }
        } catch (dbErr) {
          console.error('Error persisting new host role to DB:', dbErr);
        }

        // Aggiorna lo stato del socket se l'utente è connesso
        const targetSocketId = userSockets.get(newHostId) || userSockets.get(Number(newHostId));
        if (targetSocketId && io) {
          const targetSock = io.sockets.sockets.get(targetSocketId);
          if (targetSock) {
            try { targetSock.currentJamRole = 'host'; } catch(e) { }
          }
        }

        // Notifica tutti della promozione
        emitMemberPromoted(jamId, { userId: Number(newHostId), promotedBy: socket.userId });
        console.log(`Host ${socket.userId} ha lasciato: promosso ${newHostId} a host nella jam ${jamId}`);
      }

      // Notifica gli altri
      io.to(`jam:${jamId}`).emit('jam:user:left', {
        username: socket.username,
        userId: socket.userId
      });

      // Se non ci sono più membri, chiudi solo la socket room (non eliminare la jam dal DB)
      if (jam.members.size === 0) {
        // room vuota: nessuna azione distruttiva sul DB per preservare lo storico
        io.socketsLeave(`jam:${jamId}`);
        console.log(`JAM SENZA UTENTI: ${jam.title} (ID: ${jamId}) - socket room chiusa, jam preservata`);
      }

      socket.leave(`jam:${jamId}`);
      socket.currentJamId = null;
      socket.currentJamRole = null;

      console.log(`${socket.username} ha abbandonato la jam ${jamId}`);
    } catch (error) {
      console.error('Errore durante jam:leave:', error);
    }
  };
};

/*
* JAM CHECK MEMBERSHIP HANDLER
* Gestisce l'evento 'jam:check' dal client - verifica se il socket è membro di una jam
*/
const handleJamCheck = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: true, isMember: false, error: 'Jam non trovata' });
        return;
      }
      const jam = jams.get(jamId);
      const memberExists = jam.members.has(socket.userId) || jam.members.has(Number(socket.userId));
      const usersList = Array.from(jam.members.values());
      if (callback) callback({ success: true, isMember: memberExists, users: usersList });
    } catch (err) {
      console.error('Errore jam:check:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

/*
* JAM CHAT MESSAGE HANDLER
* Gestisce l'evento 'jam:message:send' dal client
*/

const handleChatMessage = (socket) => {
  return async (data = {}, callback) => {
    try {
      const text = data && typeof data.text === 'string' ? data.text : null;
      // Fallback: se jamId non è passato, usa quello corrente del socket
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;

      if (!text) {
        if (callback) callback({ success: false, error: 'Messaggio mancante' });
        socket.emit('jam:error', { error: 'Messaggio mancante' });
        return;
      }

      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata o non attiva' });
        socket.emit('jam:error', { error: 'Jam non trovata o non attiva' });
        return;
      }

      const jam = jams.get(jamId);
      const member = jam.members.get(socket.userId);

      if (!member) {
        if (callback) callback({ success: false, error: 'Non sei membro di questa jam' });
        socket.emit('jam:error', { error: 'Non sei membro di questa jam' });
        return;
      }

      // Persisti il messaggio nel DB se la jam ha un db_id
      let savedRecord = null;
      try {
        if (jam.db_id) {
          savedRecord = await db.createMessage({
            jam_id: jam.db_id,
            user_id: socket.userId,
            content: text,
            message_type: 'text'
          });
        }
      } catch (dbErr) {
        console.error('Error saving message to DB:', dbErr);
        // Continuiamo anche se il salvataggio fallisce: fallback in-memory
      }

      // Crea il messaggio da inviare ai client usando i dati DB se presenti
      const message = {
        id: savedRecord && savedRecord.id ? savedRecord.id : generateMessageId(),
        userId: socket.userId,
        username: socket.username,
        profile_picture: socket.profile_picture || null,
        text,
        role: member.role,
        timestamp: savedRecord && savedRecord.created_at ? savedRecord.created_at : new Date()
      };

      // Salva in memoria per sessione live
      jam.messages.push(message);

      // Emetti il messaggio a tutti nella jam
      io.to(`jam:${jamId}`).emit('jam:message:receive', message);

      console.log(`[${jam.title}] ${socket.username} (foto: ${socket.profile_picture || 'N/A'}): ${text}`);

      if (callback) callback({ success: true, message });
    } catch (error) {
      console.error('Errore durante jam:message:send:', error);
      if (callback) callback({ success: false, error: error.message });
      socket.emit('jam:error', { error: error.message });
    }
  };
};

/*
 * QUEUE HANDLERS
 */
const handleQueueAdd = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      const fileUrl = data && data.fileUrl ? data.fileUrl : null;
      const title = data && data.title ? data.title : null;

      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      const jam = jams.get(jamId);
      const member = jam.members.get(socket.userId);
      if (!member) {
        if (callback) callback({ success: false, error: 'Non sei membro della jam' });
        return;
      }

      if (!fileUrl) {
        if (callback) callback({ success: false, error: 'fileUrl mancante' });
        return;
      }

      // Risolvi e valida il path. Accetta fileUrl che può cominciare con '/'
      const normalizedFileUrl = (typeof fileUrl === 'string' && fileUrl.startsWith('/')) ? fileUrl.slice(1) : fileUrl;
      const inputPath = path.join(__dirname, '..', normalizedFileUrl);
      const uploadsRoot = path.join(__dirname, '..', 'uploads');
      const resolved = path.resolve(inputPath);
      if (!resolved.startsWith(path.resolve(uploadsRoot))) {
        if (callback) callback({ success: false, error: 'Percorso file non consentito' });
        return;
      }

      // Prova a leggere metadata con music-metadata (title/artist/picture/duration)
      let durationSec = null;
      let trackTitle = title || path.basename(normalizedFileUrl);
      let trackArtist = null;
      let trackCover = null;

      try {
        const mm = require('music-metadata');
        const metadata = await mm.parseFile(resolved, { duration: true });
        if (metadata) {
          if (metadata.format && typeof metadata.format.duration === 'number') {
            durationSec = Math.floor(metadata.format.duration);
          }
          if (metadata.common) {
            if (metadata.common.title) trackTitle = metadata.common.title;
            if (metadata.common.artist) trackArtist = metadata.common.artist;
            if (Array.isArray(metadata.common.picture) && metadata.common.picture.length > 0) {
              const pic = metadata.common.picture[0];
              const ext = (pic.format && pic.format.includes('png')) ? 'png' : 'jpg';
              const coverDir = path.join(__dirname, '..', 'uploads', 'audio_covers');
              if (!fs.existsSync(coverDir)) fs.mkdirSync(coverDir, { recursive: true });
              const coverFilename = `cover_${Date.now()}_${Math.random().toString(36).substr(2,6)}.${ext}`;
              const coverPath = path.join(coverDir, coverFilename);
              try {
                fs.writeFileSync(coverPath, pic.data);
                trackCover = `/uploads/audio_covers/${coverFilename}`;
              } catch (e) {
                console.warn('Failed to write track cover', e && e.message);
              }
            }
          }
        }
      } catch (metaErr) {
        // Logga l'errore completo (stack se disponibile) per diagnosticare problemi come variabili mancanti o file corrotti
        console.warn('metadata parse failed for', resolved, metaErr && (metaErr.stack || metaErr.message || metaErr));
      }

      const formattedDuration = durationSec != null ? `${Math.floor(durationSec/60)}:${('0'+(durationSec%60)).slice(-2)}` : null;

      // Artista fallback: username dell'uploader se mancante
      const finalArtist = trackArtist || (member && member.username) || '';
      // Preferisci la cover estratta dai metadata; altrimenti usa la foto profilo dell'uploader
      const finalCover = trackCover || (member && member.profile_picture ? `/uploads/profile_images/${member.profile_picture}` : null);

      const track = {
        id: 'track_' + Date.now() + '_' + Math.random().toString(36).substr(2,6),
        title: trackTitle,
        artist: finalArtist,
        cover: finalCover, // absolute URL path (leading slash) for client to fetch
        url: fileUrl, // mantieni com'è (probabilmente inizia con '/uploads/audio/...')
        filename: path.basename(resolved),
        addedBy: socket.userId,
        addedAt: new Date(),
        duration: formattedDuration, // string for display (may be null)
        duration_sec: durationSec // numeric seconds for logic (may be null)
      };


      jam.queue = jam.queue || [];
      jam.queue.push(track);

      // Notifica tutti i client della coda aggiornata
      io.to(`jam:${jamId}`).emit('jam:queue:update', jam.queue);

      // Se non c'è traccia in riproduzione, avvia la prima con <audio>
      jam.currentTrack = jam.currentTrack || null;
      if (!jam.currentTrack && jam.queue.length > 0) {
        jam.currentTrack = { id: track.id, startedAt: Date.now() };
        // Inizializza metadata di riproduzione
        jam.playback = jam.playback || {};
        jam.playback.isPlaying = true;
        jam.playback.currentTime = 0;
        jam.playback.updatedAt = Date.now();
        jam.playback.lastBroadcast = jam.playback.lastBroadcast || 0;

        io.to(`jam:${jamId}`).emit('jam:play', {
          fileUrl: track.url,
          trackId: track.id,
          startedAt: jam.currentTrack.startedAt,
          title: track.title,
          artist: track.artist,
          cover: track.cover,
          duration_sec: track.duration_sec,
          queue: jam.queue // include authoritative queue to avoid client race conditions
        });

        // Invia anche aggiornamento di riproduzione (currentTime = 0)
        io.to(`jam:${jamId}`).emit('jam:playback:update', { jamId, isPlaying: true, updatedAt: jam.playback.updatedAt, currentTime: 0, serverTime: Date.now() });
      }

      if (callback) callback({ success: true, track });
    } catch (err) {
      console.error('Errore handleQueueAdd:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

const handleQueueRemove = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      const trackId = data && data.trackId ? data.trackId : null;

      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      const jam = jams.get(jamId);
      const member = jam.members.get(socket.userId);
      if (!member) {
        if (callback) callback({ success: false, error: 'Non sei membro della jam' });
        return;
      }

      if (!trackId) {
        if (callback) callback({ success: false, error: 'trackId mancante' });
        return;
      }

      jam.queue = jam.queue || [];
      const idx = jam.queue.findIndex(t => t.id === trackId);
      if (idx === -1) {
        if (callback) callback({ success: false, error: 'Traccia non trovata nella coda' });
        return;
      }

      // Prevent removing currently playing track
      const currentTrack = jam.currentTrack && jam.currentTrack.id ? jam.currentTrack.id : null;
      if (idx === 0 && currentTrack && currentTrack === jam.queue[0].id) {
        if (callback) callback({ success: false, error: 'Impossibile rimuovere la traccia in riproduzione' });
        return;
      }

      jam.queue.splice(idx, 1);
      io.to(`jam:${jamId}`).emit('jam:queue:update', jam.queue);

      if (callback) callback({ success: true });
    } catch (err) {
      console.error('Errore handleQueueRemove:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};



/*
 * QUEUE REORDER HANDLER
 * Accetta un array di track IDs nell'ordine desiderato e riordina la coda di conseguenza.
 * Regole:
 *  - La traccia in riproduzione (index 0) è preservata e non può essere spostata.
 *  - Mantieni solo tracce già presenti nella coda; id sconosciuti vengono ignorati.
 */
const handleQueueReorder = (socket) => {
  return async (data = {}, callback) => {
    try {
      // Fallback: se jamId non è passato, usa quello corrente del socket
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      const order = data && Array.isArray(data.order) ? data.order : (data && Array.isArray(data.newQueue) ? data.newQueue.map(t => t.id) : null);

      if (!jamId || !jams.has(jamId)) {
        if (callback) return callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      if (!order) {
        if (callback) return callback({ success: false, error: 'Ordine non fornito' });
        return;
      }

      const jam = jams.get(jamId);
      const member = jam.members.get(socket.userId);
      if (!member) {
        if (callback) return callback({ success: false, error: 'Non sei membro di questa jam' });
        return;
      }

      jam.queue = jam.queue || [];

      // Se il client manda `newQueue` (array), permetti di sostituire la coda
      // anche se la coda è corta (<=1). Opzionalmente avvia la prima traccia
      // when `data.forceStart === true`.
      if (Array.isArray(data.newQueue) && data.newQueue.length > 0) {
        // Sanifica gli oggetti in arrivo e mantieni solo i campi attesi
        console.log('[Server] handleQueueReorder received newQueue', { jamId, forceStart: !!data.forceStart, currentTrack: jam.currentTrack && jam.currentTrack.id, newQueueIds: data.newQueue.map(t => t && t.id) });
        const sanitized = data.newQueue.map(t => ({
          id: t.id,
          url: t.url,
          title: t.title,
          artist: t.artist,
          duration_sec: t.duration_sec,
          cover: t.cover
        }));

        const previousQueue = jam.queue ? [...jam.queue] : [];
        jam.queue = sanitized;
        console.log('[Server] jam.queue replaced', { jamId, previousLen: previousQueue.length, newLen: jam.queue.length });
        io.to(`jam:${jamId}`).emit('jam:queue:update', jam.queue);

        const forceStart = data.forceStart === true;
        // Comportamento sicuro: se la nuova coda contiene la traccia corrente, preservala
        // e mettine la traccia corrente in testa. Avvia la riproduzione solo
        // se forceStart è true E la traccia corrente non è nella nuova coda
        // new queue (or when there is no currentTrack).
        const currentTrackId = jam.currentTrack && jam.currentTrack.id;

        if (jam.queue.length > 0) {
          if (currentTrackId && jam.queue.find(t => t.id === currentTrackId)) {
            // Move current track to front and preserve its startedAt
            jam.queue = [
              ...jam.queue.filter(t => t.id === currentTrackId),
              ...jam.queue.filter(t => t.id !== currentTrackId)
            ];
            io.to(`jam:${jamId}`).emit('jam:queue:update', jam.queue);
            console.log('[Server] preserved existing playback; moved currentTrack to front of the replaced queue', { jamId, currentTrack: currentTrackId, newLen: jam.queue.length });
          } else if (forceStart || !jam.currentTrack) {
            // Avvia riproduzione dalla prima traccia
            const next = jam.queue[0];
            jam.currentTrack = { id: next.id, startedAt: Date.now() };
            jam.playback = jam.playback || {};
            jam.playback.isPlaying = true;
            jam.playback.updatedAt = Date.now();

            console.log('[Server] starting playback due to forceStart or no currentTrack', { jamId, startTrack: next.id });

            io.to(`jam:${jamId}`).emit('jam:play', {
              fileUrl: next.url,
              trackId: next.id,
              startedAt: jam.currentTrack.startedAt,
              title: next.title,
              artist: next.artist || null,
              cover: next.cover || null,
              artist: next.artist || null,
              cover: next.cover || null,
              duration_sec: next.duration_sec,
              queue: jam.queue // include authoritative queue
            });

            const payload = { jamId, isPlaying: jam.playback.isPlaying, updatedAt: jam.playback.updatedAt, currentTime: 0 };
            io.to(`jam:${jamId}`).emit('jam:playback:update', payload);
          } else {
            // Coda sostituita ma mantieni la traccia corrente (non era in newQueue e forceStart=false)
            console.log('[Server] replaced queue but preserved current playback (currentTrack not in newQueue and no forceStart)', { jamId, currentTrack: currentTrackId, newLen: jam.queue.length });
          }
        } else {
          // Nessuna traccia nella nuova coda
          if (forceStart || !jam.currentTrack) {
            // Nessuna traccia da avviare
            jam.currentTrack = null;
            jam.playback = jam.playback || {};
            jam.playback.isPlaying = false;
            jam.playback.updatedAt = Date.now();
            io.to(`jam:${jamId}`).emit('jam:playback:update', { jamId, isPlaying: false, updatedAt: jam.playback.updatedAt });
            console.log('[Server] replaced queue is empty; playback stopped', { jamId });
          } else {
            console.log('[Server] replaced queue is empty but current playback continues', { jamId, currentTrack: currentTrackId });
          }
        }

        if (callback) callback({ success: true, queue: jam.queue });
        return;
      }

      // Build lookup of existing tracks
      const byId = Object.fromEntries(jam.queue.map(t => [t.id, t]));
      const currentFirstId = jam.queue[0] && jam.queue[0].id ? jam.queue[0].id : null;

      // Reconstruct new queue while preserving currently playing track at index 0
      const newQueue = [];
      if (currentFirstId && byId[currentFirstId]) newQueue.push(byId[currentFirstId]);

      // Append ordered items excluding currentFirstId
      for (const idOrObj of order) {
        const id = (typeof idOrObj === 'string' || typeof idOrObj === 'number') ? String(idOrObj) : (idOrObj && idOrObj.id ? idOrObj.id : null);
        if (!id) continue;
        if (id === currentFirstId) continue; // don't let reorder move current
        if (byId[id]) newQueue.push(byId[id]);
      }

      // Se alcuni item mancavano da `order`, aggiungili nell'ordine relativo originale
      const remaining = jam.queue.filter(t => {
        const id = t.id;
        return id !== currentFirstId && !newQueue.find(nt => nt.id === id);
      });
      newQueue.push(...remaining);

      // Replace queue in memory
      jam.queue = newQueue;

      // Invia la coda aggiornata
      io.to(`jam:${jamId}`).emit('jam:queue:update', jam.queue);

      if (callback) callback({ success: true, queue: jam.queue });
    } catch (err) {
      console.error('Errore handleQueueReorder:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

/*
 * TRACK ENDED HANDLER
 * Gestisce notifiche di fine traccia (client o host)
 */
const handleTrackEnded = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      const trackId = data && data.trackId ? data.trackId : null;
      const forced = data && data.forced ? true : false;

      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      const jam = jams.get(jamId);

      // Consenti a qualsiasi membro di saltare/terminare la traccia (prima solo host).

      // Se è fornito trackId, assicurati corrisponda al current
      if (trackId && jam.currentTrack && jam.currentTrack.id !== trackId && !forced) {
        if (callback) callback({ success: false, error: 'Track mismatch' });
        return;
      }

      // Advance queue: remove first track
      jam.queue = jam.queue || [];
      if (jam.queue.length > 0) {
        jam.queue.shift();
      }

      // Clear currentTrack
      jam.currentTrack = null;

      // Invia la coda aggiornata
      io.to(`jam:${jamId}`).emit('jam:queue:update', jam.queue);

      // Se esiste traccia successiva, istruisci i client a riprodurla
      if (jam.queue.length > 0) {
        const next = jam.queue[0];
        jam.currentTrack = { id: next.id, startedAt: Date.now() };
        // Update playback state to reflect that a new track is playing (we only care about isPlaying)
        jam.playback = jam.playback || {};
        jam.playback.isPlaying = true;
        jam.playback.updatedAt = Date.now();

        io.to(`jam:${jamId}`).emit('jam:play', {
          fileUrl: next.url,
          trackId: next.id,
          startedAt: jam.currentTrack.startedAt,
          title: next.title,
          artist: next.artist || null,
          cover: next.cover || null,
          duration_sec: next.duration_sec,
          queue: jam.queue // include authoritative queue to avoid client race conditions
        });

        // Invia anche l'aggiornamento di riproduzione (solo isPlaying)
        const payload = { jamId, isPlaying: jam.playback.isPlaying, updatedAt: jam.playback.updatedAt };
        // All'avvio di una nuova traccia, imposta currentTime a 0
        payload.currentTime = 0;
        io.to(`jam:${jamId}`).emit('jam:playback:update', payload);
      }

      if (callback) callback({ success: true });
    } catch (err) {
      console.error('Errore handleTrackEnded:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

/*
 * PLAYBACK UPDATE HANDLER
 * Gestisce aggiornamenti globali di play/pause/seek
 */
const handlePlaybackUpdate = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      const jam = jams.get(jamId);
      jam.playback = jam.playback || { isPlaying: false, currentTime: 0, updatedAt: null, lastBroadcast: 0 };

      // Permetti a qualsiasi membro della jam di controllare la riproduzione (play/pause/seek/skip).
      // Rate limit: ridotto e l'host ha priorità per ridurre la latenza percepita.
      const MIN_BROADCAST_INTERVAL = 100; // ms (prima era 200)
      const now = Date.now();

      // Applicazione del rate limit
      if (jam.playback.lastBroadcast && now - jam.playback.lastBroadcast < MIN_BROADCAST_INTERVAL) {
        if (callback) callback({ success: false, error: 'Aggiornamenti troppo frequenti' });
        return;
      }

      // Accept play/pause flag and optional currentTime (seek)
      if (typeof data.isPlaying === 'boolean') jam.playback.isPlaying = data.isPlaying;
      if (typeof data.currentTime === 'number') {
        // Limita a secondi interi non negativi
        jam.playback.currentTime = Math.max(0, Math.floor(data.currentTime));
      }
      jam.playback.updatedAt = now;
      jam.playback.lastBroadcast = now;

      // Prepara il payload da inviare (includi currentTime se presente)
      const playbackPayload = {
        jamId,
        isPlaying: jam.playback.isPlaying,
        updatedAt: jam.playback.updatedAt,
        serverTime: Date.now()
      };
      if (typeof jam.playback.currentTime === 'number') playbackPayload.currentTime = jam.playback.currentTime;

      // Invia al room escludendo il mittente
      socket.to(`jam:${jamId}`).emit('jam:playback:update', playbackPayload);

      if (callback) callback({ success: true });
    } catch (err) {
      console.error('Errore handlePlaybackUpdate:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

/*
 * CLIENT READY HANDLER
 * Il client notifica al server di aver caricato l'audio ed essere pronto a ricevere il timing preciso
 */
const handleClientReady = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      const jam = jams.get(jamId);

      // Calcola il tempo di riproduzione corrente come in jam:join
      let currentPlaybackTime = 0;
      if (jam.currentTrack && jam.currentTrack.startedAt) {
        if (jam.playback && jam.playback.isPlaying) {
          currentPlaybackTime = Math.floor((Date.now() - jam.currentTrack.startedAt) / 1000);
        } else if (jam.playback && typeof jam.playback.currentTime === 'number') {
          currentPlaybackTime = Math.floor(jam.playback.currentTime);
        } else {
          currentPlaybackTime = 0;
        }
      } else if (jam.playback && typeof jam.playback.currentTime === 'number') {
        currentPlaybackTime = Math.floor(jam.playback.currentTime);
      }

      const now = Date.now();
      const payload = {
        success: true,
        jamId,
        isPlaying: jam.playback ? Boolean(jam.playback.isPlaying) : false,
        currentTime: currentPlaybackTime,
        updatedAt: jam.playback && jam.playback.updatedAt ? jam.playback.updatedAt : now,
        serverTime: now
      };

      if (callback) callback(payload);
    } catch (err) {
      console.error('Errore handleClientReady:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

/*
* DISCONNECT HANDLER
* Gestisce la disconnessione del client
*/

const handleDisconnect = (socket) => {
  return async () => {
    console.log(`Utente disconnesso: ${socket.username} (ID: ${socket.userId})`);
    userSockets.delete(socket.userId);

    // Se era in una jam, lo rimuove
    if (socket.currentJamId) {
      const jam = jams.get(socket.currentJamId);
      if (jam) {
        // Verifica se il disconnesso era l'host
        const wasHost = (jam.host_user_id === socket.userId);

        // Rimuovi il membro dalla mappa in-memory
        jam.members.delete(socket.userId);

        // Remove member from database using DB jam PK
        try {
          if (jam.db_id) {
            await db.removeJamMember(jam.db_id, socket.userId);
          }
        } catch (dbError) {
          console.error('Error removing jam member on disconnect:', dbError);
        }

        // Se l'host è disconnesso, promuovi un guest a host (non lasciare la room senza host)
        if (wasHost && jam.members.size > 0) {
          const candidates = Array.from(jam.members.values()).filter(m => m.role !== 'host');
          const newHostMember = candidates.length > 0 ? candidates[0] : Array.from(jam.members.values())[0];
          const newHostId = newHostMember.userId;

          // Aggiorna in-memory
          jam.host_user_id = newHostId;
          setMemberRole(socket.currentJamId, newHostId, 'host');

          // Persisti il cambiamento nel DB se la jam è persistente
          try {
            if (jam.db_id) {
              await db.updateJamMemberRole(jam.db_id, newHostId, 'host');
            }
          } catch (dbErr) {
            console.error('Error persisting new host role to DB on disconnect:', dbErr);
          }

          // Aggiorna lo stato del socket se l'utente è connesso
          const targetSocketId = userSockets.get(newHostId) || userSockets.get(Number(newHostId));
          if (targetSocketId && io) {
            const targetSock = io.sockets.sockets.get(targetSocketId);
            if (targetSock) {
              try { targetSock.currentJamRole = 'host'; } catch(e) { }
            }
          }

          // Notifica tutti della promozione
          emitMemberPromoted(socket.currentJamId, { userId: Number(newHostId), promotedBy: socket.userId });
          console.log(`Host ${socket.userId} disconnesso: promosso ${newHostId} a host nella jam ${socket.currentJamId}`);
        }

        // Notifica gli altri
        io.to(`jam:${socket.currentJamId}`).emit('jam:user:left', {
          username: socket.username,
          userId: socket.userId
        });

        // Se non ci sono più membri, chiudi solo la socket room (non eliminare la jam dal DB)
        if (jam.members.size === 0) {
          io.socketsLeave(`jam:${socket.currentJamId}`);
          console.log(`JAM SENZA UTENTI: ${jam.title} (ID: ${socket.currentJamId}) - socket room chiusa, jam preservata`);
        }
      }
    }
  };
};

/*
* UTILITY FUNCTIONS
*/

// Genera un ID univoco per la jam
const generateJamId = () => {
  return 'jam_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
};

// Genera un ID univoco per il messaggio
const generateMessageId = () => {
  return 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
};

// Ottieni tutte le jam attive (per debug/host)
const getActiveJams = () => {
  const result = [];
  for (const [jamId, jam] of jams.entries()) {
    result.push({
      jamId,
      title: jam.title,
      host_user_id: jam.host_user_id,
      members_count: jam.members.size,
      members: Array.from(jam.members.values()),
      created_at: jam.created_at
    });
  }
  return result;
};

// Aggiorna il ruolo di un membro nella jam in memoria
const setMemberRole = (jamId, userId, newRole) => {
  const jam = jams.get(jamId);
  if (!jam) return false;
  const member = jam.members.get(userId) || jam.members.get(Number(userId));
  if (!member) return false;
  member.role = newRole;
  // Aggiorna anche il campo currentJamRole se necessario (non gestito qui)
  return true;
};

// In serverSocketUtils.js
const emitMemberPromoted = (jamId, payload) => {
  if (!io) return;
  
  let memberData = null;
  try {
    const jam = jams.get(jamId);
    const userId = payload && payload.userId != null ? payload.userId : null;
    
    if (jam && userId != null) {
      // FIX: Cerca sia come Stringa che come Numero per essere sicuri
      const mem = jam.members.get(userId) || 
                  jam.members.get(Number(userId)) || 
                  jam.members.get(String(userId)); // Aggiunto check stringa esplicito
      
      if (mem) {
        memberData = {
          userId: mem.userId,
          username: mem.username,
          firstname: mem.firstname,
          lastname: mem.lastname,
          profile_picture: mem.profile_picture,
          role: 'host' // Forziamo il ruolo nel payload dati
        };
      }
    }
  } catch (e) {
    console.error('emitMemberPromoted: error extracting member data:', e);
  }

  // Se memberData è null, il client Z vedrà "Utente". Questo fix riduce le probabilità.
  const outPayload = Object.assign({}, payload, { member: memberData });
  io.to(`jam:${jamId}`).emit('jam:member:promoted', outPayload);
};

// Rimuovi un membro da una jam attiva (kick) e notifica i client
const kickMember = async (jamId, userId, kickedBy = null) => {
  if (!jams.has(jamId)) return false;
  const jam = jams.get(jamId);
  const memberExists = jam.members.has(userId) || jam.members.has(Number(userId));
  if (!memberExists) return false;

  // Rimuovi dalla mappa in-memory
  jam.members.delete(userId);

  // Rimuovi dal db se presente
  try {
    if (jam.db_id) {
      await db.removeJamMember(jam.db_id, userId);
    }
  } catch (err) {
    console.error('Error removing jam member from DB during kick:', err);
  }

  // Notifica gli altri membri della jam
  io.to(`jam:${jamId}`).emit('jam:user:left', {
    username: null,
    userId: Number(userId),
    kickedBy
  });

  // Se l'utente è connesso, facciamo lasciare la room o disconnettiamo il socket
  const socketId = userSockets.get(Number(userId)) || userSockets.get(userId);
  if (socketId && io) {
    const targetSocket = io.sockets.sockets.get(socketId);
    if (targetSocket) {
      // Invia evento privato per informare il client che è stato rimosso
      targetSocket.emit('jam:kicked', { jamId, reason: 'Removed by host', kickedBy });
      try {
        targetSocket.leave(`jam:${jamId}`);
        targetSocket.currentJamId = null;
        targetSocket.currentJamRole = null;
      } catch (e) {
        console.error('Error forcing socket to leave jam during kick:', e);
      }
    }
  }

  // Se la jam è ora vuota, chiudi la room ma preserva lo stato DB
  if (jam.members.size === 0) {
    io.socketsLeave(`jam:${jamId}`);
    console.log(`JAM SENZA UTENTI DOPO KICK: ${jam.title} (ID: ${jamId}) - socket room chiusa, jam preservata`);
  }

  return true;
};

/*
 * JAM TERMINATE HANDLER
 * Endpoint usato dall'host per terminare la jam per tutti i partecipanti
 */
const handleJamTerminate = (socket) => {
  return async (data = {}, callback) => {
    try {
      const jamId = data && data.jamId ? data.jamId : socket.currentJamId;
      if (!jamId || !jams.has(jamId)) {
        if (callback) callback({ success: false, error: 'Jam non trovata' });
        return;
      }

      const jam = jams.get(jamId);

      // Solo l'host può terminare la jam
      if (jam.host_user_id !== socket.userId && socket.currentJamRole !== 'host') {
        if (callback) callback({ success: false, error: 'Permesso negato' });
        return;
      }

      // Notifica tutti i membri che la jam è terminata
      io.to(`jam:${jamId}`).emit('jam:ended', { jamId, terminatedBy: socket.userId, reason: 'Terminated by host' });

      // Prova a ottenere i socket nella stanza e forzali a lasciare
      try {
        const roomName = `jam:${jamId}`;
        console.log('handleJamTerminate: jam members:', Array.from(jam.members.keys()));
        for (const memberId of Array.from(jam.members.keys())) {
          const sId = userSockets.get(Number(memberId)) || userSockets.get(memberId);
          console.log(`handleJamTerminate: member ${memberId} -> socketId ${sId}`);
          if (sId) console.log('   targetSocket exists?', !!io.sockets.sockets.get(sId));
        }
        if (io && typeof io.in === 'function' && typeof io.in(roomName).fetchSockets === 'function') {
          const socketsInRoom = await io.in(roomName).fetchSockets();
          console.log(`handleJamTerminate: fetched ${socketsInRoom.length} sockets in room ${roomName}`);
          for (const s of socketsInRoom) {
            try {
              // send final private notification
              try { s.emit('jam:ended', { jamId, terminatedBy: socket.userId }); } catch (e) { }
              try { s.leave(roomName); } catch (e) { }
              try { s.currentJamId = null; s.currentJamRole = null; } catch (e) { }
              // Chiudi forzatamente la connessione per disconnettere il client
              try { if (typeof s.disconnect === 'function') { s.disconnect(true); console.log(`handleJamTerminate: disconnected socket ${s.id}`); } } catch (e) { console.error('handleJamTerminate: error disconnecting socket', e); }
              console.log(`handleJamTerminate: forced socket ${s.id} to leave ${roomName}`);
            } catch (e) {
              console.error('handleJamTerminate: error processing fetched socket', e);
            }
          }
        } else {
          // Fallback: prova a usare la mappa userSockets
          console.warn('handleJamTerminate: fetchSockets not available; falling back to userSockets map');
          for (const memberId of Array.from(jam.members.keys())) {
            const socketId = userSockets.get(Number(memberId)) || userSockets.get(memberId);
            if (socketId && io) {
              const targetSocket = io.sockets.sockets.get(socketId);
              if (targetSocket) {
                try {
                  try { targetSocket.emit('jam:ended', { jamId, terminatedBy: socket.userId }); } catch (e) { }
                  try { targetSocket.leave(`jam:${jamId}`); } catch (e) { }
                  try { targetSocket.currentJamId = null; targetSocket.currentJamRole = null; } catch (e) { }
                } catch (e) {
                  console.error('Error forcing socket to leave jam during terminate (fallback):', e);
                }
              }
            }
          }
        }
      } catch (e) {
        console.error('handleJamTerminate: unexpected error while forcing sockets to leave room:', e);
      }

      // Assicurati che la stanza sia chiusa e la jam rimossa dalla memoria
      try { io.socketsLeave(`jam:${jamId}`); } catch (e) { /* ignore */ }
      jams.delete(jamId);

      console.log(`JAM TERMINATA: ${jam.title} (ID: ${jamId}) - terminata da ${socket.username} (${socket.userId})`);

      if (callback) callback({ success: true });
    } catch (err) {
      console.error('Errore handleJamTerminate:', err);
      if (callback) callback({ success: false, error: err.message });
    }
  };
};

/*
* EXPORTS
*/

module.exports = {
  initializeSocketIO,
  getActiveJams,
  setMemberRole,
  emitMemberPromoted,
  kickMember
};
