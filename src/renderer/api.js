// Appels au processus principal (application de bureau) ou au serveur (version web).
import { webCall } from './web.js';
export async function call(op, args) {
  if (!window.ppi) return webCall(op, args);
  try { return await window.ppi.call(op, args); }
  catch (e) { throw new Error(String(e?.message || e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')); }
}
