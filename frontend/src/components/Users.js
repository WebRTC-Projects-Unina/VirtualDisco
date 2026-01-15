import { useEffect, useState } from "react";
import { BsPeopleFill } from "react-icons/bs";
import { onUserJoined, onUserLeft, offUserEvents, onMemberPromoted, leaveJam } from "../utils/clientSocketUtils";

const Users = ({ initialUsers = [], currentUserId, currentUserRole = null, currentJamId = null, onExit = null }) => {
    // Inizializza lo stato SOLO una volta all'avvio con le props
    const [users, setUsers] = useState(initialUsers);
    
    const [isOpen, setIsOpen] = useState(false);
    const [expandedUserId, setExpandedUserId] = useState(null);

    // --- RIMOSSO IL useEffect DANNOSO CHE RESETTAVA LO STATO ---
    // Quell'effetto sovrascriveva gli utenti socket (Z) con quelli vecchi (initialUsers)
    // ogni volta che il componente si aggiornava. Non rimetterlo!

    useEffect(() => {
        // === 1. GESTIONE PROMOZIONE (Fix per sparizioni e dati mancanti) ===
        const handleMemberPromoted = (payload) => {
            if (!payload || payload.userId == null) return;
            
            // Convertiamo in stringa per sicurezza nei confronti
            const targetId = String(payload.userId); 
            console.log('[Users] Promozione ricevuta per:', targetId, payload);

            setUsers((prevUsers) => {
                // Cerchiamo se l'utente è nella lista (X vede Y?)
                const index = prevUsers.findIndex(u => String(u.userId) === targetId);

                if (index !== -1) {
                    // CASO A: L'utente c'è già. 
                    // Creiamo una copia e aggiorniamo SOLO lui.
                    // IMPORTANTE: Usando questa logica, gli altri utenti (es. Z) rimangono intatti.
                    const newUsers = [...prevUsers];
                    const existingUser = newUsers[index];
                    
                    newUsers[index] = {
                        ...existingUser,
                        role: 'host',
                        // Se il server manda dati aggiornati nel payload.member, li usiamo
                        ...(payload.member || {})
                    };
                    return newUsers;
                } else {
                    // CASO B: L'utente non c'è (Z non vede Y). Lo aggiungiamo.
                    // Fallback robusti per evitare "Utente" senza nome
                    const memberData = payload.member || {};
                    const newUser = {
                        userId: payload.userId,
                        role: 'host',
                        username: memberData.username || payload.username || 'Host',
                        firstname: memberData.firstname || '',
                        lastname: memberData.lastname || '',
                        profile_picture: memberData.profile_picture || null
                    };
                    return [...prevUsers, newUser];
                }
            });
        };

        // === 2. GESTIONE JOIN (Nuovi utenti) ===
        const handleUserJoined = (user) => {
            if (!user || !user.userId) return;
            setUsers((prev) => {
                // Evita duplicati controllando ID come stringa
                const exists = prev.some(u => String(u.userId) === String(user.userId));
                if (exists) return prev;
                return [...prev, user];
            });
        };

        // === 3. GESTIONE LEAVE (Uscita utenti) ===
        const handleUserLeft = (user) => {
            if (!user || !user.userId) return;
            setUsers((prev) => prev.filter(u => String(u.userId) !== String(user.userId)));
        };

        // Registrazione eventi
        onMemberPromoted(handleMemberPromoted);
        onUserJoined(handleUserJoined);
        onUserLeft(handleUserLeft);

        // Cleanup unico
        return () => {
            offUserEvents();
        };
    }, []);

    const promoteUser = async (userId, username) => {
        if (!currentJamId) return;
        const confirmed = window.confirm(`Sei sicuro di voler promuovere ${username} ad host?`);
        if (!confirmed) return;

        try {
            // Aggiornamento Ottimistico UI (per feedback immediato a X)
            setUsers((prev) => prev.map(u => String(u.userId) === String(userId) ? { ...u, role: 'host' } : u));
            setExpandedUserId(null);

            await fetch(`/api/jams/${currentJamId}/members/${userId}/promote`, {
                method: 'POST',
                credentials: 'include'
            });
        } catch (err) {
            console.error('Errore promoteUser:', err);
            alert('Errore server: ' + err.message);
        }
    };

    const removeUser = async (userId, username) => {
        if (!currentJamId) return;
        const confirmed = window.confirm(`Sei sicuro di voler rimuovere ${username} dalla jam?`);
        if (!confirmed) return;

        try {
            // Aggiornamento Ottimistico UI
            setUsers((prev) => prev.filter(u => String(u.userId) !== String(userId)));
            setExpandedUserId(null);

            await fetch(`/api/jams/${currentJamId}/members/${userId}`, {
                method: 'DELETE',
                credentials: 'include'
            });
        } catch (err) {
            console.error('Errore removeUser:', err);
            alert('Errore server: ' + err.message);
        }
    };

    const toggleExpand = (user) => {
        if (currentUserRole !== 'host') return;
        if (!user || user.role === 'host') return;
        if (String(user.userId) === String(currentUserId)) return;
        setExpandedUserId(prev => prev === user.userId ? null : user.userId);
    };

    // --- RENDER ---
    const Avatar = ({ username, profile_picture }) => {
        if (profile_picture) {
            return <img src={`/uploads/profile_images/${profile_picture}`} alt={username} className="user-avatar-img" />;
        }
        const initial = (username || "?").charAt(0).toUpperCase();
        return <div className="user-avatar-fallback" aria-hidden="true">{initial}</div>;
    };

    return (
        <>
            <div className={`users-container blur-ready${!isOpen ? ' hidden' : ''}`}>
                <div className="users">
                    <h3 className="users-title">Utenti Online ({users.length})</h3>
                    <div className="users-list">
                        {users.map((user) => {
                            const fullName = [user.firstname, user.lastname].filter(Boolean).join(' ');
                            const isCurrentUser = String(user.userId) === String(currentUserId);
                            const isExpanded = expandedUserId === user.userId;
                            const isClickable = (currentUserRole === 'host' && user.role === 'guest' && !isCurrentUser);

                            return (
                                <div
                                    key={user.userId}
                                    className={`user-item ${isCurrentUser ? 'current-user' : ''} ${isExpanded ? 'user-item--expanded' : ''} ${isClickable ? 'user-item--clickable' : ''}`}
                                    onClick={() => isClickable && toggleExpand(user)}
                                >
                                    <div className="user-item-row">
                                        <div className="user-avatar">
                                            <Avatar username={user.username} profile_picture={user.profile_picture} />
                                        </div>
                                        <div className="user-info">
                                            <div className="user-nickname">
                                                {user.username}
                                                {isCurrentUser && <span className="user-you-badge">(Tu)</span>}
                                            </div>
                                            <div className="user-fullname">{fullName}</div>
                                        </div>
                                        <div className={`user-role ${user.role === 'host' ? 'user-role-host' : 'user-role-guest'}`}>
                                            {user.role === 'host' ? 'Host' : 'Guest'}
                                        </div>
                                    </div>

                                    {isExpanded && currentUserRole === 'host' && user.role === 'guest' && !isCurrentUser && (
                                        <div className="user-actions">
                                            <button className="user-promote-btn" onClick={(e) => { e.stopPropagation(); promoteUser(user.userId, user.username); }}>
                                                Rendi host
                                            </button>
                                            <button className="user-delete-btn btn-crimson" onClick={(e) => { e.stopPropagation(); removeUser(user.userId, user.username); }}>
                                                Elimina guest
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <div className="users-footer">
                        <button className="users-exit-btn btn-crimson" onClick={(e) => {
                                e.stopPropagation();
                                if(window.confirm('Vuoi uscire dalla jam?')) {
                                    leaveJam();
                                    if (typeof onExit === 'function') onExit();
                                    else window.location.reload();
                                }
                            }}>
                            Esci dalla jam
                        </button>
                    </div>
                </div>
            </div>

            <button className="users-toggle-btn" onClick={() => setIsOpen(!isOpen)} title="Utenti">
                <BsPeopleFill />
            </button>
        </>
    );
};

export default Users;