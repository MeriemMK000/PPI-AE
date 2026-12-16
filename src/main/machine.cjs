'use strict';
// Empreinte du poste. fp : identifiant de l'installation du système (MachineGuid sous Windows),
// toujours lisible, donc stable d'un démarrage à l'autre. hw : identifiant de la carte mère (UUID SMBIOS),
// vérifié en plus quand il est lisible, pour refuser un disque cloné sur un autre ordinateur.
const crypto = require('node:crypto');
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const run = (cmd, args) => new Promise(ok => {
  execFile(cmd, args, { timeout: 15000, windowsHide: true }, (err, out) => ok(err ? '' : String(out || '')));
});
const h = (tag, v) => crypto.createHash('sha256').update(`PPI-STUDIO|${tag}|${v}`).digest('hex');
// UUID factices fréquents sur les cartes mères bon marché ou les machines virtuelles mal configurées
const FAKE = /^(0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12}|03000200-0400-0500-0006-000700080009|12345678-1234-5678-90ab-cddeefaabbcc)$/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

async function windowsIds() {
  let guid = '';
  for (const flag of ['/reg:64', '/reg:32']) {
    const out = await run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', flag]);
    const m = out.match(UUID);
    if (m) { guid = m[0]; break; }
  }
  let uuid = (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '(Get-CimInstance -ClassName Win32_ComputerSystemProduct).UUID'])).match(UUID)?.[0] || '';
  if (!uuid) uuid = (await run('wmic', ['csproduct', 'get', 'uuid'])).match(UUID)?.[0] || '';
  return { guid, uuid };
}
async function macIds() {
  const out = await run('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']);
  const m = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
  return { guid: m ? m[1] : '', uuid: '' };
}
function linuxIds() {
  const rd = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  return { guid: rd('/etc/machine-id') || rd('/var/lib/dbus/machine-id'), uuid: rd('/sys/class/dmi/id/product_uuid') };
}

let cache = null;
async function machine() {
  if (cache) return cache;
  const ids = process.platform === 'win32' ? await windowsIds() : process.platform === 'darwin' ? await macIds() : linuxIds();
  if (!ids.guid) throw new Error('Identifiant du poste illisible');
  const uuid = ids.uuid && !FAKE.test(ids.uuid) ? ids.uuid.toLowerCase() : '';
  const full = h('fp', ids.guid.toLowerCase());
  cache = { full, fp: full.slice(0, 32), hw: uuid ? h('hw', uuid).slice(0, 16) : '' };
  return cache;
}

module.exports = { machine };
