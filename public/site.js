// Comportements communs aux pages : menu mobile, menu Support, filtre des commandes, confirmation.
const burger = document.querySelector('.burger');
const menu = document.getElementById('menu');
const support = document.querySelector('.deroulant');

if (burger) {
    burger.addEventListener('click', () => {
        const ouvert = menu.classList.toggle('ouvert');
        burger.setAttribute('aria-expanded', String(ouvert));
    });
    // Un lien d'ancre vers la même page doit refermer le menu.
    menu.addEventListener('click', (event) => {
        if (event.target.closest('a')) {
            menu.classList.remove('ouvert');
            burger.setAttribute('aria-expanded', 'false');
        }
    });
}
if (support) {
    document.addEventListener('click', (event) => { if (!support.contains(event.target)) support.open = false; });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') support.open = false; });
}

const filtre = document.getElementById('filtre-commandes');
if (filtre) {
    filtre.addEventListener('input', () => {
        const texte = filtre.value.trim().toLowerCase();
        let visibles = 0;
        document.querySelectorAll('.groupe-commandes').forEach(groupe => {
            let dansLeGroupe = 0;
            groupe.querySelectorAll('.commande').forEach(fiche => {
                fiche.hidden = !fiche.textContent.toLowerCase().includes(texte);
                if (!fiche.hidden) dansLeGroupe++;
            });
            groupe.hidden = dansLeGroupe === 0;
            visibles += dansLeGroupe;
        });
        document.getElementById('aucune-commande').hidden = visibles > 0;
    });
}

// Action irréversible : data-confirmer sur le formulaire ou sur le bouton qui l'envoie.
// Fenêtre du site plutôt que confirm() du navigateur ; « Annuler » a le focus, pour qu'Entrée ne supprime rien par erreur.
function demander(question) {
    let fenetre = document.getElementById('confirmation');
    if (!fenetre) {
        fenetre = document.createElement('dialog');
        fenetre.id = 'confirmation';
        fenetre.className = 'fenetre';
        fenetre.setAttribute('aria-labelledby', 'confirmation-titre');
        fenetre.innerHTML = '<form method="dialog"><p class="fenetre-titre" id="confirmation-titre">Confirmer</p><p class="fenetre-texte"></p><div class="fenetre-actions"><button class="btn btn-contour" value="non">Annuler</button><button class="btn btn-danger" value="oui">Confirmer</button></div></form>';
        document.body.append(fenetre);
    }
    fenetre.querySelector('.fenetre-texte').textContent = question;
    fenetre.returnValue = '';
    return new Promise((resolve) => {
        fenetre.addEventListener('close', () => resolve(fenetre.returnValue === 'oui'), { once: true });
        fenetre.showModal();
        fenetre.querySelector('[value="non"]').focus();
    });
}
document.addEventListener('submit', (event) => {
    const formulaire = event.target;
    const bouton = event.submitter;
    const question = bouton?.dataset.confirmer || formulaire.dataset.confirmer;
    if (!question) return;
    if (formulaire.dataset.confirme) { delete formulaire.dataset.confirme; return; }
    event.preventDefault();
    demander(question).then((oui) => {
        if (!oui) return;
        formulaire.dataset.confirme = '1';
        formulaire.requestSubmit(bouton || undefined);
    });
});

// Sommaire des pages longues : la section lue est marquée.
const sommaire = document.querySelector('.sommaire');
if (sommaire && 'IntersectionObserver' in window) {
    const liens = new Map([...sommaire.querySelectorAll('a[href^="#"]')].map(lien => [lien.getAttribute('href').slice(1), lien]));
    const observateur = new IntersectionObserver(entrees => {
        const visible = entrees.find(entree => entree.isIntersecting);
        if (!visible) return;
        liens.forEach(lien => lien.removeAttribute('aria-current'));
        const lien = liens.get(visible.target.id);
        if (lien) lien.setAttribute('aria-current', 'true');
    }, { rootMargin: '-100px 0px -70% 0px' });
    liens.forEach((lien, id) => { const cible = document.getElementById(id); if (cible) observateur.observe(cible); });
}

// Recherche instantanée dans une liste : <input data-filtre-liste="id-de-la-liste">, message vide dans #<id>-vide.
document.querySelectorAll('[data-filtre-liste]').forEach(champ => champ.addEventListener('input', () => {
    const mots = champ.value.trim().toLowerCase();
    const elements = [...document.getElementById(champ.dataset.filtreListe).children];
    elements.forEach(e => { e.hidden = !e.textContent.toLowerCase().includes(mots); });
    const vide = document.getElementById(`${champ.dataset.filtreListe}-vide`);
    if (vide) vide.hidden = elements.some(e => !e.hidden);
}));

