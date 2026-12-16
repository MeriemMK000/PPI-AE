'use strict';
// Processus principal de l'application cliente.
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, session, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { machine } = require('./machine.cjs');
const { Vault } = require('./vault.cjs');
const { LicenceManager } = require('./licence.cjs');
const { openTariff, sealBackup, restoreBackup, openTariffPackage, aiCall } = require('./services.cjs');
const L = require('../shared/licence-core.cjs');
const PRODUIT = require('../shared/produit.json');

/* global __PUBLIC_KEY__ */
const PUBLIC_KEY = __PUBLIC_KEY__;
const DEV = !app.isPackaged;

if (DEV && process.env.PPI_USER_DATA) app.setPath('userData', process.env.PPI_USER_DATA);
const NOW = DEV && process.env.PPI_NOW ? () => new Date(process.env.PPI_NOW) : () => new Date();

app.setName(PRODUIT.nom);
if (!app.requestSingleInstanceLock()) { app.quit(); }
nativeTheme.themeSource = 'light';

let win = null, lic = null, vault = null, tarifCache = null, bootError = '';
const product = { ...PRODUIT, version: app.getVersion() };

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1120, minHeight: 680, show: false, backgroundColor: '#f3f6f8',
    title: PRODUIT.nom, icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#ffffff', symbolColor: '#4f6170', height: 60 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      devTools: DEV, spellcheck: false,
    },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => { win.show(); if (DEV && process.env.PPI_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' }); });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  try {
    const m = await machine();
    vault = new Vault(path.join(app.getPath('userData'), 'coffre'), m.full).init();
    lic = new LicenceManager({ vault, machine: m, publicKey: PUBLIC_KEY, product, now: NOW });
  } catch (e) {
    bootError = String(e?.message || e);
  }
  createWindow();
  setInterval(() => lic?.tick(), 10 * 60 * 1000);
});

// ---- tarif : fichier livré avec l'application ou mise à jour installée par l'utilisateur
function tariffFiles() {
  return [path.join(app.getPath('userData'), 'tarif-maj.bin'), path.join(__dirname, 'tarif.bin')];
}
function loadTariff() {
  if (tarifCache) return tarifCache;
  const key = lic.dataKey();
  let last = null;
  for (const f of tariffFiles()) {
    if (!fs.existsSync(f)) continue;
    try { tarifCache = openTariff(fs.readFileSync(f), key); return tarifCache; } catch (e) { last = e; }
  }
  throw new Error('Tarif illisible : ' + (last?.message || 'fichier absent'));
}

// ---- fichiers
const FILTERS = {
  excel: [{ name: 'Classeurs Excel ou CSV', extensions: ['xlsx', 'xlsm', 'xls', 'csv'] }],
  xlsx: [{ name: 'Classeur Excel', extensions: ['xlsx'] }],
  xlsm: [{ name: 'Classeur Excel avec macros', extensions: ['xlsm'] }],
  pdf: [{ name: 'Document PDF', extensions: ['pdf'] }],
  sauvegarde: [{ name: `Sauvegarde ${PRODUIT.nom}`, extensions: ['ppisave'] }],
  maj: [{ name: 'Mise à jour du tarif', extensions: ['ppit'] }],
  lic: [{ name: 'Clé de licence', extensions: ['lic', 'txt'] }],
  txt: [{ name: 'Texte', extensions: ['txt'] }],
};
async function openFile(kind) {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: FILTERS[kind] || [] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = r.filePaths[0], st = await fsp.stat(f);
  if (st.size > 60 * 1024 * 1024) throw new Error('Fichier trop volumineux (plus de 60 Mo).');
  return { name: path.basename(f), path: f, bytes: new Uint8Array(await fsp.readFile(f)) };
}
async function saveFile({ name, bytes, kind }) {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: FILTERS[kind] || [] });
  if (r.canceled || !r.filePath) return null;
  await fsp.writeFile(r.filePath, Buffer.from(bytes));
  return r.filePath;
}

// ---- PDF : la page fournie est imprimée dans une fenêtre cachée, sans script
async function pdf({ html, name }) {
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await w.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(html, 'utf8').toString('base64'));
    const data = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { top: 0.4, bottom: 0.5, left: 0.4, right: 0.4 } });
    return saveFile({ name, bytes: data, kind: 'pdf' });
  } finally { w.destroy(); }
}

// ---- sauvegarde portable chiffrée par mot de passe
async function exportBackup(pwd) {
  const out = await sealBackup(vault, pwd);
  return saveFile({ name: `Sauvegarde ${PRODUIT.nom} ${L.isoDay(new Date())}.ppisave`, bytes: out, kind: 'sauvegarde' });
}
async function importBackup(pwd) {
  const f = await openFile('sauvegarde');
  return f ? restoreBackup(vault, f.bytes, pwd) : null;
}

