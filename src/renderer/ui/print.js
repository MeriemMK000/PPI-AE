// Impression directe : le document est placé dans une zone réservée, seule visible à l'impression.
// Fonctionne à l'identique dans l'application de bureau et dans le navigateur (version web).
export function printDoc(title, d) {
  let el = document.getElementById('print-root');
  if (!el) { el = document.createElement('div'); el.id = 'print-root'; }
  document.body.appendChild(el);
  el.innerHTML = `<style>${d.css}</style>${d.body}`;
  const t0 = document.title;
  document.title = title;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); document.title = t0; };
  addEventListener('afterprint', done, { once: true });
  window.print();
}
