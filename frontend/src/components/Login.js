import { useEffect, useState } from "react";

const Login = (props) => {
    const [usernameOrEmail, setUsernameOrEmail] = useState("");
    const [password, setPassword] = useState("");
    const [errors, setErrors] = useState({
        usernameOrEmail: "",
        password: ""
    });
    const [serverError, setServerError] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    // Imposta il titolo pagina
    useEffect(() => {
        const prev = document.title;
        document.title = "Login";
        return () => { document.title = prev; };
    }, []);

    // Validazione al click: funzione helper
    const validateFields = () => {
        const newErrors = { usernameOrEmail: "", password: "" };

        // Username/email obbligatorio
        if (!usernameOrEmail) {
            newErrors.usernameOrEmail = "Campo obbligatorio";
        } else {
            const usernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            const isValidUsername = usernameRegex.test(usernameOrEmail);
            const isValidEmail = emailRegex.test(usernameOrEmail);
            if (!isValidUsername && !isValidEmail) {
                newErrors.usernameOrEmail = "Inserisci un username valido (3-20 caratteri) o un'email valida";
            }
        }

        // Password obbligatoria
        if (!password) {
            newErrors.password = "Campo obbligatorio";
        }

        setErrors(newErrors);
        const hasErrors = Object.values(newErrors).some(Boolean);
        return { newErrors, hasErrors };
    };

    // Chiamata al submit del form
    // Invia i dati al backend
    const handleSubmit = async (e) => {
        e.preventDefault();
        setServerError("");

        // Valida i campi al click
        const { hasErrors } = validateFields();
        if (hasErrors) {
            setServerError("Correggi gli errori prima di inviare");
            return { success: false, error: "Correggi gli errori prima di inviare" };
        }

        // Determina se è username o email
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const isEmail = emailRegex.test(usernameOrEmail);

        const payload = {
            password: password
        };
        if (isEmail) {
            payload.email = usernameOrEmail;
        } else {
            payload.username = usernameOrEmail;
        }

        try {
            const response = await fetch("/api/login", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json" // Indica che il corpo è JSON
                },
                body: JSON.stringify(payload)
            });

            const data = await response.json();

            if (!response.ok) {
                setServerError(data.error || `Errore HTTP: ${response.status}`);
                return { success: false, error: data.error };
            }

            setUsernameOrEmail("");
            setPassword("");
            setErrors({ usernameOrEmail: "", password: "" });

            if (props.onLoginSuccess && data.success) {
                props.onLoginSuccess(data.data);
            }

            return { success: true, data };

        } catch (error) {
            setServerError(error.message || "Errore di connessione al server");
            return { success: false, error: error.message };
        }
    };

    return (
        <div>
            <form onSubmit={handleSubmit}>
                {/* Username o Email */}
                <div>
                    <label htmlFor="usernameOrEmail">Username o Email:</label>
                    <input
                        type="text"
                        id="usernameOrEmail"
                        value={usernameOrEmail}
                        onChange={(e) => setUsernameOrEmail(e.target.value)}
                        placeholder="Il tuo username o email"
                        autoComplete="username"
                        // required rimosso, validazione solo custom
                    />
                    {errors.usernameOrEmail && <span className="error-message">{errors.usernameOrEmail}</span>}
                </div>

                {/* Password */}
                <div>
                    <label htmlFor="password">Password:</label>
                    <div className="password-input-wrapper">
                        <input
                            type={showPassword ? "text" : "password"}
                            id="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="La tua password"
                            autoComplete="current-password"
                            // required rimosso, validazione solo custom
                        />
                        <button
                            type="button"
                            aria-label={showPassword ? "Nascondi password" : "Mostra password"}
                            className="password-toggle"
                            onClick={() => setShowPassword(!showPassword)}
                        />
                    </div>
                    {errors.password && <span className="error-message">{errors.password}</span>}
                </div>

                {/* Messaggio di errore del server */}
                {serverError && (
                    <div className="server-error-message">
                        {serverError}
                    </div>
                )}

                {/* Submit Button */}
                <button 
                    type="submit"
                    className="no-neon-hover"
                >
                    Accedi
                </button>
            </form>
        </div>
    );
}

export default Login;
