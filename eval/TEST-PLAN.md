# TG Collector — plan de validación (laboratorio de herramientas para periodistas)

Evaluación de TG Collector como herramienta de recolección de mensajes de
canales públicos de Telegram. Ejecución **local auto-hospedada** (mejor opsec:
las credenciales y la sesión nunca pasan por terceros).

## Roles
- **Tú:** ejecutas la app en tu máquina y haces el login con un **número de
  Telegram dedicado a pruebas** (no el personal — el scraping puede provocar
  rate-limits o bloqueos de cuenta).
- **Revisión de datos:** el script `eval/verify-export.mjs` valida la calidad
  del export.

## Fase 0 — Setup (una vez)
1. Node 18+ instalado.
2. https://my.telegram.org/auth → login con el número de pruebas → *API
   development tools* → crear app → guardar `api_id` y `api_hash`.
3. ```
   yarn install
   yarn start          # http://localhost:3000
   ```
   ✓ Éxito: la app abre sin errores en consola.

## Fase 1 — Login (uso del teléfono de pruebas)
4. En la app: introducir `api_id` + `api_hash` → aparece un QR.
5. Telegram (teléfono de pruebas) → *Ajustes → Dispositivos → Vincular
   dispositivo* → escanear QR.
   ✓ Éxito: sesión iniciada; la sesión queda en localStorage, nada en servidor.

## Fase 2 — Funcionalidad básica
6. Añadir un canal público neutro, p. ej. `telegram` (canal oficial) o `durov`.
7. Crear job con config conservadora:
   - **limit:** 100
   - **interval:** 2–3 s
   - **campos:** todos (para evaluar calidad después)
8. Lanzar. Probar **pausar / reanudar** (función clave de v1.7.0).
   ✓ Éxito: el contador avanza, pausa/reanuda sin perder offset, termina en
   estado `success`.

## Fase 3 — Calidad de datos
9. Exportar en **JSON** (fuente fiable) y **CSV**.
10. Validar:
    ```
    node eval/verify-export.mjs <export.json> --channel telegram
    ```
    El script comprueba: ids únicos (sin duplicados entre chunks), fechas ISO
    válidas, formato de `messageLink`, métricas numéricas (`views`/`forwards`),
    y cobertura de los campos de análisis (`fwdFrom`, `reactions`, `entities`).
11. Verificación manual de ~5 mensajes: abrir el `messageLink` y contrastar
    `views`, `forwards`, `reactions` y la cadena de reenvío (`fwdFrom`) contra
    lo que muestra Telegram Web.

## Criterio de éxito global
Export completo, sin pérdida de mensajes ni duplicados, y los campos de análisis
(`fwdFrom`, `reactions`, `entities`, `views`) llegan correctos y usables para
investigación periodística.

## Notas de opsec
- Número/cuenta dedicados, nunca el personal.
- Auto-hospedado (este repo), no la versión hospedada pública, para que
  `api_id`/`api_hash` no se introduzcan en una web de terceros.
- La sesión de Telegram se guarda en localStorage del navegador: tratar el
  equipo como sensible mientras dure la sesión.
