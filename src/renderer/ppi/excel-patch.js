// Écrit des valeurs dans un classeur .xlsx / .xlsm existant sans toucher au reste :
// seules les cellules demandées changent ; styles, formules, liaisons externes, commentaires, macros,
// mises en forme conditionnelles et autres feuilles restent identiques octet pour octet.
import JSZip from 'jszip';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const colName = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
export const colIndex = s => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const attr = (tag, name) => tag.match(new RegExp('\\s' + name + '="([^"]*)"'))?.[1];
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const REL_SHEET = /\/relationships\/worksheet$/, REL_SST = /\/relationships\/sharedStrings$/, REL_CALC = /\/relationships\/calcChain$/;

function relTargets(xml, base) {
  const out = [];
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const t = m[0], tg = attr(t, 'Target'), ty = attr(t, 'Type'), id = attr(t, 'Id'), mode = attr(t, 'TargetMode');
    if (mode === 'External' || !tg) { out.push({ id, type: ty, target: tg, external: true }); continue; }
    const p = tg.startsWith('/') ? tg.slice(1) : normalize(base + tg);
    out.push({ id, type: ty, target: tg, path: p });
  }
  return out;
}
function normalize(p) {
  const o = [];
  for (const s of p.split('/')) { if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); }
  return o.join('/');
}

// Localise une feuille par son nom
async function locate(zip, sheetName) {
  const root = await zip.file('_rels/.rels').async('string');
  const wbPath = relTargets(root, '').find(r => /\/officeDocument$/.test(r.type)).path;
  const dir = wbPath.replace(/[^/]*$/, '');
  const relPath = dir + '_rels/' + wbPath.slice(dir.length) + '.rels';
  const wb = await zip.file(wbPath).async('string'), rels = relTargets(await zip.file(relPath).async('string'), dir);
  let rid = null;
  for (const m of wb.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
    if (unesc(attr(m[0], 'name') || '') === sheetName) { rid = m[0].match(/\s[\w]+:id="([^"]+)"/)?.[1]; break; }
  }
  if (!rid) throw new Error(`Feuille « ${sheetName} » introuvable dans le classeur.`);
  const sheet = rels.find(r => r.id === rid);
  return { wbPath, dir, relPath, rels, sheetPath: sheet.path, sst: rels.find(r => REL_SST.test(r.type))?.path, calc: rels.find(r => REL_CALC.test(r.type)) };
}

// Index des lignes de la feuille : position de chaque balise <row>
function indexRows(xml, P) {
  const rows = new Map(), re = new RegExp(`<${P}row\\b([^>]*?)(/?)>`, 'g'), close = `</${P}row>`;
  let m, last = 0;
  while ((m = re.exec(xml))) {
    const r = +(attr(m[0], 'r') || last + 1);
    last = r;
    const openEnd = re.lastIndex;
    if (m[2] === '/') { rows.set(r, { r, start: m.index, openEnd, innerEnd: openEnd, end: openEnd, self: true, open: m[0] }); continue; }
    const ce = xml.indexOf(close, openEnd);
    rows.set(r, { r, start: m.index, openEnd, innerEnd: ce, end: ce + close.length, self: false, open: m[0] });
    re.lastIndex = ce + close.length;
  }
  return rows;
}

// Cherche la cellule de la colonne c dans une ligne ; sinon l'endroit où l'insérer (cellules triées par colonne)
function findCell(xml, row, c, P) {
  const ref = colName(c) + row.r;
  const re = new RegExp(`<${P}c\\b([^>]*?)(/>|>)`, 'g');
  re.lastIndex = row.openEnd;
  let m, k = -1;
  while ((m = re.exec(xml)) && m.index < row.innerEnd) {
    const r = attr(m[0], 'r');
    k = r ? colIndex(r.replace(/\d+/g, '')) : k + 1;
    let end = re.lastIndex;
    if (m[2] === '>') { const ce = xml.indexOf(`</${P}c>`, end); end = ce + P.length + 4; re.lastIndex = end; }
    if (k === c) return { found: true, start: m.index, end, tag: m[0], body: xml.slice(m.index, end) };
    if (k > c) return { found: false, at: m.index };
    if (r && r !== ref && k > c) break;
  }
  return { found: false, at: row.innerEnd };
}

/**
 * cells : [{ r: numéro de ligne Excel, c: colonne (0 = A), v: valeur, t: 'n' | 's' | 'auto' }]
 *   'auto' : nombre si la colonne contient déjà surtout des nombres et que la valeur ne commence pas par 0, sinon texte.
 * widths : [{ c, w }] largeurs des colonnes ajoutées. headerRow : ligne d'en-tête (ignorée pour deviner les types et styles).
 * head: true sur une cellule d'en-tête ajoutée.
 */
