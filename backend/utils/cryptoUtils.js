/*
* UTILITÀ CRITTOGRAFIA
* Hash e verifica password con bcrypt
*/

/*
* DIPENDENZE
*/
const bcrypt = require('bcryptjs');


/*
* PARAMETRI
*/

// Variabili di ambiente per la configurazione dei salt rounds
// Se assente, viene usato il valore di default
const SALT_ROUNDS = process.env.SALT_ROUNDS ? parseInt(process.env.SALT_ROUNDS) : 10;

/*
* FUNZIONI
*/
// Hash password con bcrypt (salt integrato)
const hashPassword = async (password) => {
    return await bcrypt.hash(password, SALT_ROUNDS);
};

// Verifica password con hash bcrypt
// Massimo caratteri della password: 72 (limite di bcrypt)
const verifyPassword = async (password, hash) => {
    return await bcrypt.compare(password, hash);
};

module.exports = { hashPassword, verifyPassword };