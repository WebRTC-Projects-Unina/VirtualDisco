import { useState, useRef, useEffect } from "react";
import { onJamPlay, offJamPlay, emitTrackEnded, onPlaybackUpdate, offPlaybackUpdate, emitPlaybackUpdate, getSocket, reorderQueue } from "../utils/clientSocketUtils";
import { FaCompactDisc } from 'react-icons/fa';

const Player = ({ queue, originalQueue, onReorder, jamId, userRole, initialCurrentTrack = null, initialPlayback = null }) => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [durationState, setDurationState] = useState(0);
    const [loopMode, setLoopMode] = useState(0); // 0: no loop, 1: loop playlist, 2: loop current song
    const [isShuffled, setIsShuffled] = useState(false);
    const [savedShuffleQueue, setSavedShuffleQueue] = useState(null);
    const [coverError, setCoverError] = useState(false);
    const [currentCover, setCurrentCover] = useState(null);
    const [isSyncing, setIsSyncing] = useState(false);
    const readySentRef = useRef(false);
    const syncPendingRef = useRef(false); // Tiene traccia di una sync pendente per evitare closure stale
    const syncRetriesRef = useRef(0);
    const syncRetryTimerRef = useRef(null);
    const syncTimeoutRef = useRef(null);
    const autoMutedRef = useRef(false); // Indicatore per autoplay mutato per i guest

    // Conserva un ref della coda aggiornata per evitare closure stale
    const queueRef = useRef(queue);

    const currentSong = queue && queue.length > 0 ? queue[0] : {
        title: "Nessuna canzone in riproduzione",
        artist: "",
        cover: "🎵",
        duration: 0
    };

    const parseDurationString = (s) => {
        if (!s) return 0;
        if (typeof s === 'number') return s;
        const parts = String(s).split(':').map(p => Number(p));
        if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) return parts[0]*60 + parts[1];
        const n = Number(s);
        return isNaN(n) ? 0 : n;
    };

    const duration = durationState > 0 ? durationState : (currentSong && currentSong.duration ? parseDurationString(currentSong.duration) : 0);

    const handleTimeChange = (e) => {
        const val = Number(e.target.value);
        if (isNaN(val)) return;
        if (audioRef.current) {
            try { audioRef.current.currentTime = val; } catch (err) { }
        }
        setCurrentTime(val);
        // Invia lo seek agli altri per sincronizzarli
        try {
            emitPlaybackUpdate({ jamId, currentTime: val });
        } catch (err) {
            console.error('emitPlaybackUpdate failed', err);
        }
    };

    // Invia l'ultimo seek quando l'utente termina l'interazione
    const handleTimeChangeEnd = (e) => {
        const val = Number(e.target.value);
        if (isNaN(val)) return;
        try {
            emitPlaybackUpdate({ jamId, currentTime: val });
        } catch (err) {
            console.error('emitPlaybackUpdate failed', err);
        }
    };

    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    };

    const handlePrev = async () => {
        // Permetti il riavvio se loopMode === 2 anche con una sola traccia in coda
        // Consenti anche se la coda attuale ha una sola traccia ma originalQueue contiene altre tracce
        if ((!queue || queue.length <= 1) && loopMode !== 2 && !(originalQueue && originalQueue.length > 1)) return;

        // Se in loop della traccia, riavvia la traccia corrente
        if (loopMode === 2) {
            try {
                if (audioRef.current) {
                    audioRef.current.currentTime = 0;
                    // prova a riprendere la riproduzione
                    audioRef.current.play().catch(() => {});
                }
            } catch (e) { /* ignore */ }
            setCurrentTime(0);
            setIsPlaying(true);
            try { emitPlaybackUpdate({ jamId, currentTime: 0 }); } catch (e) { console.warn('emitPlaybackUpdate failed', e); }
            console.log("Loop canzone attiva - Riavviata canzone corrente (Prev)");
            return;
        }

    // Se la coda ha solo l'elemento corrente ma originalQueue ha altre tracce,
    // ripristina la traccia precedente (wrap-around) da originalQueue e richiedi reorder.
    // Per forzare la traccia precedente invia una newQueue che NON
    // contenga currentTrack (il server preserva la riproduzione se la trova)
    // Eseguiamo un riordino in due passaggi: 1) imposta coda con prevTrack primo e current omesso + forceStart
    // 2) inserisci le tracce rimanenti (inclusa la precedente) senza forzare la riproduzione.
    if (queue && queue.length <= 1 && originalQueue && originalQueue.length > 1) {
        try {
            const current = queue && queue[0] ? queue[0] : null;
            const idx = current && current.id ? originalQueue.findIndex(t => t && t.id === current.id) : -1;
            let prevTrack;
            if (idx === -1) {
                prevTrack = originalQueue[originalQueue.length - 1];
            } else {
                const prevIdx = (idx - 1 + originalQueue.length) % originalQueue.length;
                prevTrack = originalQueue[prevIdx];
            }

            if (prevTrack) {
                const socket = (typeof getSocket === 'function') ? getSocket() : null;

                // helper: emetti e aspetta la callback del server
                const emitAsync = (event, data) => new Promise((resolve) => {
                    if (!socket || !socket.emit) return resolve({ success: false });
                    try {
                        socket.emit(event, data, (resp) => { resolve(resp || { success: false }); });
                    } catch (e) { resolve({ success: false }); }
                });

                // 1) Coda temporanea: prevTrack prima, ometti currentTrack per permettere forceStart
                const tempQueue = [prevTrack, ...originalQueue.filter(t => t && t.id !== prevTrack.id && t.id !== (current && current.id))];
                const r1 = await emitAsync('jam:queue:reorder', { jamId, newQueue: tempQueue, forceStart: true });
                if (r1 && r1.success) {
                    // 2) Final queue: include all original tracks starting with prevTrack (reinsert current after it)
                    const finalQueue = [prevTrack, ...originalQueue.filter(t => t && t.id !== prevTrack.id)];
                    await emitAsync('jam:queue:reorder', { jamId, newQueue: finalQueue, forceStart: false });

                    // Applica localmente per UX immediata
                    try { if (typeof onReorder === 'function') onReorder(finalQueue); } catch (e) { console.warn('local onReorder failed', e); }
                    console.log('Canzone precedente ripristinata dalla originalQueue e avviata');
                    return;
                } else {
                    // Fallback: ruota localmente
                    try {
                        const newQueue = [...queue];
                        const lastSong = newQueue.pop();
                        newQueue.unshift(lastSong);
                        onReorder(newQueue);
                        console.log('handlePrev fallback rotate applied');
                        return;
                    } catch (e) { console.error('handlePrev fallback failed', e); }
                }
            }
        } catch (e) { console.error('handlePrev restore failed', e); }
    }

    // Permetti la navigazione alla traccia precedente per code con più di un elemento, indipendentemente dal loop
    // Per coda a due [x,y], Prev mentre y suona porta x in testa.
    // Così 'Prev' si comporta come previous circolare, indipendente da loopMode.
    // (No-op for single-item queues unless loopMode === 2)
    // (continues with normal previous behavior below)

    // Ruota la coda indietro: sposta l'ultimo in testa
    try {
        const newQueue = [...queue];
        const lastSong = newQueue.pop();
        newQueue.unshift(lastSong);
        onReorder(newQueue);
        console.log("Canzone precedente - Scalato indietro nella coda");
    } catch (e) {
        console.error('handlePrev rotate failed', e);
    }

    // Abbiamo gestito il previous lato client; fermiamo ulteriori azioni
    return;

    };

    const handleNext = () => {
        // Se in loop della traccia, riavvia la traccia corrente
        if (loopMode === 2) {
            try {
                if (audioRef.current) {
                    audioRef.current.currentTime = 0;
                    audioRef.current.play().catch(() => {});
                }
            } catch (e) { /* ignore */ }
            setCurrentTime(0);
            setIsPlaying(true);
            try { emitPlaybackUpdate({ jamId, currentTime: 0 }); } catch (e) { console.warn('emitPlaybackUpdate failed', e); }
            console.log("Loop canzone attiva - Riavviata canzone corrente (Next)");
            return;
        }

        // Fallback: avanza nella coda
        if ((!queue || queue.length <= 1)) {
            if (loopMode === 1 && originalQueue && originalQueue.length > 0) {
                onReorder([...originalQueue]);
                console.log("Coda finita - Ripristinata coda originale per loop playlist");
                return;
            }
            if (loopMode === 0) {
                console.log("Fine coda raggiunta - Loop disattivato");
            }
            return;
        }

        // Chiedi al server di avanzare la coda segnalando fine traccia (skip forzato)
        if (queue && queue.length > 0 && queue[0].id) {
            try {
                emitTrackEnded({ jamId, trackId: queue[0].id, forced: true });
            } catch (e) { console.error('skip failed', e); }
        } else {
            // Fallback al comportamento client-side precedente per il loop quando la coda è troppo piccola
            if (loopMode === 1 && originalQueue && originalQueue.length > 0) {
                try {
                    // Assicurati che la coda includa gli item originali mancanti (mantieni current in index 0)
                    const current = (queue && queue.length > 0) ? queue[0] : null;
                    const existingIds = new Set((queue || []).map(t => t.id));
                    let merged;
                    if (current && current.id) {
                        merged = [current, ...originalQueue.filter(t => t && t.id && !existingIds.has(t.id) && t.id !== current.id)];
                    } else {
                        merged = [...originalQueue];
                    }
                    if (merged.length > (queue ? queue.length : 0)) {
                        try { reorderQueue({ jamId, newQueue: merged, forceStart: false }); } catch (e) { console.error('reorderQueue failed', e); }
                        console.log("Coda finita - Richiesta di ripristino coda originale (merge) e skip");
                    } else {
                        console.log("Coda finita - Nessun elemento aggiuntivo disponibile per il merge");
                    }

                    // Now request server to advance (skip current track) so next track from merged queue starts
                    if (queue && queue.length > 0 && queue[0].id) {
                        try {
                            emitTrackEnded({ jamId, trackId: queue[0].id, forced: true });
                        } catch (e) { console.error('skip failed after merge', e); }
                    }
                } catch (e) { console.error('loop-next fallback failed', e); }
                return;
            }
            if (loopMode === 0) {
                console.log("Fine coda raggiunta - Loop disattivato");
            }
        }
    };

    const handleShuffle = () => {
        if (queue.length <= 1) return; // Non shufflare se c'è una sola canzone o nessuna
        
        if (isShuffled) {
            // Ripristina l'ordine originale (mantenendo il primo elemento fisso)
            const restored = [queue[0], ...savedShuffleQueue.slice(1)];
            onReorder(restored);
            setIsShuffled(false);
            setSavedShuffleQueue(null);
            console.log("Shuffle disattivato - Coda ripristinata");
        } else {
            // Salva l'ordine originale e mescola SOLO dalla posizione 1 in poi
            setSavedShuffleQueue([...queue]);
            
            // Mantieni fisso l'elemento 0 (canzone in riproduzione)
            const currentSong = queue[0];
            const restOfQueue = queue.slice(1);
            
            // Shuffle sugli elementi dalla posizione 1 in poi
            for (let i = restOfQueue.length - 1; i > 0; i--) {
                // indice casuale tra 0 e i (Random ritorna un valore tra 0 e 1)
                const j = Math.floor(Math.random() * (i + 1));
                [restOfQueue[i], restOfQueue[j]] = [restOfQueue[j], restOfQueue[i]];
            }
            
            // Ricomponi: elemento 0 fisso + resto shuffled
            // i ... sono gli elementi da 1 in poi
            // i puntini sospensivi "spacchettano" l'array non considerandolo come un singolo elemento
            const shuffled = [currentSong, ...restOfQueue];
            onReorder(shuffled);
            setIsShuffled(true);
            console.log("Shuffle attivato - Canzone corrente mantenuta in posizione");
        }
    };

    const handleLoop = () => {
        const newMode = (loopMode + 1) % 3;
        setLoopMode(newMode);
        const modeLabels = ["Nessun loop", "Loop playlist", "Loop canzone"];
        console.log(`Loop: ${modeLabels[newMode]}`);
        
        // Se attiviamo loop playlist (mode 1), ricomponi la coda in modo da mantenere la canzone corrente
        // in riproduzione e re-inserire SOLO i brani mancanti dall'`originalQueue` alla fine.
        if (newMode === 1 && originalQueue && originalQueue.length > 0) {
            try {
                const current = (queue && queue.length > 0) ? queue[0] : null;
                console.log('[Player] loop activation: current, queue length, original length', { currentId: current && current.id, queueLen: (queue||[]).length, originalLen: originalQueue.length });
                const existingIds = new Set((queue || []).map(t => t.id));
                let merged;
                if (current && current.id) {
                    // Mantieni esattamente la traccia corrente come primo elemento (non duplicarla)
                    merged = [current, ...originalQueue.filter(t => t && t.id && t.id !== current.id && !existingIds.has(t.id))];
                } else {
                    merged = [...originalQueue];
                }

                console.log('[Player] computed merged queue for loop', { mergedIds: merged.map(m => m.id) });

                // Only request server-side replace if there's something to add
                if (merged.length > (queue ? queue.length : 0)) {
                    try { reorderQueue({ jamId, newQueue: merged, forceStart: false }); } catch (e) { console.error('reorderQueue failed', e); }
                    console.log('Loop playlist attivato - Coda aggiornata per includere brani mancanti senza interrompere la riproduzione');
                } else {
                    console.log('Loop playlist attivato - Nessun brano aggiuntivo da ripristinare');
                }
            } catch (e) { console.error('Loop activation failed', e); }
        }
    };

    // Prev disponibile se la coda ha più di un elemento (permette di tornare indietro anche in loop off)
    // oppure in loop canzone (mode 2) per riavviare il brano anche con singolo elemento
    // oppure se l'`originalQueue` contiene più elementi (possiamo ripristinare la traccia precedente)
    const canGoPrev = Boolean((queue && queue.length > 1) || loopMode === 2 || (originalQueue && originalQueue.length > 1));

    // Next disponibile normalmente, e anche in loop canzone (mode 2) - in quel caso il pulsante riavvia il brano
    const canGoNext = (queue && queue.length > 0) && (loopMode !== 2 ? queue.length > 1 : true);

    // Audio element
    const audioRef = useRef(null);
    const pendingSeekRef = useRef(null);

    useEffect(() => {
        // Resetta coverError quando cambia la canzone
        try { setCoverError(false); } catch (e) { }

        // Handle server instruction to play a track (fileUrl)

    const handleJamPlayEvent = (meta, playback = null) => {
            try {
                if (!meta || !meta.fileUrl) return;

                // Se il server manda la coda autorevole con play, aggiornala subito
                if (meta && Array.isArray(meta.queue) && typeof onReorder === 'function') {
                    try { onReorder(meta.queue); } catch (e) { console.warn('Failed to apply server-provided queue from jam:play', e); }
                }

                const audioEl = audioRef.current;
                if (!audioEl) return;

                // Stop any current playback and set new source
                try { audioEl.pause(); } catch (e) { }
                audioEl.src = meta.fileUrl;

                // Aggiorna immediatamente la cover mostrata dal Player in caso il server fornisca una cover
                try { setCurrentCover(meta.cover || (meta.track && meta.track.cover) || null); } catch (e) { /* ignore */ }

                // If a playback object with currentTime is passed, compute an adjusted seek using server timestamp
                if (playback && typeof playback.currentTime === 'number') {
                    // Preferisci serverTime se disponibile (inviato dal server), altrimenti usa updatedAt
                    const refTime = (typeof playback.serverTime === 'number') ? playback.serverTime : (typeof playback.updatedAt === 'number' ? playback.updatedAt : Date.now());
                    const elapsed = Math.max(0, Math.floor((Date.now() - refTime) / 1000));
                    const adjusted = Math.max(0, Math.floor(playback.currentTime + elapsed));
                    // Cap to duration if available
                    pendingSeekRef.current = (typeof meta.duration_sec === 'number') ? Math.min(adjusted, Math.floor(meta.duration_sec)) : adjusted;
                    console.log('[Player] pending seek calculated from server playback:', { original: playback.currentTime, elapsed, adjusted, pending: pendingSeekRef.current });
                } else {
                    pendingSeekRef.current = null;
                }

                // Set duration if provided
                if (meta.duration_sec) setDurationState(meta.duration_sec);

                // Assicurati che il fetch sia CORS-safe quando servi file dalla stessa origine o storage proxato
                try { audioEl.crossOrigin = 'anonymous'; } catch (e) { }

                // forza il caricamento della nuova sorgente
                try { audioEl.load(); } catch (e) { console.warn('audio.load failed', e); }

                // Decidi se provare a riprodurre ora basandoti su playback.isPlaying
                if (playback && typeof playback.isPlaying === 'boolean') {
                    if (playback.isPlaying) {
                        if (userRole !== 'host') {
                            // Guest: avviare eager (muted) play per ridurre silenzio e inviare la richiesta di sync in parallelo
                            try {
                                syncPendingRef.current = true;
                                setIsSyncing(true);
                                audioEl.muted = true;
                                autoMutedRef.current = true;
                                const p = audioEl.play();
                                if (p && typeof p.then === 'function') {
                                    p.then(() => setIsPlaying(true)).catch((err) => { console.log('[Player] guest autoplay blocked', err); setIsPlaying(false); });
                                }
                            } catch (e) { console.warn('[Player] guest eager play failed', e); setIsPlaying(false); }
                            // Send client ready ASAP (don't wait for loadedmetadata) to speed up sync
                            try { sendClientReady(); } catch (e) { console.warn('sendClientReady failed', e); }
                        } else {
                            // Host: behavior unchanged
                            audioEl.play().then(() => {
                                setIsPlaying(true);
                            }).catch((err) => {
                                console.log('[Player] play() blocked by browser autoplay policy', err);
                                setIsPlaying(false);
                            });
                        }
                    } else {
                        try { audioEl.pause(); } catch (e) { }
                        setIsPlaying(false);
                    }
                } else {
                    // Nessuno stato esplicito di playback: non auto-start per i guest; gli host possono avviare subito
                    if (userRole === 'host') {
                        audioEl.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
                    }
                }
            } catch (e) {
                console.log('Error handling jam:play', e);
            }
        };

        const handlePlay = () => { setIsPlaying(true); /* host will broadcast explicitly when toggling */ };
        const handlePause = () => { setIsPlaying(false); };
        const handleTimeUpdate = () => { try { if (audioRef.current) {
                const t = Math.floor(audioRef.current.currentTime);
                setCurrentTime(t);
            } } catch(e){} };
        // Helper per notificare al server che siamo pronti e applicare il timing preciso
        const sendClientReady = () => {
            if (readySentRef.current) return;
            // Retry guard
            syncRetriesRef.current = 0;

            const attemptSend = () => {
                const socket = (typeof getSocket === 'function') ? getSocket() : null;
                if (!socket || !socket.emit) {
                    console.warn('[Player] no socket to send jam:client:ready');
                    setIsSyncing(false);
                    syncPendingRef.current = false;
                    return;
                }

                syncRetriesRef.current += 1;
                const attempt = syncRetriesRef.current;
                console.log(`[Player] sending jam:client:ready (attempt ${attempt})`);

                const sendTime = Date.now();
                let responded = false;

                // clear previous timers
                if (syncRetryTimerRef.current) { clearTimeout(syncRetryTimerRef.current); syncRetryTimerRef.current = null; }
                if (syncTimeoutRef.current) { clearTimeout(syncTimeoutRef.current); syncTimeoutRef.current = null; }

                // timeout for server ack
                syncTimeoutRef.current = setTimeout(() => {
                    if (!responded) {
                        console.warn('jam:client:ready timed out (attempt ' + attempt + ')');
                        // Retry up to 2 attempts
                        if (syncRetriesRef.current < 2) {
                            syncRetryTimerRef.current = setTimeout(() => attemptSend(), 300);
                        } else {
                            console.warn('jam:client:ready all attempts failed');
                            setIsSyncing(false);                            syncPendingRef.current = false;                        }
                    }
                }, 2000);

                try {
                    socket.emit('jam:client:ready', { jamId }, (response) => {
                        responded = true;
                        if (syncTimeoutRef.current) { clearTimeout(syncTimeoutRef.current); syncTimeoutRef.current = null; }
                        if (syncRetryTimerRef.current) { clearTimeout(syncRetryTimerRef.current); syncRetryTimerRef.current = null; }
                        try {
                            console.log('[Player] jam:client:ready response', response);
                            if (!response) {
                                setIsSyncing(false);
                                syncPendingRef.current = false;
                                return;
                            }
                            if (response.success === false) {
                                console.error('jam:client:ready failed', response.error);
                                setIsSyncing(false);
                                syncPendingRef.current = false;
                                return;
                            }

                            // RTT compensation
                            const rttMs = Date.now() - sendTime;
                            console.log('[Player] jam:client:ready RTT ms', rttMs);

                            const playback = response;
                            const audio = audioRef.current;
                            if (audio && typeof playback.currentTime === 'number') {
                                const serverElapsedMs = Date.now() - (typeof playback.serverTime === 'number' ? playback.serverTime : (playback.updatedAt || Date.now()));
                                // subtract half RTT to approximate one-way delay
                                const correctedMs = Math.max(0, serverElapsedMs - Math.floor(rttMs / 2));
                                const adjusted = Math.max(0, playback.currentTime + (correctedMs / 1000));
                                try { audio.currentTime = adjusted; setCurrentTime(Math.floor(adjusted)); } catch (e) { console.warn('sync seek failed', e); }
                                console.log('[Player] applying sync seek', { playbackCurrent: playback.currentTime, serverElapsedMs, rttMs, correctedMs, adjusted });
                            }
                            if (audio && playback.isPlaying) {
                                audio.play().then(() => { setIsPlaying(true); }).catch((err) => { console.log('[Player] play after sync blocked', err); setIsPlaying(false); });
                            } else if (audio && !playback.isPlaying) {
                                try { audio.pause(); } catch (e) {}
                                setIsPlaying(false);
                            }
                        } catch (e) {
                            console.error('jam:client:ready callback failed', e);
                        } finally {
                            // If we started playback in muted eager mode, unmute now that sync completed
                            try {
                                const audioForUnmute = audioRef.current;
                                if (audioForUnmute && autoMutedRef.current) {
                                    audioForUnmute.muted = false;
                                    autoMutedRef.current = false;
                                }
                            } catch (e) { console.warn('unmute on sync completion failed', e); }
                            setIsSyncing(false);
                            syncPendingRef.current = false;
                            readySentRef.current = true;
                        }
                    });
                } catch (e) {
                    if (syncTimeoutRef.current) { clearTimeout(syncTimeoutRef.current); syncTimeoutRef.current = null; }
                    console.error('Failed to send jam:client:ready', e);
                    if (syncRetriesRef.current < 2) {
                        syncRetryTimerRef.current = setTimeout(() => attemptSend(), 300);
                    } else {
                        setIsSyncing(false);
                        syncPendingRef.current = false;
                    }
                }
            };

            // avvia primo tentativo
            attemptSend();
        };

        const handleLoadedMeta = () => { try { if (audioRef.current && !isNaN(audioRef.current.duration) && audioRef.current.duration !== Infinity) {
                setDurationState(Math.floor(audioRef.current.duration));
            }
            // Se siamo in sync pendente (guest entrato), avvisa il server che siamo ready e richiedi il timing finale
            // Usa il ref `syncPendingRef` invece di `isSyncing` per evitare closure stale
            if (syncPendingRef.current && !readySentRef.current && userRole !== 'host') {
                sendClientReady();
            }

            // Se c'è un seek pendente (ricevuto prima), applicalo ora (solo se non in syncing)
            if (!isSyncing && audioRef.current && pendingSeekRef.current != null) {
                try {
                    audioRef.current.currentTime = pendingSeekRef.current;
                    setCurrentTime(Math.floor(pendingSeekRef.current));
                } catch (e) {
                    console.warn('seek on loadedmetadata failed', e);
                }
                // Se la riproduzione pendente richiede pausa, metti in pausa l'audio
                if (initialPlayback && typeof initialPlayback.isPlaying === 'boolean' && !initialPlayback.isPlaying) {
                    try { audioRef.current.pause(); } catch (e) {}
                    setIsPlaying(false);
                }
                pendingSeekRef.current = null;
            }
        } catch(e){} };

        // Avvia la sync anche quando l'audio può riprodursi completamente (utile se loadedmetadata è già avvenuto)
        const handleCanPlayThroughSync = () => {
            // Usa il sentinel syncPendingRef per evitare di dipendere da `isSyncing` stale
            if (syncPendingRef.current && !readySentRef.current && userRole !== 'host') {
                sendClientReady();
            }
        };
        const handleEnded = () => {
            try { setIsPlaying(false); } catch (e) { console.log('ended handler failed', e); }
            try { setCurrentCover(null); } catch (e) { }
            try {
                const q = queueRef.current || [];
                if (jamId && q.length > 0 && q[0].id) {
                    // Forza il server ad avanzare la coda
                    emitTrackEnded({ jamId, trackId: q[0].id, forced: true });
                }
            } catch (e) { console.log('emitTrackEnded failed', e); }
        };

        onJamPlay(handleJamPlayEvent);

        // Se alla join riceviamo current, prepara l'audio ma NON avviare il play per i guest.
        const prepareForJoin = (meta, playback = null) => {
            try {
                if (!meta || !meta.fileUrl) return;
                const audioEl = audioRef.current;
                if (!audioEl) return;

                // Stop any current playback and set new source
                try { audioEl.pause(); } catch (e) { }
                audioEl.src = meta.fileUrl;
                try { setCurrentCover(meta.cover || (meta.track && meta.track.cover) || null); } catch (e) { }

                // Set duration if provided
                if (meta.duration_sec) setDurationState(meta.duration_sec);

                // Assicurati che il fetch sia CORS-safe
                try { audioEl.crossOrigin = 'anonymous'; } catch (e) { }

                // Non applicare il seek pendente qui: aspetta la finalizzazione del server
                pendingSeekRef.current = null;

                // Segna lo stato di syncing (mostra loader) e imposta il ref sentinel per segnalare sync pendente
                setIsSyncing(true);
                syncPendingRef.current = true;
                readySentRef.current = false;

                try { audioEl.load(); } catch (e) { console.warn('audio.load failed', e); }

                // Se abbiamo già metadata/ready, avvia subito la sync
                try {
                    if (userRole !== 'host' && audioEl && audioEl.readyState >= 1) {
                        // send ready so server can provide final timing
                        sendClientReady();
                    }
                } catch (e) { console.warn('readyState check failed', e); }

                // Hosts can behave normally
                if (userRole === 'host') {
                    try { handleJamPlayEvent(meta, playback); } catch (e) { console.log('Error playing initialCurrentTrack as host', e); }
                }
            } catch (e) {
                console.log('prepareForJoin failed', e);
            }
        };

        if (initialCurrentTrack) {
            try {
                // Se siamo guest, rimanda il play finché non segnaliamo readiness dopo canplay/loadedmetadata
                prepareForJoin(initialCurrentTrack, initialPlayback);
            } catch (e) { console.log('Error preparing initialCurrentTrack', e); }
        }

        const audioEl = audioRef.current;
        const handleAudioError = () => {
            try {
                const a = audioRef.current;
                console.error('[Player] audio element error', a && a.error);
            } catch (e) { console.error('audio error handler failed', e); }
        };
        const handleCanPlayThrough = () => {
            try { console.log('[Player] audio canplaythrough event'); } catch (e) {}
        };
        if (audioEl) {
            audioEl.addEventListener('play', handlePlay);
            audioEl.addEventListener('pause', handlePause);
            audioEl.addEventListener('timeupdate', handleTimeUpdate);
            audioEl.addEventListener('loadedmetadata', handleLoadedMeta);
            audioEl.addEventListener('ended', handleEnded);
            audioEl.addEventListener('error', handleAudioError);
            audioEl.addEventListener('canplaythrough', handleCanPlayThrough);
            audioEl.addEventListener('canplay', handleCanPlayThroughSync);
        }

        // Se l'audio era già pronto prima degli handler, avvia subito la sync
        try {
            // Usa `syncPendingRef` per decidere se inviare ready, `isSyncing` può essere stale qui
            if (syncPendingRef.current && audioEl && audioEl.readyState >= 1 && !readySentRef.current && userRole !== 'host') {
                sendClientReady();
            }
        } catch (e) { console.warn('checking readyState failed', e); }

        // Gestione disconnessione socket: metti in pausa l'audio localmente alla disconnessione
        const socketInst = (typeof getSocket === 'function') ? getSocket() : null;
        const handleSocketDisconnect = (reason) => {
            try {
                console.log('Socket disconnected - forcing pause', reason);
                setIsPlaying(false);
                if (audioRef.current) audioRef.current.pause();
            } catch (e) { }
        };
        if (socketInst && socketInst.on) socketInst.on('disconnect', handleSocketDisconnect);

        // Assicurati di cancellare eventuali timer di sync pendenti al unmount
        const cleanupTimers = () => {
            if (syncRetryTimerRef.current) { clearTimeout(syncRetryTimerRef.current); syncRetryTimerRef.current = null; }
            if (syncTimeoutRef.current) { clearTimeout(syncTimeoutRef.current); syncTimeoutRef.current = null; }
        };

        // Il cleanup dell'hook chiamerà cleanupTimers al return

        return () => {
            offJamPlay();
            if (audioEl) {
                try {
                    audioEl.removeEventListener('play', handlePlay);
                    audioEl.removeEventListener('pause', handlePause);
                    audioEl.removeEventListener('timeupdate', handleTimeUpdate);
                    audioEl.removeEventListener('loadedmetadata', handleLoadedMeta);
                    audioEl.removeEventListener('ended', handleEnded);
                    audioEl.removeEventListener('error', handleAudioError);
                    audioEl.removeEventListener('canplaythrough', handleCanPlayThrough);
                    audioEl.removeEventListener('canplay', handleCanPlayThroughSync);
                    audioEl.pause();
                } catch (e) { }
            }
            if (socketInst && socketInst.off) socketInst.off('disconnect', handleSocketDisconnect);
            cleanupTimers();
        };
    }, [jamId, initialCurrentTrack, initialPlayback, userRole]);

    // Mantieni queueRef sincronizzato con la coda più recente per evitare closure stale
    useEffect(() => { queueRef.current = queue; }, [queue]);

    // Quando la coda cambia, assicurati di mostrare la cover del primo elemento
    useEffect(() => {
        try {
            // Resetta errori di caricamento
            setCoverError(false);
            const first = (queue && queue.length > 0) ? queue[0] : null;
            // Usa esattamente lo stesso valore che Queue usa (song.cover)
            setCurrentCover(first && first.cover ? first.cover : null);
        } catch (e) { console.warn('update currentCover on queue change failed', e); }
    }, [queue]);

    // Listen for server play/pause updates (only play/pause boolean)
    useEffect(() => {
        const handler = (payload = {}) => {
            try {
                if (!payload) return;
                if (payload.jamId && jamId && payload.jamId !== jamId) return;
                        const audio = audioRef.current;
                if (typeof payload.isPlaying === 'boolean') {
                    // Prova a play/pause in base al payload
                    if (audio) {
                        if (payload.isPlaying) {
                            audio.play().then(() => {
                                setIsPlaying(true);
                            }).catch((err) => {
                                console.log('[Player] remote play blocked by browser', err);
                                setIsPlaying(false);
                            });
                        } else {
                            try { audio.pause(); } catch (e) {}
                            setIsPlaying(false);
                        }
                    } else {
                        setIsPlaying(payload.isPlaying);
                    }
                }
                if (typeof payload.currentTime === 'number' && audio) {
                    try {
                        audio.currentTime = Math.max(0, Math.floor(payload.currentTime));
                        setCurrentTime(Math.floor(payload.currentTime));
                    } catch (e) {
                        console.warn('failed to apply remote currentTime', e);
                    }
                }
            } catch (e) {
                console.error('playback update handler failed', e);
            }
        };

        onPlaybackUpdate(handler);
        return () => offPlaybackUpdate();
    }, [jamId]);

    // Aggiorna play/pause per controllare l'elemento audio nascosto (azione utente)
    const handlePlayPause = () => {
        const audio = audioRef.current;
        const nextState = !isPlaying;
        try {
            if (audio) {
                if (nextState) {
                    audio.play().then(() => {
                        setIsPlaying(true);
                        // Clear any pending sync state since user explicitly started playback
                        try { setIsSyncing(false); syncPendingRef.current = false; } catch (e) { }
                        try { emitPlaybackUpdate({ jamId, isPlaying: true }); } catch (e) { console.error('emitPlaybackUpdate failed', e); }
                    }).catch((err) => {
                        console.log('[Player] manual play blocked or failed', err);
                        setIsPlaying(false);
                    });
                } else {
                    try { audio.pause(); } catch (e) {}
                    setIsPlaying(false);
                    // Clearing sync state on manual pause as well
                    try { setIsSyncing(false); syncPendingRef.current = false; } catch (e) { }
                    try { emitPlaybackUpdate({ jamId, isPlaying: false }); } catch (e) { console.error('emitPlaybackUpdate failed', e); }
                }
            } else {
                setIsPlaying(nextState);
                try { emitPlaybackUpdate({ jamId, isPlaying: nextState }); } catch (e) { console.error('emitPlaybackUpdate failed', e); }
            }
        } catch (e) { console.error('handlePlayPause failed', e); }
    };

    return (
        <div className="player">
            {/* Album Art */}
            <div className="player-album-art">
                <div className="player-cover">
                {(currentCover || (currentSong && currentSong.cover)) && !coverError ? (
                  <img
                    src={currentCover || currentSong.cover}
                    alt={currentSong.title}
                    className="player-cover-img"
                    onError={(e) => { e.target.onerror = null; setCoverError(true); try { setCurrentCover(null); } catch (e) {} console.log('Player cover load failed, using fallback for', currentSong.title); }}
                    onLoad={() => { setCoverError(false); }}
                  />
                ) : (
                  <div className="player-cover-fallback"><FaCompactDisc style={{ color: 'var(--color-neon-green)', fontSize: '3rem' }} /></div>
                )}
            </div>
            </div>

            {/* Song Info */}
            <div className="player-info">
                <h3 className="player-title">{currentSong.title}</h3>
                <p className="player-artist">{currentSong.artist}</p>
            </div>

            {/* Hidden audio element */}
            <div style={{ display: 'none' }}>
                <audio ref={audioRef} className="player-audio-element" />
            </div>

            {/* Controls senza toggle coda */}
            <div className="player-controls-row">
                {isSyncing && ( // aria-live polite: forza l'apparizione del messaggio di sincronizzazione
                  <div className="player-syncing" aria-live="polite" title="Sincronizzazione in corso">Sincronizzazione…</div>
                )}
                <div className="player-controls">
                    <button 
                        className={`player-btn player-btn-shuffle ${isShuffled ? 'active' : ''}`}
                        onClick={handleShuffle}
                        title={isShuffled ? "Shuffle attivo" : "Attiva shuffle"}
                        aria-label="Shuffle"
                    >
                    </button>
                    <button 
                        className="player-btn player-btn-prev" 
                        title="Precedente" 
                        aria-label="Precedente"
                        onClick={handlePrev}
                        disabled={!canGoPrev}
                    >
                    </button>
                    <button
                        className={`player-btn player-btn-${isPlaying ? 'pause' : 'play'} ${isPlaying ? 'playing' : ''}`}
                        onClick={handlePlayPause}
                        title={isPlaying ? 'Pause' : 'Play'}
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        disabled={!queue || queue.length === 0}
                    >
                    </button>

                    <button 
                        className="player-btn player-btn-next" 
                        title="Successiva" 
                        aria-label="Successiva"
                        onClick={handleNext}
                        disabled={!canGoNext}
                    >
                    </button>
                    <button 
                        className={`player-btn player-btn-loop mode-${loopMode}`}
                        onClick={handleLoop}
                        title={loopMode === 0 ? "Nessun loop" : loopMode === 1 ? "Loop playlist" : "Loop canzone"}
                        aria-label="Loop"
                    >
                    </button>
                </div>
            </div>

            {/* Progress Bar */}
            <div className="player-progress-section">
                <input
                    type="range"
                    min="0"
                    max={Math.max(0, duration)}
                    value={currentTime}
                    onChange={handleTimeChange}
                    onMouseUp={handleTimeChangeEnd}
                    onTouchEnd={handleTimeChangeEnd}
                    onPointerUp={handleTimeChangeEnd}
                    className="player-progress-bar"
                />
                <div className="player-time">
                    <span className="player-time-current">{formatTime(currentTime)}</span>
                    <span className="player-time-duration">{formatTime(duration)}</span>
                </div>
            </div>
        </div>
    );
};

export default Player;
