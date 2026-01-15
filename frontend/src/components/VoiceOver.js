// /opt/janus/bin/janus per avviare il server Janus localmente

import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle } from "react";
import { FaMicrophone, FaMicrophoneSlash, FaVolumeUp, FaVolumeMute } from "react-icons/fa";
import Janus from "janus-gateway";
import adapter from "webrtc-adapter";

// Endpoint Janus usati dal frontend:
// - API HTTP (default): "http://localhost:8088/janus" (porta 8088 è la porta HTTP/REST di Janus)
// - Docker / WebSocket: "ws://localhost:8989" (usato quando Janus è esposto via WebSocket)
// - TLS/produzione: usare "wss://<host>:8989"
// const JANUS_SERVER = "http://localhost:8088/janus"; o l'IP aperto sulla LAN
const JANUS_SERVER = "http://192.168.1.13:8088/janus"; // IP locale, porta per server HTTP
const DISPLAY_NAME = "Utente";

const stringToIntegerHash = (str) => {
  if (!str) return 1234;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; 
  }
  return Math.abs(hash); 
};

const VoiceOver = forwardRef(({ 
  roomId, 
  displayName = DISPLAY_NAME, 
  janusServer = JANUS_SERVER,
  role = 'guest' 
}, ref) => {
  
  const [micEnabled, setMicEnabled] = useState(false); 
  const [guestAudioEnabled, setGuestAudioEnabled] = useState(false); 
  const [isJoined, setIsJoined] = useState(false);
  const [error, setError] = useState(null);

  const janusRef = useRef(null);
  const pluginRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const mountedRef = useRef(true);
  
  // Hash ID stanza
  const numericRoomId = useRef(stringToIntegerHash(roomId)).current;

  // --- LIFECYCLE ---
  useEffect(() => {
    mountedRef.current = true;
    console.log("[VoiceOver] Mounting...");

    Janus.init({
      debug: "all",
      // FIX PER ESLINT: Ignoriamo la regola hooks qui perché questa non è una React Hook
      // eslint-disable-next-line react-hooks/rules-of-hooks
      dependencies: Janus.useDefaultDependencies({ adapter: adapter }),
      callback: () => {
        if (!mountedRef.current) return;
        if (!Janus.isWebrtcSupported()) {
          setError("WebRTC non supportato.");
          return;
        }
        createJanusSession();
      }
    });

    return () => {
      console.log("[VoiceOver] Unmounting & Cleanup...");
      mountedRef.current = false;
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(t => t.stop());
      }
      if (janusRef.current) {
        janusRef.current.destroy();
        janusRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); 

  // --- SYNC UI -> AUDIO TAG ---
  useEffect(() => {
    // Logica specifica per il Guest
    if (role === 'guest' && remoteAudioRef.current) {
      
      // 1. Gestione Muto
      remoteAudioRef.current.muted = !guestAudioEnabled;
      
      // 2. Gestione Play / AudioContext
      if (guestAudioEnabled) {
        // Correzione per Chrome: riprendi AudioContext se sospeso
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
            const audioCtx = new AudioContext();
            if (audioCtx.state === 'suspended') {
                audioCtx.resume().then(() => console.log("AudioContext resumed!"));
            }
        }

        remoteAudioRef.current.play()
          .then(() => console.log("Riproduzione audio avviata con successo"))
          .catch(e => console.warn("Autoplay bloccato o stream non pronto:", e));
      }
    }
  }, [guestAudioEnabled, role]);

  function createJanusSession() {
    const janus = new Janus({
      server: janusServer,
      success: () => {
        if (!mountedRef.current) return;
        janusRef.current = janus;
        attachPlugin();
      },
      error: (err) => {
        console.error("Janus connection error:", err);
        setError("Errore connessione Janus");
      },
    });
  }

  function attachPlugin() {
    if (!janusRef.current) return;

    janusRef.current.attach({
      plugin: "janus.plugin.audiobridge",
      opaqueId: "voiceover-" + Janus.randomString(12),
      success: (pluginHandle) => {
        if (!mountedRef.current) return;
        pluginRef.current = pluginHandle;
        console.log("Plugin attached! ID:", pluginHandle.getId());
        
        if (role === 'host') {
            // Host crea ed entra
            pluginHandle.send({ 
                message: { request: "create", room: numericRoomId, sampling_rate: 48000 },
                success: () => joinAsHostMuted(pluginHandle),
                error: () => joinAsHostMuted(pluginHandle)
            });
        } else {
            // Guest entra solo
            joinAsListener(pluginHandle);
        }
      },
      error: (err) => console.error("Errore attach plugin", err),
      onmessage: (msg, jsep) => {
        const event = msg["audiobridge"];
        if (event === "joined") {
            console.log(`Joined room ${msg["room"]}!`);
            setIsJoined(true);
            // Host entra sempre mutato lato logico server
            if (role === 'host') setMicEnabled(false); 
        }
        if (jsep) {
          pluginRef.current.handleRemoteJsep({ jsep: jsep });
        }
      },
      onremotestream: (stream) => {
        console.log("!!! STREAM AUDIO REMOTO RICEVUTO !!!", stream);
        
        if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = stream;
            
            // Se NON sono guest, play immediato
            if (role !== 'guest') {
                remoteAudioRef.current.play().catch(e => console.warn("Autoplay host blocked:", e));
            } else {
                // Se sono guest ed ero già abilitato, ri-forzo il play
                 if(guestAudioEnabled) remoteAudioRef.current.play();
            }
        }
      }
    });
  }

  async function joinAsHostMuted(handle) {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        localStreamRef.current = stream;
        handle.createOffer({
            media: { audio: true, video: false },
            success: (jsep) => {
                const publish = { request: "join", room: numericRoomId, display: displayName, muted: true };
                handle.send({ message: publish, jsep: jsep });
            },
            error: (err) => console.error("WebRTC offer error:", err)
        });
    } catch (e) {
        console.error("Mic denied:", e);
        setError("Microfono negato");
    }
  }

  function joinAsListener(handle) {
    handle.createOffer({
        media: { audioRecv: true, audioSend: false, video: false },
        success: (jsep) => {
            const request = { request: "join", room: numericRoomId, display: displayName, muted: true };
            handle.send({ message: request, jsep: jsep });
        },
        error: (err) => console.error("Listener join error:", err)
    });
  }

  // --- ACTIONS ---
  function toggleHostMic() {
    if (!pluginRef.current || role !== 'host' || !isJoined) return;
    const wantMuted = micEnabled; // Logica inversa UI vs Janus
    pluginRef.current.send({
        message: { request: "configure", muted: wantMuted },
        success: () => setMicEnabled(!micEnabled)
    });
  }

  function toggleGuestSpeaker() {
    if (guestAudioEnabled) {
        if (window.confirm("Vuoi disattivare l'audio della stanza?")) {
            setGuestAudioEnabled(false);
        }
    } else {
        if (window.confirm("Vuoi abilitare l'ascolto della stanza?")) {
            setGuestAudioEnabled(true);
        }
    }
  }

  const handleMainAction = () => {
    role === 'host' ? toggleHostMic() : toggleGuestSpeaker();
  };

  useImperativeHandle(ref, () => ({
    toggle: handleMainAction,
    isEnabled: () => (role === 'host' ? micEnabled : guestAudioEnabled)
  }));

  // --- RENDER ---
  return (
    <div className="voiceover-wrapper" style={{display:'flex', gap:'10px', alignItems:'center'}}>
      {error && <div style={{color:'red', fontSize:'12px'}}>{error}</div>}
    </div>
  );
});

// Memo aiuta a prevenire rerender inutili se le props non cambiano
// i parametri di confronto sono roomId, role, janusServer
// servono a prevenire riconnessioni inutili a Janus
// è con quei parametri che si identifica una "sessione" diversa
export default React.memo(VoiceOver, (prev, next) => {
    return prev.roomId === next.roomId && 
           prev.role === next.role && 
           prev.janusServer === next.janusServer;
});