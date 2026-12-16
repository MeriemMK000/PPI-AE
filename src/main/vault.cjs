'use strict';
// Coffre local : toutes les données de l'utilisateur (compte, licence, listes, bibliothèque, fichiers d'origine)
// sont chiffrées en AES-256-GCM avec une clé dérivée de l'empreinte du poste.
// Copié sur un autre ordinateur, le coffre est illisible.
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const SAFE = /^[a-z0-9][a-z0-9_.-]{0,80}$/i;

class Vault {
  constructor(dir, secret) { this.dir = dir; this.secret = secret; this.key = null; this.moved = ''; }

  init() {
    fs.mkdirSync(this.dir, { recursive: true });
    const metaF = path.join(this.dir, 'coffre.json');
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(metaF, 'utf8')); } catch { meta = null; }
    if (meta?.salt) {
      this.key = this.derive(meta.salt);
      if (!this.check()) {
        // coffre créé sur un autre poste : on le met de côté, sans rien effacer
        const away = this.dir + '-autre-poste-' + Date.now();
        fs.renameSync(this.dir, away);
        this.moved = away;
        fs.mkdirSync(this.dir, { recursive: true });
        meta = null;
      }
    }
    if (!meta?.salt) {
      meta = { v: 1, salt: crypto.randomBytes(16).toString('base64') };
      fs.writeFileSync(metaF, JSON.stringify(meta));
      this.key = this.derive(meta.salt);
      this.writeSync('controle', Buffer.from('PPI-STUDIO'));
    }
    return this;
  }
  derive(salt) {
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(this.secret, 'hex'), Buffer.from(salt, 'base64'), Buffer.from('PPI/vault/v1'), 32));
  }
  check() {
    try { return this.readSync('controle')?.toString() === 'PPI-STUDIO'; } catch { return false; }
  }
  file(name) {
    const parts = String(name).split('/');
    if (!parts.every(p => SAFE.test(p))) throw new Error('Nom de fichier refusé : ' + name);
    return path.join(this.dir, ...parts) + '.dat';
  }
  seal(buf) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([c.update(buf), c.final()]);
    return Buffer.concat([Buffer.from('PV1'), iv, c.getAuthTag(), ct]);
  }
  open(b) {
    if (b.subarray(0, 3).toString() !== 'PV1') throw new Error('Fichier du coffre inconnu');
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, b.subarray(3, 15));
    d.setAuthTag(b.subarray(15, 31));
    return Buffer.concat([d.update(b.subarray(31)), d.final()]);
  }
  readSync(name) {
    const f = this.file(name);
    if (!fs.existsSync(f)) return null;
    return this.open(fs.readFileSync(f));
  }
  writeSync(name, buf) {
    const f = this.file(name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', this.seal(buf));
    fs.renameSync(f + '.tmp', f);
  }
  async read(name) {
    const f = this.file(name);
    let b;
    try { b = await fsp.readFile(f); } catch { return null; }
    return this.open(b);
  }
  async write(name, buf) {
    const f = this.file(name);
    await fsp.mkdir(path.dirname(f), { recursive: true });
    const tmp = f + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    await fsp.writeFile(tmp, this.seal(Buffer.from(buf)));
    await fsp.rename(tmp, f);
  }
  async readJSON(name, fallback = null) {
    const b = await this.read(name);
    if (!b) return fallback;
    try { return JSON.parse(b.toString('utf8')); } catch { return fallback; }
  }
  writeJSON(name, obj) { return this.write(name, Buffer.from(JSON.stringify(obj), 'utf8')); }
  readJSONSync(name, fallback = null) {
    try { const b = this.readSync(name); return b ? JSON.parse(b.toString('utf8')) : fallback; } catch { return fallback; }
  }
  writeJSONSync(name, obj) { this.writeSync(name, Buffer.from(JSON.stringify(obj), 'utf8')); }
  async remove(name) { try { await fsp.unlink(this.file(name)); } catch { /* déjà absent */ } }
  async list(dir) {
    if (!SAFE.test(dir)) return [];
    try { return (await fsp.readdir(path.join(this.dir, dir))).filter(f => f.endsWith('.dat')).map(f => f.slice(0, -4)); } catch { return []; }
  }
  // sauvegarde portable : tout le coffre, chiffré avec un mot de passe choisi par l'utilisateur
  async exportAll() {
    const out = {};
    const walk = async (rel) => {
      for (const e of await fsp.readdir(path.join(this.dir, rel), { withFileTypes: true })) {
        const r = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) await walk(r);
        else if (e.name.endsWith('.dat') && !/^(controle|licence|compte|horloge)\.dat$/.test(r)) {
          const name = r.slice(0, -4);
          // un fichier abîmé n’empêche pas de sauvegarder tout le reste
          try { out[name] = (await this.read(name)).toString('base64'); } catch { this.skipped = [...(this.skipped || []), name]; }
        }
      }
    };
    await walk('');
    return out;
  }
}

module.exports = { Vault };
