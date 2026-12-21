import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { RoomManager } from './game/roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

export function createServer() {
  const app = express();

  // Reverse-proxy & tunnel support (ngrok, Cloudflare Tunnel, localtunnel, Playit.gg)
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.static(PUBLIC_DIR, { etag: true, maxAge: 0 }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'running', rooms: roomManager.rooms.size });
  });

  // Safe check for optional BGM file without triggering browser 404 console errors
  app.get('/api/audio/bgm-status', (_req, res) => {
    const bgmPath = path.join(PUBLIC_DIR, 'audio', 'bgm.mp3');
    let available = false;
    try {
      const stat = fs.statSync(bgmPath);
      available = stat.isFile() && stat.size > 0;
    } catch {
      available = false;
    }
    res.json({ available, url: '/audio/bgm.mp3' });
  });

  // Never serve index.html for missing audio files
  app.get('/audio/*', (_req, res) => {
    res.status(404).end();
  });

  // Fallback to index.html for invite links with query params
  app.get('*', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    transports: ['websocket', 'polling'],
    pingInterval: 20000,
    pingTimeout: 25000,
    allowEIO3: false,
  });

  const roomManager = new RoomManager({
    onTurnTimeout: (room, events) => {
      broadcastRoomEvents(room, events);
      broadcastRoomState(room);
    },
    onGoldDraftTimeout: (room, events) => {
      broadcastRoomEvents(room, events);
      broadcastRoomState(room);
    },
  });

  // Periodic cleanup of abandoned rooms every 10 minutes
  const cleanupTimer = setInterval(() => {
    roomManager.cleanupAbandonedRooms();
  }, 10 * 60 * 1000);
  cleanupTimer.unref();

  /**
   * Emits strictly sanitized per-player state snapshots to every connected player in the room.
   */
  function broadcastRoomState(room) {
    for (const player of room.players) {
      if (player.connected && player.socketId) {
        const sock = io.sockets.sockets.get(player.socketId);
        if (sock) {
          sock.emit('game:state', room.getStateForPlayer(player.id));
        }
      }
    }
  }

  /**
   * Emits sanitized animation/feedback events to each connected player in the room.
   * Strips any privatePayload (e.g. Map peek result) for non-recipients.
   */
  function broadcastRoomEvents(room, events) {
    if (!events || events.length === 0) return;
    for (const player of room.players) {
      if (!player.connected || !player.socketId) continue;
      const sock = io.sockets.sockets.get(player.socketId);
      if (!sock) continue;

      const sanitizedEvents = events.map((ev) => {
        if (!ev.privatePayload) return ev;
        const { privatePayload, ...publicEvent } = ev;
        if (privatePayload.recipientId === player.id) {
          return { ...publicEvent, privateResult: privatePayload };
        }
        return publicEvent;
      });

      sock.emit('game:events', sanitizedEvents);
    }
  }

  function safeAck(ack, payload) {
    if (typeof ack === 'function') ack(payload);
  }

  io.on('connection', (socket) => {
    socket.on('room:create', ({ name } = {}, ack) => {
      try {
        // Leave any existing room on this socket first
        const prev = roomManager.leaveRoom(socket.id);
        if (prev?.room) broadcastRoomState(prev.room);

        const { room, player } = roomManager.createRoom(name, socket.id);
        socket.join(room.code);
        safeAck(ack, {
          ok: true,
          roomCode: room.code,
          playerId: player.id,
          token: player.token,
        });
        broadcastRoomState(room);
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('room:join', ({ roomCode, name } = {}, ack) => {
      try {
        const prev = roomManager.leaveRoom(socket.id);
        if (prev?.room) broadcastRoomState(prev.room);

        const { room, player } = roomManager.joinRoom(roomCode, name, socket.id);
        socket.join(room.code);
        safeAck(ack, {
          ok: true,
          roomCode: room.code,
          playerId: player.id,
          token: player.token,
        });
        broadcastRoomState(room);
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('room:reconnect', ({ roomCode, token } = {}, ack) => {
      try {
        const res = roomManager.reconnect(roomCode, token, socket.id);
        if (!res) {
          safeAck(ack, { ok: false, error: 'La sesión expiró o la sala ya no existe.' });
          return;
        }
        const { room, player } = res;
        socket.join(room.code);
        safeAck(ack, {
          ok: true,
          roomCode: room.code,
          playerId: player.id,
          token: player.token,
        });
        broadcastRoomState(room);
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('room:leave', (_payload, ack) => {
      try {
        const res = roomManager.leaveRoom(socket.id);
        if (res?.room) {
          socket.leave(res.room.code);
          broadcastRoomState(res.room);
        }
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('room:kick', ({ targetPlayerId } = {}, ack) => {
      try {
        const { room, targetSocketId } = roomManager.kickPlayer(socket.id, targetPlayerId);
        if (targetSocketId) {
          const targetSock = io.sockets.sockets.get(targetSocketId);
          if (targetSock) {
            targetSock.leave(room.code);
            targetSock.emit('room:kicked', {
              reason: 'El anfitrión te retiró de la sala.',
            });
          }
        }
        broadcastRoomState(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('lobby:updateOptions', (options = {}, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        session.room.updateOptions(session.player.id, options);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('lobby:startGame', (_payload, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        session.room.startGame(session.player.id);
        broadcastRoomEvents(session.room, [{ type: 'round_started', round: 1 }]);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:playPath', (payload = {}, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.playPathCard(session.player.id, payload);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:playAction', (payload = {}, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.playActionCard(session.player.id, payload);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:discard', (payload = {}, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.discardCard(session.player.id, payload);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:toggleEndRoundVote', (_payload, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.toggleEndRoundVote(session.player.id);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:pickGold', (payload = {}, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.pickGoldCard(session.player.id, payload);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:nextRound', (_payload, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.advanceAfterRound(session.player.id);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:forceAdvanceDisconnected', (_payload, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        const events = session.room.forceAdvanceDisconnected(session.player.id);
        broadcastRoomEvents(session.room, events);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('game:returnToLobby', (_payload, ack) => {
      try {
        const session = roomManager.getSessionBySocket(socket.id);
        if (!session) throw new Error('No estás en ninguna sala.');
        session.room.returnToLobby(session.player.id);
        broadcastRoomState(session.room);
        safeAck(ack, { ok: true });
      } catch (err) {
        safeAck(ack, { ok: false, error: err.message });
      }
    });

    socket.on('disconnect', () => {
      const session = roomManager.handleDisconnect(socket.id);
      if (session?.room) {
        broadcastRoomState(session.room);
      }
    });
  });

  return { app, httpServer, io, roomManager };
}

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const ifaceList of Object.values(interfaces)) {
    if (!ifaceList) continue;
    for (const iface of ifaceList) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

// Start server only when executed directly (allows importing createServer() in tests)
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const { httpServer } = createServer();
  httpServer.listen(PORT, HOST, () => {
    const localIPs = getLocalIPv4Addresses();
    console.log('');
    console.log('==============================================================');
    console.log('  ⛏️  SABOTEUR ONLINE — Servidor Multijugador Iniciado');
    console.log('==============================================================');
    console.log(`  Local:        http://localhost:${PORT}`);
    if (localIPs.length > 0) {
      for (const ip of localIPs) {
        console.log(`  Red local:    http://${ip}:${PORT}`);
      }
    } else {
      console.log(`  Escuchando:   http://0.0.0.0:${PORT}`);
    }
    console.log('--------------------------------------------------------------');
    console.log('  🌐 Cómo compartir con amigos sin exponer tu IP:');
    console.log(`     • Cloudflare Tunnel: cloudflared tunnel --url http://localhost:${PORT}`);
    console.log(`     • ngrok:             ngrok http ${PORT}`);
    console.log(`     • localtunnel:       npx localtunnel --port ${PORT}`);
    console.log(`     • Playit.gg:         apunta un túnel TCP/HTTP al puerto ${PORT}`);
    console.log('==============================================================');
    console.log('');
  });
}
