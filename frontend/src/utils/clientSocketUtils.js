import io from 'socket.io-client';

/*
* SOCKET.IO - CLIENT
* Interfaccia per la comunicazione real-time con il server
*/

let socket = null;
let _initialMessagesHandler = null;

// Coda di eventi per la sincronizzazione
const _pendingActions = []; // { type, payload, resolve, reject }

const flushPendingActions = () => {
  if (!socket || !socket.connected) return;
  if (_pendingActions.length === 0) return;

  // Esecuzione azioni in coda
  console.log('[Socket] Flushing pending actions:', _pendingActions.length);

  // finché no ho finito la coda di richieste
  while (_pendingActions.length > 0) {
    const action = _pendingActions.shift(); // rimuovo l'evento che soddisferò dalla coda

    try { // diverse socket emit in base al tipo di azione
      if (action.type === 'jam:queue:add') {
        socket.emit('jam:queue:add', action.payload, (resp) => {
          if (resp && resp.success) action.resolve(resp); else action.reject(new Error(resp && resp.error ? resp.error : 'jam:queue:add failed'));
        });
      } else if (action.type === 'jam:queue:remove') {
        socket.emit('jam:queue:remove', action.payload, (resp) => {
          if (resp && resp.success) action.resolve(resp); else action.reject(new Error(resp && resp.error ? resp.error : 'jam:queue:remove failed'));
        });
      } else if (action.type === 'jam:queue:reorder') {
        socket.emit('jam:queue:reorder', action.payload, (resp) => {
          if (resp && resp.success) action.resolve(resp); else action.reject(new Error(resp && resp.error ? resp.error : 'jam:queue:reorder failed'));
        });
      } else if (action.type === 'jam:message:send') {
        socket.emit('jam:message:send', action.payload, (resp) => {
          if (resp && resp.success) action.resolve(resp); else action.reject(new Error(resp && resp.error ? resp.error : 'jam:message:send failed'));
        });
      } else {
        console.warn('[Socket] Unknown pending action type:', action.type);
        action.reject(new Error('Unknown action'));
      }
    } catch (e) {
      action.reject(e);
    }
  }
};

/*
* REGISTRAZIONE AL BACKEND - io()
* Crea la connessione al server
*/
export const initializeSocket = () => {
  if (socket && socket.connected) {
    console.log('Socket già connesso');
    return socket;
  }

  // var socket = io();
  socket = io(window.location.origin, {
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: 5,
    withCredentials: true
  });

  socket.on('connect', () => {
    console.log('[Socket] Connesso:', socket.id);
    // Faccio il flush della coda di azioni pendenti per TUTTO il tempo in cui sono connesso
    flushPendingActions();
  });

  socket.on('reconnect_attempt', (n) => {
    console.log('[Socket] Tentativo reconnessione:', n);
  });

  socket.on('reconnect_failed', () => {
    console.warn('[Socket] Reconnect failed');
  });

  socket.on('disconnect', (reason) => {
    console.log('[Socket] Disconnesso:', reason);
  });

  socket.on('connect_error', (error) => {
    console.log('[Socket] Errore di connessione:', error);
  });

  return socket;
};

// Chiudi la connessione socket
export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

// Ottieni l'istanza socket corrente
export const getSocket = () => socket;

// Attende la connessione del socket (o fallisce dopo timeout)
const waitForConnection = (timeoutMs = 5000) => {
  return new Promise((resolve, reject) => {
    if (socket && socket.connected) {
      resolve(); // già connesso. resolve è l'executor di Promise nel caso in cui vada a buon fine
      return;
    }

    const onConnect = () => {
      socket.off('connect', onConnect);
      resolve();
    };

    socket.on('connect', onConnect);

    const timer = setTimeout(() => {
      socket.off('connect', onConnect);
      reject(new Error('Timeout di connessione Socket.IO'));
    }, timeoutMs);

    // Se si disconnette prima di connettersi, fermiamo l'attesa
    socket.once('disconnect', () => {
      clearTimeout(timer);
      socket.off('connect', onConnect);
      reject(new Error('Socket disconnesso prima della connessione'));
    });
  });
};

/*
* INVIO EVENTI - emit(type, data)
* Invia un evento verso il server
*/

