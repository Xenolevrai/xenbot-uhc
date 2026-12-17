// Graphiques du tableau de bord (Chart.js servi en local). Données : <script id="donnees" type="application/json">.
(() => {
    const el = document.getElementById('donnees');
    const d = el ? JSON.parse(el.textContent) : {};
    const encre = '#17150f', accent = '#f2b01e', gris = '#6b665c', trait = '#ddd8cc', vert = '#1f6b3a';
    const eur = (v) => Number(v).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

    if (window.Chart) {
        Chart.defaults.font.family = "'Instrument Sans', 'Segoe UI', sans-serif";
        Chart.defaults.color = gris;
        Chart.defaults.borderColor = trait;
        const base = (extra = {}) => ({ responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, ...extra });
        const faire = {
            ligne: (c) => new Chart(c, { type: 'line', data: { labels: d.serie.labels, datasets: [
                { label: 'Joueurs actifs', data: d.serie.actifs, borderColor: encre, backgroundColor: encre, tension: 0.25 },
                { label: 'Nouveaux', data: d.serie.nouveaux, borderColor: accent, backgroundColor: accent, tension: 0.25 },
                { label: 'Pic de connectés', data: d.serie.pic, borderColor: gris, backgroundColor: gris, borderDash: [4, 4], tension: 0.25 }] }, options: base() }),
            barres: (c) => new Chart(c, { type: 'bar', data: { labels: d.serie.labels, datasets: [{ label: 'Revenu TTC', data: d.serie.revenu, backgroundColor: accent }] },
                options: base({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: (x) => eur(x.raw) } } } }) }),
            ventes: (c) => new Chart(c, { data: { labels: d.serie.map((x) => x.k), datasets: [
                { type: 'bar', label: 'Revenu TTC', data: d.serie.map((x) => x.revenu), backgroundColor: accent, yAxisID: 'y' },
                { type: 'line', label: 'Ventes', data: d.serie.map((x) => x.ventes), borderColor: encre, backgroundColor: encre, yAxisID: 'y1' }] },
                options: base({ scales: { y: { ticks: { callback: eur } }, y1: { position: 'right', grid: { display: false } } } }) }),
            retention: (c) => new Chart(c, { type: 'line', data: { labels: d.courbe.map((x) => x.jour), datasets: [
                { label: 'J1', data: d.courbe.map((x) => x.j1), borderColor: encre, backgroundColor: encre, tension: 0.25, spanGaps: true },
                { label: 'J7', data: d.courbe.map((x) => x.j7), borderColor: accent, backgroundColor: accent, tension: 0.25, spanGaps: true },
                { label: 'J30', data: d.courbe.map((x) => x.j30), borderColor: vert, backgroundColor: vert, tension: 0.25, spanGaps: true }] },
                options: base({ scales: { y: { min: 0, max: 100, ticks: { callback: (v) => v + ' %' } } }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: {
                    label: (x) => `${x.dataset.label} : ${x.raw == null ? '–' : x.raw.toFixed(1) + ' %'}`,
                    afterBody: (i) => `${d.courbe[i[0].dataIndex].taille} nouveaux ce jour-là` } } } }) }),
            barresSimples: (c) => new Chart(c, { type: 'bar', data: { labels: d.parJour.map((x) => x[0]), datasets: [{ label: 'Parties', data: d.parJour.map((x) => x[1]), backgroundColor: encre }] },
                options: base({ plugins: { legend: { display: false } } }) })
        };
        document.querySelectorAll('canvas[data-graph]').forEach((c) => {
            const boite = document.createElement('div');
            boite.className = 'graphe';
            c.replaceWith(boite);
            boite.append(c);
            try { faire[c.dataset.graph](c); } catch (e) { console.error(e); }
        });
    }

    // Carte horaire : 7 lignes (lun → dim) × 24 heures, plus foncé = plus de monde.
    const h = document.querySelector('.carte-horaire');
    if (h && d.horaire) {
        const max = Math.max(1, ...d.horaire.map((x) => x.moy));
        const jours = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
        const mysql = [2, 3, 4, 5, 6, 7, 1]; // DAYOFWEEK : 1 = dimanche
        const cases = [document.createElement('span')];
        for (let k = 0; k < 24; k++) { const s = document.createElement('span'); s.textContent = k; cases.push(s); }
        jours.forEach((j, i) => {
            const t = document.createElement('span'); t.textContent = j; cases.push(t);
            for (let k = 0; k < 24; k++) {
                const v = (d.horaire.find((x) => x.d === mysql[i] && x.h === k) || {}).moy || 0;
                const s = document.createElement('span');
                s.title = `${j} ${k} h : ${v.toFixed(1)} connectés en moyenne`;
                s.style.background = `rgba(242, 176, 30, ${(0.08 + 0.92 * v / max).toFixed(2)})`;
                cases.push(s);
            }
        });
        h.replaceChildren(...cases);
    }
})();
