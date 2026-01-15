import React, { useState, useEffect, useCallback } from 'react';
import { initializeSocket, joinJam, onMemberPromoted, offUserEvents, onKickedFromJam, onJamEnded } from '../utils/clientSocketUtils';
import Jam from './Jam';

/*
* DASHBOARD COMPONENT
*/

function Dashboard({ user, onEnterJam, onExitJam, onTerminateSession }) {
  // Stato del dashboard: 'select' (scegli jam) o 'jam' (dentro una jam)
  const [view, setView] = useState('select');
  
  // Stringa di benvenuto scelta randomicamente
  const [welcomeMessage, setWelcomeMessage] = useState('');
  
  // Form per creare/accedere a jam
  const [mode, setMode] = useState('create'); // 'create' | 'join'
  const [jamTitle, setJamTitle] = useState('');
  const [passkey, setPasskey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  // Visibilità passkey
  const [showPasskeyCreate, setShowPasskeyCreate] = useState(false);
  const [showPasskeyJoin, setShowPasskeyJoin] = useState(false);
  
  // Validazione form
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [touchedFields, setTouchedFields] = useState({
    jamTitle: false,
    passkey: false,
  });
  const [errors, setErrors] = useState({
    jamTitle: '',
    passkey: '',
  });

  // Dati della jam corrente
  const [currentJam, setCurrentJam] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [jamUsers, setJamUsers] = useState([]);
  // Messaggi iniziali caricati al join (evita race join -> Chat non ancora montata)
  const [initialMessages, setInitialMessages] = useState([]);
  // Coda iniziale (fornita dal server al join)
  const [initialQueue, setInitialQueue] = useState([]);
  // Eventuale traccia in riproduzione al momento del join
  const [initialCurrentTrack, setInitialCurrentTrack] = useState(null);
  // Stato playback iniziale (play/pause + currentTime) fornito dal server
  const [initialPlayback, setInitialPlayback] = useState(null);

  // Scegli una stringa di benvenuto randomicamente all'avvio
  useEffect(() => {
    const welcomeMessages = [
      (user.username || '') + ", pronto per la jam?" || "Pronto per la jam?",
      "Jam Time" + (", " + user.username + "!" || "!"),
      "Ehi " + (user.username || "") + ", accendi gli amplificatori!" || "Ehi, accendi gli amplificatori!",
      "È il momento dello show, " + (user.username || "") + "!" || "È il momento dello show!",
      "Ready to jam" + (", " + user.username || "") + "?" || "Ready to jam?",
      "La jam inizia adesso" + (", " + user.username || "") || "La jam inizia adesso",
      "È tutto pronto" + (", " + user.username || "") || "È tutto pronto",
      "Scaldiamo l’atmosfera" + (", " + user.username + "!" || "!"),
      "Premi play e via" + (", " + user.username || "") || "Premi play e via"
    ];
    
    const randomMessage = welcomeMessages[Math.floor(Math.random() * welcomeMessages.length)];
    setWelcomeMessage(randomMessage);
  }, [user.username]);

  // Validazione dei campi
  useEffect(() => {
    // Si attiva dopo il primo submit O se almeno un campo è stato toccato
    if (!formSubmitted && !Object.values(touchedFields).some(t => t)) return;
    // Per la modalità "join" (Accedi a Jam) non fare validazione dinamica,
    // si comporta come Login: validazione solo al submit e verifica credenziali lato server
    if (mode === 'join') return;

    const newErrors = {};

    // Jam Title (valida solo se toccato o form submitted)
    if (touchedFields.jamTitle || formSubmitted) {
      if (!jamTitle) {
        newErrors.jamTitle = 'Campo obbligatorio';
      } else {
        const jamTitleRegex = /^[^\n\r\t]{3,50}$/;
        newErrors.jamTitle = jamTitleRegex.test(jamTitle)
          ? ''
          : 'Nome jam: 3-50 caratteri (simboli consentiti)';
      }
    }

    // Passkey (stesse regole della password in Registration) SOLO in modalità "create"
    if (touchedFields.passkey || formSubmitted) {
      if (!passkey) {
        newErrors.passkey = 'Campo obbligatorio';
      } else {
        const passkeyRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]).{8,}$/;
        newErrors.passkey = passkeyRegex.test(passkey)
          ? ''
          : 'Passkey: min 8 caratteri, 1 maiuscola, 1 minuscola, 1 numero, 1 carattere speciale';
      }
    }

    setErrors(newErrors);
  }, [formSubmitted, touchedFields, jamTitle, passkey, mode]);

  // Gestione campo toccato
  const handleBlur = (fieldName) => {
    setTouchedFields(prev => ({ ...prev, [fieldName]: true }));
  };

  // Gestisce l'accesso/creazione di una jam
  const handleJamSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFormSubmitted(true);
    
    // Validazione immediata
    const newErrors = {};
    // Jam Title
    if (!jamTitle) {
      newErrors.jamTitle = 'Campo obbligatorio';
    } else {
      const jamTitleRegex = /^[^\n\r\t]{3,50}$/;
      newErrors.jamTitle = jamTitleRegex.test(jamTitle)
        ? ''
        : 'Nome jam: 3-50 caratteri (simboli consentiti)';
    }

    // Passkey
    if (!passkey) {
      newErrors.passkey = 'Campo obbligatorio';
    } else if (mode === 'create') {
      // In CREATE, applichiamo le stesse regole della password in Registration
      const passkeyRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]).{8,}$/;
      newErrors.passkey = passkeyRegex.test(passkey)
        ? ''
        : 'Passkey: min 8 caratteri, 1 maiuscola, 1 minuscola, 1 numero, 1 carattere speciale';
    } // In JOIN, nessun controllo di formato: si validano le credenziali lato server
    
    setErrors(newErrors);
    
    const hasErrors = Object.values(newErrors).some((err) => err);
    if (hasErrors) {
      setError('Correggi gli errori prima di inviare');
      return;
    }
    
    setLoading(true);

    try {
      // Se non c'è una connessione socket, inizializzala
      if (!window.__socketInitialized) {
        initializeSocket();
        window.__socketInitialized = true;
      }

      // Attendi un momento per assicurarti che il socket sia pronto
      await new Promise(resolve => setTimeout(resolve, 500));

      // Unisciti/crea la jam
      const response = await joinJam(mode, jamTitle, passkey);

      if (response.success) {
        const jamObj = {
          id: response.jamId,
          title: jamTitle
        };
        setCurrentJam(jamObj);
        setUserRole(response.userRole);
        setJamUsers(response.users || []); // Salva la lista utenti ricevuta
        setInitialMessages(response.messages || []); // Salva i messaggi iniziali restituiti dall'ack (evita race conditions)
        setInitialQueue(response.queue || []);
        setInitialCurrentTrack(response.currentTrack || null);
        setInitialPlayback(response.playback || { isPlaying: false, currentTime: 0, duration: 0 });
        setView('jam');
        // Notifica l'applicazione con i dati della jam e il ruolo
        onEnterJam && onEnterJam({ jam: jamObj, role: response.userRole });
      } else {
        setError(response.error || 'Errore durante l\'accesso alla jam');
      }
    } catch (err) {
      setError('Errore: ' + err.message);
      console.error('Errore handleJamSubmit:', err);
    } finally {
      setLoading(false);
    }
  };

  // Torna al dashboard quando esci dalla jam
  const handleExitJam = useCallback(() => {
    setView('select');
    setJamTitle('');
    setPasskey('');
    setError('');
    setCurrentJam(null);
    setJamUsers([]);
    setUserRole(null);
    setInitialMessages([]);
    setFormSubmitted(false);
    setTouchedFields({ jamTitle: false, passkey: false });
    setErrors({ jamTitle: '', passkey: '' });
    setShowPasskeyCreate(false);
    setShowPasskeyJoin(false);
    onExitJam && onExitJam(); // Notifica che siamo usciti dalla jam
  }, [onExitJam]);

  // Ascolta eventi socket: promozione e kick mentre si è in una jam
  useEffect(() => {
    if (view !== 'jam' || !currentJam) return;

    const handleMemberPromoted = (payload) => {
      // payload: { userId, promotedBy, member? }
      const targetId = Number(payload.userId);
      console.debug('[Dashboard] jam:member:promoted payload:', payload);
      setJamUsers((prev) => {
        let found = false;
        const next = prev.map(u => {
          if (Number(u.userId) === targetId) {
            found = true;
            const merged = { ...u, role: 'host' };
            if (payload.member) {
              merged.username = payload.member.username || merged.username;
              merged.firstname = payload.member.firstname ?? merged.firstname;
              merged.lastname = payload.member.lastname ?? merged.lastname;
              merged.profile_picture = payload.member.profile_picture ?? merged.profile_picture;
            }
            return merged;
          }
          return u;
        });
        if (!found) {
          if (payload.member && payload.member.userId) {
            next.push({ ...payload.member, role: 'host' });
          } else {
            // Aggiungi un placeholder minimale così l'utente promosso resta visibile
            next.push({ userId: payload.userId, username: 'Utente', firstname: '', lastname: '', role: 'host' });
          }
        }

        // Controllo di sicurezza: conserva la lista se la dimensione è diminuita inaspettatamente
        if (next.length < prev.length) {
          console.warn('[Dashboard] promotion handler produced shorter user list; preserving previous list and applying minimal update. prev:', prev.length, 'next:', next.length);
          return prev.map(u => Number(u.userId) === targetId ? ({ ...u, role: 'host', username: (payload.member && payload.member.username) || u.username, profile_picture: (payload.member && payload.member.profile_picture) ?? u.profile_picture }) : u);
        }

        // Assicurati unicità
        const seen = new Set();
        const unique = [];
        for (const u of next) {
          const id = String(u.userId);
          if (!seen.has(id)) { seen.add(id); unique.push(u); }
        }
        return unique;
      });

      // Se siamo l'utente promosso, aggiorna il ruolo locale e notifica l'app
      const myId = user?.id ?? user?.userId ?? null;
      if (Number(payload.userId) === Number(myId)) {
        setUserRole('host');
        onEnterJam && onEnterJam({ jam: currentJam, role: 'host' });
      }
    };

    const handleKicked = (payload) => {
      // Mostra dialog e torna alla dashboard
      try {
        const reason = payload?.reason ? `\nMotivo: ${payload.reason}` : '';
        window.alert('Sei stato rimosso dalla jam.' + reason);
      } catch (e) {
        // Fallback semplice
        window.alert('Sei stato rimosso dalla jam.');
      }
      handleExitJam();
    };

    const handleJamEnded = (payload) => {
      try {
        window.alert('La sessione è stata terminata dall\'host.');
      } catch (e) {
        window.alert('Errore: la jam è terminata.');
      }
      handleExitJam();
    };

    onMemberPromoted(handleMemberPromoted);
    onKickedFromJam(handleKicked);
    onJamEnded(handleJamEnded);

    return () => {
      // Rimuovi tutti i listener legati agli eventi utenti per evitare doppi handler
      offUserEvents();
    };
  }, [view, currentJam, user, handleExitJam, onEnterJam]);

  // Se è nella jam, mostra Jam.js
  if (view === 'jam' && currentJam && userRole) {
    return (
      <Jam
        user={user}
        jam={currentJam}
        users={jamUsers}
        initialMessages={initialMessages}
        initialQueue={initialQueue}
        initialCurrentTrack={initialCurrentTrack}
        initialPlayback={initialPlayback}
        userRole={userRole}
        onExit={handleExitJam}
        onTerminateSession={onTerminateSession}
      />
    );
  }

  // Mostra il form per selezionare/creare una jam
  return (
    <div className="dashboard-container">
      <div className="dashboard-header">
        <h1 className="hover-underline">{welcomeMessage}</h1> {/* Titolo scelto randomicamente */}
        <p className="subtitle">Crea o unisciti a una sala musicale</p>
      </div>

      <div className="dashboard-cards-wrapper">
          {/* Card per CREARE una jam */}
          <div className="dashboard-card dashboard-card--create">
            <h2 className="hover-underline">Crea Jam</h2>
            
            <form onSubmit={handleJamSubmit} className="jam-form">
              <input type="hidden" name="mode" value="create" />
              
              <div className="form-group">
                <label htmlFor="jamTitle-create">Nome Jam</label>
                <input
                  id="jamTitle-create"
                  type="text"
                  placeholder="Dai un nome alla tua jam"
                  value={mode === 'create' ? jamTitle : ''}
                  onChange={(e) => {
                    setMode('create');
                    setJamTitle(e.target.value);
                  }}
                  onBlur={() => handleBlur('jamTitle')}
                  disabled={loading && mode === 'create'}
                  autoComplete="off"
                  required
                />
                {errors.jamTitle && mode === 'create' && <span className="error-message">{errors.jamTitle}</span>}
              </div>

              <div className="form-group">
                <label htmlFor="passkey-create">Passkey</label>
                <div className="password-input-wrapper">
                  <input
                    id="passkey-create"
                    type={showPasskeyCreate ? "text" : "password"}
                    placeholder="Scegli una passkey sicura"
                    value={mode === 'create' ? passkey : ''}
                    onChange={(e) => {
                      setMode('create');
                      setPasskey(e.target.value);
                    }}
                    onBlur={() => handleBlur('passkey')}
                    disabled={loading && mode === 'create'}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPasskeyCreate ? "Nascondi passkey" : "Mostra passkey"}
                    className="password-toggle"
                    onClick={() => setShowPasskeyCreate(!showPasskeyCreate)}
                  />
                </div>
                {errors.passkey && mode === 'create' && <span className="error-message">{errors.passkey}</span>}
              </div>

              {error && mode === 'create' && <div className="error-message">{error}</div>}

              <button
                type="submit"
                className="submit-btn"
                disabled={loading}
                onClick={() => setMode('create')}
              >
                {loading && mode === 'create' ? 'Caricamento...' : 'Crea Jam'}
              </button>
            </form>

            <div className="info-box">
              <h3>Crea una nuova Jam</h3>
              <p>Scegli un nome e una passkey. Tu sarai l'admin della jam e potrai gestire i guest.</p>
            </div>
          </div>

          {/* Card per ACCEDERE a una jam */}
          <div className="dashboard-card dashboard-card--join">
            <h2 className="hover-underline">Accedi a Jam</h2>
            
            <form onSubmit={handleJamSubmit} className="jam-form">
              <input type="hidden" name="mode" value="join" />
              
              <div className="form-group">
                <label htmlFor="jamTitle-join">Nome Jam</label>
                <input
                  id="jamTitle-join"
                  type="text"
                  placeholder="Nome della jam"
                  value={mode === 'join' ? jamTitle : ''}
                  onChange={(e) => {
                    setMode('join');
                    setJamTitle(e.target.value);
                  }}
                  onBlur={() => handleBlur('jamTitle')}
                  disabled={loading && mode === 'join'}
                  autoComplete="off"
                  required
                />
                {errors.jamTitle && mode === 'join' && <span className="error-message">{errors.jamTitle}</span>}
              </div>

              <div className="form-group">
                <label htmlFor="passkey-join">Passkey</label>
                <div className="password-input-wrapper">
                  <input
                    id="passkey-join"
                    type={showPasskeyJoin ? "text" : "password"}
                    placeholder="Inserisci la passkey"
                    value={mode === 'join' ? passkey : ''}
                    onChange={(e) => {
                      setMode('join');
                      setPasskey(e.target.value);
                    }}
                    onBlur={() => handleBlur('passkey')}
                    disabled={loading && mode === 'join'}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPasskeyJoin ? "Nascondi passkey" : "Mostra passkey"}
                    className="password-toggle"
                    onClick={() => setShowPasskeyJoin(!showPasskeyJoin)}
                  />
                </div>
                {errors.passkey && mode === 'join' && <span className="error-message">{errors.passkey}</span>}
              </div>

              {error && mode === 'join' && <div className="error-message">{error}</div>}

              <button
                type="submit"
                className="submit-btn"
                disabled={loading}
                onClick={() => setMode('join')}
              >
                {loading && mode === 'join' ? 'Caricamento...' : 'Accedi'}
              </button>
            </form>

            <div className="info-box">
              <h3>Accedi a una Jam</h3>
              <p>Inserisci il nome della jam e la passkey giusta per unirti. Sarai un guest (per ora).</p>
            </div>
          </div>
        </div>
    </div>
  );
}

export default Dashboard;