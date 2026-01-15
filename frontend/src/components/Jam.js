import { useState, useEffect, useRef } from "react";
import Player from "./Player";
import Queue from "./Queue";
import Chat from "./Chat";
import Users from "./Users";
import VoiceOver from "./VoiceOver";
import { FaMicrophone, FaMicrophoneSlash, FaVolumeUp, FaVolumeMute } from "react-icons/fa";
import { checkJamMembership, getSocket, onQueueUpdate, offQueueUpdate, removeFromQueue, reorderQueue } from "../utils/clientSocketUtils";

const Jam = ({ user, jam, users = [], initialMessages = [], initialQueue = [], initialCurrentTrack = null, initialPlayback = null, userRole = null, onTerminateSession = null, onExit = null }) => {
    // Stato della coda - inizialmente fornito dal server
    const [queue, setQueue] = useState(initialQueue || []);
    // Mantieni uno stato separato per la playlist 'originale' per poterla ripristinare con loop
    // Si aggiorna quando arriva una coda più grande (es. nuove tracce) o il client riordina
    const [originalQueue, setOriginalQueue] = useState(initialQueue || []);

    const handleRemoveFromQueue = (id) => {
        // Invia la rimozione al server
        try {
            removeFromQueue({ jamId: jam.id, trackId: id });
        } catch (e) { console.error(e); }
    };

    const handleReorderQueue = (newQueue) => {
        // Aggiornamento locale ottimistico
        setQueue(newQueue);
        // Aggiorna originalQueue se il nuovo ordine aumenta gli item disponibili (es. lista ripristinata)
        setOriginalQueue(prev => {
            try {
                if (!prev || newQueue.length > prev.length) return newQueue;
            } catch (e) {}
            return prev;
        });

        // Send reorder request to server (server validates and broadcasts authoritative state)
        try {
            if (jam && jam.id) {
                const order = (Array.isArray(newQueue) ? newQueue.map(t => t.id) : []);
                reorderQueue({ jamId: jam.id, order });
            }
        } catch (e) {
            console.error('reorderQueue failed', e);
        }
    };

    // Subscribe to queue updates from server
    useEffect(() => {
        const handler = (newQueue) => {
            const q = newQueue || [];
            console.log('[Jam] received jam:queue:update', { jamId: jam?.id, length: q.length });
            setQueue(q);
            // Aggiorna originalQueue in modo robusto: mantieni l'ordine originale e aggiungi gli item mancanti
            setOriginalQueue(prev => {
                try {
                    if (!prev || prev.length === 0) return q;
                    // Build map of existing ids
                    const prevIds = new Set(prev.map(t => t.id));
                    const merged = [...prev];
                    // Append new items that are not yet in original
                    for (const item of q) {
                        if (item && item.id && !prevIds.has(item.id)) {
                            merged.push(item);
                            prevIds.add(item.id);
                        }
                    }
                    // Se il merged è cresciuto, ritorna quello; altrimenti mantieni prev
                    if (merged.length !== prev.length) {
                        console.log('[Jam] originalQueue updated (merged).', { oldLength: prev.length, newLength: merged.length });
                        return merged;
                    }
                } catch (e) { console.warn('[Jam] originalQueue merge failed', e); }
                return prev;
            });
        };
        onQueueUpdate(handler);
        return () => offQueueUpdate();
    }, []);

    const currentUserId = user?.id ?? user?.userId ?? null;
    const isTerminatingRef = useRef(false);

    // Riferimento VoiceOver e stato microfono (solo host)
    const voiceRef = useRef(null);
    const [micOn, setMicOn] = useState(false);
    // Monta VoiceOver solo al bisogno per evitare di inizializzare Janus finché l'host non vuole parlare
    const [voiceMounted, setVoiceMounted] = useState(false);

    useEffect(() => {
      if (userRole !== 'host' || !voiceMounted) return;
      // Espone l'istanza su window così il pulsante flottante la può usare (approccio semplice e contenuto)
      try { window.__VOICEOVER_INSTANCE = voiceRef.current; } catch (e) {}
      return () => { try { if (window.__VOICEOVER_INSTANCE === voiceRef.current) delete window.__VOICEOVER_INSTANCE; } catch (e) {} };
    }, [userRole, voiceMounted]);

    // Avvisa l'utente quando tenta di ricaricare/chiudere la pagina mentre è in jam
    useEffect(() => {
        const handleBeforeUnload = (e) => {
            if (!jam) return;
            if (isTerminatingRef.current) return;
            const message = "Se ricarichi o chiudi la pagina, uscirai dalla jam.";
            e.preventDefault();
            e.returnValue = message; // For most browsers
            return message;
        };
        if (jam) {
            window.addEventListener("beforeunload", handleBeforeUnload);
        }
        return () => {
            window.removeEventListener("beforeunload", handleBeforeUnload);
        };
    }, [jam]);

    // Assicurati di partire dall'inizio della pagina quando entri in una jam
    useEffect(() => {
      try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0,0); }
    }, []);

    // Verifica dinamica della membership: se non siamo realmente membri della jam (kick/offline removal),
    // mostra dialog e torna al pannello principale. Rileverà anche i reconnect del socket.
    useEffect(() => {
        if (!jam || !jam.id) return;
        let cancelled = false;

        const verifyMembership = async (showDialog = true) => {
            try {
                const resp = await checkJamMembership(jam.id);
                if (!resp || !resp.success || !resp.isMember) {
                    if (!cancelled) {
                        if (showDialog) {
                            const extra = resp?.error ? `\nInfo: ${resp.error}` : '';
                            window.alert('Sei fuori dalla jam o la sessione non è più valida.' + extra);
                        }
                        if (typeof onExit === 'function') onExit();
                    }
                }
            } catch (e) {
                console.error('Errore verifica membership:', e);
            }
        };

        verifyMembership(true);

        const socket = getSocket();
        const onConnect = () => verifyMembership(true);
        if (socket) {
            socket.on('connect', onConnect);
        }

        return () => {
            cancelled = true;
            if (socket) {
                socket.off('connect', onConnect);
            }
        };
    }, [jam?.id, onExit]);

    const handleToggleMic = () => {
        if(voiceRef.current) {
            voiceRef.current.toggle();
            // Aggiorna UI locale ottimisticamente
            setMicOn(prev => !prev);
        }
    };

    return (<>
        {/* Componente Audio SEMPRE PRESENTE (fuori da IF/Loading) */}
        <VoiceOver 
            ref={voiceRef}
            roomId={jam?.id}
            displayName={user?.username || 'Guest'}
            role={userRole}
        />
        <div className="jam-session-title-row">
          <h3 className="jam-session-title">JAM SESSION: <span style={{ textTransform: 'none' }}>{jam?.title || 'Unknown'}</span></h3>
          {userRole === 'host' && (
            <button
              className="terminate-session-btn btn-crimson"
              onClick={() => {
                const confirmed = window.confirm('Sei sicuro di voler terminare la sessione? Tutti i partecipanti verranno disconnessi.');
                if (!confirmed) return;
                isTerminatingRef.current = true;
                if (typeof onTerminateSession === 'function') {
                  onTerminateSession();
                } else {
                  // Fallback: disconnetti socket e ricarica la pagina
                  try {
                    const { disconnectSocket } = require('../utils/clientSocketUtils');
                    disconnectSocket();
                    window.location.reload();
                  } catch (e) {
                    console.error('Errore terminate fallback:', e);
                  }
                }
              }}
            >
              Termina sessione
            </button>
          )}
        </div>
        <div className="jam-container queue-fixed">
            {/* Player */}
            <div className="jam-player">
                <Player 
                    queue={queue}
                    originalQueue={originalQueue}
                    onReorder={handleReorderQueue}
                    jamId={jam?.id}
                    userRole={userRole}
                    initialCurrentTrack={initialCurrentTrack}
                    initialPlayback={initialPlayback}
                />
            </div>

            {/* Queue sempre visibile */}
            <div className="jam-queue">
                <Queue 
                    queue={queue} 
                    onRemove={handleRemoveFromQueue}
                    onReorder={handleReorderQueue}
                    jamId={jam?.id}
                />
            </div>

            {/* Chat */}
            <div className="jam-chat">
                <Chat user={user} initialMessages={initialMessages} />
            </div>

            {/* Users List */}
            <div className="jam-users">
                <Users initialUsers={users} currentUserId={currentUserId} currentUserRole={userRole} currentJamId={jam?.id} onExit={onExit} />
            </div>
              <>
                <button
                  className={`mic-toggle-btn ${micOn ? 'active' : ''}`}
                  onClick={async () => {
                    // se non è montato, montalo e aspetta un attimo prima di togglare
                    if (!voiceMounted) {
                      setVoiceMounted(true);
                      setTimeout(() => {
                        try {
                          voiceRef.current?.toggle();
                          setTimeout(() => {
                            try { setMicOn(Boolean(voiceRef.current?.isEnabled())); } catch (e) {}
                          }, 200);
                        } catch (e) { console.error(e); }
                      }, 150);
                      return;
                    }

                    if (!voiceRef.current) return;
                    try {
                      voiceRef.current.toggle();
                      setTimeout(() => {
                        try { setMicOn(Boolean(voiceRef.current.isEnabled())); } catch (e) {}
                      }, 200);
                    } catch (e) { console.error(e); }
                  }}
                  title={userRole === 'host' ? (micOn ? 'Spegni microfono' : 'Accendi microfono') : (micOn ? 'Spegni audio stanza' : 'Accendi audio stanza')}
                  aria-pressed={micOn}
                  style={userRole === 'host' ? undefined : { backgroundColor: micOn ? 'red' : 'green' }}
                >
                  {userRole === 'host'
                    ? (micOn ? <FaMicrophoneSlash /> : <FaMicrophone />)
                    : (micOn ? <FaVolumeMute /> : <FaVolumeUp />)
                  }
                </button>
              </>
        </div></>
    );
};

export default Jam;