// Apparence du tableau de bord : thème et palette, gardés dans le navigateur (appliqués par partials/lateral.ejs).
{
    const appliquer = () => {
        const theme = localStorage.getItem('theme') || 'systeme';
        const palette = localStorage.getItem('palette') || 'papier';
        document.documentElement.dataset.theme = theme === 'sombre' || (theme === 'systeme' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'sombre' : 'clair';
        document.documentElement.dataset.palette = palette;
        document.querySelectorAll('[data-theme-choix]').forEach(b => b.setAttribute('aria-checked', b.dataset.themeChoix === theme));
        document.querySelectorAll('[data-palette-choix]').forEach(b => b.setAttribute('aria-checked', b.dataset.paletteChoix === palette));
    };
    document.addEventListener('click', (event) => {
        const bouton = event.target.closest('[data-theme-choix], [data-palette-choix]');
        if (!bouton) return;
        if (bouton.dataset.themeChoix) localStorage.setItem('theme', bouton.dataset.themeChoix);
        else localStorage.setItem('palette', bouton.dataset.paletteChoix);
        document.documentElement.classList.add('change-theme');
        appliquer();
        setTimeout(() => document.documentElement.classList.remove('change-theme'), 300);
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', appliquer);
    if (document.querySelector('[data-theme-choix]')) appliquer();
}

// Menu du tableau de bord en tiroir sur téléphone.
{
    const bouton = document.querySelector('[data-ouvrir-menu]');
    const lateral = document.getElementById('lateral');
    if (bouton && lateral) {
        const basculer = (ouvrir) => {
            document.documentElement.classList.toggle('menu-ouvert', ouvrir);
            bouton.setAttribute('aria-expanded', ouvrir);
            if (ouvrir) lateral.querySelector('.menu a.actif, .menu a')?.focus({ preventScroll: true });
        };
        bouton.addEventListener('click', () => basculer(true));
        document.addEventListener('click', (event) => {
            if (event.target.closest('[data-fermer-menu]') || event.target.closest('.lateral .menu a')) basculer(false);
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && document.documentElement.classList.contains('menu-ouvert')) { basculer(false); bouton.focus(); }
        });
        matchMedia('(min-width: 901px)').addEventListener('change', () => basculer(false));
    }
}

// --- Menus déroulants dessinés du tableau de bord.
// Le <select> d'origine reste dans la page, caché : il porte la valeur envoyée, « required », et les scripts qui
// lisent .value ou écoutent « change » n'ont rien à savoir. Sur téléphone, la liste s'ouvre en feuille depuis le bas.
{
    const cadre = document.querySelector('.tableau');
    const telephone = matchMedia('(max-width: 640px)');
    const sansMouvement = matchMedia('(prefers-reduced-motion: reduce)');
    const sansAccent = (texte) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    let ouvert = null;
    let numero = 0;

    // Rendu d'une option : « # salon » avec un dièse discret, « @rôle » avec la pastille de sa couleur.
    const remplir = (cible, option) => {
        cible.textContent = '';
        let texte = option ? option.textContent.trim() : '';
        if (texte.startsWith('# ')) {
            cible.append(Object.assign(document.createElement('span'), { className: 'choix-prefixe', textContent: '#' }));
            texte = texte.slice(2);
        } else if (texte.startsWith('@') && option.value) {
            const pastille = Object.assign(document.createElement('span'), { className: 'choix-pastille' });
            if (option.dataset.couleur) pastille.style.background = option.dataset.couleur;
            cible.append(pastille);
            texte = texte.slice(1);
        }
        cible.append(Object.assign(document.createElement('span'), { className: 'choix-texte', textContent: texte }));
    };

    const nomDuChamp = (select) => {
        if (select.getAttribute('aria-label')) return select.getAttribute('aria-label');
        const label = (select.id && document.querySelector(`label[for="${CSS.escape(select.id)}"]`)) || select.closest('label');
        if (!label) return '';
        const copie = label.cloneNode(true);
        copie.querySelectorAll('select, .choix, small, .aide').forEach(e => e.remove());
        return copie.textContent.trim();
    };

    function fermer(rendreFocus) {
        if (!ouvert) return;
        const { panneau, voile, bouton } = ouvert;
        ouvert = null;
        bouton.setAttribute('aria-expanded', 'false');
        bouton.closest('.choix').classList.remove('ouvert');
        document.documentElement.classList.remove('fige');
        const retirer = () => { panneau.remove(); voile?.remove(); };
        if (sansMouvement.matches) retirer();
        else { panneau.classList.add('sortie'); voile?.classList.add('sortie'); setTimeout(retirer, 160); }
        window.removeEventListener('scroll', placer, true);
        if (rendreFocus) bouton.focus();
    }

    function placer() {
        if (!ouvert || ouvert.feuille) return;
        const { panneau, bouton } = ouvert;
        const r = bouton.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return fermer();
        const largeur = Math.min(Math.max(r.width, 240), innerWidth - 16);
        panneau.style.width = `${largeur}px`;
        panneau.style.left = `${Math.max(8, Math.min(r.left, innerWidth - largeur - 8))}px`;
        const dessous = innerHeight - r.bottom - 12;
        const dessus = r.top - 12;
        const enHaut = dessous < 220 && dessus > dessous;
        panneau.classList.toggle('en-haut', enHaut);
        panneau.style.maxHeight = `${Math.min(360, enHaut ? dessus : dessous)}px`;
        panneau.style.top = enHaut ? '' : `${r.bottom + 6}px`;
        panneau.style.bottom = enHaut ? `${innerHeight - r.top + 6}px` : '';
    }

    function ouvrir(select, bouton) {
        fermer();
        const feuille = telephone.matches;
        const avecRecherche = select.options.length > 8;
        const id = `choix-liste-${++numero}`;
        const panneau = document.createElement('div');
        panneau.className = `choix-panneau${feuille ? ' feuille' : ''}`;
        panneau.innerHTML = (feuille ? '<p class="choix-titre"></p>' : '')
            + (avecRecherche ? '<div class="choix-recherche"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="text" placeholder="Rechercher" aria-label="Rechercher" autocomplete="off" spellcheck="false"></div>' : '')
            + `<div class="choix-liste" role="listbox" id="${id}" tabindex="-1"></div><p class="choix-aucun" hidden>Aucun résultat</p>`;
        if (feuille) panneau.querySelector('.choix-titre').textContent = nomDuChamp(select) || 'Choisir';
        const liste = panneau.querySelector('.choix-liste');
        liste.setAttribute('aria-label', nomDuChamp(select) || 'Choix');

        const ajouter = (option) => {
            const ligne = document.createElement('div');
            ligne.className = 'choix-option';
            ligne.id = `${id}-${option.index}`;
            ligne.setAttribute('role', 'option');
            ligne.dataset.index = option.index;
            ligne.dataset.recherche = sansAccent(option.textContent);
            ligne.setAttribute('aria-selected', option.selected);
            if (option.disabled) ligne.setAttribute('aria-disabled', 'true');
            remplir(ligne, option);
            ligne.insertAdjacentHTML('beforeend', '<svg class="choix-coche" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>');
            liste.append(ligne);
        };
        [...select.children].forEach(enfant => {
            if (enfant.tagName === 'OPTGROUP') {
                liste.insertAdjacentHTML('beforeend', '<p class="choix-groupe" role="presentation"></p>');
                liste.lastChild.textContent = enfant.label;
                [...enfant.children].forEach(ajouter);
            } else ajouter(enfant);
        });

        let voile = null;
        if (feuille) {
            voile = Object.assign(document.createElement('div'), { className: 'choix-voile' });
            voile.addEventListener('click', () => fermer(true));
            document.body.append(voile);
            document.documentElement.classList.add('fige');
        }
        document.body.append(panneau);
        ouvert = { select, bouton, panneau, voile, liste, feuille };
        bouton.setAttribute('aria-expanded', 'true');
        bouton.closest('.choix').classList.add('ouvert');
        placer();
        window.addEventListener('scroll', placer, true);

        const visibles = () => [...liste.querySelectorAll('.choix-option:not([hidden]):not([aria-disabled])')];
        const activer = (ligne, defiler = true) => {
            liste.querySelector('.actif')?.classList.remove('actif');
            if (!ligne) return liste.removeAttribute('aria-activedescendant');
            ligne.classList.add('actif');
            liste.setAttribute('aria-activedescendant', ligne.id);
            recherche?.setAttribute('aria-activedescendant', ligne.id);
            if (defiler) ligne.scrollIntoView({ block: 'nearest' });
        };
        const choisir = (ligne) => {
            const index = Number(ligne.dataset.index);
            bouton.removeAttribute('aria-invalid');
            if (select.selectedIndex !== index) {
                select.selectedIndex = index;
                select.dispatchEvent(new Event('input', { bubbles: true }));
                select.dispatchEvent(new Event('change', { bubbles: true }));
            }
            fermer(true);
        };

        const recherche = panneau.querySelector('.choix-recherche input');
        if (recherche) {
            recherche.setAttribute('role', 'combobox');
            recherche.setAttribute('aria-controls', id);
            recherche.setAttribute('aria-expanded', 'true');
            recherche.addEventListener('input', () => {
                const mots = sansAccent(recherche.value).trim().split(/\s+/).filter(Boolean);
                liste.querySelectorAll('.choix-option').forEach(l => { l.hidden = !mots.every(m => l.dataset.recherche.includes(m)); });
                liste.querySelectorAll('.choix-groupe').forEach(g => {
                    let suivant = g.nextElementSibling, visible = false;
                    while (suivant && !suivant.classList.contains('choix-groupe')) { visible ||= !suivant.hidden; suivant = suivant.nextElementSibling; }
                    g.hidden = !visible;
                });
                panneau.querySelector('.choix-aucun').hidden = visibles().length > 0;
                activer(visibles()[0]);
            });
        }

        let saisie = '', minuteur;
        panneau.addEventListener('keydown', (event) => {
            const liste2 = visibles();
            const actuel = liste2.indexOf(liste.querySelector('.actif'));
            const aller = (i) => { event.preventDefault(); activer(liste2[Math.max(0, Math.min(liste2.length - 1, i))]); };
            if (event.key === 'ArrowDown') aller(actuel + 1);
            else if (event.key === 'ArrowUp') aller(actuel - 1);
            else if (event.key === 'Home' && !recherche) aller(0);
            else if (event.key === 'End' && !recherche) aller(liste2.length - 1);
            else if (event.key === 'PageDown') aller(actuel + 8);
            else if (event.key === 'PageUp') aller(actuel - 8);
            else if (event.key === 'Enter' || (event.key === ' ' && !recherche)) { event.preventDefault(); const l = liste.querySelector('.actif'); if (l) choisir(l); }
            else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); fermer(true); }
            else if (event.key === 'Tab') fermer();
            else if (!recherche && event.key.length === 1) {
                // Saisie au clavier sans champ de recherche : aller à l'option qui commence par ces lettres.
                saisie += sansAccent(event.key);
                clearTimeout(minuteur);
                minuteur = setTimeout(() => { saisie = ''; }, 600);
                activer(liste2.find(l => l.textContent.trim().replace(/^[#@]\s*/, '').toLowerCase().startsWith(saisie)) || liste2[actuel]);
            }
        });
        liste.addEventListener('click', (event) => {
            const ligne = event.target.closest('.choix-option');
            if (ligne && !ligne.hasAttribute('aria-disabled')) choisir(ligne);
        });
        liste.addEventListener('pointermove', (event) => {
            const ligne = event.target.closest('.choix-option:not([aria-disabled])');
            if (ligne && !ligne.classList.contains('actif')) activer(ligne, false);
        });

        activer(liste.querySelector('[aria-selected="true"]') || visibles()[0]);
        // Sur téléphone, pas de focus dans la recherche : le clavier masquerait la moitié de la liste.
        (recherche && !feuille ? recherche : liste).focus({ preventScroll: true });
    }

    function dessiner(select) {
        if (select.dataset.dessine || select.multiple || select.size > 1 || select.closest('.outils-texte, [data-natif]')) return;
        select.dataset.dessine = '1';
        const enveloppe = document.createElement('div');
        enveloppe.className = 'choix';
        select.before(enveloppe);
        enveloppe.append(select);
        const bouton = document.createElement('button');
        bouton.type = 'button';
        bouton.className = 'choix-bouton';
        bouton.setAttribute('aria-haspopup', 'listbox');
        bouton.setAttribute('aria-expanded', 'false');
        bouton.innerHTML = '<span class="choix-valeur"></span><svg class="choix-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        enveloppe.append(bouton);
        select.tabIndex = -1;
        select.classList.add('choix-natif');
        const nom = nomDuChamp(select);
        const maj = () => {
            remplir(bouton.firstChild, select.selectedOptions[0]);
            bouton.disabled = select.disabled;
            bouton.setAttribute('aria-label', `${nom ? `${nom} : ` : ''}${select.selectedOptions[0]?.textContent.trim() || ''}`);
            enveloppe.classList.toggle('choix-vide', !select.value);
        };
        maj();
        select.addEventListener('change', maj);
        select.form?.addEventListener('reset', () => setTimeout(maj));
        // Un clic sur l'étiquette donne le focus au select caché : on le passe au bouton.
        select.addEventListener('focus', () => bouton.focus());
        select.addEventListener('invalid', () => bouton.setAttribute('aria-invalid', 'true'));
        new MutationObserver(maj).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
        bouton.addEventListener('click', () => (ouvert?.select === select ? fermer(true) : ouvrir(select, bouton)));
        bouton.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); ouvrir(select, bouton); }
        });
    }

    if (cadre) {
        cadre.querySelectorAll('select').forEach(dessiner);
        // Lignes de liste ajoutées depuis un <template> : leurs selects sont dessinés à leur arrivée.
        new MutationObserver(mutations => mutations.forEach(m => m.addedNodes.forEach(n => {
            if (n.nodeType !== 1) return;
            if (n.tagName === 'SELECT') dessiner(n); else n.querySelectorAll?.('select').forEach(dessiner);
        }))).observe(cadre, { childList: true, subtree: true });
        document.addEventListener('pointerdown', (event) => {
            if (ouvert && !ouvert.panneau.contains(event.target) && !ouvert.bouton.contains(event.target) && event.target !== ouvert.voile) fermer();
        }, true);
        window.addEventListener('resize', () => { if (ouvert && !ouvert.feuille) fermer(); });
    }
}

