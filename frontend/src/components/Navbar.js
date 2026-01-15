import React, { useState, useRef, useEffect } from "react";

import { useNavigate } from 'react-router-dom';

const Navbar = ({ isAuthenticated, user, onLogout, isInJam = false, currentJamRole = null }) => {
	const navigate = useNavigate();
	const avatarRef = useRef(null);
	const dialogRef = useRef(null);
	const faviconRef = useRef(null);
	const [showProfileDialog, setShowProfileDialog] = useState(false);
	const [isClosing, setIsClosing] = useState(false);
	const [dialogPosition, setDialogPosition] = useState({ top: 0, left: 0 });
	const username =
		(user && (user.username || user.firstname || user.email)) ||
		window.localStorage.getItem("username") ||
		null;

	const profilePictureUrl = user?.profile_picture
		? `/uploads/profile_images/${user.profile_picture}`
		: null;
	
	// Iniziale del profilo (fallback se non c'è immagine)
	const profileInitial = (username || "Utente").charAt(0).toUpperCase();

	const handleLogoutClick = () => {
		const confirmLogout = window.confirm("Sei sicuro di voler effettuare il logout?");
		if (!confirmLogout) return;
		setShowProfileDialog(false);
		onLogout?.();
		navigate('/', { replace: true });
	};

	const handleProfileClick = () => {
		setShowProfileDialog(!showProfileDialog);
		setIsClosing(false);
	};

	const handleCloseDialog = (e) => {
		// Chiude se clicca fuori dal dialog (non sul dialog o sui suoi figli)
		if (dialogRef.current && !dialogRef.current.contains(e.target)) {
			setIsClosing(true);
			setTimeout(() => {
				setShowProfileDialog(false);
				setIsClosing(false);
			}, 300);
		}
	};

	useEffect(() => {
		if (showProfileDialog && avatarRef.current) {
			const rect = avatarRef.current.getBoundingClientRect();
			setDialogPosition({
				top: rect.bottom + 10,
				left: rect.left + rect.width / 2 - 100,
			});

			// Listener globale per chiudere il dialog al click fuori
			const handleGlobalClick = (e) => {
				if (dialogRef.current && !dialogRef.current.contains(e.target) && !avatarRef.current.contains(e.target)) {
					setIsClosing(true);
					setTimeout(() => {
						setShowProfileDialog(false);
						setIsClosing(false);
					}, 300);
				}
			};

			document.addEventListener('click', handleGlobalClick);
			return () => document.removeEventListener('click', handleGlobalClick);
		}
	}, [showProfileDialog]);

	const handleLoginClick = () => {
		// Evita di aggiungere una nuova voce in cronologia
		navigate('/login', { replace: true });
	};

	const handleRegisterClick = () => {
		// Evita di aggiungere una nuova voce in cronologia
		navigate('/register', { replace: true });
	};

	const handleFaviconClick = () => {
		if (!faviconRef.current) return;
		const el = faviconRef.current;
		// retriggera l'animazione se già in corso
		el.classList.remove('bounce');
		// forza reflow
		void el.offsetWidth;
		el.classList.add('bounce');
		// cleanup dopo lo scadere dell'animazione
		setTimeout(() => el.classList.remove('bounce'), 350);
	};

	return (
		<header className="navbar">
			<div className="navbar-content">
				<div className="navbar-title">
					<img
						ref={faviconRef}
						src="/assets/favicon.png"
						alt="Virtual Disco icon"
						className="navbar-logo emoji-item"
						onClick={handleFaviconClick}
						draggable={false} /* Evita il trascinamento dell'immagine */
					/>
					<span>VIRTUAL DISCO</span>
				</div>

				<div className="navbar-actions">
					{!isAuthenticated ? (
						<>
							<button className="navbar-btn" onClick={handleLoginClick}>
								Login
							</button>
							<button className="navbar-btn" onClick={handleRegisterClick}>
								Registrati
							</button>
						</>
					) : (
						<>
							<div className="navbar-avatar-wrapper" title={username || "Profilo"} onClick={handleProfileClick} ref={avatarRef}>
								{profilePictureUrl ? (
									<img
										src={profilePictureUrl}
										alt="Foto profilo"
										className="navbar-avatar"
										draggable={false} // Evita il trascinamento dell'immagine
									/>
								) : (
									<div className="navbar-avatar navbar-avatar--fallback" aria-label="Avatar placeholder">
										{profileInitial}
									</div>
								)}
							</div>

							{showProfileDialog && (
								<div className="profile-dialog-overlay" onClick={handleCloseDialog}>
							<div 
								ref={dialogRef} 
								className={`profile-dialog ${isClosing ? 'profile-dialog--closing' : 'profile-dialog--opening'}`}
								style={{
									'--dialog-top': `${dialogPosition.top}px`,
									'--dialog-left': `${dialogPosition.left}px`,
								}}
							>
									<div className="profile-dialog-greeting">
										{/* Vedo se ho il firstname, altrimenti mostro username, altrimenti "utente" */}
										Ciao, {user?.firstname || user?.username || 'Utente'}!
									</div>
								<button type="button" className="navbar-btn navbar-btn--logout" onClick={handleLogoutClick}>
											Logout
										</button>
									</div>
								</div>
							)}
						</>
					)}
				</div>
			</div>
		</header>
	);
};

export default Navbar;