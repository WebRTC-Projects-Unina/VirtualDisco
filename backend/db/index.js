/*
* DIPENDENZE
*/
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
require('dotenv').config();


/*
* CONFIGURAZIONE DATABASE
*/
// Variabili di ambiente per la configurazione del database
// Se assenti, vengono usati i valori di default
const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = process.env.DB_PORT || 3006;
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'virtualdisco';


/*
* CONNECTION POOL
*/
const pool = mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});


/*
* CONNESSIONE AL DATABASE
*/
async function connect() {
    try {
        const connection = await pool.getConnection();
        console.log('Connected to MySQL database');
        connection.release();
    } catch (error) {
        console.error('Database connection error:', error.message);
        throw error;
    }
}


/*
* CRUD USERS
*/
async function createUser(userData) {
    const { username, email, password, firstname, lastname, profile_picture = null } = userData;
    
    try {
        const [result] = await pool.execute(
            'INSERT INTO users (username, email, password, firstname, lastname, profile_picture) VALUES (?, ?, ?, ?, ?, ?)',
            [username, email, password, firstname, lastname, profile_picture]
        );
        
        return {
            id: result.insertId, // Restituisci l'ID generato (auto increment del db)
            username,
            email,
            firstname,
            lastname,
            profile_picture,
            create_time: new Date()
        };
    } catch (error) {
        console.error('Error creating user:', error);
        throw error;
    }
}

async function getUserById(userId) {
    try {
        const [rows] = await pool.execute(
            'SELECT id, username, email, firstname, lastname, profile_picture, create_time FROM users WHERE id = ?',
            [userId]
        );
        
        return rows.length > 0 ? rows[0] : null;
    } catch (error) {
        console.error('Error getting user by ID:', error);
        throw error;
    }
}

async function getUserByEmail(email) {
    try {
        const [rows] = await pool.execute(
            'SELECT id, username, email, password, firstname, lastname, profile_picture, create_time FROM users WHERE email = ?',
            [email]
        );
        
        return rows.length > 0 ? rows[0] : null;
    } catch (error) {
        console.error('Error getting user by email:', error);
        throw error;
    }
}

async function getUserByUsername(username) {
    try {
        const [rows] = await pool.execute(
            'SELECT id, username, email, password, firstname, lastname, profile_picture, create_time FROM users WHERE username = ?',
            [username]
        );
        
        return rows.length > 0 ? rows[0] : null;
    } catch (error) {
        console.error('Error getting user by username:', error);
        throw error;
    }
}