export async function patchXlsx(bytes, { sheetName, cells, widths = [], headerRow = 0 }) {
  const zip = await JSZip.loadAsync(bytes);
  const loc = await locate(zip, sheetName);
  let xml = await zip.file(loc.sheetPath).async('string');
  const P = (xml.match(/<(\w+:)?worksheet\b/) || [])[1] || '';
  let rows = indexRows(xml, P);

  // type des colonnes visées, d'après les cellules déjà remplies
  // et style le plus fréquent de chaque colonne, pour les cellules à créer
  const cols = [...new Set(cells.map(x => x.c))], kind = {}, colStyle = {};
  for (const c of cols) {
    let num = 0, txt = 0;
    const st = new Map();
    for (const row of rows.values()) {
      if (row.self || row.r <= headerRow) continue;
      const f = findCell(xml, row, c, P);
      if (!f.found) continue;
      const s = attr(f.tag, 's');
      if (s) st.set(s, (st.get(s) || 0) + 1);
      if (!/<(?:\w+:)?v>|<(?:\w+:)?is>/.test(f.body)) continue;
      const t = attr(f.tag, 't');
      if (!t || t === 'n') num++; else txt++;
    }
    kind[c] = num > txt ? 'n' : 's';
    colStyle[c] = [...st].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }

  // chaînes partagées
  let sst = loc.sst ? await zip.file(loc.sst).async('string') : null;
  const sp = sst ? (sst.match(/<(\w+:)?sst\b/) || [])[1] || '' : '';
  let sstCount = sst ? (sst.match(new RegExp(`<${sp}si[\\s>]`, 'g')) || []).length : 0;
  const added = [], known = new Map();
  const sIndex = v => {
    if (known.has(v)) return known.get(v);
    const i = sstCount + added.length;
    added.push(v); known.set(v, i);
    return i;
  };

  let dropCalc = false, created = 0, written = 0;
  const byRow = new Map();
  for (const x of cells) { if (!byRow.has(x.r)) byRow.set(x.r, []); byRow.get(x.r).push(x); }
  // de la dernière ligne vers la première : les positions déjà indexées restent valables
  for (const r of [...byRow.keys()].sort((a, b) => b - a)) {
    const list = byRow.get(r).sort((a, b) => b.c - a.c);
    let row = rows.get(r);
    if (!row) {
      // ligne absente : on la crée à sa place
      const after = [...rows.values()].filter(x => x.r > r).sort((a, b) => a.r - b.r)[0];
      const sd = xml.match(new RegExp(`<${P}sheetData\\s*/>`));
      const tagOpen = `<${P}row r="${r}">`, tagClose = `</${P}row>`;
      if (after) xml = xml.slice(0, after.start) + tagOpen + tagClose + xml.slice(after.start);
      else if (sd) xml = xml.replace(sd[0], `<${P}sheetData>${tagOpen}${tagClose}</${P}sheetData>`);
      else { const e = xml.indexOf(`</${P}sheetData>`); xml = xml.slice(0, e) + tagOpen + tagClose + xml.slice(e); }
      rows = indexRows(xml, P);
      row = rows.get(r);
      created++;
    }
    let seg = xml.slice(row.start, row.end), base = row.start;
    const local = { ...row, start: 0, openEnd: row.openEnd - base, innerEnd: row.innerEnd - base, end: row.end - base };
    if (local.self) {
      // <row .../> : on l'ouvre
      seg = seg.replace(/\/>$/, '>') + `</${P}row>`;
      local.self = false; local.openEnd = seg.indexOf('>') + 1; local.innerEnd = local.openEnd; local.end = seg.length;
    }
    for (const x of list) {
      const f = findCell(seg, { ...local, r }, x.c, P);
      const left = !f.found && x.c > 0 ? findCell(seg, { ...local, r }, x.c - 1, P) : null;
      const style = f.found ? attr(f.tag, 's') : (x.head ? null : colStyle[x.c]) || (left?.found ? attr(left.tag, 's') : null);
      if (f.found && /<(?:\w+:)?f[\s>]/.test(f.body)) dropCalc = true;
      const ref = colName(x.c) + r, s = style ? ` s="${style}"` : '';
      let v = x.v, t = x.t === 'auto' ? kind[x.c] : x.t;
      if (t === 'n' && (typeof v === 'string' && (/^0\d/.test(v) || !/^-?\d+(\.\d+)?$/.test(v)))) t = 's';
      let cell;
      if (v === '' || v == null) cell = `<${P}c r="${ref}"${s}/>`;
      else if (t === 'n') cell = `<${P}c r="${ref}"${s}><${P}v>${+v}</${P}v></${P}c>`;
      else if (sst != null) cell = `<${P}c r="${ref}"${s} t="s"><${P}v>${sIndex(String(v))}</${P}v></${P}c>`;
      else cell = `<${P}c r="${ref}"${s} t="inlineStr"><${P}is><${P}t>${esc(v)}</${P}t></${P}is></${P}c>`;
      if (f.found) seg = seg.slice(0, f.start) + cell + seg.slice(f.end);
      else seg = seg.slice(0, f.at) + cell + seg.slice(f.at);
      local.innerEnd = seg.lastIndexOf(`</${P}row>`); local.end = seg.length;
      written++;
    }
    // l'attribut spans n'est qu'une indication : on l'élargit si besoin
    const sp0 = attr(seg.slice(0, local.openEnd), 'spans');
    if (sp0) {
      const [a, b] = sp0.split(':').map(Number), mx = Math.max(...list.map(x => x.c + 1)), mn = Math.min(...list.map(x => x.c + 1));
      if (mx > b || mn < a) seg = seg.replace(` spans="${sp0}"`, ` spans="${Math.min(a, mn)}:${Math.max(b, mx)}"`);
    }
    xml = xml.slice(0, base) + seg + xml.slice(row.end);
  }

  // colonnes ajoutées : largeur, et découpe des plages <col> qui les recouvrent
  if (widths.length) {
    const colsRe = new RegExp(`<${P}cols>([\\s\\S]*?)</${P}cols>`);
    let inner = (xml.match(colsRe) || [])[1];
    const had = inner != null;
    inner = inner || '';
    const items = [...inner.matchAll(new RegExp(`<${P}col\\b[^>]*/>`, 'g'))].map(m => m[0]);
    const set = new Set(widths.map(w => w.c + 1));
    const out = [];
    for (const it of items) {
      const lo = +attr(it, 'min'), hi = +attr(it, 'max');
      let a = lo;
      for (let k = lo; k <= hi + 1; k++) {
        if (k > hi || set.has(k)) {
          if (k > a) out.push(it.replace(/\smin="\d+"/, ` min="${a}"`).replace(/\smax="\d+"/, ` max="${k - 1}"`));
          a = k + 1;
        }
      }
    }
    for (const w of widths) out.push(`<${P}col min="${w.c + 1}" max="${w.c + 1}" width="${w.w}" customWidth="1"/>`);
    out.sort((x, y) => +attr(x, 'min') - +attr(y, 'min'));
    const block = `<${P}cols>${out.join('')}</${P}cols>`;
    if (had) xml = xml.replace(colsRe, block);
    else xml = xml.replace(new RegExp(`<${P}sheetData\\b`), block + `<${P}sheetData`);
    const dm = xml.match(new RegExp(`<${P}dimension ref="([^"]+)"`));
    if (dm) {
      const [a, b = a] = dm[1].split(':'), mx = Math.max(...widths.map(w => w.c));
      const bc = colIndex(b.replace(/\d+/g, ''));
      if (mx > bc) xml = xml.replace(dm[0], `<${P}dimension ref="${a}:${colName(mx)}${b.replace(/\D+/g, '')}"`);
    }
  }

  zip.file(loc.sheetPath, xml, { createFolders: false });
  if (added.length) {
    const add = added.map(v => `<${sp}si><${sp}t${/^\s|\s$/.test(v) ? ' xml:space="preserve"' : ''}>${esc(v)}</${sp}t></${sp}si>`).join('');
    sst = sst.replace(new RegExp(`</${sp}sst>\\s*$`), add + `</${sp}sst>`);
    const total = sstCount + added.length;
    sst = sst.replace(/(<(?:\w+:)?sst\b[^>]*?)\suniqueCount="\d+"/, `$1 uniqueCount="${total}"`)
      .replace(/(<(?:\w+:)?sst\b[^>]*?)\scount="(\d+)"/, (_, a, n) => `${a} count="${+n + added.length}"`);
    zip.file(loc.sst, sst, { createFolders: false });
  }
  if (dropCalc && loc.calc) {
    // une formule remplacée : Excel recalcule sa chaîne de calcul à l'ouverture
    zip.remove(loc.calc.path);
    const rx = await zip.file(loc.relPath).async('string');
    zip.file(loc.relPath, rx.replace(new RegExp(`<Relationship\\b[^>]*Id="${loc.calc.id}"[^>]*/>`), ''), { createFolders: false });
    const ct = await zip.file('[Content_Types].xml').async('string');
    zip.file('[Content_Types].xml', ct.replace(/<Override\b[^>]*PartName="\/[^"]*calcChain\.xml"[^>]*\/>/, ''), { createFolders: false });
  }
  const out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { bytes: out, written, created, kinds: kind };
}