// Démo à onglets de l'accueil : flèches du clavier, et défilement tout seul tant que personne n'y touche.
document.querySelectorAll('[data-demo]').forEach(demo => {
    const onglets = [...demo.querySelectorAll('[role="tab"]')];
    const choisir = (onglet, focus) => {
        onglets.forEach(o => {
            const actif = o === onglet;
            o.setAttribute('aria-selected', actif);
            o.tabIndex = actif ? 0 : -1;
            document.getElementById(o.getAttribute('aria-controls')).hidden = !actif;
        });
        if (focus) onglet.focus();
    };
    let auto = matchMedia('(prefers-reduced-motion: reduce)').matches ? null : setInterval(() => {
        if (!demo.matches(':hover') && !demo.contains(document.activeElement)) {
            choisir(onglets[(onglets.findIndex(o => o.getAttribute('aria-selected') === 'true') + 1) % onglets.length]);
        }
    }, 6000);
    const arreter = () => { clearInterval(auto); auto = null; };
    onglets.forEach((o, i) => {
        o.addEventListener('click', () => { arreter(); choisir(o); o.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); });
        o.addEventListener('keydown', e => {
            const pas = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); arreter(); choisir(onglets[e.key === 'Home' ? 0 : onglets.length - 1], true); }
            if (!pas) return;
            e.preventDefault(); arreter();
            choisir(onglets[(i + pas + onglets.length) % onglets.length], true);
        });
    });
});