async function updateUser(userId, updateData) {
    const allowedFields = ['username', 'email', 'password', 'firstname', 'lastname', 'birthdate', 'profile_picture'];
    const fields = Object.keys(updateData).filter(key => allowedFields.includes(key)); // Filtra solo i campi consentiti
    
    if (fields.length === 0) {
        throw new Error('No valid fields to update');
    }
    
    const setClause = fields.map(field => `${field} = ?`).join(', '); //  Clausola SET dinamica in base ai campi forniti
    const values = fields.map(field => updateData[field]); // Valori corrispondenti
    values.push(userId);
    
    try {
        const [result] = await pool.execute(
            `UPDATE users SET ${setClause} WHERE id = ?`,
            values
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error updating user:', error);
        throw error;
    }
}

async function updateSessionToken(userId, sessionToken) {
    try {
        const [result] = await pool.execute(
            'UPDATE users SET session_token = ?, session_created_at = NOW() WHERE id = ?',
            [sessionToken, userId]
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error updating session token:', error);
        throw error;
    }
}

async function deleteUser(userId) {
    try {
        const [result] = await pool.execute(
            'DELETE FROM users WHERE id = ?',
            [userId]
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error deleting user:', error);
        throw error;
    }
}


/*
* CRUD JAMS
*/
async function createJam(jamData) {
    const { title, host_user_id, passkey, socket_id } = jamData;
    
    try {
        // Hash passkey with bcryptjs (10 salt rounds, same as password)
        const passkey_hash = await bcrypt.hash(passkey, 10);
        
        // Lascia al DB generare la chiave primaria (AUTO_INCREMENT) e salva socket_id
        const [result] = await pool.execute(
            'INSERT INTO jams (socket_id, name, created_by, passkey, created_at, started_at) VALUES (?, ?, ?, ?, NOW(), NOW())',
            [socket_id, title, host_user_id, passkey_hash]
        );
        
        return {
            id: result.insertId,
            name: title,
            created_by: host_user_id,
            passkey: passkey_hash,
            socket_id,
            created_at: new Date(),
            started_at: new Date()
        };
    } catch (error) {
        console.error('Error creating jam:', error);
        throw error;
    }
}

async function getJamById(jamId) {
    try {
        const [rows] = await pool.execute(
            'SELECT id, socket_id, name as title, created_by as host_user_id, passkey as passkey_hash, created_at FROM jams WHERE id = ?',
            [jamId]
        );
        
        return rows.length > 0 ? rows[0] : null;
    } catch (error) {
        console.error('Error getting jam by ID:', error);
        throw error;
    }
}

async function getJamBySocketId(socketId) {
    try {
        const [rows] = await pool.execute(
            'SELECT id, socket_id, name as title, created_by as host_user_id, passkey as passkey_hash, created_at FROM jams WHERE socket_id = ?',
            [socketId]
        );
        return rows.length > 0 ? rows[0] : null;
    } catch (error) {
        console.error('Error getting jam by socket_id:', error);
        throw error;
    }
}

async function validateJamPasskey(jamId, plaintext_passkey) {
    try {
        const jam = await getJamById(jamId);
        if (!jam) return false;
        
        // Compare plaintext passkey with stored bcrypt hash
        const isValid = await bcrypt.compare(plaintext_passkey, jam.passkey_hash);
        return isValid;
    } catch (error) {
        console.error('Error validating jam passkey:', error);
        throw error;
    }
}

async function getJamsByUserId(userId) {
    try {
        const [rows] = await pool.execute(
            `SELECT DISTINCT j.id, j.socket_id, j.name as title, j.created_by as host_user_id, j.created_at 
             FROM jams j 
             JOIN jam_sessions js ON j.id = js.jam_id 
             WHERE js.user_id = ?
             ORDER BY j.created_at DESC`,
            [userId]
        );
        
        return rows;
    } catch (error) {
        console.error('Error getting jams by user:', error);
        throw error;
    }
}

async function deleteJam(jamId) {
    try {
        // Hard delete: remove all sessions first (foreign key constraint)
        await pool.execute('DELETE FROM jam_sessions WHERE jam_id = ?', [jamId]);
        
        // Delete jam record
        const [result] = await pool.execute(
            'DELETE FROM jams WHERE id = ?',
            [jamId]
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error deleting jam:', error);
        throw error;
    }
}

async function closeJam(jamId) {
    try {
        // Deactivate all active sessions and set left_at
        await deactivateJamMembers(jamId);
        
        // Close jam: set ended_at timestamp
        const [result] = await pool.execute(
            'UPDATE jams SET ended_at = NOW() WHERE id = ?',
            [jamId]
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error closing jam:', error);
        throw error;
    }
}


/*
* CRUD JAM_SESSIONS
*/
async function addJamMember(jamId, userId, role = 'guest') {
    try {
        const [result] = await pool.execute(
            `INSERT INTO jam_sessions (jam_id, user_id, role, is_active, joined_at) 
             VALUES (?, ?, ?, 1, NOW())
             ON DUPLICATE KEY UPDATE 
             role = VALUES(role), 
             is_active = 1, 
             joined_at = NOW()`,
            [jamId, userId, role]
        );
        
        return {
            jam_id: jamId,
            user_id: userId,
            role,
            is_active: 1,
            joined_at: new Date()
        };
    } catch (error) {
        console.error('Error adding jam member:', error);
        throw error;
    }
}

async function removeJamMember(jamId, userId) {
    try {
        // Deactivate session and set left_at timestamp (preserve history)
        const [result] = await pool.execute(
            'UPDATE jam_sessions SET is_active = 0, left_at = NOW() WHERE jam_id = ? AND user_id = ?',
            [jamId, userId]
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error removing jam member:', error);
        throw error;
    }
}

async function getJamMembers(jamId) {
    try {
        const [rows] = await pool.execute(
            `SELECT js.jam_id, js.user_id, js.role, js.joined_at,
                    u.username, u.profile_picture
             FROM jam_sessions js
             JOIN users u ON js.user_id = u.id
             WHERE js.jam_id = ?
             ORDER BY js.joined_at ASC`,
            [jamId]
        );
        
        return rows;
    } catch (error) {
        console.error('Error getting jam members:', error);
        throw error;
    }
}

async function getJamMemberCount(jamId) {
    try {
        const [rows] = await pool.execute(
            'SELECT COUNT(*) as count FROM jam_sessions WHERE jam_id = ?',
            [jamId]
        );
        
        return rows[0].count;
    } catch (error) {
        console.error('Error getting jam member count:', error);
        throw error;
    }
}

async function getUserJamRole(jamId, userId) {
    try {
        const [rows] = await pool.execute(
            'SELECT role FROM jam_sessions WHERE jam_id = ? AND user_id = ?',
            [jamId, userId]
        );
        
        return rows.length > 0 ? rows[0].role : null;
    } catch (error) {
        console.error('Error getting user jam role:', error);
        throw error;
    }
}

// Aggiorna il ruolo di un membro in una jam (es. promote guest -> host)
async function updateJamMemberRole(jamId, userId, newRole) {
    try {
        const [result] = await pool.execute(
            'UPDATE jam_sessions SET role = ? WHERE jam_id = ? AND user_id = ?',
            [newRole, jamId, userId]
        );
        
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error updating jam member role:', error);
        throw error;
    }
}

async function deactivateJamMembers(jamId) {
    try {
        // Disattiva tutte le sessioni attive della jam
        const [result] = await pool.execute(
            'UPDATE jam_sessions SET is_active = 0, left_at = NOW() WHERE jam_id = ? AND is_active = 1',
            [jamId]
        );
        
        return result.affectedRows;
    } catch (error) {
        console.error('Error deactivating jam members:', error);
        throw error;
    }
}


/*
 * CRUD MESSAGES
 */
// Crea e salva un nuovo messaggio nella tabella messages
async function createMessage(messageData) {
    const { jam_id, user_id, content, message_type = 'text' } = messageData;

    try {
        const [result] = await pool.execute(
            'INSERT INTO messages (jam_id, user_id, content, message_type) VALUES (?, ?, ?, ?)',
            [jam_id, user_id, content, message_type]
        );
        // Recupera il messaggio appena inserito (con created_at)
        const [rows] = await pool.execute(
            'SELECT * FROM messages WHERE id = ?',
            [result.insertId]
        );
        return rows[0];
    } catch (error) {
        console.error('Error creating message:', error);
        throw error;
    }
}

// Ottiene tutti i messaggi di una jam ordinati per data
async function getMessagesByJamId(jam_id) {
    try {
        const [rows] = await pool.execute(
            `SELECT m.*, u.username, u.profile_picture
                FROM messages m
                JOIN users u ON m.user_id = u.id
                WHERE m.jam_id = ?
                ORDER BY m.created_at ASC`,
            [jam_id]
        );
        return rows;
    } catch (error) {
        console.error('Error getting messages by jam_id:', error);
        throw error;
    }
}

// Ottiene un singolo messaggio per id
async function getMessageById(id) {
    try {
        const [rows] = await pool.execute(
            'SELECT * FROM messages WHERE id = ?',
            [id]
        );
        return rows.length > 0 ? rows[0] : null;
    } catch (error) {
        console.error('Error getting message by id:', error);
        throw error;
    }
}

// Aggiorna il contenuto di un messaggio
async function updateMessage(id, updateData) {
    const allowedFields = ['content', 'message_type'];
    const fields = Object.keys(updateData).filter(key => allowedFields.includes(key));
    if (fields.length === 0) throw new Error('No valid fields to update');
    const setClause = fields.map(field => `${field} = ?`).join(', ');
    const values = fields.map(field => updateData[field]);
    values.push(id);
    try {
        const [result] = await pool.execute(
            `UPDATE messages SET ${setClause} WHERE id = ?`,
            values
        );
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error updating message:', error);
        throw error;
    }
}

// Elimina un messaggio
async function deleteMessage(id) {
    try {
        const [result] = await pool.execute(
            'DELETE FROM messages WHERE id = ?',
            [id]
        );
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Error deleting message:', error);
        throw error;
    }
}


/*
* EXPORT
*/
module.exports = {
    pool,
    connect,
    createUser,
    getUserById,
    getUserByEmail,
    getUserByUsername,
    updateUser,
    updateSessionToken,
    deleteUser,
    createJam,
    getJamById,
    getJamBySocketId,
    validateJamPasskey,
    getJamsByUserId,
    closeJam,
    deleteJam,
    addJamMember,
    removeJamMember,
    getJamMembers,
    getJamMemberCount,
    getUserJamRole,
    deactivateJamMembers,
    updateJamMemberRole,
    createMessage,
    getMessagesByJamId,
    getMessageById,
    updateMessage,
    deleteMessage
};