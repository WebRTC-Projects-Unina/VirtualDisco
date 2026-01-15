import { useEffect, useMemo, useState, useRef } from "react";
import { BsChatDots } from "react-icons/bs";
import { IoSend, IoArrowDown } from "react-icons/io5";
import { onChatMessage, offChatMessage, sendChatMessage, onInitialMessages, offInitialMessages } from "../utils/clientSocketUtils";

const Chat = ({ user, initialMessages = [] }) => {
    const [messages, setMessages] = useState([]);

    // Se il server ci ha già passato messaggi al join (ack), usali subito per evitare la race
    useEffect(() => {
        if (!Array.isArray(initialMessages) || initialMessages.length === 0) return;
        try {
            const mapped = initialMessages.map(m => ({
                id: m.id,
                userId: m.user_id ?? m.userId,
                username: m.username,
                profile_picture: m.profile_picture,
                text: m.content ?? m.text,
                message_type: m.message_type,
                timestamp: m.created_at ?? m.timestamp
            }));
            setMessages(mapped);
            // Non scorrere automaticamente all'entrata se la chat è chiusa — lo scroll avviene all'apertura.
        } catch (e) {
            console.error('Error applying initialMessages prop to Chat:', e);
        }
    }, [initialMessages]);
    // Chat chiusa di default
    const [isOpen, setIsOpen] = useState(false);
    const [showScrollButton, setShowScrollButton] = useState(false);
    const [newMessage, setNewMessage] = useState("");
    const [unreadCount, setUnreadCount] = useState(0);
    const messagesEndRef = useRef(null);
    const messagesContainerRef = useRef(null);

    const scrollToBottom = (smooth = true) => {
        if (!messagesContainerRef.current) return;
        messagesContainerRef.current.scrollTo({ top: messagesContainerRef.current.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    };

    const handleScroll = () => {
        if (!messagesContainerRef.current) return;
        const { scrollTop, scrollHeight, clientHeight } = messagesContainerRef.current;
        const isNearBottom = scrollHeight - scrollTop - clientHeight < 100;
        setShowScrollButton(!isNearBottom && messages.length > 0);
    };

    const handleSendMessage = () => {
        if (newMessage.trim() === "") return;
        // Usa ack del server per salvare il messaggio; l'UI si aggiorna via jam:message:receive
        sendChatMessage(newMessage).catch(err => {
            console.error('Errore invio messaggio:', err.message || err);
        });
        setNewMessage("");
        // Scroll automatico quando l'utente invia un messaggio
        setTimeout(() => scrollToBottom(), 150);
    };

    const handleKeyDown = (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            handleSendMessage();
        }
    };

    useEffect(() => {
        const handler = (message) => {
            setMessages((prev) => {
                const newMessages = [...prev, message];
                // Se la chat è chiusa, incrementa il contatore dei non letti
                if (!isOpen) {
                    setUnreadCount((c) => c + 1);
                }
                // Scroll automatico se vicino al fondo
                setTimeout(() => {
                    if (messagesContainerRef.current) {
                        const { scrollTop, scrollHeight, clientHeight } = messagesContainerRef.current;
                        const isNearBottom = scrollHeight - scrollTop - clientHeight < 100;
                        if (isNearBottom) {
                            scrollToBottom();
                        }
                    }
                }, 100);
                return newMessages;
            });
        };
        onChatMessage(handler);
        // Carica i messaggi iniziali se forniti al join
        const initHandler = (initialMessages) => {
            if (!Array.isArray(initialMessages)) return;
            const mapped = initialMessages.map(m => ({
                id: m.id,
                userId: m.user_id ?? m.userId,
                username: m.username,
                profile_picture: m.profile_picture,
                text: m.content ?? m.text,
                message_type: m.message_type,
                timestamp: m.created_at ?? m.timestamp
            }));
            setMessages(mapped);
            // Non scorrere automaticamente se ricevi messaggi iniziali mentre la chat è chiusa; lo handle è all'apertura.
        };
        onInitialMessages(initHandler);

        return () => {
            offChatMessage();
            offInitialMessages();
        };
    }, [isOpen]);

    const currentUserId = user?.id ?? user?.userId ?? null;

    const formattedMessages = useMemo(() => {
        return messages.map((msg, idx) => {
            const next = messages[idx + 1];
            const isOwn = currentUserId != null && (msg.userId === currentUserId);
            const isLastInRun = !next || next.userId !== msg.userId;
            
            // Costruisci avatarUrl da profile_picture ricevuto dal server
            let avatarUrl = null;
            if (msg.profile_picture) {
                avatarUrl = `/uploads/profile_images/${msg.profile_picture}`;
            }
            
            return {
                ...msg,
                isOwn,
                isLastInRun,
                avatarUrl
            };
        });
    }, [messages, currentUserId]);

    const formatTime = (t) => {
        try {
            const d = typeof t === "string" || typeof t === "number" ? new Date(t) : t instanceof Date ? t : new Date();
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch {
            return "";
        }
    };

    const Avatar = ({ username, avatarUrl }) => {
        if (avatarUrl) {
            return <img src={avatarUrl} alt={username} className="chat-avatar-img" />;
        }
        const initial = (username || "?").charAt(0).toUpperCase();
        return <div className="chat-avatar-fallback" aria-hidden="true">{initial}</div>;
    };

    // Quando la chat viene aperta, azzera il contatore dei non letti
    useEffect(() => {
        if (isOpen) {
            setUnreadCount(0);
        }
    }, [isOpen]);

    // All'apertura della chat, scorri i messaggi in basso.
    // Lo facciamo solo se la chat è visibile per evitare di scrollare la pagina al mount.
    useEffect(() => {
        if (!isOpen || messages.length === 0) return;
        setTimeout(() => {
            if (messagesContainerRef.current) {
                messagesContainerRef.current.scrollTo({ top: messagesContainerRef.current.scrollHeight, behavior: 'auto' });
            }
        }, 50);
    }, [isOpen, messages.length]);

    return (
        <>
            <div className={`chat-container blur-ready${!isOpen ? ' hidden' : ''}`}>
                <div className="chat">
                    <h3 className="chat-title">Chat Live</h3>

                    <div className="chat-messages" ref={messagesContainerRef} onScroll={handleScroll}>
                        {formattedMessages.map((msg, idx) => (
                            <div
                                key={msg.id || idx}
                                className={`chat-message ${msg.isOwn ? 'own' : 'other'} ${msg.isLastInRun ? 'last-in-run' : ''}`}
                            >
                                <div className="chat-row">
                                    {!msg.isOwn && (
                                        msg.isLastInRun ? (
                                            <div className="chat-avatar">
                                                <Avatar username={msg.username} avatarUrl={msg.avatarUrl} />
                                            </div>
                                        ) : (
                                            <div className="chat-avatar-placeholder"></div>
                                        )
                                    )}
                                    <div className="chat-message-bubble">
                                        {!msg.isOwn && (
                                            <div className="chat-message-user">{msg.username}</div>
                                        )}
                                        <p className="chat-message-text">{msg.text}</p>
                                        <span className="chat-message-time">{formatTime(msg.timestamp)}</span>
                                    </div>
                                </div>
                            </div>
                        ))}
                        <div ref={messagesEndRef} />
                        
                        {showScrollButton && (
                            <button
                                onClick={scrollToBottom}
                                className="chat-scroll-btn"
                                title="Nuovi messaggi"
                            >
                                <IoArrowDown />
                            </button>
                        )}
                    </div>

                    <div className="chat-input-section">
                        <div className="chat-input-wrapper">
                            <input
                                type="text"
                                placeholder="Scrivi un messaggio..."
                                value={newMessage}
                                onChange={(e) => setNewMessage(e.target.value)}
                                onKeyDown={handleKeyDown}
                                className="chat-input"
                            />
                            <button
                                onClick={handleSendMessage}
                                className="chat-send-btn"
                                title="Invia"
                            >
                                <IoSend />
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="chat-toggle-btn-wrapper">
                {unreadCount > 0 && !isOpen && (
                    <span className="chat-unread-badge">{unreadCount}</span>
                )}
                <button 
                    className="chat-toggle-btn"
                    onClick={() => setIsOpen(!isOpen)}
                    title={isOpen ? "Nascondi chat" : "Mostra chat"}
                >
                    <BsChatDots />
                </button>
            </div>
        </>
    );
};

export default Chat;
