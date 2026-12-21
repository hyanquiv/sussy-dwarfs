# ⛏️ Sussy Dwarfs

Juego web multijugador en tiempo real de excavación de túneles, deducción social y roles ocultos. Crea una sala en segundos, comparte el enlace con tus amigos y colabora para llegar al tesoro... o sabotea la expedición desde las sombras.

## ✨ Características principales

- **3 a 10 jugadores en 3 rondas:** roles ocultos asignados al inicio de cada ronda (siempre queda una carta de rol boca abajo) y puntuación acumulada secreta hasta el podio final.
- **Gráficos SVG 2D con estética Roca de Mina:** cartas, raíles, herramientas, enanos y pepitas generados 100% en código SVG, sin dependencias de imágenes externas.
- **Sincronización autoritativa con Socket.IO:** servidor único Express + Socket.IO con validación anti-trampas en el servidor y reconexión resiliente por sesión.
- **Temporizador autoritativo por turno y reparto de oro:** reloj sincronizado con el servidor para mantener el ritmo de cada jugada y de la elección de pepitas al cerrar la ronda.
- **Votación unánime de fin de ronda con mazo vacío:** cuando no quedan cartas en la reserva, los jugadores pueden votar en acuerdo unánime para cerrar la ronda antes de tiempo.
- **Audio BGM y SFX:** efectos de sonido sintetizados mediante Web Audio API y música de fondo opcional (`public/audio/bgm.mp3`) con controles independientes de volumen y silencio.

## 🚀 Instalación y ejecución local

**Requisitos:** Node.js 18+

```bash
npm install
npm start
```

El servidor quedará escuchando en `http://localhost:3000` (o en el puerto definido en `PORT`). En Windows también puedes usar `iniciar-sussy-dwarfs.bat` para instalar dependencias, arrancar el servidor y abrir el navegador automáticamente.

Para ejecutar las pruebas automatizadas del motor del juego:

```bash
npm test
```

### Jugar con amigos (opcional: Cloudflare Tunnel)

La aplicación utiliza conexiones WebSocket relativas y `trust proxy`, por lo que funciona detrás de túneles HTTPS/WSS sin configuración adicional:

```bash
cloudflared tunnel --url http://localhost:3000
```

Comparte la URL `https://....trycloudflare.com` generada en la consola o usa el botón **"Copiar enlace de invitación"** desde el lobby.

---

> *Proyecto personal de código abierto y sin fines de lucro, desarrollado con código y gráficos SVG propios. Inspirado en mecánicas clásicas de deducción social y juegos de excavación de túneles.*