// Apparition au défilement (accueil) et compteurs qui montent : rien si l'appareil demande moins d'animations.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
    const aReveler = document.querySelectorAll('.fonction, .frise li, .tuiles > div, .partage > *, .demo, .questions > *');
    const vu = new IntersectionObserver(entrees => entrees.forEach(e => {
        if (!e.isIntersecting) return;
        e.target.classList.add('vu');
        vu.unobserve(e.target);
    }), { rootMargin: '0px 0px -8% 0px' });
    aReveler.forEach((el, i) => {
        // Les éléments d'une même rangée arrivent l'un après l'autre.
        el.style.setProperty('--delai', `${(el.parentElement.matches('.frise, .tuiles') ? [...el.parentElement.children].indexOf(el) : 0) * 70}ms`);
        el.classList.add('revele');
        vu.observe(el);
    });

    const compteurs = new IntersectionObserver(entrees => entrees.forEach(e => {
        if (!e.isIntersecting) return;
        compteurs.unobserve(e.target);
        const fin = Number(e.target.dataset.compte), debut = performance.now(), duree = 900;
        const pas = (t) => {
            const p = Math.min(1, (t - debut) / duree);
            e.target.textContent = Math.round(fin * (1 - Math.pow(1 - p, 3))).toLocaleString('fr-FR');
            if (p < 1) requestAnimationFrame(pas);
        };
        requestAnimationFrame(pas);
    }));
    document.querySelectorAll('[data-compte]').forEach(el => { el.textContent = '0'; compteurs.observe(el); });
}

// Barre de navigation : un filet apparaît dès qu'on a défilé.
{
    const nav = document.querySelector('.nav');
    if (nav) {
        const maj = () => nav.classList.toggle('defile', scrollY > 8);
        addEventListener('scroll', maj, { passive: true });
        maj();
    }
}
