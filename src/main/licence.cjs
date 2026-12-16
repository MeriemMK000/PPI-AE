'use strict';
// Gestion de la licence du poste : activation, compte unique (e-mail + mot de passe), échéance, horloge.
const crypto = require('node:crypto');
const L = require('../shared/licence-core.cjs');

const DAY = 864e5;
const scrypt = (pwd, salt) => crypto.scryptSync(String(pwd).normalize('NFC'), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });

class LicenceManager {
  constructor({ vault, machine, publicKey, product, now = () => new Date() }) {
    Object.assign(this, { vault, machine, publicKey, product, now });
    this.session = false;
    this.fails = 0;
    this.lic = vault.readJSONSync('licence');
    this.account = vault.readJSONSync('compte');
    this.clock = vault.readJSONSync('horloge', { max: 0 });
    this.problem = '';
    if (this.lic) {
      const r = this.check(this.lic.key);
      if (!r.ok) { this.problem = r.error; this.lic = null; }
      else this.lic.payload = r.payload;
    }
    this.tick();
  }

  // vérifie qu'une clé est authentique et faite pour ce poste
  check(key) {
    const v = L.verifyLicence(key, this.publicKey);
    if (!v.ok) return { ok: false, error: v.error === 'signature' ? 'signature' : 'format' };
    const p = v.payload;
    if (p.fp !== this.machine.fp) return { ok: false, error: 'poste', payload: p };
    if (p.hw && this.machine.hw && p.hw !== this.machine.hw) return { ok: false, error: 'poste', payload: p };
    try { L.unwrapDataKey(p.dk, this.machine.fp, p.id); } catch { return { ok: false, error: 'poste', payload: p }; }
    return { ok: true, payload: p, key: v.key };
  }

  // l'horloge ne doit pas reculer : on garde la date la plus avancée déjà vue
  tick() {
    const t = this.now().getTime();
    if (t > (this.clock.max || 0)) {
      this.clock = { max: t };
      try { this.vault.writeJSONSync('horloge', this.clock); } catch { /* disque plein : sans conséquence */ }
    }
  }
  clockBack() { return this.clock.max && this.now().getTime() < this.clock.max - 2 * DAY; }

  state() {
    if (!this.lic) return 'activation';
    if (this.clockBack()) return 'horloge';
    this.tick();
    if (L.isExpired(this.lic.payload.exp, this.now())) return 'expiree';
    if (!this.account || this.account.email !== this.lic.payload.em) return 'motdepasse';
    if (!this.session) return 'verrouille';
    return 'pret';
  }

  summary() {
    const p = this.lic?.payload;
    return {
      state: this.state(),
      problem: this.problem,
      poste: L.posteCode(this.machine.fp),
      produit: this.product,
      licence: p ? {
        id: p.id, societe: p.co, email: p.em, nif: p.nif || '', emission: p.iss, echeance: p.exp, edition: p.ed || 'Standard',
        postes: p.po || 1, joursRestants: L.daysLeft(p.exp, this.now()), activeeLe: this.lic.at || '',
      } : null,
    };
  }

  request(info) {
    const co = String(info?.societe || '').trim().slice(0, 120), em = L.cleanEmail(info?.email);
    if (!co) throw new Error('Indiquez le nom de l’entreprise.');
    if (!L.validEmail(em)) throw new Error('Adresse e-mail invalide.');
    return {
      code: L.encodeRequest({
        co, em, nif: String(info?.nif || '').trim().slice(0, 40), tel: String(info?.tel || '').trim().slice(0, 40),
        fp: this.machine.fp, hw: this.machine.hw, app: this.product.version, t: this.now().toISOString(),
      }),
      poste: L.posteCode(this.machine.fp),
    };
  }

