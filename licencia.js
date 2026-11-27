// Extrae datos de una licencia de pesca a partir del texto leído por OCR.
// Cada comunidad autónoma usa un formato distinto, así que se buscan etiquetas
// habituales y patrones (fechas, DNI/NIE). El resultado siempre se revisa a mano.

const MONTHS = {
  ene: 1, enero: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4, may: 5, mayo: 5,
  jun: 6, junio: 6, jul: 7, julio: 7, ago: 8, agosto: 8, sep: 9, sept: 9, septiembre: 9, setiembre: 9,
  oct: 10, octubre: 10, nov: 11, noviembre: 11, dic: 12, diciembre: 12,
};

const EXPIRY_KW = /(v[aá]lid|caduc|vencim|vence|hasta|fin\b|final|vigen|expira)/i;
const ISSUE_KW = /(exped|emisi[oó]n|emitid|alta|desde|inicio|fecha\s+de\s+solicitud|pago)/i;
const BIRTH_KW = /(nac|nacim)/i;
const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

function validDate(y, m, d) {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(y, m, 0).getDate();
}

function fixYear(y) {
  y = Number(y);
  return y < 100 ? 2000 + y : y;
}

// Corrige confusiones típicas del OCR en zonas numéricas
function digitsish(s) {
  return s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
}

function findDates(line) {
  const out = [];
  const num = /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/g;
  let m;
  while ((m = num.exec(digitsish(line)))) {
    const y = fixYear(m[3]), mo = Number(m[2]), d = Number(m[1]);
    if (validDate(y, mo, d)) out.push(iso(y, mo, d));
  }
  const txt = /(\d{1,2})\s+(?:de\s+)?([a-záé]{3,10})\.?\s+(?:de\s+|del\s+)?(\d{4})/gi;
  while ((m = txt.exec(line))) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo && validDate(Number(m[3]), mo, Number(m[1]))) out.push(iso(Number(m[3]), mo, Number(m[1])));
  }
  return out;
}

function validDni(s) {
  const t = s.toUpperCase();
  let n;
  if (/^\d{8}[A-Z]$/.test(t)) n = Number(t.slice(0, 8));
  else if (/^[XYZ]\d{7}[A-Z]$/.test(t)) n = Number('XYZ'.indexOf(t[0]) + t.slice(1, 8));
  else return false;
  return DNI_LETTERS[n % 23] === t[8];
}

// Valor de una etiqueta: lo que sigue en la misma línea o, si está vacío, la línea siguiente
function valueAfter(lines, i, labelRe) {
  const rest = lines[i].replace(labelRe, '').replace(/^[\s:.\-ºª°]+/, '').trim();
  if (rest.length >= 2) return rest;
  const next = (lines[i + 1] || '').trim();
  return isLabelOnly(next) ? '' : next;
}

// Línea que es solo una etiqueta (sin valor), p. ej. "Titular:" o "FECHA CADUCIDAD"
const LABEL_ONLY = /^(?:n[ºo°]\.?\s*(?:de\s+)?licencia|n[uú]mero(?:\s+de\s+licencia)?|licencia\s*n[ºo°]?|c[oó]digo|referencia|titular|nombre(?:\s+y\s+apellidos)?|apellidos(?:\s+y\s+nombre)?|pescador(?:\/a)?|d\.?n\.?i\.?(?:\s*\/\s*n\.?i\.?e\.?)?|n\.?i\.?e\.?|clase|tipo(?:\s+de\s+licencia)?|modalidad|categor[ií]a|fecha\s+(?:de\s+)?(?:expedici[oó]n|emisi[oó]n|alta|caducidad|vencimiento|nacimiento|fin|inicio)|v[aá]lid[ao]\s+hasta|caduca|vence|validez)\s*[:.]?$/i;
const isLabelOnly = (l) => LABEL_ONLY.test(l) || (/:$/.test(l) && l.length <= 30);

// El OCR a veces devuelve primero la columna de etiquetas y luego la de valores.
// Si hay un bloque de N etiquetas seguido de N valores, se emparejan por orden.
function pairColumns(lines) {
  const out = [...lines];
  for (let i = 0; i < out.length; i++) {
    let j = i;
    while (j < out.length && isLabelOnly(out[j])) j++;
    const n = j - i;
    if (n < 2) continue;
    let k = j;
    while (k < out.length && k - j < n && !isLabelOnly(out[k])) k++;
    if (k - j !== n) continue;
    const merged = [];
    for (let t = 0; t < n; t++) merged.push(`${out[i + t].replace(/[:.]$/, '')}: ${out[j + t]}`);
    out.splice(i, 2 * n, ...merged);
    i += n - 1;
  }
  return out;
}

