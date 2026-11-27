# Docs Pesca

PWA para llevar en el móvil (Android) la documentación de pesca: licencia,
justificante de la declaración responsable, seguro, permisos de coto, etc.

- Los PDF e imágenes se guardan **solo en el móvil** (IndexedDB). No hay servidor ni cuentas.
- Funciona **sin conexión** una vez instalada (service worker con caché).
- Categorías, favoritos (acceso rápido), búsqueda.
- Fecha de caducidad por documento con aviso 7–90 días antes: avisos en la lista,
  contador en el icono y notificación diaria en segundo plano si Chrome lo permite
  (Periodic Background Sync). Botón «Recordatorio» que crea un evento en Google Calendar.
- Visor de PDF integrado (pdf.js 4.10.38, en `vendor/`) con zoom; la pantalla no se apaga
  mientras enseñas un documento.
- Fotos desde la cámara (se reducen a 2400 px / JPEG para ahorrar espacio).
- Copia de seguridad: exportar/importar un `.json` con todo.

## Estructura

| Fichero | Función |
|---|---|
| `index.html`, `styles.css` | Interfaz |
| `app.js` | Vistas (lista, ficha, edición, ajustes) |
| `core.js` | Fechas y estado de caducidad (compartido con el SW) |
| `db.js` | Acceso a IndexedDB |
| `sw.js` | Caché offline y comprobación periódica de caducidades |
| `vendor/pdfjs/` | pdf.js (Apache-2.0) |
| `vendor/fonts/` | Plus Jakarta Sans (OFL) |

## Probar en local

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

Abrir `http://localhost:8765/`.

## Publicar

Necesita HTTPS para instalarse y funcionar offline. Basta con servir la carpeta como
estáticos (GitHub Pages, NAS con certificado, etc.).

**Importante:** los datos van ligados al origen (dominio). Si cambias la URL de la app,
el móvil la trata como otra app vacía: exporta copia antes e impórtala en la nueva.

## Actualizar

Tras cambiar cualquier fichero, sube `CACHE` en `sw.js` (`docs-pesca-v2`, …) para que el
móvil descargue la versión nueva; se aplica al volver a abrir la app.
