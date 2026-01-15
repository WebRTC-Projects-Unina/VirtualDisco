import { useEffect, useState, useRef } from "react";
import { MdCameraAlt } from "react-icons/md";

const Registration = (props) => {
    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [firstname, setFirstname] = useState("");
    const [lastname, setLastname] = useState("");
    const [profilePicture, setProfilePicture] = useState(null);
    const [profilePicturePreview, setProfilePicturePreview] = useState(null);
    const [formSubmitted, setFormSubmitted] = useState(false);
    const [touchedFields, setTouchedFields] = useState({
        username: false,
        email: false,
        password: false,
        firstname: false,
        lastname: false,
    });
    const fileInputRef = useRef(null);
    const [errors, setErrors] = useState({
        username: "",
        email: "",
        password: "",
        firstname: "",
        lastname: "",
    });
    const [serverError, setServerError] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    // Imposta il titolo pagina
    useEffect(() => {
        const prev = document.title;
        document.title = "Registrazione";
        return () => {
            document.title = prev;
        };
    }, []);


    // Validazione dei campi
    useEffect(() => {
        // Si attiva dopo il primo submit O se almeno un campo è stato toccato
        if (!formSubmitted && !Object.values(touchedFields).some(t => t)) return;

        const validate = async () => {
            const newErrors = {};

            // Username (valida solo se toccato o form submitted)
            if (touchedFields.username || formSubmitted) {
                if (!username) {
                newErrors.username = "Campo obbligatorio";
            } else {
                const usernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
                if (!usernameRegex.test(username)) {
                    newErrors.username = "Username: 3-20 caratteri, solo lettere, numeri e underscore";
                } else {
                    // Verifica async se già esiste
                    try {
                        // Parametro nell'URL come previsto dalla GET, encodato come URI
                        const res = await fetch(`/api/check-username?username=${encodeURIComponent(username)}`);
                        const data = await res.json();
                        if (data.exists) newErrors.username = "Username già in uso";
                    } catch (e) { /* ignora errori di rete */ }
                }
            }
            }

            // Email (valida solo se toccato o form submitted)
            if (touchedFields.email || formSubmitted) {
                if (!email) {
                newErrors.email = "Campo obbligatorio";
            } else {
                const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                if (!emailRegex.test(email)) {
                    newErrors.email = "Email non valida";
                } else {
                    // Verifica async se già esiste
                    try {
                        const res = await fetch(`/api/check-email?email=${encodeURIComponent(email)}`);
                        const data = await res.json();
                        if (data.exists) newErrors.email = "Email già registrata";
                    } catch (e) { /* ignora errori di rete */ }
                }
            }
            }

            // Password (valida solo se toccato o form submitted)
            if (touchedFields.password || formSubmitted) {
                if (!password) {
                newErrors.password = "Campo obbligatorio";
            } else {
                const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]).{8,}$/;
                newErrors.password = passwordRegex.test(password)
                    ? ""
                    : "Password: min 8 caratteri, 1 maiuscola, 1 minuscola, 1 numero, 1 carattere speciale";
            }
            }

            // Firstname (valida solo se toccato o form submitted)
            if (touchedFields.firstname || formSubmitted) {
                if (!firstname) {
                newErrors.firstname = "Campo obbligatorio";
            } else {
                const firstnameRegex = /^[a-zA-Z\s]{2,50}$/;
                newErrors.firstname = firstnameRegex.test(firstname)
                    ? ""
                    : "Nome non valido (solo lettere, min 2)";
            }
            }

            // Lastname (valida solo se toccato o form submitted)
            if (touchedFields.lastname || formSubmitted) {
                if (!lastname) {
                newErrors.lastname = "Campo obbligatorio";
            } else {
                const lastnameRegex = /^[a-zA-Z\s]{2,50}$/;
                newErrors.lastname = lastnameRegex.test(lastname)
                    ? ""
                    : "Cognome non valido (solo lettere, min 2)";
            }
            }

            setErrors(newErrors);
        };
        validate();
    }, [formSubmitted, touchedFields, username, email, password, firstname, lastname]);

    // Gestione campo toccato
    const handleBlur = (fieldName) => {
        setTouchedFields(prev => ({ ...prev, [fieldName]: true }));
    };

    // Gestione del caricamento del file con preview
    const handleFileChange = (e) => {
        const file = e.target.files[0];
        setProfilePicture(file);

        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                setProfilePicturePreview(event.target.result);
            };
            reader.readAsDataURL(file);
        } else {
            setProfilePicturePreview(null);
        }
    };

    // Elimina file selezionato
    const handleRemoveFile = () => {
        setProfilePicture(null);
        setProfilePicturePreview(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    };

    const validateNow = () => {
        const newErrors = {};

        // Username
        if (!username) {
            newErrors.username = "Campo obbligatorio";
        } else {
            const usernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
            newErrors.username = usernameRegex.test(username)
                ? ""
                : "Username: 3-20 caratteri, solo lettere, numeri e underscore";
        }

        // Email
        if (!email) {
            newErrors.email = "Campo obbligatorio";
        } else {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            newErrors.email = emailRegex.test(email) ? "" : "Email non valida";
        }

        // Password
        if (!password) {
            newErrors.password = "Campo obbligatorio";
        } else {
            const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]).{8,}$/;
            newErrors.password = passwordRegex.test(password)
                ? ""
                : "Password: min 8 caratteri, 1 maiuscola, 1 minuscola, 1 numero, 1 carattere speciale";
        }

        // Firstname
        if (!firstname) {
            newErrors.firstname = "Campo obbligatorio";
        } else {
            const firstnameRegex = /^[a-zA-Z\s]{2,50}$/;
            newErrors.firstname = firstnameRegex.test(firstname)
                ? ""
                : "Nome non valido (solo lettere, min 2)";
        }

        // Lastname
        if (!lastname) {
            newErrors.lastname = "Campo obbligatorio";
        } else {
            const lastnameRegex = /^[a-zA-Z\s]{2,50}$/;
            newErrors.lastname = lastnameRegex.test(lastname)
                ? ""
                : "Cognome non valido (solo lettere, min 2)";
        }

        return newErrors;
    };

    // Submit
    const handleSubmit = async (e) => {
        e.preventDefault();
        setFormSubmitted(true);
        setServerError("");

        // Validazione immediata per decidere se inviare
        const nowErrors = validateNow();
        setErrors(nowErrors);

        const hasErrors = Object.values(nowErrors).some((err) => err);
        if (hasErrors) {
            setServerError("Correggi gli errori prima di inviare");
            return { success: false, error: "Correggi gli errori prima di inviare" };
        }

        try {
            // Upload immagine profilo (opzionale)
            let uploadedFilePath = null;
            if (profilePicture) {
                const formData = new FormData();
                formData.append("profilePicture", profilePicture);
                const uploadResponse = await fetch("/api/upload-image", {
                    method: "POST",
                    body: formData,
                });
                if (!uploadResponse.ok) {
                    throw new Error("Errore nel caricamento dell'immagine");
                }
                const uploadData = await uploadResponse.json();
                uploadedFilePath = uploadData.file.filename;
            }

            // Payload di registrazione
            const payload = {
                username,
                email,
                password: password,
                firstname,
                lastname,
                profilePicture: uploadedFilePath,
            };

            const response = await fetch("/api/register", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });

            const data = await response.json();

            if (!response.ok) {
                setServerError(data.error || `Errore HTTP: ${response.status}`);
                return { success: false, error: data.error };
            }

            // Resetta il form e notifica
            setFormSubmitted(false);
            setTouchedFields({
                username: false,
                email: false,
                password: false,
                firstname: false,
                lastname: false,
            });
            setUsername("");
            setEmail("");
            setPassword("");
            setFirstname("");
            setLastname("");
            setProfilePicture(null);
            setProfilePicturePreview(null);

            props.onRegistrationSuccess?.();
            return { success: true, data };
        } catch (error) {
            if (error.name === "TypeError" && error.message.includes("crypto")) {
                setServerError("Errore: Web Crypto API non disponibile. Usa HTTPS o localhost.");
            } else {
                setServerError(error.message || "Errore di connessione al server");
            }
            return { success: false, error: error.message };
        }
    };

    return (
        <div>
            <form onSubmit={handleSubmit}>
                {/* Username */}
                <div>
                    <label htmlFor="username">Username:</label>
                    <input
                        type="text"
                        id="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        onBlur={() => handleBlur('username')}
                        placeholder="Il tuo username"
                        autoComplete="username"
                    />
                    {errors.username && <span className="error-message">{errors.username}</span>}
                </div>

                {/* Email */}
                <div>
                    <label htmlFor="email">Email:</label>
                    <input
                        type="email"
                        id="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={() => handleBlur('email')}
                        placeholder="La tua email"
                        autoComplete="email"
                    />
                    {errors.email && <span className="error-message">{errors.email}</span>}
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
                            onBlur={() => handleBlur('password')}
                            placeholder="La tua password"
                            autoComplete="new-password"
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

                {/* Firstname */}
                <div>
                    <label htmlFor="firstname">Nome:</label>
                    <input
                        type="text"
                        id="firstname"
                        value={firstname}
                        onChange={(e) => setFirstname(e.target.value)}
                        onBlur={() => handleBlur('firstname')}
                        placeholder="Il tuo nome"
                        autoComplete="given-name"
                    />
                    {errors.firstname && <span className="error-message">{errors.firstname}</span>}
                </div>

                {/* Lastname */}
                <div>
                    <label htmlFor="lastname">Cognome:</label>
                    <input
                        type="text"
                        id="lastname"
                        value={lastname}
                        onChange={(e) => setLastname(e.target.value)}
                        onBlur={() => handleBlur('lastname')}
                        placeholder="Il tuo cognome"
                        autoComplete="family-name"
                    />
                    {errors.lastname && <span className="error-message">{errors.lastname}</span>}
                </div>

                {/* Profile Picture */}
                <div>
                    <label htmlFor="profilePicture">Foto Profilo:</label>
                    <input
                        ref={fileInputRef}
                        type="file"
                        id="profilePicture"
                        accept="image/*"
                        onChange={handleFileChange}
                        className="profile-picture-input"
                    />

                    <div className="profile-picture-container">
                        {/* Container circolare della foto */}
                        <div className="profile-picture-circle-wrapper">
                            {profilePicturePreview ? (
                                <div
                                    className="profile-picture-image-wrapper"
                                    onClick={() => fileInputRef.current.click()}
                                >
                                    <img
                                        src={profilePicturePreview}
                                        alt="Anteprima profilo"
                                        className="profile-picture-image"
                                    />

                                    {/* Overlay con icona al hover */}
                                    <div className="profile-picture-overlay">
                                        <MdCameraAlt size={40} color="white" />
                                    </div>
                                </div>
                            ) : (
                                <div
                                    className="profile-picture-placeholder"
                                    onClick={() => fileInputRef.current.click()}
                                    title="Clicca per selezionare una foto"
                                >
                                    <MdCameraAlt size={40} color="#999" />
                                </div>
                            )}

                            {/* Pulsante X per eliminare */}
                            {profilePicturePreview && (
                                <button
                                    type="button"
                                    className="profile-picture-remove-btn"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleRemoveFile();
                                    }}
                                    title="Rimuovi foto"
                                >
                                    ✕
                                </button>
                            )}
                        </div>

                        {/* Testo a destra */}
                        <div className="profile-picture-text-wrapper">
                            <span
                                className={`profile-picture-text ${
                                    profilePicturePreview
                                        ? "profile-picture-text--selected"
                                        : "profile-picture-text--empty"
                                }`}
                            >
                                {profilePicturePreview
                                    ? profilePicture?.name || "Foto selezionata"
                                    : "Nessuna foto selezionata..."}
                            </span>
                        </div>
                    </div>
                </div>

                <div className="profile-picture-spacer"></div>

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
                    disabled={
                        !!(
                            errors.username ||
                            errors.email ||
                            errors.password ||
                            errors.firstname ||
                            errors.lastname ||
                            errors.birthdate
                        )
                    }
                >
                    Registrati
                </button>
            </form>
        </div>
    );
};

export default Registration;