import * as db from './db.js';
import { DEFAULT_REMIND_DAYS, dueDocs, fmtDate, parseISO, status, toISO, todayISO } from './core.js';

const APP_VERSION = '1.0.0';
const PRESET_CATS = ['Licencia de pesca', 'Declaración responsable', 'Seguro', 'Permiso de coto', 'Identificación', 'Otros'];
const REMIND_OPTIONS = [7, 15, 30, 60, 90];

const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICON = {
  pdf: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  img: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-8 8"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  add: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  fish: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12c3-5 9-6 13-2l5-3v10l-5-3c-4 4-10 3-13-2z"/><circle cx="7.5" cy="11" r=".6"/></svg>',
};

// ---------- utilidades ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

let objectUrls = [];
function urlFor(blob) {
  const u = URL.createObjectURL(blob);
  objectUrls.push(u);
  return u;
}

let backTarget = null;
function setHeader(title, back) {
  $('#title').textContent = title;
  document.title = title === 'Docs Pesca' ? title : `${title} · Docs Pesca`;
  backTarget = back;
  $('#back').hidden = !back;
  $('#settingsBtn').hidden = !!back;
}
$('#back').addEventListener('click', () => { if (backTarget) location.hash = backTarget; });
$('#settingsBtn').addEventListener('click', () => { location.hash = '#/ajustes'; });
$('#fab').addEventListener('click', () => { location.hash = '#/editar'; });

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function sortCats(cats) {
  return [...cats].sort((a, b) => {
    const ia = PRESET_CATS.indexOf(a), ib = PRESET_CATS.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b, 'es');
  });
}

function isPdf(f) { return f.type === 'application/pdf'; }

// ---------- pdf.js (carga diferida) ----------
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('./vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    });
  }
  return pdfjsP;
}

async function openPdf(blob) {
  const pdfjs = await loadPdfjs();
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
}

function canvasToBlob(c, type = 'image/jpeg', q = 0.82) {
  return new Promise((res) => c.toBlob(res, type, q));
}

// Miniatura a partir del primer fichero
async function makeThumb(file) {
  try {
    const W = 360;
    const c = document.createElement('canvas');
    if (isPdf(file)) {
      const pdf = await openPdf(file.blob);
      const page = await pdf.getPage(1);
      const vp = page.getViewport({ scale: W / page.getViewport({ scale: 1 }).width });
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      await pdf.destroy();
    } else {
      const bmp = await createImageBitmap(file.blob);
      const s = W / bmp.width;
      c.width = W; c.height = Math.round(bmp.height * s);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
    }
    return await canvasToBlob(c);
  } catch (e) {
    console.warn('Sin miniatura', e);
    return null;
  }
}

// Reduce fotos grandes para no llenar el almacenamiento
async function prepareFile(file) {
  const guessed = /\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream';
  const base = { id: crypto.randomUUID(), name: file.name || 'archivo', type: file.type || guessed };
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return { ...base, blob: file, size: file.size };
  }
  try {
    const bmp = await createImageBitmap(file);
    const MAX = 2400;
    const s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    if (s === 1 && file.size < 1.5e6) { bmp.close(); return { ...base, blob: file, size: file.size }; }
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await canvasToBlob(c, 'image/jpeg', 0.85);
    const name = base.name.replace(/\.[^.]+$/, '') + '.jpg';
    return { ...base, name, type: 'image/jpeg', blob, size: blob.size };
  } catch {
    return { ...base, blob: file, size: file.size };
  }
}

// ---------- wake lock (pantalla encendida al enseñar un documento) ----------
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* no soportado o denegado */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && location.hash.startsWith('#/doc/')) keepAwake(true);
});

// ---------- router ----------
let renderGen = 0;
function cleanup() {
  renderGen++;
  keepAwake(false);
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  objectUrls = [];
}