  activate(key) {
    const r = this.check(key);
    if (!r.ok) {
      const msg = {
        format: 'Ce texte n’est pas une clé de licence complète. Copiez toute la clé, elle commence par PPI1.',
        signature: 'Cette clé n’est pas authentique ou a été modifiée.',
        poste: 'Cette clé a été établie pour un autre poste. Elle ne peut pas être utilisée sur cet ordinateur.',
      }[r.error];
      return { ok: false, error: msg || 'Clé refusée.' };
    }
    if (L.isExpired(r.payload.exp, this.now())) return { ok: false, error: `Cette licence a expiré le ${fr(r.payload.exp)}.` };
    if (this.lic && this.lic.payload.exp > r.payload.exp && this.lic.payload.em === r.payload.em)
      return { ok: false, error: 'La licence installée est plus récente que celle-ci.' };
    const same = this.account && this.account.email === r.payload.em;
    this.lic = { key: r.key, payload: r.payload, at: this.now().toISOString() };
    this.vault.writeJSONSync('licence', { key: r.key, at: this.lic.at });
    if (!same) { this.account = null; this.session = false; }
    this.problem = '';
    return { ok: true, renouvellement: same, summary: this.summary() };
  }

  setPassword(pwd) {
    if (!this.lic) throw new Error('Activez d’abord la licence.');
    if (this.account && this.account.email === this.lic.payload.em) throw new Error('Le mot de passe est déjà défini.');
    strong(pwd);
    const salt = crypto.randomBytes(16);
    this.account = { email: this.lic.payload.em, salt: salt.toString('base64'), hash: scrypt(pwd, salt).toString('base64'), t: this.now().toISOString() };
    this.vault.writeJSONSync('compte', this.account);
    this.session = true;
    return this.summary();
  }

  async login(email, pwd) {
    if (this.state() !== 'verrouille') return { ok: this.state() === 'pret', summary: this.summary() };
    if (this.fails >= 5) await new Promise(r => setTimeout(r, Math.min(30, (this.fails - 4) * 3) * 1000));
    const good = L.cleanEmail(email) === this.account.email &&
      crypto.timingSafeEqual(scrypt(pwd, Buffer.from(this.account.salt, 'base64')), Buffer.from(this.account.hash, 'base64'));
    if (!good) { this.fails++; return { ok: false, error: 'E-mail ou mot de passe incorrect.' }; }
    this.fails = 0;
    this.session = true;
    return { ok: true, summary: this.summary() };
  }

  logout() { this.session = false; return this.summary(); }

  changePassword(old, pwd) {
    if (this.state() !== 'pret') throw new Error('Session fermée.');
    const ok = crypto.timingSafeEqual(scrypt(old, Buffer.from(this.account.salt, 'base64')), Buffer.from(this.account.hash, 'base64'));
    if (!ok) throw new Error('Mot de passe actuel incorrect.');
    strong(pwd);
    const salt = crypto.randomBytes(16);
    this.account = { ...this.account, salt: salt.toString('base64'), hash: scrypt(pwd, salt).toString('base64'), t: this.now().toISOString() };
    this.vault.writeJSONSync('compte', this.account);
    return true;
  }

  // mot de passe oublié : la clé de licence installée prouve que l'on est bien le titulaire
  resetPassword(key, pwd) {
    if (!this.lic) throw new Error('Aucune licence installée.');
    const r = this.check(key);
    if (!r.ok || r.payload.id !== this.lic.payload.id) throw new Error('Saisissez la clé de licence installée sur ce poste.');
    strong(pwd);
    this.account = null;
    return this.setPassword(pwd);
  }

  dataKey() {
    const p = this.lic.payload;
    return L.unwrapDataKey(p.dk, this.machine.fp, p.id);
  }
}

function strong(pwd) {
  const s = String(pwd || '');
  if (s.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
  if (!/\d/.test(s) || !/\p{L}/u.test(s)) throw new Error('Le mot de passe doit contenir des lettres et des chiffres.');
}
const fr = d => d.split('-').reverse().join('/');

module.exports = { LicenceManager };
