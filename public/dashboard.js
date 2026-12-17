// Tableau de bord d'un serveur : sections, filtres de la blacklist, champs de programmation, aperçu des messages.
// Dans un bloc : site.js partage la même portée globale (deux « const filtre » cassaient l'un des deux scripts).
{
const serveur = document.querySelector('.tableau').dataset.serveur;
const liens = [...document.querySelectorAll('.menu a[data-section]')];
const sections = [...document.querySelectorAll('[data-sections] > section')];

// La section ouverte est retenue : après un enregistrement, on revient au même endroit.
function ouvrir(id) {
    if (!sections.some(section => section.id === id)) id = sections[0].id;
    sections.forEach(section => section.classList.toggle('actif', section.id === id));
    liens.forEach(lien => {
        lien.classList.toggle('actif', lien.dataset.section === id);
        if (lien.dataset.section === id) lien.setAttribute('aria-current', 'page'); else lien.removeAttribute('aria-current');
    });
    sessionStorage.setItem(`section:${serveur}`, id);
    const titre = document.querySelector('[data-titre-section]');
    const lien = liens.find(l => l.dataset.section === id);
    if (titre && lien) titre.textContent = lien.querySelector('.libelle').textContent;
    document.dispatchEvent(new CustomEvent('section', { detail: id }));
    return id;
}
// Une ancre vers une section l'ouvre ; une ancre vers un élément d'une section (#message-<clé>, #partenaires…)
// ouvre sa section, déplie l'élément s'il se replie, et le montre.
function suivreAncre() {
    const ancre = decodeURIComponent(location.hash.slice(1));
    const cible = ancre ? document.getElementById(ancre) : null;
    const section = cible?.closest('[data-sections] > section');
    if (!cible || !section || cible === section) {
        ouvrir(ancre || sessionStorage.getItem(`section:${serveur}`));
        return window.scrollTo(0, 0);
    }
    ouvrir(section.id);
    if (cible.tagName === 'DETAILS') cible.open = true;
    cible.scrollIntoView({ block: 'start' });
}
window.addEventListener('hashchange', suivreAncre);
suivreAncre();
document.addEventListener('click', (event) => {
    const lien = event.target.closest('a[data-ouvrir-filtre]');
    if (lien) setTimeout(() => document.querySelector(`[data-filtre="${lien.dataset.ouvrirFiltre}"]`)?.click());
});

// --- Blacklist : filtres combinés (origine, texte, raison, serveur, période, Discord connu), tri, export.
// Les filtres sont gardés pour la session : retirer un joueur recharge la page sans perdre la vue.
const boutons = [...document.querySelectorAll('[data-filtre]')];
const liste = document.getElementById('liste-bl');
const lignes = [...liste.children];
const champ = (id) => document.getElementById(id);
const FILTRES = ['recherche-bl', 'raison-bl', 'source-bl', 'periode-bl', 'tri-bl', 'discord-bl'].map(champ).filter(Boolean);
const cleFiltres = `filtres-bl:${serveur}`;
let filtre = 'tout';

function filtrer() {
    const texte = champ('recherche-bl').value.trim().toLowerCase();
    const raison = champ('raison-bl').value;
    const source = champ('source-bl')?.value || '';
    const jours = Number(champ('periode-bl').value);
    const depuis = jours ? Date.now() / 1000 - jours * 86400 : 0;
    const avecDiscord = champ('discord-bl').checked;
    let visibles = 0;
    for (const ligne of lignes) {
        const d = ligne.dataset;
        const bonneOrigine = filtre === 'tout' ? d.origine !== 'propositions' : d.origine === filtre;
        const garde = bonneOrigine && (!texte || ligne.textContent.toLowerCase().includes(texte))
            && (!raison || d.raison === raison) && (!source || d.source === source)
            && (!depuis || Number(d.date) >= depuis) && (!avecDiscord || d.discord === '1');
        ligne.hidden = !garde;
        if (garde) visibles++;
    }
    const tri = champ('tri-bl').value;
    const ordre = {
        recent: (a, b) => b.dataset.date - a.dataset.date,
        ancien: (a, b) => a.dataset.date - b.dataset.date,
        pseudo: (a, b) => a.dataset.pseudo.localeCompare(b.dataset.pseudo),
        raison: (a, b) => a.dataset.raison.localeCompare(b.dataset.raison, 'fr') || b.dataset.date - a.dataset.date
    }[tri];
    liste.append(...[...lignes].sort(ordre));

    const actifs = filtre !== 'tout' || FILTRES.some(f => f.type === 'checkbox' ? f.checked : f.id !== 'tri-bl' && f.value);
    champ('compte-bl').textContent = `${visibles} ${filtre === 'propositions' ? `proposition${visibles > 1 ? 's' : ''}` : `joueur${visibles > 1 ? 's' : ''}`} affiché${visibles > 1 ? 's' : ''}`;
    champ('reinit-bl').hidden = !actifs;
    champ('export-bl').hidden = !visibles;
    champ('vide-bl').hidden = visibles > 0;
    champ('vide-bl-texte').textContent = !lignes.length ? 'Ta blacklist est vide. Ajoute un joueur, ou relie un serveur partenaire pour voir sa liste.'
        : filtre === 'propositions' && !texte ? 'Aucune proposition en attente. Les membres proposent un joueur avec /suggest-bl.'
        : 'Aucun joueur ne correspond à ces filtres.';
    // Recherche d'un pseudo valide absent de la liste : on propose de l'ajouter directement.
    const ajout = champ('ajouter-recherche');
    ajout.hidden = visibles > 0 || !/^[a-z0-9_]{2,16}$/i.test(texte);
    ajout.textContent = `Ajouter ${champ('recherche-bl').value.trim()} à ta blacklist`;
    sessionStorage.setItem(cleFiltres, JSON.stringify({ filtre, valeurs: FILTRES.map(f => f.type === 'checkbox' ? f.checked : f.value) }));
}
function choisirOrigine(valeur) {
    filtre = valeur;
    boutons.forEach(autre => autre.setAttribute('aria-pressed', String(autre.dataset.filtre === valeur)));
    filtrer();
}
boutons.forEach(bouton => bouton.addEventListener('click', () => choisirOrigine(bouton.dataset.filtre)));
FILTRES.forEach(f => f.addEventListener(f.type === 'search' ? 'input' : 'change', filtrer));
champ('reinit-bl').addEventListener('click', () => {
    FILTRES.forEach(f => { if (f.type === 'checkbox') f.checked = false; else if (f.id !== 'tri-bl') f.value = ''; });
    choisirOrigine('tout');
});
try {
    const garde = JSON.parse(sessionStorage.getItem(cleFiltres));
    if (garde) {
        FILTRES.forEach((f, i) => { if (garde.valeurs[i] === undefined) return; if (f.type === 'checkbox') f.checked = garde.valeurs[i]; else if ([...(f.options || [{ value: garde.valeurs[i] }])].some(o => o.value === garde.valeurs[i])) f.value = garde.valeurs[i]; });
        filtre = boutons.some(b => b.dataset.filtre === garde.filtre) ? garde.filtre : 'tout';
    }
} catch {}
choisirOrigine(filtre);

// Export de ce qui est affiché, pour le garder ou le partager hors de Discord.
champ('export-bl').addEventListener('click', () => {
    // Comme utils/csv.js : toute cellule entre guillemets, et une formule (= + - @, texte venu d'un partenaire) neutralisée.
    const cellule = (v) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) && isNaN(Number(t)) ? "'" + t : t).replace(/"/g, '""')}"`; };
    const entete = ['Pseudo', 'UUID', 'Raison', 'Détail', 'Discord', 'Serveur', 'Ajouté par', 'Date'];
    const contenu = [entete, ...lignes.filter(l => !l.hidden).map(l => JSON.parse(l.dataset.csv))].map(r => r.map(cellule).join(';')).join('\r\n');
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(new Blob(['﻿' + contenu], { type: 'text/csv;charset=utf-8' }));
    lien.download = `blacklist-${new Date().toISOString().slice(0, 10)}.csv`;
    lien.click();
    URL.revokeObjectURL(lien.href);
});

// Ajout : formulaire replié en haut de la section, prérempli depuis la recherche.
const blocAjout = champ('ajouter-joueur');
const ouvrirAjout = (pseudo) => {
    blocAjout.hidden = false;
    if (pseudo) champ('blMinecraft').value = pseudo;
    blocAjout.scrollIntoView({ block: 'nearest' });
    champ(pseudo ? 'blReason' : 'blMinecraft').focus();
};
document.querySelector('[data-ouvrir-ajout]').addEventListener('click', () => ouvrirAjout());
document.querySelector('[data-fermer-ajout]').addEventListener('click', () => { blocAjout.hidden = true; });
champ('ajouter-recherche').addEventListener('click', () => ouvrirAjout(champ('recherche-bl').value.trim()));
if (location.hash === '#ajouter-joueur') ouvrirAjout();

// Copier un pseudo, un UUID ou un ID Discord d'un clic.
document.addEventListener('click', (event) => {
    const bouton = event.target.closest('[data-copier]');
    if (!bouton) return;
    navigator.clipboard?.writeText(bouton.dataset.copier).then(() => {
        bouton.textContent = 'Copié';
        setTimeout(() => { bouton.textContent = 'Copier'; }, 1500);
    });
});

// --- Parties : n'afficher que les champs du mode de programmation choisi
const quand = document.getElementById('scheduleType');
function afficherQuand() {
    document.querySelectorAll('[data-quand]').forEach(champ => {
        champ.hidden = !champ.dataset.quand.split(' ').includes(quand.value);
        champ.querySelectorAll('input').forEach(input => { input.required = !champ.hidden; });
    });
}
quand.addEventListener('change', afficherQuand);
quand.addEventListener('change', () => { document.getElementById('creer-partie').textContent = quand.value === 'now' ? 'Créer la partie' : 'Programmer la création'; });
afficherQuand();

const admSelect = document.getElementById('uhcAdmission');
const tirageSelect = document.getElementById('uhcTirage');
if (admSelect && tirageSelect) {
    const majAdm = () => { tirageSelect.disabled = admSelect.value === 'manuel'; };
    admSelect.addEventListener('change', majAdm);
    majAdm();
}
const profilSelect = document.getElementById('uhcProfil');
if (profilSelect) {
    profilSelect.addEventListener('change', () => {
        const opt = profilSelect.selectedOptions[0];
        if (!opt?.dataset.profil) return;
        try {
            const p = JSON.parse(opt.dataset.profil);
            if (p.mode) document.getElementById('uhcMode').value = p.mode;
            if (p.type) document.getElementById('uhcType').value = p.type;
            if (p.slots) document.getElementById('uhcSlots').value = p.slots;
            if (p.admission && admSelect) { admSelect.value = p.admission; admSelect.dispatchEvent(new Event('change')); }
            if (p.tirageMinutes !== null && p.tirageMinutes !== undefined && tirageSelect) tirageSelect.value = String(p.tirageMinutes);
            if (p.roleAcces) document.getElementById('uhcRoleAcces').value = p.roleAcces;
            if (p.cohost) document.getElementById('uhcCohost').value = p.cohost;
        } catch {}
    });
}

// --- Messages : listes (jeux, postes, notifications, liens) qu'on allonge, réduit et range
document.querySelectorAll('.liste').forEach(liste => {
    const lignes = liste.querySelector('.lignes-liste');
    const ajouter = liste.querySelector('[data-ajouter]');
    const max = Number(liste.dataset.max);
    const majBouton = () => { ajouter.hidden = lignes.children.length >= max; };
    ajouter.addEventListener('click', () => {
        lignes.append(liste.querySelector('template').content.cloneNode(true));
        majBouton();
        lignes.lastElementChild.querySelector('input:not([type=hidden]), textarea, select')?.focus();
    });
    lignes.addEventListener('click', (event) => {
        const ligne = event.target.closest('.ligne-liste');
        if (event.target.closest('[data-retirer]')) { ligne.remove(); majBouton(); }
        if (event.target.closest('[data-monter]') && ligne.previousElementSibling) ligne.previousElementSibling.before(ligne);
    });
    majBouton();
});

// --- Éditeur de message : barre d'outils et aperçu tel que Discord l'affichera.
// Rôles, salons et emojis du serveur : posés par la page dans #donnees-serveur.
const donnees = JSON.parse(document.getElementById('donnees-serveur')?.textContent || '{}');
const roles = new Map((donnees.roles || []).map(r => [r.id, r]));
const salonsTexte = new Map((donnees.salons || []).map(c => [c.id, c]));
const nomServeur = document.querySelector('.serveur-actuel strong')?.textContent || 'Mon serveur';
const EXEMPLES = { membre: '@Steve', pseudo: 'Steve', serveur: nomServeur, numero: '128', membres: '127', duree: '3 mois', joueur: 'Steve',
    niveau: '12', role: '@Joueur actif', salon: '#général', chaine: 'xenolevrai_', titre: 'Partie du soir', jeu: 'Minecraft', poste: 'Modérateur' };
const echapper = (texte) => texte.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mention = (texte, couleur) => `<span class="mention"${couleur && couleur !== '#000000' ? ` style="color:${couleur};background:${couleur}26"` : ''}>${echapper(texte)}</span>`;
const FORMATS_DATE = { t: { timeStyle: 'short' }, T: { timeStyle: 'medium' }, d: { dateStyle: 'short' }, D: { dateStyle: 'long' }, f: { dateStyle: 'long', timeStyle: 'short' }, F: { dateStyle: 'full', timeStyle: 'short' } };
function horodatage(secondes, format) {
    const date = new Date(Number(secondes) * 1000);
    if (format === 'R') {
        const minutes = Math.round((date - Date.now()) / 60000);
        const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
        return Math.abs(minutes) < 60 ? rtf.format(minutes, 'minute') : Math.abs(minutes) < 1440 ? rtf.format(Math.round(minutes / 60), 'hour') : rtf.format(Math.round(minutes / 1440), 'day');
    }
    return date.toLocaleString('fr-FR', FORMATS_DATE[format] || FORMATS_DATE.f);
}
// Mise en forme d'une ligne, dans l'ordre de Discord : le code d'abord (rien n'y est interprété), puis le reste.
function enLigne(texte) {
    const codes = [];
    let html = echapper(texte).replace(/`([^`]+)`/g, (tout, code) => `\u0000${codes.push(code) - 1}\u0000`);
    html = html
        .replace(/&lt;@&amp;(\d+)&gt;/g, (tout, id) => mention(`@${roles.get(id)?.nom || 'rôle inconnu'}`, roles.get(id)?.couleur))
        .replace(/&lt;#(\d+)&gt;/g, (tout, id) => mention(`# ${salonsTexte.get(id)?.nom || 'salon inconnu'}`))
        .replace(/&lt;@!?(\d+)&gt;/g, () => mention(`@${EXEMPLES.pseudo}`))
        .replace(/&lt;(a?):(\w+):(\d+)&gt;/g, (tout, anime, nom, id) => `<img class="emoji" src="https://cdn.discordapp.com/emojis/${id}.${anime ? 'gif' : 'png'}?size=44" alt=":${nom}:" title=":${nom}:">`)
        .replace(/&lt;t:(-?\d+)(?::([tTdDfFR]))?&gt;/g, (tout, s, f) => `<span class="horodatage">${echapper(horodatage(s, f))}</span>`)
        .replace(/@(everyone|here)\b/g, (tout) => mention(tout))
        .replace(/\{(\w+)\}/g, (tout, nom) => EXEMPLES[nom] ? (EXEMPLES[nom].startsWith('@') ? mention(EXEMPLES[nom]) : echapper(EXEMPLES[nom])) : `<span class="variable" title="Variable inconnue">${tout}</span>`)
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<span class="lien-discord" title="$2">$1</span>')
        .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__(.+?)__/g, '<u>$1</u>')
        .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
        .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>')
        .replace(/~~(.+?)~~/g, '<s>$1</s>')
        .replace(/\|\|(.+?)\|\|/g, '<span class="spoiler" title="Spoiler : clique pour voir">$1</span>')
        .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<span class="lien-discord">$2</span>');
    return html.replace(/\u0000(\d+)\u0000/g, (tout, i) => `<code>${codes[i]}</code>`);
}
function markdown(texte) {
    let html = '';
    // Blocs de code ``` : gardés tels quels.
    texte.split(/```(?:\w*\n)?([\s\S]*?)```/).forEach((morceau, i) => {
        if (i % 2) { html += `<pre>${echapper(morceau.replace(/\n$/, ''))}</pre>`; return; }
        let liste = null, citationLongue = false;
        const fermer = () => { if (liste) html += `</${liste}>`; liste = null; };
        for (const ligne of morceau.split('\n')) {
            if (/^>>> /.test(ligne)) citationLongue = true;
            const brut = citationLongue ? ligne.replace(/^>>> /, '') : ligne;
            const puce = /^\s*[-*] (.*)/.exec(brut), numero = /^\s*\d+\. (.*)/.exec(brut);
            const type = puce ? 'ul' : numero ? 'ol' : null;
            if (type !== liste) { fermer(); if (type) { html += `<${type}>`; liste = type; } }
            let m, rendu;
            if (type) rendu = `<li>${enLigne((puce || numero)[1])}</li>`;
            else if ((m = /^(#{1,3}) (.*)/.exec(brut))) rendu = `<p class="h${m[1].length}">${enLigne(m[2])}</p>`;
            else if ((m = /^-# (.*)/.exec(brut))) rendu = `<p class="sous-texte">${enLigne(m[1])}</p>`;
            else if (!citationLongue && (m = /^> (.*)|^>$/.exec(brut))) rendu = `<blockquote>${enLigne(m[1] || '')}</blockquote>`;
            else rendu = brut.trim() ? `<p>${enLigne(brut)}</p>` : '<p class="blanc"></p>';
            html += citationLongue && !type ? `<blockquote>${rendu}</blockquote>` : rendu;
        }
        fermer();
    });
    return html;
}

// Barre d'outils au-dessus de chaque texte : on n'a pas besoin de connaître la syntaxe de Discord.
function envelopper(zone, avant, apres = avant, exemple = 'texte') {
    const { selectionStart: debut, selectionEnd: fin, value } = zone;
    const choisi = value.slice(debut, fin);
    // Déjà mis en forme : un second clic retire la mise en forme.
    if (value.slice(debut - avant.length, debut) === avant && value.slice(fin, fin + apres.length) === apres) {
        zone.setRangeText(choisi, debut - avant.length, fin + apres.length, 'select');
    } else {
        zone.setRangeText(avant + (choisi || exemple) + apres, debut, fin);
        zone.setSelectionRange(debut + avant.length, debut + avant.length + (choisi || exemple).length);
    }
    zone.focus();
    zone.dispatchEvent(new Event('input', { bubbles: true }));
}
// Préfixe de ligne (titre, citation, liste…) : appliqué à chaque ligne choisie ; le même préfixe déjà posé est retiré.
const PREFIXES = /^(#{1,3} |-# |> |- |\d+\. )/;
function prefixer(zone, prefixe) {
    const { value } = zone;
    const debut = value.lastIndexOf('\n', zone.selectionStart - 1) + 1;
    let fin = value.indexOf('\n', Math.max(zone.selectionEnd - (zone.selectionEnd > zone.selectionStart ? 1 : 0), zone.selectionStart));
    if (fin === -1) fin = value.length;
    const lignes = value.slice(debut, fin).split('\n');
    const retirer = prefixe && lignes.every(l => l.startsWith(prefixe === '1. ' ? '' : prefixe) && (prefixe !== '1. ' || /^\d+\. /.test(l)));
    const nouvelles = lignes.map((l, i) => {
        const nu = l.replace(PREFIXES, '');
        return retirer || !prefixe ? nu : (prefixe === '1. ' ? `${i + 1}. ` : prefixe) + nu;
    });
    zone.setRangeText(nouvelles.join('\n'), debut, fin, 'select');
    zone.focus();
    zone.dispatchEvent(new Event('input', { bubbles: true }));
}
function inserer(zone, texte) {
    zone.setRangeText(texte, zone.selectionStart, zone.selectionEnd, 'end');
    zone.focus();
    zone.dispatchEvent(new Event('input', { bubbles: true }));
}
const option = (valeur, libelle) => `<option value="${echapper(valeur)}">${echapper(libelle)}</option>`;
function barreOutils(zone, variables) {
    const barre = document.createElement('div');
    barre.className = 'outils-texte';
    barre.setAttribute('role', 'toolbar');
    barre.setAttribute('aria-label', 'Mise en forme');
    const emojis = donnees.emojis || [];
    barre.innerHTML = `
        <select data-prefixe aria-label="Style de la ligne" title="Style de la ligne">
            <option value="">Texte normal</option><option value="# ">Grand titre</option><option value="## ">Titre</option><option value="### ">Petit titre</option><option value="-# ">Petit texte gris</option>
        </select>
        <span class="sep"></span>
        <button type="button" data-env="**" title="Gras (Ctrl+B)" aria-label="Gras"><strong>G</strong></button>
        <button type="button" data-env="*" title="Italique (Ctrl+I)" aria-label="Italique"><em>I</em></button>
        <button type="button" data-env="__" title="Souligné (Ctrl+U)" aria-label="Souligné"><u>S</u></button>
        <button type="button" data-env="~~" title="Barré" aria-label="Barré"><s>B</s></button>
        <button type="button" data-env="||" title="Spoiler : caché jusqu'au clic" aria-label="Spoiler">Spoiler</button>
        <button type="button" data-env="\`" title="Code" aria-label="Code"><code>{}</code></button>
        <span class="sep"></span>
        <button type="button" data-ligne="> " title="Citation">Citation</button>
        <button type="button" data-ligne="- " title="Liste à puces">Liste</button>
        <button type="button" data-ligne="1. " title="Liste numérotée">1. 2. 3.</button>
        <button type="button" data-lien title="Lien sur un texte">Lien</button>
        <span class="sep"></span>
        <select data-inserer aria-label="Mentionner un rôle ou un salon">
            <option value="">Mentionner…</option>
            <optgroup label="Rôles">${[...roles.values()].map(r => option(`<@&${r.id}>`, `@${r.nom}`)).join('')}${option('@everyone', '@everyone')}${option('@here', '@here')}</optgroup>
            <optgroup label="Salons">${[...salonsTexte.values()].map(c => option(`<#${c.id}>`, `# ${c.nom}`)).join('')}</optgroup>
        </select>
        ${variables.length ? `<select data-inserer aria-label="Insérer une variable"><option value="">Variable…</option>${variables.map(v => option(`{${v}}`, `{${v}} · ex. ${EXEMPLES[v] || v}`)).join('')}</select>` : ''}
        ${emojis.length ? `<select data-inserer aria-label="Insérer un emoji du serveur"><option value="">Emoji du serveur…</option>${emojis.map(e => option(`<${e.anime ? 'a' : ''}:${e.nom}:${e.id}>`, `:${e.nom}:`)).join('')}</select>` : ''}
        <span class="compteur" aria-live="polite"></span>`;
    const compteur = barre.querySelector('.compteur');
    const compter = () => {
        const max = Number(zone.maxLength) || 0;
        compteur.textContent = max > 0 ? `${zone.value.length} / ${max}` : '';
        compteur.classList.toggle('plein', max > 0 && zone.value.length >= max * 0.95);
    };
    barre.addEventListener('click', (event) => {
        const bouton = event.target.closest('button');
        if (!bouton) return;
        if (bouton.dataset.env) envelopper(zone, bouton.dataset.env, bouton.dataset.env, bouton.dataset.env === '`' ? 'code' : 'texte');
        else if (bouton.dataset.ligne) prefixer(zone, bouton.dataset.ligne);
        else if ('lien' in bouton.dataset) ouvrirLien();
        else if ('poserLien' in bouton.dataset) poserLien();
    });
    barre.addEventListener('change', (event) => {
        const choix = event.target;
        if ('prefixe' in choix.dataset) { prefixer(zone, choix.value); choix.value = ''; }
        if ('inserer' in choix.dataset && choix.value) { inserer(zone, choix.value); choix.value = ''; }
    });
    // Adresse du lien saisie dans la barre (la sélection du texte reste en place pendant ce temps).
    const ouvrirLien = () => {
        let champ = barre.querySelector('.champ-lien');
        if (champ) { champ.remove(); return; }
        barre.insertAdjacentHTML('beforeend', '<span class="champ-lien"><input type="text" inputmode="url" placeholder="https://…" aria-label="Adresse du lien"><button type="button" class="btn" data-poser-lien>Ajouter le lien</button></span>');
        champ = barre.querySelector('.champ-lien');
        const entree = champ.querySelector('input');
        entree.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') { event.preventDefault(); poserLien(); }
            if (event.key === 'Escape') { champ.remove(); zone.focus(); }
        });
        entree.focus();
    };
    const poserLien = () => {
        const champ = barre.querySelector('.champ-lien');
        const adresse = champ?.querySelector('input').value.trim();
        if (!/^https?:\/\/\S+$/.test(adresse || '')) { champ?.querySelector('input').setAttribute('aria-invalid', 'true'); return; }
        champ.remove();
        envelopper(zone, '[', `](${adresse})`, 'texte du lien');
    };
    zone.addEventListener('keydown', (event) => {
        if (!(event.ctrlKey || event.metaKey)) return;
        const cle = { b: '**', i: '*', u: '__' }[event.key.toLowerCase()];
        if (cle) { event.preventDefault(); envelopper(zone, cle); }
    });
    zone.addEventListener('input', compter);
    compter();
    const editeur = document.createElement('div');
    editeur.className = 'editeur';
    zone.before(editeur);
    editeur.append(barre, zone);
}

// Aperçu : le serveur construit le message avec le code d'envoi du bot (services/apercu.js), ce script l'affiche comme Discord.
const STYLE_BOUTON = { 1: 'bleu', 2: 'gris', 3: 'vert', 4: 'rouge', 5: 'gris', 6: 'bleu' };
const ICONE_LIEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M15 2a1 1 0 0 0 0 2h3.59l-8.3 8.3a1 1 0 1 0 1.42 1.4L20 5.42V9a1 1 0 1 0 2 0V3a1 1 0 0 0-1-1h-6Z"/><path fill="currentColor" d="M5 4a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-6a1 1 0 1 0-2 0v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6a1 1 0 1 0 0-2H5Z"/></svg>';
const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5.3 9.3a1 1 0 0 1 1.4 0l5.3 5.29 5.3-5.3a1 1 0 1 1 1.4 1.42l-6 6a1 1 0 0 1-1.4 0l-6-6a1 1 0 0 1 0-1.42Z"/></svg>';
const hex = (n) => `#${Number(n).toString(16).padStart(6, '0')}`;
const url = (u) => echapper(String(u || ''));
const emoji = (e) => !e ? '' : e.id ? `<img class="emoji" src="https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}?size=44" alt="">` : `<span>${echapper(e.name || '')}</span>`;
const texteDiscord = (contenu) => `<div class="md-discord">${markdown(contenu || '')}</div>`;
function composant(c) {
    switch (c.type) {
        case 17: return `<div class="conteneur-discord"${c.accent_color != null ? ` style="--accent:${hex(c.accent_color)}"` : ''}>${(c.components || []).map(composant).join('')}</div>`;
        case 10: return texteDiscord(c.content);
        case 9: return `<div class="section-discord"><div class="section-texte">${(c.components || []).map(composant).join('')}</div>${c.accessory?.type === 11 ? `<img class="vignette" src="${url(c.accessory.media?.url)}" alt="">` : c.accessory ? composant(c.accessory) : ''}</div>`;
        case 14: return `<hr class="separateur-discord${c.divider === false ? ' vide' : ''}${c.spacing === 2 ? ' grand' : ''}">`;
        case 12: return `<div class="galerie-discord n${Math.min((c.items || []).length, 4)}">${(c.items || []).map(i => `<img src="${url(i.media?.url)}" alt="">`).join('')}</div>`;
        case 1: return `<div class="rangee-discord">${(c.components || []).map(composant).join('')}</div>`;
        case 2: return `<span class="bouton-discord ${STYLE_BOUTON[c.style] || 'gris'}${c.disabled ? ' inactif' : ''}">${emoji(c.emoji)}${c.label ? `<span>${echapper(c.label)}</span>` : ''}${c.style === 5 ? ICONE_LIEN : ''}</span>`;
        case 3: case 5: case 6: case 7: case 8: return `<div class="menu-discord"><span>${echapper(c.placeholder || 'Fais un choix')}</span>${CHEVRON}</div>`;
        default: return '';
    }
}
function embedDiscord(e) {
    return `<div class="embed-discord" style="border-left-color:${e.color != null ? hex(e.color) : '#1e1f22'}">
        ${e.author ? `<div class="embed-auteur">${e.author.icon_url ? `<img src="${url(e.author.icon_url)}" alt="">` : ''}${echapper(e.author.name || '')}</div>` : ''}
        ${e.title ? `<div class="embed-titre">${enLigne(e.title)}</div>` : ''}
        ${e.description ? texteDiscord(e.description) : ''}
        ${(e.fields || []).map(f => `<div><strong>${enLigne(f.name)}</strong>${texteDiscord(f.value)}</div>`).join('')}
        ${e.thumbnail ? `<img class="vignette" src="${url(e.thumbnail.url)}" alt="">` : ''}
        ${e.image ? `<img class="embed-image" src="${url(e.image.url)}" alt="">` : ''}
        ${e.footer || e.timestamp ? `<div class="embed-pied">${echapper(e.footer?.text || '')}${e.footer && e.timestamp ? ' • ' : ''}${e.timestamp ? `Aujourd'hui à ${new Date(e.timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>` : ''}
    </div>`;
}
function messageDiscord(m, heure) {
    const v2 = (m.flags || 0) & 32768;
    const corps = (m.content ? texteDiscord(m.content) : '')
        + (v2 ? '' : (m.embeds || []).map(embedDiscord).join(''))
        + (m.components || []).map(composant).join('')
        + ((m.reactions || []).length ? `<div class="reactions-discord">${m.reactions.map(r => `<span>${echapper(r)} 1</span>`).join('')}</div>` : '');
    return `<div class="discord-apercu"><img class="avatar" src="/assets/icone-512.png" alt=""><div class="discord-corps"><div class="auteur"><strong>XenBot</strong><span class="app">APP</span><span class="heure">Aujourd'hui à ${heure}</span></div>${corps}</div></div>`;
}

document.querySelectorAll('form[data-apercu]').forEach(form => {
    const variables = JSON.parse(form.dataset.variables || '[]');
    form.querySelectorAll('textarea[data-md]').forEach(zone => barreOutils(zone, variables));
    const cadre = document.createElement('div');
    cadre.className = 'apercu-discord';
    cadre.innerHTML = '<p class="petit gris">Aperçu sur Discord, construit par le bot avec des valeurs d\'exemple</p><div class="apercu-messages" aria-live="polite"></div>';
    form.querySelector('.champs').before(cadre);
    form.classList.add('avec-apercu');
    const zone = cadre.querySelector('.apercu-messages');
    zone.addEventListener('click', (event) => event.target.closest('.spoiler')?.classList.toggle('vu'));
    let minuteur, demande = 0;
    const rendre = async () => {
        const numero = ++demande;
        const corps = new URLSearchParams(new FormData(form));
        corps.delete('action');
        try {
            const reponse = await fetch(`${form.getAttribute('action')}/apercu`, { method: 'POST', body: corps, credentials: 'same-origin' });
            const donneesApercu = await reponse.json();
            if (numero !== demande) return;
            const heure = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
            zone.innerHTML = donneesApercu.erreur
                ? `<p class="apercu-erreur">${echapper(donneesApercu.erreur)}</p>`
                : `<div class="discord-fenetre">${donneesApercu.messages.map(({ titre, message }) => `${titre ? `<p class="apercu-titre">${echapper(titre)}</p>` : ''}${messageDiscord(message, heure)}`).join('')}</div>`;
        } catch {
            if (numero === demande) zone.innerHTML = '<p class="apercu-erreur">Aperçu indisponible : le site ne répond pas.</p>';
        }
    };
    const plusTard = () => { clearTimeout(minuteur); minuteur = setTimeout(rendre, 250); };
    form.addEventListener('input', plusTard);
    form.addEventListener('change', plusTard);
    form.addEventListener('click', (event) => { if (event.target.closest('[data-retirer], [data-monter], [data-ajouter]')) plusTard(); });
    // Rendu au premier dépliage : inutile de calculer les aperçus de tous les messages au chargement.
    const details = form.closest('details');
    if (details && !details.open) details.addEventListener('toggle', function premier() { if (details.open) { rendre(); details.removeEventListener('toggle', premier); } });
    else rendre();
});

// --- Modifications non enregistrées : signalées à côté du bouton, dans une barre en bas de l'écran, et avant de quitter la page.
let envoi = false;
const barre = document.createElement('div');
barre.className = 'barre-enregistrer';
barre.setAttribute('role', 'region');
barre.setAttribute('aria-label', 'Modifications non enregistrées');
barre.innerHTML = '<p><span class="point" aria-hidden="true"></span>Modifications non enregistrées</p><div><button type="button" class="lien gris" data-annuler>Annuler</button><button type="button" class="btn btn-accent btn-petit" data-enregistrer>Enregistrer</button></div>';
document.body.append(barre);
// La barre suit le formulaire modifié de la section ouverte.
const formulaireEnCours = () => document.querySelector('[data-sections] > section.actif form[data-modifie]');
const majBarre = () => barre.classList.toggle('visible', Boolean(formulaireEnCours()));
document.addEventListener('section', majBarre);
barre.querySelector('[data-enregistrer]').addEventListener('click', () => {
    const form = formulaireEnCours();
    if (!form) return;
    // Le bouton principal du formulaire, pas « Remettre le texte d'origine » ni un retrait à confirmer.
    const principal = form.querySelector('button[type="submit"]:not([value="reset"]):not([data-confirmer])');
    form.requestSubmit(principal || undefined);
});
// Annuler = revenir à ce qui est enregistré : les lignes ajoutées et les aperçus sont recalculés au rechargement.
barre.querySelector('[data-annuler]').addEventListener('click', () => { envoi = true; location.reload(); });
document.querySelectorAll('[data-sections] form[method="POST"], [data-sections] form[method="post"]').forEach(form => {
    const marquer = () => {
        if (form.dataset.modifie) return;
        form.dataset.modifie = '1';
        const bouton = form.querySelector(':scope > .actions-message, :scope > button[type="submit"]');
        bouton?.insertAdjacentHTML('afterend', '<p class="non-enregistre" role="status">Modifications non enregistrées</p>');
        majBarre();
    };
    form.addEventListener('input', marquer);
    form.addEventListener('change', marquer);
    form.addEventListener('click', (event) => { if (event.target.closest('[data-retirer], [data-monter], [data-ajouter]')) marquer(); });
});
// Sur window, après la confirmation de site.js (sur document) : un envoi annulé laisse l'avertissement en place.
window.addEventListener('submit', (event) => {
    if (event.defaultPrevented) return;
    envoi = true;
    event.submitter?.classList.add('envoi');
    barre.classList.add('envoi');
});
window.addEventListener('beforeunload', (event) => {
    if (!envoi && document.querySelector('form[data-modifie]')) event.preventDefault();
});
}

// Une section qui n'a qu'un seul bloc (Commandes, Niveaux…) l'affiche ouvert : rien à choisir.
document.querySelectorAll('[data-sections] > section').forEach(section => {
    const blocs = section.querySelectorAll('details.message-perso');
    if (blocs.length === 1) blocs[0].open = true;
});
