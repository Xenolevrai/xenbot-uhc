// Export CSV (séparateur ; pour Excel en français).
// Une cellule qui commence par = + - @ (texte tapé par un membre…) serait exécutée comme formule par Excel : on la neutralise.
const cellule = (v) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) && isNaN(Number(s)) ? "'" + s : s; };
module.exports = (lignes) => '﻿' + lignes.map((l) => l.map((v) => `"${cellule(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
