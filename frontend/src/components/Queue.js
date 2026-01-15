import { useState, useRef } from "react";
import { FaPlus, FaCompactDisc } from 'react-icons/fa';
import { addToQueue } from '../utils/clientSocketUtils';

// Piccolo componente helper che mostra copertina o un'icona disco
const Cover = ({ src, alt, imgClass }) => {
    const [error, setError] = useState(false);
    if (src && !error) {
        return <img src={src} alt={alt} className={imgClass} onError={() => { setError(true); console.log('Queue cover load failed for', alt); }} onLoad={() => setError(false)} />;
    }
    return <div className="queue-item-cover-fallback"><FaCompactDisc /></div>;
};

const Queue = ({ queue, onRemove, onReorder, jamId }) => {
    const [draggedItem, setDraggedItem] = useState(null);
    const [dragOverItem, setDragOverItem] = useState(null);
    const fileInputRef = useRef(null);

    const triggerFileInput = () => {
        if (fileInputRef.current) fileInputRef.current.click();
    };

    const handleFileSelected = async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const form = new FormData();
        form.append('audioFile', f);

        try {
            // Upload sulla route /api/upload-audio del server
            const resp = await fetch('/api/upload-audio', {
                method: 'POST',
                body: form
            });
            const json = await resp.json();
            if (json && json.success && json.file && json.file.url) {
                // Dì al server di aggiungere alla coda della jam
                addToQueue({ jamId, fileUrl: json.file.url, title: f.name });
            } else {
                console.error('Upload failed', json);
                alert('Errore upload file audio');
            }
        } catch (err) {
            console.error('Upload error', err);
            alert('Errore upload file audio');
        } finally {
            e.target.value = '';
        }
    };

    const handleRemove = (id) => {
        onRemove(id);
        console.log(`Traccia rimossa: ID ${id}`);
    };

    const handleDragStart = (e, index) => {
        setDraggedItem(index);
        e.dataTransfer.effectAllowed = "move";
        console.log(`Drag inizio: Traccia #${index + 1} (${queue[index].title})`);
    };

    const handleDragOver = (e, index) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setDragOverItem(index);
    };

    const handleDragLeave = () => {
        setDragOverItem(null);
    };

    const handleDrop = (e, dropIndex) => {
        e.preventDefault();
        
        if (draggedItem === null || draggedItem === dropIndex) {
            setDraggedItem(null);
            setDragOverItem(null);
            return;
        }

        const newQueue = [...queue];
        const draggedSong = newQueue[draggedItem];
        
        console.log(`Drop su indice: ${dropIndex}`);
        console.log(`Da indice: ${draggedItem} → A indice: ${dropIndex}`);
        
        // Rimuovi l'elemento dal suo posto
        newQueue.splice(draggedItem, 1);
        
        // Inserisci l'elemento nel nuovo posto
        const newDropIndex = draggedItem < dropIndex ? dropIndex - 1 : dropIndex;
        newQueue.splice(newDropIndex, 0, draggedSong);
        
        onReorder(newQueue);
        
        console.log(`Nuova coda:`);
        console.table(newQueue.map((song, idx) => ({
            Posizione: idx + 1,
            Titolo: song.title,
            Artista: song.artist
        })));
        
        setDraggedItem(null);
        setDragOverItem(null);
    };

    const handleDragEnd = () => {
        setDraggedItem(null);
        setDragOverItem(null);
    };

    return (
        <div className="queue">
            <div className="queue-header">
                <h3 className="queue-title">Coda</h3>
                <div className="queue-header-actions">
                    {/* Bottone Aggiungi traccia.
                    Triggera fileInputRef che da null passa a click.
                    Ciò fa partire l'inserimento input audio */}
                    <button className="queue-btn queue-btn-add" title="Aggiungi traccia" onClick={triggerFileInput}><FaPlus /></button>
                    <input ref={fileInputRef} type="file" accept="audio/*" style={{ display: 'none' }} onChange={handleFileSelected} />
                </div>
            </div>

            <div className="queue-list">
                {queue.length > 0 ? (
                    queue.map((song, index) => (
                        <div
                            key={song.id}
                            draggable
                            className={`queue-item ${index === 0 ? 'active' : ''} ${draggedItem === index ? 'dragging' : ''} ${dragOverItem === index ? 'drag-over' : ''}`}
                            onDragStart={(e) => handleDragStart(e, index)}
                            onDragOver={(e) => handleDragOver(e, index)}
                            onDragLeave={handleDragLeave}
                            onDrop={(e) => handleDrop(e, index)}
                            onDragEnd={handleDragEnd}
                        >
                            <div className="queue-item-info">
                                <div className="queue-item-cover">
                                    <Cover src={song.cover} alt={song.title} imgClass="queue-item-cover-img" />
                                </div>

                                <div className="queue-item-details">
                                    <div className="queue-item-title">{song.title}</div>
                                    <div className="queue-item-artist">{song.artist || ''}</div>
                                </div>
                                <div className="queue-item-duration">{song.duration || ''}</div>
                            </div>

                            <div className="queue-item-controls">
                                <button
                                    className="queue-btn queue-btn-remove"
                                    onClick={() => handleRemove(song.id)}
                                    title="Rimuovi"
                                >
                                    ✕
                                </button>
                            </div>
                        </div>
                    ))
                ) : (
                    <div className="queue-empty">Nessun brano in coda! Aggiungi il primo cliccando '+' in alto a destra.</div>
                )}
            </div>
        </div>
    );
};

export default Queue; // Esporta il componente Queue per l'uso in altre parti dell'applicazione