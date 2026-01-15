import React, { useEffect, useRef } from "react";

const Onboarding = () => {
	const faviconRef = useRef(null);
	const wrapperRef = useRef(null);

	useEffect(() => {
		const wrapper = wrapperRef.current;
		const favicon = faviconRef.current;
		if (wrapper && favicon) {
			// Avvia la caduta sul wrapper (1.5s)
			wrapper.classList.add('cd-drop');
			setTimeout(() => {
				// Una volta assestato, attendi 300ms e poi avvia la rotazione (4s)
				wrapper.classList.remove('cd-drop');
				setTimeout(() => {
					favicon.classList.add('cd-spin-slowdown');
					setTimeout(() => {
						favicon.classList.remove('cd-spin-slowdown');
					}, 4000);
				}, 300);
			}, 1500);
		}
	}, []);

	const handleEmojiClick = (e) => {
		const el = e.currentTarget;
		// retriggera l'animazione se già in corso
		el.classList.remove('bounce');
		void el.offsetWidth;
		el.classList.add('bounce');
		setTimeout(() => el.classList.remove('bounce'), 350);
	};

	return (
		<main className="onboarding">
			{/* Hero / Intro */}
			<section className="onboarding-hero">
				<div ref={wrapperRef} className="cd-wrapper">
					<img
						ref={faviconRef}
						src="/assets/favicon.png"
						alt="Virtual Disco icon"
						className="onboarding-favicon emoji-item"
						onClick={handleEmojiClick}
						draggable={false}
					/>
				</div>
				<h1 className="hover-underline">Virtual Disco</h1>
				<p className="onboarding-subtitle">
					Ascolto condiviso, chat in tempo reale e stanze moderate.
				</p>
				<div className="onboarding-emoji">
					<span className="emoji-item" onClick={handleEmojiClick}>💿</span>
					<span className="emoji-item" onClick={handleEmojiClick}>✨</span>
					<span className="emoji-item" onClick={handleEmojiClick}>🎧</span>
				</div>
			</section>

			{/* Simultaneous Listening */}
			<section className="onboarding-section">
				<div className="onboarding-text left">
					<h2 className="hover-underline">Ascolto simultaneo</h2>
					<p>
						Aggiungi file audio alla coda: tutto entra in una
						playlist condivisa. La riproduzione è sincronizzata tra tutti i
						partecipanti, con controlli di pausa, riavvolgimento e riordino
						della coda.
					</p>
				</div>
				<div className="onboarding-media right">
					<div className="onboarding-emoji big">
						<span className="emoji-item" onClick={handleEmojiClick}>🎵</span>
						<span className="emoji-item" onClick={handleEmojiClick}>🕺</span>
						<span className="emoji-item" onClick={handleEmojiClick}>💃</span>
					</div>
				</div>
			</section>

			{/* Live Chat */}
			<section className="onboarding-section">
				<div className="onboarding-media left">
					<div className="onboarding-emoji big">
						<span className="emoji-item" onClick={handleEmojiClick}>💬</span>
						<span className="emoji-item" onClick={handleEmojiClick}>⚡</span>
						<span className="emoji-item" onClick={handleEmojiClick}>😄</span>
					</div>
				</div>
				<div className="onboarding-text right">
					<h2 className="hover-underline">Chat in tempo reale</h2>
					<p>
						Commenta la musica con i tuoi amici grazie ai messaggi live.
						Interagisci con la community mentre il player va in onda!
					</p>
				</div>
			</section>

			{/* Room Management */}
			<section className="onboarding-section">
				<div className="onboarding-text left">
					<h2 className="hover-underline">Gestione stanza</h2>
					<p>
						Crea una sessione con titolo e passkey, modera gli ospiti e
						nomina co-amministratori. Termina la sessione quando vuoi: tu sei
						l'host.
					</p>
				</div>
				<div className="onboarding-media right">
					<div className="onboarding-emoji big">
						<span className="emoji-item" onClick={handleEmojiClick}>🛡️</span>
						<span className="emoji-item" onClick={handleEmojiClick}>🔑</span>
						<span className="emoji-item" onClick={handleEmojiClick}>🎚️</span>
					</div>
				</div>
			</section>
		</main>
	);
};

export default Onboarding;