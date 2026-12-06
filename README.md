# ⛏️ Saboteur Online (3 a 10 jugadores)

Aplicación web multijugador en tiempo real del juego de mesa **Saboteur**, con lógica autoritativa en el servidor, gráficos SVG 100% autocontenidos (sin dependencias de imágenes externas), sonidos sintetizados por Web Audio API y lista para compartirse detrás de túneles o proxies inversos en un solo puerto.

---

## 🚀 Inicio rápido

Requisitos: **Node.js 18+**

- **En Windows (1 clic):** haz doble clic en `iniciar-saboteur.bat` (instala dependencias si faltan, arranca el servidor y abre automáticamente el navegador en `http://localhost:3000`).
- **Por terminal:**

```bash
npm install
npm start
```

El servidor escuchará en `0.0.0.0:3000` (o el puerto definido en `PORT`), sirviendo tanto el cliente estático como Socket.IO en el **mismo puerto**. Abre `http://localhost:3000` en tu navegador.

Para ejecutar las pruebas automatizadas del motor de reglas:

```bash
npm test
```

---

## 🌐 Cómo jugar con amigos (ocultando tu IP)

La aplicación usa conexiones WebSocket relativas (`io()`), `trust proxy` activado y reconexión resiliente por `playerToken` en `sessionStorage`, por lo que funciona directamente detrás de túneles HTTPS/WSS.

### Opción 1: Cloudflare Tunnel (recomendado, gratis y sin cuenta)
1. Inicia el servidor con `npm start`.
2. En otra terminal, ejecuta:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
3. Comparte la URL `https://....trycloudflare.com` que aparece en consola (o crea la sala y pulsa **"Copiar enlace de invitación"**).

### Opción 2: ngrok
```bash
ngrok http 3000
```
Comparte la URL `https://....ngrok-free.app` generada.

### Opción 3: localtunnel / Playit.gg
- **localtunnel:** `npx localtunnel --port 3000`
- **Playit.gg:** crea un túnel HTTP/TCP apuntando a `127.0.0.1:3000`.

---

## 🃏 Reglas implementadas

- **3 a 10 jugadores, 3 rondas:** Gana quien acumule más pepitas de oro al final de la Ronda 3 (oro acumulado secreto hasta el final).
- **Mazos exactos:**
  - **44 cartas de camino:** 1 inicio `(0, 0)`, 3 metas boca abajo en `(8, -2)`, `(8, 0)` y `(8, 2)` (1 tesoro + 2 piedras) y 40 cartas de camino (31 túneles + 9 callejones sin salida).
  - **27 cartas de acción:** 9 sabotajes, 6 reparaciones simples, 3 reparaciones dobles, 3 derrumbamientos y 6 mapas.
  - **28 cartas de pepitas de oro** (valores 1, 2 y 3).
  - **Roles secretos:** distribución oficial para 3–10 jugadores (siempre sobra 1 carta boca abajo).
- **Reglas opcionales configurables en el Lobby (Anfitrión):**
  1. **Saboteados sin oro:** Mineros con herramienta rota al final de la ronda no reciben oro.
  2. **Enano egoísta (chaqueta roja):** Reemplaza 1 minero; solo gana (4 pepitas, nadie más recibe) si él conecta el tesoro.
- **Atajos de teclado:**
  - `R` o clic derecho: rotar carta de camino 180°.
  - Mantener `Espacio`: ver tu rol y oro privado.
  - `Esc`: cancelar selección o cerrar ventana.

---

## 📁 Estructura del proyecto

```text
Saboteur_Online/
├── package.json
├── README.md
├── server/
│   ├── index.js              # Servidor Express + Socket.IO (puerto único, trust proxy)
│   ├── game/
│   │   ├── cards.js          # Mazos exactos, roles y reparto oficial
│   │   ├── board.js          # Conectividad BFS, encaje, rotación 0°/180° y metas
│   │   ├── engine.js         # Motor autoritativo y sanitización anti-trampas
│   │   └── roomManager.js    # Gestión de salas y reconexión por token
│   └── test/
│       └── engine.test.js    # Pruebas automatizadas de reglas y servidor
└── public/
    ├── index.html
    ├── css/
    │   ├── styles.css        # Tema mina subterránea y diseño responsivo
    │   └── animations.css    # Animaciones físicas, giros 3D y partículas
    └── js/
        ├── main.js           # Controlador principal, Socket.IO relativo y reconexión
        ├── board.js          # Tablero interactivo con pan, zoom y vista previa fantasma
        ├── boardRules.js     # Validación local para resaltado de casillas válidas
        ├── svg.js            # Gráficos SVG generados en código (100% offline)
        ├── modals.js         # Guía rápida, confirmaciones, mapa 3D, reparto y podio
        ├── effects.js        # Proyectiles, derrumbamiento, polvo y confeti dorado
        ├── audio.js          # Sintetizador Web Audio API con botón de Mute
        └── constants.js      # Descripciones, tooltips y textos de roles/cartas
```