// ---- mise à jour du tarif : paquet signé par l'éditeur
async function updateTariff() {
  const f = await openFile('maj');
  if (!f) return null;
  const { bin, json, info } = openTariffPackage(f.bytes, PUBLIC_KEY, lic.dataKey());
  await fsp.writeFile(path.join(app.getPath('userData'), 'tarif-maj.bin'), bin);
  tarifCache = json;
  return info;
}

// ---- liste des opérations permises selon l'état de la licence
const ANY = ['activation', 'horloge', 'expiree', 'motdepasse', 'verrouille', 'pret'];
const OPS = {
  'app:info': [ANY, () => ({ ...product, bootError, electron: process.versions.electron, plateforme: process.platform, dev: DEV })],
  'licence:status': [ANY, () => lic ? lic.summary() : { state: 'erreur', problem: bootError, produit: product }],
  'licence:request': [ANY, a => lic.request(a)],
  'licence:activate': [ANY, a => { const r = lic.activate(a.key); if (r.ok) tarifCache = null; return r; }],
  'licence:setPassword': [['motdepasse'], a => lic.setPassword(a.password)],
  'licence:login': [['verrouille', 'pret'], a => lic.login(a.email, a.password)],
  'licence:logout': [ANY, () => lic.logout()],
  'licence:changePassword': [['pret'], a => lic.changePassword(a.old, a.password)],
  'licence:resetPassword': [['verrouille'], a => lic.resetPassword(a.key, a.password)],
  'licence:openKeyFile': [ANY, async () => { const f = await openFile('lic'); return f ? Buffer.from(f.bytes).toString('utf8') : null; }],
  'licence:saveRequest': [ANY, a => saveFile({ name: 'Demande-activation.txt', bytes: Buffer.from(a.text, 'utf8'), kind: 'txt' })],
  'tarif:get': [['pret'], () => loadTariff()],
  'tarif:update': [['pret'], () => updateTariff()],
  'store:get': [['pret'], a => vault.readJSON('doc/' + a.name, a.fallback ?? null)],
  'store:set': [['pret'], async a => { await vault.writeJSON('doc/' + a.name, a.value); return true; }],
  'store:readOnly': [['expiree', 'pret'], a => vault.readJSON('doc/' + a.name, a.fallback ?? null)],
  'liste:get': [['pret', 'expiree'], a => vault.readJSON('listes/' + a.id)],
  'liste:put': [['pret'], async a => { await vault.writeJSON('listes/' + a.id, a.doc); return true; }],
  'liste:delete': [['pret'], async a => { await vault.remove('listes/' + a.id); await vault.remove('fichiers/' + a.id); return true; }],
  'fichier:get': [['pret', 'expiree'], async a => { const b = await vault.read('fichiers/' + a.id); return b ? new Uint8Array(b) : null; }],
  'fichier:put': [['pret'], async a => { await vault.write('fichiers/' + a.id, Buffer.from(a.bytes)); return true; }],
  'fs:open': [['pret'], a => openFile(a.kind || 'excel')],
  'fs:save': [['pret', 'expiree'], a => saveFile(a)],
  'fs:reveal': [['pret', 'expiree'], a => { shell.showItemInFolder(String(a.path)); return true; }],
  'fs:openPath': [['pret', 'expiree'], a => shell.openPath(String(a.path))],
  'pdf:save': [['pret', 'expiree'], a => pdf(a)],
  'clip:write': [ANY, a => { clipboard.writeText(String(a.text)); return true; }],
  'mail:open': [ANY, a => {
    const u = `mailto:${encodeURIComponent(a.to || PRODUIT.contactEmail)}?subject=${encodeURIComponent(a.subject || '')}&body=${encodeURIComponent(a.body || '')}`;
    return shell.openExternal(u).then(() => true);
  }],
  'backup:export': [['pret', 'expiree'], a => exportBackup(a.password)],
  'backup:import': [['pret'], a => importBackup(a.password)],
  'ia:call': [['pret'], a => aiCall(vault, a)],
  'app:quit': [ANY, () => { app.quit(); return true; }],
};

ipcMain.handle('ppi:call', async (e, op, args) => {
  if (e.senderFrame?.url && !e.senderFrame.url.startsWith('file://')) throw new Error('Origine refusée');
  const def = OPS[op];
  if (!def) throw new Error('Opération inconnue : ' + op);
  if (!lic && !['app:info', 'licence:status', 'app:quit'].includes(op)) throw new Error(bootError || 'Démarrage incomplet');
  const st = lic ? lic.state() : 'erreur';
  if (!def[0].includes(st)) throw new Error(st === 'verrouille' ? 'Session verrouillée.' : st === 'expiree' ? 'Licence expirée.' : 'Opération non autorisée.');
  try { return await def[1](args || {}); }
  catch (err) { throw new Error(err?.message || String(err)); }
});