export function parseLicense(text, today = new Date()) {
  const lines = pairColumns(String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const res = { number: '', holder: '', idDoc: '', issued: '', expires: '', kind: '', region: '' };
  const expiryCands = [];
  const issueCands = [];
  const otherDates = [];

  lines.forEach((line, i) => {
    // Fechas con su contexto (misma línea o la anterior, por si la etiqueta va arriba)
    const ctx = `${lines[i - 1] || ''} ${line}`;
    for (const d of findDates(line)) {
      if (BIRTH_KW.test(line) || (BIRTH_KW.test(lines[i - 1] || '') && !findDates(lines[i - 1] || '').length)) continue;
      if (EXPIRY_KW.test(line)) expiryCands.push(d);
      else if (ISSUE_KW.test(line)) issueCands.push(d);
      else if (EXPIRY_KW.test(ctx)) expiryCands.push(d);
      else if (ISSUE_KW.test(ctx)) issueCands.push(d);
      else otherDates.push(d);
    }
    // "Desde 01/01/2026 hasta 31/12/2026" en una sola línea
    const both = findDates(line);
    if (both.length === 2 && /hasta|al\b|-/.test(line) && /desde|del\b|de\b/i.test(line)) {
      issueCands.push(both[0]);
      expiryCands.push(both[1]);
    }

    // DNI / NIE
    if (!res.idDoc) {
      const cands = line.toUpperCase().replace(/[\s.\-]/g, ' ').match(/\b[XYZ0-9][0-9OIl]{7}\s?[A-Z]\b/g) || [];
      for (const c of cands) {
        const t = digitsish(c.replace(/\s/g, '').slice(0, 8)) + c.replace(/\s/g, '').slice(-1);
        const norm = /^[XYZ]/.test(c) ? c[0] + t.slice(1) : t;
        if (validDni(norm)) { res.idDoc = norm; break; }
      }
    }

    // Número de licencia
    if (!res.number) {
      const m = line.match(/(?:n[ºo°]\s*\.?\s*(?:de\s+)?(?:licencia)?|n[uú]m(?:ero)?\.?\s*(?:de\s+)?(?:licencia)?|licencia\s*n[ºo°]?\.?|c[oó]digo|ref(?:erencia)?\.?)\s*[:.]?\s*([A-Z0-9][A-Z0-9\-\/]{3,})/i);
      if (m && /\d{3,}/.test(m[1]) && !validDni(m[1].toUpperCase())) res.number = m[1].toUpperCase();
    }

    // Titular
    if (!res.holder) {
      const lbl = /^(?:titular|nombre(?:\s+y\s+apellidos)?|apellidos(?:\s+y\s+nombre)?|pescador(?:\/a)?)\b\s*/i;
      if (lbl.test(line)) {
        const v = valueAfter(lines, i, lbl);
        if (v && !/\d{4,}/.test(v) && v.length <= 60) res.holder = v.replace(/\s+/g, ' ');
      }
    }

    // Clase / tipo / modalidad
    if (!res.kind) {
      const lbl = /^(?:clase|tipo(?:\s+de\s+licencia)?|modalidad|categor[ií]a)\b\s*/i;
      if (lbl.test(line)) {
        const v = valueAfter(lines, i, lbl);
        if (v && v.length <= 60) res.kind = v;
      }
    }

    // Comunidad autónoma / organismo
    if (!res.region) {
      const m = line.match(/(junta de [a-zñáéíóú\s]+|generalitat [a-z\s]+|gobierno de [a-zñáéíóú\s]+|comunidad de madrid|xunta de galicia|principado de asturias|regi[oó]n de murcia|govern de les illes balears|gobierno vasco|eusko jaurlaritza)/i);
      if (m) res.region = m[1].trim().replace(/\s+/g, ' ');
    }
  });

  const sortAsc = (a) => [...new Set(a)].sort();
  const t = iso(today.getFullYear(), today.getMonth() + 1, today.getDate());
  if (expiryCands.length) res.expires = sortAsc(expiryCands).at(-1);
  if (issueCands.length) res.issued = sortAsc(issueCands)[0];
  // Sin etiquetas: con dos o más fechas, la más tardía suele ser la caducidad
  const rest = sortAsc(otherDates.filter((d) => d !== res.issued && d !== res.expires));
  if (!res.expires && rest.length >= 2) res.expires = rest.at(-1);
  if (!res.issued && rest.length >= 2) res.issued = rest[0];
  if (!res.expires && rest.length === 1 && rest[0] >= t) res.expires = rest[0];
  if (res.issued && res.expires && res.issued >= res.expires) res.issued = '';

  return res;
}

export function hasData(r) {
  return !!(r.number || r.holder || r.idDoc || r.issued || r.expires || r.kind || r.region);
}
