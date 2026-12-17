const fs = require('fs');
const path = require('path');

// Toute commande posée dans Commandes/<catégorie>/ est chargée, indexée par son nom.
const commands = new Map();
const root = path.join(__dirname, 'Commandes');
for (const category of fs.readdirSync(root)) {
    for (const file of fs.readdirSync(path.join(root, category)).filter(f => f.endsWith('.js'))) {
        const command = require(path.join(root, category, file));
        command.category = category;
        commands.set(command.data.name, command);
    }
}

module.exports = commands;
