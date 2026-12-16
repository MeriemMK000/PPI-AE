// Version web : les opérations passent par le serveur (POST api), les fichiers par le navigateur
// (sélecteur de fichier à l'ouverture, téléchargement à l'enregistrement).
const MAX = 60 * 1024 * 1024;
const ACCEPT = { excel: '.xlsx,.xlsm,.xls,.csv', lic: '.lic,.txt', maj: '.ppit', sauvegarde: '.ppisave' };
const TYPES = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12', pdf: 'application/pdf', txt: 'text/plain;charset=utf-8', ppisave: 'application/octet-stream' };

function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function enc(v) {
  if (v instanceof Uint8Array) return { $b64: b64(v) };
  if (v instanceof ArrayBuffer) return { $b64: b64(new Uint8Array(v)) };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = enc(v[k]); return o; }
  return v;
}
function dec(v) {
  if (v && typeof v === 'object') {
    if (typeof v.$b64 === 'string' && Object.keys(v).length === 1) return unb64(v.$b64);
    if (Array.isArray(v)) return v.map(dec);
    const o = {}; for (const k of Object.keys(v)) o[k] = dec(v[k]); return o;
  }
  return v;
}

async function server(op, args) {
  let r;
  try {
    r = await fetch('api', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-ppi': '1' }, body: JSON.stringify({ op, args: enc(args ?? {}) }) });
  } catch { throw new Error('Connexion au serveur impossible : vérifiez votre accès Internet puis réessayez.'); }
  if (r.status === 413) throw new Error('Fichier trop volumineux.');
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('application/json')) throw new Error(`Serveur momentanément indisponible (${r.status}). Réessayez dans un instant.`);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Erreur du serveur.');
  return dec(j.result);
}

function pick(kind) {
  return new Promise((resolve, reject) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = ACCEPT[kind] || ''; i.style.display = 'none';
    document.documentElement.append(i);
    const done = () => i.remove();
    i.addEventListener('change', async () => {
      const f = i.files?.[0];
      done();
      if (!f) return resolve(null);
      if (f.size > MAX) return reject(new Error('Fichier trop volumineux (plus de 60 Mo).'));
      resolve({ name: f.name, path: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    });
    i.addEventListener('cancel', () => { done(); resolve(null); });
    i.click();
  });
}
function download(name, bytes, type) {
  const ext = String(name).split('.').pop().toLowerCase();
  const url = URL.createObjectURL(new Blob([bytes], { type: type || TYPES[ext] || 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.documentElement.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return name;
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* repli ci-dessous */ }
  const t = document.createElement('textarea');
  t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
  document.documentElement.append(t); t.select();
  const ok = document.execCommand('copy'); t.remove();
  return ok;
}
const day = () => new Date().toISOString().slice(0, 10);

export async function webCall(op, args = {}) {
  switch (op) {
    case 'fs:open': return pick(args.kind || 'excel');
    case 'fs:save': return download(args.name, args.bytes);
    case 'fs:reveal': case 'fs:openPath': return true;
    case 'pdf:save': return download(args.name, await server('pdf:render', { html: args.html }), TYPES.pdf);
    case 'licence:openKeyFile': { const f = await pick('lic'); return f ? new TextDecoder().decode(f.bytes) : null; }
    case 'licence:saveRequest': return download('Demande-activation.txt', new TextEncoder().encode(args.text));
    case 'clip:write': return copy(String(args.text ?? ''));
    case 'mail:open': {
      const a = document.createElement('a');
      a.href = `mailto:${encodeURIComponent(args.to || '')}?subject=${encodeURIComponent(args.subject || '')}&body=${encodeURIComponent(args.body || '')}`;
      a.click();
      return true;
    }
    case 'tarif:update': { const f = await pick('maj'); return f ? server('tarif:install', { bytes: f.bytes }) : null; }
    case 'backup:export': return download(`Sauvegarde PPI Studio ${day()}.ppisave`, await server('backup:seal', { password: args.password }));
    case 'backup:import': { const f = await pick('sauvegarde'); return f ? server('backup:restore', { password: args.password, bytes: f.bytes }) : null; }
    case 'app:quit': await server('licence:logout').catch(() => {}); location.reload(); return true;
    default: return server(op, args);
  }
}