/*
* JAM SESSION MANAGEMENT
*/

export const joinJam = (mode, jamTitle, passkey) => {
  return new Promise((resolve) => {
    if (!socket) {
      initializeSocket();
    }

    waitForConnection(5000)
      .then(() => {
        // Esempio: socket.emit('jam:join', { mode, jamTitle, passkey })
        socket.emit('jam:join', {
          mode,
          jamTitle,
          passkey
        }, (response) => {
          // la risposta può contenere messaggi iniziali da gestire
          try {
            if (response && response.messages && typeof _initialMessagesHandler === 'function') {
              _initialMessagesHandler(response.messages);
            }
          } catch (e) {
            console.error('Error handling initial messages:', e);
          }
          resolve(response);
        });
      })
      .catch((err) => {
        resolve({ success: false, error: 'Socket non connesso: ' + err.message });
      });
  });
};

// Registra un callback per ricevere i messaggi iniziali caricati al join
export const onInitialMessages = (callback) => {
  _initialMessagesHandler = callback;
};

export const offInitialMessages = () => {
  _initialMessagesHandler = null;
};

// Esempio: socket.emit('jam:leave')
export const leaveJam = () => {
  if (!socket || !socket.connected) return;
  
  socket.emit('jam:leave');
};

/*
* JAM MEMBERSHIP CHECK
* Emette 'jam:check' e riceve { success, isMember, users? }
*/
export const checkJamMembership = (jamId) => {
  return new Promise((resolve) => {
    if (!socket) {
      initializeSocket();
    }
    waitForConnection(5000)
      .then(() => {
        socket.emit('jam:check', { jamId }, (response) => {
          resolve(response || { success: false, isMember: false });
        });
      })
      .catch((err) => {
        resolve({ success: false, isMember: false, error: 'Socket non connesso: ' + err.message });
      });
  });
};

/*
* JAM CHAT
*/

// Esempio: socket.emit('jam:message:send', { text })
export const sendChatMessage = (text) => {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      console.warn('[Socket] Not connected - queuing message send');
      _pendingActions.push({ type: 'jam:message:send', payload: { text }, resolve, reject });
      return;
    }

    // Usa l'ack di Socket.IO per attendere che il server salvi
    socket.emit('jam:message:send', { text }, (response) => {
      if (!response) {
        // Nessun ack: risolvi con tentativo
        resolve({ success: true });
        return;
      }
      if (response.success) {
        resolve(response);
      } else {
        reject(new Error(response.error || 'Errore invio messaggio'));
      }
    });
  });
};

/*
* RICEZIONE EVENTI - on(type, callback)
* Ascolta gli eventi provenienti dal server
*/

// socket.on('jam:message:receive', callback)
export const onChatMessage = (callback) => {
  if (!socket) return;
  socket.on('jam:message:receive', (message) => {
    callback(message);
  });
};

// Rimuovi listener per i messaggi
export const offChatMessage = () => {
  if (socket) {
    socket.off('jam:message:receive');
  }
};

/*
* JAM EVENTS (utenti online, etc)
*/

// socket.on('jam:user:joined', callback)
export const onUserJoined = (callback) => {
  if (!socket) return;
  socket.on('jam:user:joined', callback);
};

// socket.on('jam:user:left', callback)
export const onUserLeft = (callback) => {
  if (!socket) return;
  socket.on('jam:user:left', callback);
};

// socket.on('jam:users:list', callback)
export const onUsersList = (callback) => {
  if (!socket) return;
  socket.on('jam:users:list', callback);
};

// socket.on('jam:member:promoted', callback)
export const onMemberPromoted = (callback) => {
  if (!socket) return;
  socket.on('jam:member:promoted', callback);
};

// socket.on('jam:kicked', callback)
export const onKickedFromJam = (callback) => {
  if (!socket) return;
  socket.on('jam:kicked', callback);
};

// Rimuovi listener per gli eventi utenti
export const offUserEvents = () => {
  if (socket) {
    socket.off('jam:user:joined');
    socket.off('jam:user:left');
    socket.off('jam:users:list');
    socket.off('jam:member:promoted');
    socket.off('jam:kicked');
    socket.off('jam:ended');
  }
};

