// Lógica compartida entre la página y el service worker (sin DOM).

export const DEFAULT_REMIND_DAYS = 30;

export function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayISO() {
  return toISO(new Date());
}

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysUntil(iso) {
  return Math.round((parseISO(iso) - parseISO(todayISO())) / 86400000);
}

export function fmtDate(iso) {
  return parseISO(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// key: ok | soon | expired | none
export function status(doc) {
  if (!doc.expires) return { key: 'none', label: 'Sin caducidad', days: Infinity };
  const d = daysUntil(doc.expires);
  const remind = doc.remindDays ?? DEFAULT_REMIND_DAYS;
  if (d < 0) return { key: 'expired', label: `Caducado el ${fmtDate(doc.expires)}`, days: d };
  if (d === 0) return { key: 'soon', label: 'Caduca hoy', days: 0 };
  if (d <= remind) return { key: 'soon', label: `Caduca en ${d} día${d === 1 ? '' : 's'}`, days: d };
  return { key: 'ok', label: `Vigente hasta ${fmtDate(doc.expires)}`, days: d };
}

export function dueDocs(docs) {
  return docs
    .map((d) => ({ doc: d, st: status(d) }))
    .filter((x) => x.st.key === 'soon' || x.st.key === 'expired')
    .sort((a, b) => a.st.days - b.st.days);
}
