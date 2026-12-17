const net = require('net');
const dns = require('dns').promises;

// Client léger Minecraft Server List Ping (SLP 1.7+) : vérifie si un serveur est en ligne et lit l'échantillon de joueurs.

function varInt(n) {
    const out = [];
    let v = n >>> 0;
    do {
        let b = v & 0x7f;
        v >>>= 7;
        if (v) b |= 0x80;
        out.push(b);
    } while (v);
    return Buffer.from(out);
}

function readVarInt(buf, offset = 0) {
    let num = 0, shift = 0, i = offset;
    while (i < buf.length) {
        const b = buf[i++];
        num |= (b & 0x7f) << shift;
        if (!(b & 0x80)) return { value: num, next: i };
        shift += 7;
        if (shift > 35) return null;
    }
    return null;
}

function packet(id, data) {
    const body = Buffer.concat([varInt(id), data]);
    return Buffer.concat([varInt(body.length), body]);
}

async function resoudreAdresse(adresse) {
    const brute = String(adresse || '').trim();
    if (!brute) return null;
    const [h, pStr] = brute.split(':');
    const host = h.trim();
    if (!host) return null;
    if (pStr && /^\d+$/.test(pStr)) return { host, port: Math.min(65535, Math.max(1, Number(pStr))) };
    try {
        const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
        if (srv?.length) return { host: srv[0].name, port: srv[0].port };
    } catch {}
    return { host, port: 25565 };
}

// L'adresse est tapée par un host : le bot ne doit jamais sonder son propre réseau (boucle locale, réseau privé, métadonnées du cloud).
function adressePublique(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224);
    }
    const v6 = ip.toLowerCase();
    if (v6.startsWith('::ffff:')) return adressePublique(v6.slice(7));
    return !(v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff'));
}

const TAILLE_MAX = 64 * 1024;

async function interroger(adresse, timeoutMs = 3000) {
    const cible = await resoudreAdresse(adresse);
    if (!cible) return { online: false };
    // Connexion à l'IP vérifiée (pas au nom) : un nom qui changerait d'IP entre les deux ne passe pas.
    const ip = net.isIP(cible.host) ? cible.host : (await dns.lookup(cible.host).catch(() => null))?.address;
    if (!ip || !adressePublique(ip)) return { online: false };

    return new Promise((resolve) => {
        const sock = net.createConnection({ host: ip, port: cible.port });
        let buf = Buffer.alloc(0);
        let done = false;
        const finish = (res) => {
            if (done) return;
            done = true;
            sock.destroy();
            resolve(res);
        };
        sock.setTimeout(timeoutMs, () => finish({ online: false }));
        sock.on('error', () => finish({ online: false }));

        sock.on('connect', () => {
            const hostBuf = Buffer.from(cible.host, 'utf8');
            const portBuf = Buffer.alloc(2);
            portBuf.writeUInt16BE(cible.port, 0);
            const handshake = packet(0x00, Buffer.concat([varInt(47), varInt(hostBuf.length), hostBuf, portBuf, varInt(1)]));
            const statusReq = packet(0x00, Buffer.alloc(0));
            sock.write(Buffer.concat([handshake, statusReq]));
        });

        sock.on('data', (chunk) => {
            buf = Buffer.concat([buf, chunk]);
            if (buf.length > TAILLE_MAX) return finish({ online: false });
            const len = readVarInt(buf, 0);
            if (!len || buf.length < len.next + len.value) return;
            const id = readVarInt(buf, len.next);
            if (!id || id.value !== 0x00) return finish({ online: false });
            const strLen = readVarInt(buf, id.next);
            if (!strLen || buf.length < strLen.next + strLen.value) return;
            try {
                const json = JSON.parse(buf.slice(strLen.next, strLen.next + strLen.value).toString('utf8'));
                const sample = Array.isArray(json.players?.sample)
                    ? json.players.sample.map(p => p?.name).filter(n => n && /^[A-Za-z0-9_]{1,16}$/.test(n))
                    : [];
                finish({
                    online: true,
                    playersOnline: json.players?.online ?? 0,
                    playersMax: json.players?.max ?? 0,
                    sample,
                    version: json.version?.name || ''
                });
            } catch {
                finish({ online: false });
            }
        });
    });
}

module.exports = { resoudreAdresse, interroger, adressePublique };