// socket.on('jam:error', callback)
export const onJamError = (callback) => {
  if (!socket) return;
  socket.on('jam:error', callback);
};

// Rimuovi listener per gli errori
export const offJamError = () => {
  if (socket) {
    socket.off('jam:error');
  }
};

/*
 * Playback helpers (simple HTML5 <audio> playback)
 */

// Termina sessione: chiedi al server di chiudere la jam per tutti (solo host)
export const terminateJam = (payload) => {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      reject(new Error('Socket non connesso'));
      return;
    }
    socket.emit('jam:terminate', payload || {}, (response) => {
      if (!response) return resolve({ success: true });
      if (response.success) return resolve(response);
      return reject(new Error(response.error || 'Errore durante la terminazione della jam'));
    });
  });
};

// socket.on('jam:ended', callback)
export const onJamEnded = (callback) => {
  if (!socket) initializeSocket();
  socket.on('jam:ended', callback);
};

export const offJamEnded = () => {
  if (!socket) return;
  socket.off('jam:ended');
};

// Server -> client: istruisci a riprodurre una traccia
export const onJamPlay = (callback) => {
  if (!socket) initializeSocket();
  socket.on('jam:play', callback);
};
export const offJamPlay = () => {
  if (!socket) return;
  socket.off('jam:play');
};

// Client -> server: notifica fine traccia (o skip forzato dall'host)
export const emitTrackEnded = (payload) => {
  if (!socket || !socket.connected) throw new Error('Socket non connesso');
  socket.emit('jam:track:ended', payload, (response) => {
    if (!response || !response.success) {
      console.error('jam:track:ended failed', response && response.error);
    }
  });
};

/* Playback control helpers - global play/pause/seek state */
export const emitPlaybackUpdate = (payload) => {
  if (!socket || !socket.connected) throw new Error('Socket non connesso');
  socket.emit('jam:playback:update', payload, (response) => {
    if (!response || !response.success) {
      console.error('jam:playback:update failed', response && response.error);
    }
  });
};

export const onPlaybackUpdate = (callback) => {
  if (!socket) initializeSocket();
  socket.on('jam:playback:update', callback);
};

export const offPlaybackUpdate = () => {
  if (!socket) return;
  socket.off('jam:playback:update');
};

/* Queue helpers */
export const addToQueue = (payload) => {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      console.warn('[Socket] Not connected - queuing addToQueue');
      _pendingActions.push({ type: 'jam:queue:add', payload, resolve, reject });
      return;
    }
    socket.emit('jam:queue:add', payload, (response) => {
      if (!response || !response.success) {
        console.error('jam:queue:add failed', response && response.error);
        reject(new Error(response && response.error ? response.error : 'jam:queue:add failed'));
        return;
      }
      resolve(response);
    });
  });
};

export const removeFromQueue = (payload) => {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      console.warn('[Socket] Not connected - queuing removeFromQueue');
      _pendingActions.push({ type: 'jam:queue:remove', payload, resolve, reject });
      return;
    }
    socket.emit('jam:queue:remove', payload, (response) => {
      if (!response || !response.success) {
        console.error('jam:queue:remove failed', response && response.error);
        reject(new Error(response && response.error ? response.error : 'jam:queue:remove failed'));
        return;
      }
      resolve(response);
    });
  });
};

// Client -> server: richiede nuovo ordine della coda
export const reorderQueue = (payload) => {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      console.warn('[Socket] Not connected - queuing reorderQueue');
      _pendingActions.push({ type: 'jam:queue:reorder', payload, resolve, reject });
      return;
    }
    // Expect payload to contain { jamId, order }
    // `order` deve essere un array di ID tracce (anche array di oggetti è accettato, il server usa gli id)
    socket.emit('jam:queue:reorder', payload, (response) => {
      if (!response || !response.success) {
        console.error('jam:queue:reorder failed', response && response.error);
        reject(new Error(response && response.error ? response.error : 'jam:queue:reorder failed'));
        return;
      }
      resolve(response);
    });
  });
};

export const onQueueUpdate = (callback) => {
  if (!socket) return;
  socket.on('jam:queue:update', callback);
};

export const offQueueUpdate = () => {
  if (!socket) return;
  socket.off('jam:queue:update');
};
