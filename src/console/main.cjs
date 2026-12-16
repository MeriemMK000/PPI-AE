'use strict';
// Console de l'éditeur : émission des licences, registre des clients, mises à jour signées du tarif.
// Elle contient la clé privée : à installer uniquement sur le poste de l'éditeur.
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const L = require('../shared/licence-core.cjs');
const { issue, nextId, tariffPackage } = require('../shared/emission.cjs');
const PRODUIT = require('../shared/produit.json');

/* global __PRIVATE_KEY__, __DATA_KEY__, __LEXIQUE__ */
const KEYS = { privateKey: __PRIVATE_KEY__, dataKeyHex: __DATA_KEY__ };
const LEX = __LEXIQUE__;
const DEV = !app.isPackaged;
if (DEV && process.env.PPI_USER_DATA) app.setPath('userData', process.env.PPI_USER_DATA);
app.setName(PRODUIT.nom + ' Console');
if (!app.requestSingleInstanceLock()) app.quit();

let win;
const regFile = () => path.join(app.getPath('userData'), 'registre.json');
const readReg = () => { try { return JSON.parse(fs.readFileSync(regFile(), 'utf8')); } catch { return []; } };
const writeReg = r => { fs.mkdirSync(path.dirname(regFile()), { recursive: true }); fs.writeFileSync(regFile() + '.tmp', JSON.stringify(r, null, 1)); fs.renameSync(regFile() + '.tmp', regFile()); };

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 1100, minHeight: 680, show: false, backgroundColor: '#f3f6f8', title: `${PRODUIT.nom} Console`,
    icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#ffffff', symbolColor: '#4f6170', height: 60 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: DEV },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

async function save({ name, bytes, text, filters }) {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: filters || [] });
  if (r.canceled || !r.filePath) return null;
  await fsp.writeFile(r.filePath, text != null ? text : Buffer.from(bytes));
  return r.filePath;
}

const OPS = {
  'app:info': () => ({ ...PRODUIT, version: app.getVersion(), dev: DEV }),
  'req:decode': a => { const d = L.decodeRequest(a.text); return d.ok ? { ...d, poste: L.posteCode(d.info.fp) } : d; },
  'lic:issue': a => {
    const d = L.decodeRequest(a.text);
    if (!d.ok) throw new Error(d.error);
    const info = { ...d.info, co: a.societe || d.info.co, em: a.email || d.info.em, nif: a.nif ?? d.info.nif };
    const reg = readReg(), now = new Date();
    const id = nextId(reg, now.getFullYear());
    const { key, payload } = issue({ info, id, exp: a.exp || L.defaultExpiry(now), ed: a.edition || 'Standard', now }, KEYS);
    const prev = reg.filter(e => e.email === payload.em);
    const entry = {
      id, societe: payload.co, email: payload.em, nif: payload.nif, tel: d.info.tel || '', poste: L.posteCode(payload.fp), fp: payload.fp,
      emission: payload.iss, echeance: payload.exp, edition: payload.ed, prix: +a.prix || 0, paye: !!a.paye, note: a.note || '',
      type: prev.length ? (prev.some(e => e.fp === payload.fp) ? 'Renouvellement' : 'Changement de poste') : 'Nouvelle', cle: key, t: now.toISOString(),
    };
    reg.unshift(entry);
    writeReg(reg);
    return { key, entry };
  },
  'reg:list': () => readReg(),
  'reg:update': a => { const reg = readReg(), e = reg.find(x => x.id === a.id); if (!e) throw new Error('Licence introuvable.'); Object.assign(e, a.patch); writeReg(reg); return e; },
  'reg:delete': a => { writeReg(readReg().filter(x => x.id !== a.id)); return true; },
  'reg:exportCsv': async () => {
    const cols = ['id', 'type', 'societe', 'email', 'nif', 'tel', 'poste', 'emission', 'echeance', 'edition', 'prix', 'paye', 'note'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '﻿' + [cols.join(';'), ...readReg().map(e => cols.map(c => q(e[c])).join(';'))].join('\r\n');
    return save({ name: 'Registre des licences.csv', text: csv, filters: [{ name: 'CSV', extensions: ['csv'] }] });
  },
  'lic:save': a => save({ name: `${a.name}.lic`, text: a.key, filters: [{ name: 'Clé de licence', extensions: ['lic'] }] }),
  'tarif:package': async a => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Tarif structuré (tarif.json)', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const D = JSON.parse(await fsp.readFile(r.filePaths[0], 'utf8'));
    if (!Array.isArray(D.r) || !Array.isArray(D.h)) throw new Error('Ce fichier n’est pas un tarif structuré (tarif.json).');
    const nf = path.join(path.dirname(r.filePaths[0]), 'notes.json');
    const notes = fs.existsSync(nf) ? JSON.parse(await fsp.readFile(nf, 'utf8')) : {};
    const pkg = tariffPackage({ payload: { v: 1, D, notes, ...LEX }, edition: a.edition, date: a.date, notes: a.notes || '' }, KEYS);
    const f = await save({ name: `Mise à jour ${a.edition}.ppit`, text: pkg, filters: [{ name: 'Mise à jour du tarif', extensions: ['ppit'] }] });
    return f ? { file: f, lignes: D.r.length } : null;
  },
  'clip:write': a => { clipboard.writeText(String(a.text)); return true; },
  'mail:open': a => shell.openExternal(`mailto:${encodeURIComponent(a.to || '')}?subject=${encodeURIComponent(a.subject || '')}&body=${encodeURIComponent(a.body || '')}`).then(() => true),
  'app:quit': () => { app.quit(); return true; },
};
ipcMain.handle('ppi:call', async (e, op, args) => {
  if (e.senderFrame?.url && !e.senderFrame.url.startsWith('file://')) throw new Error('Origine refusée');
  const f = OPS[op];
  if (!f) throw new Error('Opération inconnue : ' + op);
  try { return await f(args || {}); } catch (err) { throw new Error(err?.message || String(err)); }
});
