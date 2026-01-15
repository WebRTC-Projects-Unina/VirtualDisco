/*
* DIPENDENZE
*/
import React, { useState, useEffect } from "react";
import ReactDOM from 'react-dom/client';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Dashboard from "./components/Dashboard";
import FormWrapper from "./components/FormWrapper";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import Onboarding from "./components/Onboarding";
import { disconnectSocket, terminateJam } from './utils/clientSocketUtils';


/*
* COMPONENTE PRINCIPALE
*/
function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userData, setUserData] = useState(null);
  const [isLoading, setIsLoading] = useState(true); // Per il caricamento della sessione
  const [isInJam, setIsInJam] = useState(false); // Per tracciare se l'utente è in una jam

  // Al mount, verifica se l'utente ha una sessione valida (cookie)
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const response = await fetch("/api/me", {
          method: "GET",
          credentials: "include" // Importante: invia i cookies
        });

        if (response.ok) { // se ho dei cookies, ripristino la sessione
          const data = await response.json();
          if (data.success && data.data) {
            // Sessione valida: ripristina lo stato
            setUserData(data.data); // i dati sono presi dalla response di /api/me
            setIsAuthenticated(true); // utente autenticato
            console.log("Sessione ripristinata per:", data.data.username);
          }
        }
      } catch (error) {
        console.error("Errore durante il ripristino della sessione:", error);
      } finally {
        setIsLoading(false); // Fine caricamento
      }
    };

    restoreSession();
  }, []); // [] significa "Esegui solo al mount"

  // Globally suppress native validation tooltips ("Compila questo campo") and clear custom validity on input
  useEffect(() => {
    const onInvalid = (e) => {
      try {
        if (e && e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
          e.preventDefault();
          if (typeof e.target.setCustomValidity === 'function') e.target.setCustomValidity('');
        }
      } catch (err) { }
    };
    const onInput = (e) => {
      try { if (e && e.target && typeof e.target.setCustomValidity === 'function') e.target.setCustomValidity(''); } catch (err) { }
    };

    document.addEventListener('invalid', onInvalid, true);
    document.addEventListener('input', onInput, true);

    return () => {
      document.removeEventListener('invalid', onInvalid, true);
      document.removeEventListener('input', onInput, true);
    };
  }, []);

  // Funzione da passare ai componenti di login/register per gestire il login riuscito
  const handleLoginSuccess = (user) => {
    setUserData(user);
    setIsAuthenticated(true);
  };

  // App-level jam state
  const [currentJam, setCurrentJam] = useState(null);
  const [currentJamRole, setCurrentJamRole] = useState(null);

  // Funzione per gestire il logout
  const handleLogout = async () => {
    try {
      await fetch("/api/logout", {
        method: "POST",
        credentials: "include"
      });
    } catch (error) {
      console.error("Errore durante il logout:", error);
    }
    
    setUserData(null);
    setIsAuthenticated(false);
  };

  // Chiamato all'entrata in una jam (dati da Dashboard)
  const handleEnterJam = ({ jam, role }) => {
    setIsInJam(true);
    setCurrentJam(jam);
    setCurrentJamRole(role);
  };

  // Chiamato all'uscita da una jam
  const handleExitJam = () => {
    setIsInJam(false);
    setCurrentJam(null);
    setCurrentJamRole(null);
  };

  // Chiamato per terminare la sessione di jam (host)
  const handleTerminateSession = async () => {
    // Chiedi al server di terminare la jam per tutti (tentativo)
    try {
      if (currentJam && currentJam.id) {
        try {
          await terminateJam({ jamId: currentJam.id });
        } catch (e) {
          console.error('Error terminating jam via socket:', e);
        }
      }
    } catch (e) {
      console.error('Error during terminate flow:', e);
    }

    // Disconnetti socket e resetta lo stato jam; un reload completo rende tutto coerente
    try {
      disconnectSocket();
    } catch (e) {
      console.error('Error disconnecting socket during terminate:', e);
    }
    setIsInJam(false);
    setCurrentJam(null);
    setCurrentJamRole(null);
    // Ricarica per assicurare che tutti i componenti si resettino
    window.location.reload();
  };

  // Mostra un caricamento mentre verifica la sessione
  if (isLoading) {
    return (
      <React.StrictMode>
        <div className="loading-screen">
          <p>Caricamento...</p>
        </div>
      </React.StrictMode>
    );
  }

  return (
    <React.StrictMode>
      <Router> {/* Router principale: gestisce la navigazione tra le pagine */}
        <div className="lines">
          {[...Array(10)].map((_, i) => (
            <div key={i} className="line"></div>
          ))}
        </div>
        <Routes>
          {/* Route per login gestita da React Router  */}
          <Route
            path="/login" 
            element={
              <FormWrapper
                onLoginSuccess={handleLoginSuccess}
                initialMode="login"
              />
            } 
          />
          
          {/* Route per registration */}
          <Route 
            path="/register" 
            element={
              <FormWrapper
                onLoginSuccess={handleLoginSuccess}
                initialMode="register"
              />
            } 
          />
          
          {/* Route principale con navbar, footer e contenuto */}
          <Route 
            path="/*" 
            element={
              <>
                <Navbar
                  isAuthenticated={isAuthenticated}
                  user={userData}
                  onLogout={handleLogout}
                  isInJam={isInJam}
                  currentJamRole={currentJamRole}
                />
                <div className="page-content">
                  {isAuthenticated ? ( // Utente loggato
                    <Dashboard 
                      user={userData} 
                      onEnterJam={handleEnterJam}
                      onExitJam={handleExitJam}
                      onTerminateSession={handleTerminateSession}
                    />
                  ) : ( // Utente non loggato
                    <Onboarding />
                  )}
                </div>
                {!isInJam && <Footer />}
              </>
            } 
          />
        </Routes>
      </Router>
    </React.StrictMode>
  );
}


/*
* CONFIGURAZIONE
*/
const root = ReactDOM.createRoot(document.getElementById('root'));


/*
* RENDERING
*/
root.render(<App />);