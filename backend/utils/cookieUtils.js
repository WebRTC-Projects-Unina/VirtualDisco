/*
* DIPENDENZE
*/
const jwt = require('jsonwebtoken');
require('dotenv').config();


/*
* CONFIGURAZIONE
*/
const JWT_SECRET = process.env.JWT_SECRET || 'virtualdisco-secret-key';
const JWT_EXPIRATION = process.env.JWT_EXPIRATION || '7d';
const COOKIE_NAME = process.env.COOKIE_NAME || 'auth_token';


/*
* FUNZIONI TOKEN
*/

// Genera JWT token con i dati dell'utente
function generateToken(userData) {
    const payload = {
        userId: userData.userId,
        username: userData.username,
        sessionId: userData.sessionId,
        role: userData.role || 'user',
        iat: Math.floor(Date.now() / 1000) // Issued at
    };
    
    return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRATION });
}


// Verifica e decodifica un JWT token
function verifyToken(token) {
    try {
        return jwt.verify(token, JWT_SECRET);
    } catch (error) {
        console.error('Token verification failed:', error.message);
        return null;
    }
}


/*
* FUNZIONI COOKIE
*/

// Imposta il cookie di autenticazione nella risposta
function setAuthCookie(res, token) {
    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,        // Accessibile solo dal server
        secure: process.env.NODE_ENV === 'production', // HTTPS in produzione
        sameSite: 'strict',    // Protezione CSRF (Cross-Site Request Forgery): solo richieste dallo stesso sito
        maxAge: 7 * 24 * 60 * 60 * 1000  // 7 giorni
    });
}


// Rimuove il cookie di autenticazione
function clearAuthCookie(res) {
    res.clearCookie(COOKIE_NAME, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production', // HTTPS in produzione
        sameSite: 'strict'
    });
}


// Estrae il token dal cookie della richiesta
function getTokenFromCookie(req) {
    return req.cookies ? req.cookies[COOKIE_NAME] : null;
}


/*
* MIDDLEWARE
*/

// Middleware obbligatorio: verifica autenticazione tramite cookie
function authenticateRequest(req, res, next) {
    const token = getTokenFromCookie(req);
    
    if (!token) {
        return res.status(401).json({ success: false, error: 'Non autenticato' });
    }
    
    const decoded = verifyToken(token);
    
    if (!decoded) {
        clearAuthCookie(res);
        return res.status(401).json({ success: false, error: 'Token non valido o scaduto' });
    }
    
    req.user = decoded;
    next();
}


// Middleware opzionale: verifica autenticazione se presente
function optionalAuthentication(req, res, next) {
    const token = getTokenFromCookie(req);
    
    if (token) {
        const decoded = verifyToken(token);
        if (decoded) {
            req.user = decoded;
        }
    }
    
    next();
}


/*
* EXPORT
*/
module.exports = {
    generateToken,
    verifyToken,
    setAuthCookie,
    clearAuthCookie,
    getTokenFromCookie,
    authenticateRequest,
    optionalAuthentication,
    JWT_SECRET,
    COOKIE_NAME
};