async function route() {
  cleanup();
  const [, a, b] = (location.hash.slice(1) || '/').split('/');
  try {
    if (a === 'doc' && b) await showDoc(b);
    else if (a === 'editar') await showEdit(b);
    else if (a === 'ajustes') await showSettings();
    else await showList();
  } catch (e) {
    console.error(e);
    view.innerHTML = `<p class="empty">Error: ${esc(e.message)}</p>`;
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

// ---------- lista ----------
const filter = { cat: '', q: '' };

async function showList() {
  setHeader('Docs Pesca', null);
  $('#fab').hidden = false;
  const docs = await db.allDocs();
  updateBadge(docs);

  if (!docs.length) {
    view.innerHTML = `
      <div class="empty">
        ${ICON.fish}
        <p>Aún no tienes documentos.<br>Añade tu licencia, el justificante de la declaración responsable o cualquier permiso.</p>
        <a class="btn primary" href="#/editar">${ICON.add} Añadir el primero</a>
      </div>`;
    return;
  }

  const cats = sortCats(new Set(docs.map((d) => d.category)));
  if (filter.cat && !cats.includes(filter.cat)) filter.cat = '';
  const due = dueDocs(docs);
  const favs = docs.filter((d) => d.favorite).sort((a, b) => a.title.localeCompare(b.title, 'es'));

  const thumbHtml = (d) => (d.thumb
    ? `<img src="${urlFor(d.thumb)}" alt="">`
    : (d.files?.[0] && isPdf(d.files[0]) ? ICON.pdf : ICON.img));

  view.innerHTML = `
    ${due.length ? `
      <h2>Avisos</h2>
      <div class="alerts">
        ${due.map(({ doc, st }) => `
          <a class="alert st-${st.key}" href="#/doc/${doc.id}">${ICON.warn}<span><strong>${esc(doc.title)}</strong> — ${esc(st.label)}</span></a>`).join('')}
      </div>` : ''}
    ${favs.length ? `
      <h2>Acceso rápido</h2>
      <div class="favs">
        ${favs.map((d) => `
          <a class="fav" href="#/doc/${d.id}">
            <span class="cover">${thumbHtml(d)}</span>
            <span class="cap"><span class="name">${esc(d.title)}</span><span class="badge st-${status(d).key}">${esc(status(d).label)}</span></span>
          </a>`).join('')}
      </div>` : ''}
    <h2>Todos los documentos</h2>
    <div class="chips" role="group" aria-label="Filtrar por categoría">
      <button class="chip" data-cat="" aria-pressed="${!filter.cat}">Todas</button>
      ${cats.map((c) => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${filter.cat === c}">${esc(c)}</button>`).join('')}
    </div>
    <input class="search" type="search" placeholder="Buscar por título o notas" value="${esc(filter.q)}" aria-label="Buscar">
    <div id="groups"></div>`;

  const renderGroups = () => {
    const q = filter.q.trim().toLowerCase();
    const shown = docs.filter((d) => (!filter.cat || d.category === filter.cat)
      && (!q || d.title.toLowerCase().includes(q) || (d.notes || '').toLowerCase().includes(q)));
    const groups = sortCats(new Set(shown.map((d) => d.category)));
    $('#groups').innerHTML = shown.length ? groups.map((c) => `
      <h2>${esc(c)}</h2>
      <div class="list">
        ${shown.filter((d) => d.category === c).sort((a, b) => a.title.localeCompare(b.title, 'es')).map((d) => {
          const st = status(d);
          return `<a class="item" href="#/doc/${d.id}">
            <span class="thumb">${thumbHtml(d)}</span>
            <span class="meta">
              <span class="name">${d.favorite ? '<span class="star" aria-label="Favorito">★</span> ' : ''}${esc(d.title)}</span>
              <span class="badge st-${st.key}">${esc(st.label)}</span>
            </span>
          </a>`;
        }).join('')}
      </div>`).join('') : '<p class="empty">Nada coincide con el filtro.</p>';
  };
  renderGroups();

  view.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
    filter.cat = b.dataset.cat;
    view.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderGroups();
  }));
  $('.search', view).addEventListener('input', (e) => { filter.q = e.target.value; renderGroups(); });
}

// ---------- ficha / visor ----------
let zoom = 1;

async function showDoc(id) {
  const doc = await db.getDoc(id);
  if (!doc) { toast('Documento no encontrado'); location.replace('#/'); return; }
  setHeader(doc.title, '#/');
  $('#fab').hidden = true;
  zoom = 1;
  const st = status(doc);

  view.innerHTML = `
    <section class="doc-head">
      <span class="badge st-${st.key}">${esc(st.label)}</span>
      <span class="cat">${esc(doc.category)}</span>
      ${doc.notes ? `<p class="notes">${esc(doc.notes)}</p>` : ''}
      <div class="actions">
        <button class="btn" data-act="fav">${ICON.star} ${doc.favorite ? 'Quitar de rápidos' : 'Acceso rápido'}</button>
        <button class="btn" data-act="share">${ICON.share} Compartir</button>
        <a class="btn" href="#/editar/${doc.id}">${ICON.edit} Editar</a>
        ${doc.expires ? `<a class="btn" data-act="cal" href="${esc(calendarUrl(doc))}" target="_blank" rel="noopener">${ICON.cal} Recordatorio</a>` : ''}
      </div>
    </section>
    <div class="zoombar" role="group" aria-label="Zoom">
      <button class="btn" data-zoom="-1" aria-label="Alejar">−</button>
      <button class="btn" data-zoom="0">Ajustar</button>
      <button class="btn" data-zoom="1" aria-label="Acercar">+</button>
    </div>
    <section id="pages" class="pages"><p class="loading">Cargando…</p></section>`;

  view.querySelector('[data-act="fav"]').addEventListener('click', async () => {
    doc.favorite = !doc.favorite;
    doc.updatedAt = Date.now();
    await db.putDoc(doc);
    toast(doc.favorite ? 'Añadido a acceso rápido' : 'Quitado de acceso rápido');
    view.querySelector('[data-act="fav"]').innerHTML = `${ICON.star} ${doc.favorite ? 'Quitar de rápidos' : 'Acceso rápido'}`;
  });
  view.querySelector('[data-act="share"]').addEventListener('click', () => shareDoc(doc));
  view.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
    const z = Number(b.dataset.zoom);
    zoom = z === 0 ? 1 : Math.min(3, Math.max(1, +(zoom + z * 0.5).toFixed(1)));
    renderFiles(doc);
  }));

  keepAwake(true);
  await renderFiles(doc);
}

async function renderFiles(doc) {
  const my = ++renderGen;
  const host = $('#pages');
  if (!host) return;
  const width = Math.max(200, host.clientWidth - 32) * zoom;
  const frag = document.createDocumentFragment();
  const multi = doc.files.length > 1;
  host.replaceChildren(frag);

  for (const f of doc.files) {
    if (my !== renderGen) return;
    if (multi) {
      const cap = document.createElement('div');
      cap.className = 'file-cap';
      cap.textContent = f.name;
      host.append(cap);
    }
    if (isPdf(f)) {
      let pdf;
      try {
        pdf = await openPdf(f.blob);
      } catch (e) {
        host.insertAdjacentHTML('beforeend', `<p class="empty">No se pudo abrir ${esc(f.name)}: ${esc(e.message)}</p>`);
        continue;
      }
      for (let p = 1; p <= pdf.numPages; p++) {
        if (my !== renderGen) { pdf.destroy(); return; }
        const page = await pdf.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const cssScale = width / base.width;
        let dpr = Math.min(window.devicePixelRatio || 1, 3);
        const MAX_PX = 12e6; // límite prudente de memoria del canvas en móvil
        const area = base.width * base.height * (cssScale * dpr) ** 2;
        if (area > MAX_PX) dpr *= Math.sqrt(MAX_PX / area);
        const vp = page.getViewport({ scale: cssScale * dpr });
        const c = document.createElement('canvas');
        c.width = Math.floor(vp.width);
        c.height = Math.floor(vp.height);
        c.style.width = `${Math.floor(base.width * cssScale)}px`;
        c.setAttribute('aria-label', `${f.name}, página ${p} de ${pdf.numPages}`);
        host.append(c);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
      pdf.destroy();
    } else {
      const img = document.createElement('img');
      img.src = urlFor(f.blob);
      img.alt = f.name;
      img.style.width = `${Math.floor(width)}px`;
      host.append(img);
    }
  }
}

async function shareDoc(doc) {
  const files = doc.files.map((f) => new File([f.blob], f.name, { type: f.type }));
  try {
    if (navigator.canShare?.({ files })) {
      await navigator.share({ files, title: doc.title });
      return;
    }
  } catch (e) {
    if (e.name === 'AbortError') return;
  }
  // Alternativa: descargar el primer archivo
  const a = document.createElement('a');
  a.href = urlFor(files[0]);
  a.download = files[0].name;
  a.click();
}

function calendarUrl(doc) {
  const today = parseISO(todayISO());
  const remind = parseISO(doc.expires);
  remind.setDate(remind.getDate() - (doc.remindDays ?? DEFAULT_REMIND_DAYS));
  const start = remind < today ? today : remind;
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const compact = (d) => toISO(d).replaceAll('-', '');
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Renovar: ${doc.title}`,
    dates: `${compact(start)}/${compact(end)}`,
    details: `Caduca el ${fmtDate(doc.expires)}.`,
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

// ---------- alta / edición ----------
async function showEdit(id) {
  const existing = id ? await db.getDoc(id) : null;
  if (id && !existing) { location.replace('#/'); return; }
  const doc = existing ?? {
    id: crypto.randomUUID(), title: '', category: '', expires: '', remindDays: DEFAULT_REMIND_DAYS,
    favorite: false, notes: '', files: [], createdAt: Date.now(),
  };
  let files = [...doc.files];
  const filesChanged = () => files.length !== doc.files.length || files.some((f, i) => f.id !== doc.files[i]?.id);

  setHeader(existing ? 'Editar documento' : 'Nuevo documento', existing ? `#/doc/${doc.id}` : '#/');
  $('#fab').hidden = true;
  const allCats = sortCats(new Set([...PRESET_CATS, ...(await db.allDocs()).map((d) => d.category)]));

  view.innerHTML = `
    <form class="form" novalidate>
      <label>Título
        <input name="title" required maxlength="120" value="${esc(doc.title)}" placeholder="Ej. Licencia de pesca 2026" autocomplete="off">
      </label>
      <label>Categoría
        <input name="category" list="cats" required maxlength="60" value="${esc(doc.category)}" placeholder="Elige o escribe una">
        <datalist id="cats">${allCats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      </label>
      <div class="row">
        <label>Caduca el
          <input type="date" name="expires" value="${esc(doc.expires)}">
        </label>
        <label>Avisar
          <select name="remindDays">
            ${REMIND_OPTIONS.map((n) => `<option value="${n}" ${n === (doc.remindDays ?? DEFAULT_REMIND_DAYS) ? 'selected' : ''}>${n} días antes</option>`).join('')}
          </select>
        </label>
      </div>
      <label class="check"><input type="checkbox" name="favorite" ${doc.favorite ? 'checked' : ''}> Mostrar en acceso rápido</label>
      <label>Notas
        <textarea name="notes" rows="3" maxlength="2000" placeholder="Nº de licencia, coto, tramo, observaciones…">${esc(doc.notes)}</textarea>
      </label>
      <fieldset>
        <legend>Archivos</legend>
        <ul class="flist"></ul>
        <div class="file-btns">
          <label class="btn">${ICON.pdf} PDF o imagen<input type="file" accept="application/pdf,image/*" multiple hidden data-pick></label>
          <label class="btn">${ICON.cam} Hacer foto<input type="file" accept="image/*" capture="environment" hidden data-pick></label>
        </div>
        <p class="hint">Si hay varios archivos (p. ej. anverso y reverso) se muestran en este orden.</p>
      </fieldset>
      <button type="submit" class="btn primary">Guardar</button>
      ${existing ? '<button type="button" class="btn danger" data-del>Eliminar documento</button>' : ''}
    </form>`;

  const form = $('form', view);
  const list = $('.flist', form);
  const renderList = () => {
    list.innerHTML = files.length
      ? files.map((f, i) => `
        <li>
          <span class="fname">${esc(f.name)} <span class="hint">(${fmtBytes(f.size ?? f.blob.size)})</span></span>
          ${i > 0 ? `<button type="button" class="icon-btn" data-up="${i}" aria-label="Subir">↑</button>` : ''}
          <button type="button" class="icon-btn" data-rm="${i}" aria-label="Quitar ${esc(f.name)}">✕</button>
        </li>`).join('')
      : '<li class="hint">Ningún archivo todavía.</li>';
  };
  renderList();

  list.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    const up = e.target.closest('[data-up]');
    if (rm) files.splice(Number(rm.dataset.rm), 1);
    if (up) { const i = Number(up.dataset.up); [files[i - 1], files[i]] = [files[i], files[i - 1]]; }
    renderList();
  });

  form.querySelectorAll('[data-pick]').forEach((input) => input.addEventListener('change', async () => {
    const picked = [...input.files];
    input.value = '';
    if (!picked.length) return;
    toast('Procesando…');
    for (const file of picked) files.push(await prepareFile(file));
    renderList();
    if (!form.elements.title.value.trim()) form.elements.title.value = picked[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    const category = form.elements.category.value.trim();
    if (!title) { toast('Pon un título'); form.elements.title.focus(); return; }
    if (!category) { toast('Elige una categoría'); form.elements.category.focus(); return; }
    if (!files.length) { toast('Añade al menos un archivo'); return; }
    const btn = $('[type="submit"]', form);
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    try {
      const thumbStale = !doc.thumb || filesChanged();
      Object.assign(doc, {
        title, category,
        expires: form.elements.expires.value || '',
        remindDays: Number(form.elements.remindDays.value),
        favorite: form.elements.favorite.checked,
        notes: form.elements.notes.value.trim(),
        files,
        updatedAt: Date.now(),
      });
      if (thumbStale) doc.thumb = await makeThumb(files[0]);
      await db.putDoc(doc);
      requestPersistence();
      toast('Guardado');
      location.replace(`#/doc/${doc.id}`);
    } catch (err) {
      console.error(err);
      toast(err.name === 'QuotaExceededError' ? 'No queda espacio en el almacenamiento' : `Error al guardar: ${err.message}`);
      btn.disabled = false;
      btn.textContent = 'Guardar';
    }
  });

  $('[data-del]', form)?.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar «${doc.title}» y sus archivos de este móvil? No se puede deshacer.`)) return;
    await db.deleteDoc(doc.id);
    toast('Documento eliminado');
    location.replace('#/');
  });
}

// ---------- ajustes ----------
async function showSettings() {
  setHeader('Ajustes', '#/');
  $('#fab').hidden = true;
  const docs = await db.allDocs();
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const notifSupported = 'Notification' in window;
  const notif = notifSupported ? Notification.permission : 'unsupported';
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  const periodic = !!(reg && 'periodicSync' in reg);

  view.innerHTML = `
    <h2>Avisos de caducidad</h2>
    <div class="card">
      <p>La lista muestra siempre los avisos al abrir la app. Además, con la app instalada, Chrome puede comprobar las caducidades en segundo plano aproximadamente una vez al día y mostrar una notificación.</p>
      <p class="hint">Estado: notificaciones ${notif === 'granted' ? 'permitidas' : notif === 'denied' ? 'bloqueadas (cámbialo en los ajustes del sitio)' : notif === 'unsupported' ? 'no soportadas' : 'sin activar'}; comprobación en segundo plano ${periodic ? 'disponible' : 'no disponible en este navegador'}.</p>
      ${notif === 'default' ? '<button class="btn primary" data-notif>Activar notificaciones</button>' : ''}
      <p class="hint">Para un aviso que no dependa del navegador, usa «Recordatorio» en cada documento: crea un evento en Google Calendar.</p>
    </div>

    <h2>Copia de seguridad</h2>
    <div class="card">
      <p>Los documentos se guardan solo en este móvil. Si borras los datos del navegador o cambias de móvil, se pierden: exporta una copia y guárdala en otro sitio.</p>
      <button class="btn primary" data-export>Exportar copia (${docs.length} documento${docs.length === 1 ? '' : 's'})</button>
      <label class="btn">Importar copia<input type="file" accept="application/json,.json" hidden data-import></label>
    </div>

    <h2>Almacenamiento</h2>
    <div class="card">
      <p>${est ? `Usado: ${fmtBytes(est.usage || 0)}` : 'Uso no disponible'}</p>
      <p class="hint">Almacenamiento persistente: ${persisted ? 'sí (el navegador no lo borrará por falta de espacio)' : 'no concedido todavía; se pide al guardar el primer documento'}.</p>
    </div>

    <p class="hint" style="margin-top:24px;text-align:center">Docs Pesca ${APP_VERSION} · funciona sin conexión</p>`;

  $('[data-notif]', view)?.addEventListener('click', async () => {
    const r = await Notification.requestPermission();
    if (r === 'granted') await registerPeriodicSync();
    showSettings();
  });
  $('[data-export]', view).addEventListener('click', exportBackup);
  $('[data-import]', view).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) await importBackup(f);
  });
}

function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

async function exportBackup() {
  const docs = await db.allDocs();
  if (!docs.length) { toast('No hay documentos que exportar'); return; }
  toast('Preparando copia…');
  const out = {
    app: 'docs-pesca', format: 1, exportedAt: new Date().toISOString(),
    docs: await Promise.all(docs.map(async (d) => ({
      ...d,
      thumb: d.thumb ? await blobToDataURL(d.thumb) : null,
      files: await Promise.all(d.files.map(async (f) => ({ ...f, blob: await blobToDataURL(f.blob) }))),
    }))),
  };
  const file = new File([JSON.stringify(out)], `docs-pesca-${todayISO()}.json`, { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  await db.setMeta('lastBackup', todayISO());
}

async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'docs-pesca' || !Array.isArray(data.docs)) throw new Error('El archivo no es una copia de Docs Pesca');
    const existing = new Set((await db.allDocs()).map((d) => d.id));
    const clash = data.docs.filter((d) => existing.has(d.id)).length;
    const msg = `La copia tiene ${data.docs.length} documento(s).${clash ? ` ${clash} ya existen y se sobrescribirán.` : ''} ¿Importar?`;
    if (!confirm(msg)) return;
    const toBlob = (u) => fetch(u).then((r) => r.blob());
    for (const d of data.docs) {
      await db.putDoc({
        ...d,
        thumb: d.thumb ? await toBlob(d.thumb) : null,
        files: await Promise.all(d.files.map(async (f) => ({ ...f, blob: await toBlob(f.blob) }))),
      });
    }
    requestPersistence();
    toast(`Importados ${data.docs.length} documento(s)`);
    location.hash = '#/';
  } catch (e) {
    toast(`No se pudo importar: ${e.message}`);
  }
}

// ---------- sistema ----------
async function requestPersistence() {
  try { if (!(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* sin soporte */ }
}

async function registerPeriodicSync() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!('periodicSync' in reg)) return;
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (st.state === 'granted') await reg.periodicSync.register('check-expiry', { minInterval: 24 * 60 * 60 * 1000 });
  } catch (e) {
    console.warn('periodicSync no disponible', e);
  }
}

function updateBadge(docs) {
  const n = dueDocs(docs).length;
  try {
    if (n) navigator.setAppBadge?.(n);
    else navigator.clearAppBadge?.();
  } catch { /* sin soporte */ }
}

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', { type: 'module' }).then(() => {
    if ('Notification' in window && Notification.permission === 'granted') registerPeriodicSync();
  }).catch((e) => console.warn('SW no registrado', e));
}

route();
