import { useEffect, useState } from "react";
import { useNavigate, useLocation } from 'react-router-dom';
import Login from "./Login";
import Registration from "./Registration";

const FormWrapper = ({ onLoginSuccess, initialMode = 'login' }) => {
    const [isLogin, setIsLogin] = useState(initialMode === 'login');
    const navigate = useNavigate();
    const location = useLocation();

    useEffect(() => {
        setIsLogin(initialMode === 'login');
    }, [initialMode]);

    // Intercetta il tasto "indietro" su login/registrazione e manda sempre alla home
    // Tecnica: pusha uno stato fittizio così il primo "indietro" resta nella SPA
    // e possiamo redirezionare all'onboarding.
    useEffect(() => {
        // Aggiunge un entry in cronologia sulla stessa route
        window.history.pushState({ authGuard: true }, '', location.pathname);

        const onPopState = () => { // onpopstate viene chiamato su "indietro"
            navigate('/', { replace: true });
        };
        window.addEventListener('popstate', onPopState); // popstate significa "indietro"
        return () => {
            window.removeEventListener('popstate', onPopState);
        };
    }, [location.pathname, navigate]);

    const handleRegistrationSuccess = () => {
        // Evita di accumulare voci nella cronologia quando si passa a Login
        navigate('/login', { replace: true });
        setIsLogin(true);
    };

    const toggleText = isLogin ? "Registrati" : "Login";
    const togglePrefix = isLogin ? "Non hai un account?" : "Hai già un account?";

    const handleToggle = () => {
        const newPath = isLogin ? '/register' : '/login';
        // Sostituisci la voce corrente per evitare loop nella cronologia
        navigate(newPath, { replace: true });
        setIsLogin(!isLogin);
    };

    return (
        <div className="auth-page">
            <div className="auth-left">
                <div className="auth-left-content">
                    <h1>Virtual Disco</h1>
                    <p>
                        La tua discoteca virtuale per condividere musica, foto e
                        momenti con gli amici in tempo reale. Crea il tuo profilo,
                        partecipa alle stanze e carica i tuoi ricordi: semplice,
                        veloce e divertente.
                    </p>
                    <ul className="auth-bullets">
                        <li>🎵 Upload sicuro dei contenuti multimediali</li>
                        <li>🎤 Stanze live con chat e interazioni</li>
                        <li>👥 Condivisione con amici e familiari</li>
                    </ul>
                </div>
            </div>
            <div className={`auth-right ${isLogin ? 'auth-right--login' : ''}`}>
                <div className="auth-right-content">
                    <div className="auth-header">
                        <h2>{isLogin ? "Accedi" : "Registrati"}</h2>
                        <div className="auth-subnav">
                            {togglePrefix} {" "}
                            <a
                                href="#"
                                className="auth-switch"
                                onClick={(e) => { e.preventDefault(); handleToggle(); }}
                            >
                                {toggleText}
                            </a>
                        </div>
                    </div>

                    <div className="auth-form-container">
                        {isLogin ? (
                            <Login onLoginSuccess={(user) => { onLoginSuccess?.(user); navigate('/', { replace: true }); }} />
                        ) : (
                            <Registration onRegistrationSuccess={handleRegistrationSuccess} />
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default FormWrapper;
