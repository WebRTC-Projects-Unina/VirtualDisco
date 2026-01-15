import React from "react";

const Footer = () => {
	const year = new Date().getFullYear(); // Anno corrente per il copyright
	
	return (
		<footer className="footer site-footer">
			<div className="footer-inner">
				<div className="footer-top">
					<div className="footer-brand">
						<div className="brand-title">Virtual Disco</div>
						<div className="brand-tagline">Potenzia la tua musica</div>
					</div>

					<div className="footer-columns">
						<section className="footer-section">
							<h4>Accordo di servizio</h4>
							<ul className="footer-links">
								<li><a href="#terms">Termini e condizioni</a></li>
								<li><a href="#subscription-terms">Termini di abbonamento</a></li>
							</ul>
						</section>

						<section className="footer-section">
							<h4>Aiuto</h4>
							<ul className="footer-links">
								<li><a href="#contact">Contattaci</a></li>
								<li><a href="#cancel">Annulla iscrizione</a></li>
							</ul>
						</section>

						<section className="footer-section">
							<h4>Informazioni legali</h4>
							<ul className="footer-links">
								<li><a href="#privacy">Politica sulla privacy</a></li>
								<li><a href="#about">Chi siamo</a></li>
								<li><a href="#user-agreement">Accordo utente</a></li>
							</ul>
						</section>
					</div>
				</div>

				<div className="footer-bottom">
					<div className="copyright">
						© {year} Virtual Disco. Tutti i diritti riservati.
						<span className="divider">•</span>
						<a className="privacy-link" href="#privacy-policy">Privacy Policy</a>
					</div>
				</div>
			</div>
		</footer>
	);
};

export default Footer;

