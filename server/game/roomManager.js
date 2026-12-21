import crypto from 'crypto';
import { GameRoom } from './engine.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  constructor({ onTurnTimeout = null, onGoldDraftTimeout = null } = {}) {
    this.rooms = new Map();
    this.socketToRoom = new Map(); // socketId -> { roomCode, playerId }
    this.onTurnTimeout = onTurnTimeout;
    this.onGoldDraftTimeout = onGoldDraftTimeout;
  }

  generateRoomCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  createRoom(playerName, socketId) {
    const code = this.generateRoomCode();
    const room = new GameRoom(code, {
      onTurnTimeout: this.onTurnTimeout,
      onGoldDraftTimeout: this.onGoldDraftTimeout,
    });
    const player = room.addPlayer(playerName, socketId);
    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, { roomCode: code, playerId: player.id });
    return { room, player };
  }

  getRoom(roomCode) {
    if (!roomCode) return null;
    return this.rooms.get(String(roomCode).trim().toUpperCase()) || null;
  }

  joinRoom(roomCode, playerName, socketId) {
    const room = this.getRoom(roomCode);
    if (!room) {
      throw new Error(`No existe ninguna sala con el código "${String(roomCode || '').toUpperCase()}".`);
    }
    const player = room.addPlayer(playerName, socketId);
    this.socketToRoom.set(socketId, { roomCode: room.code, playerId: player.id });
    return { room, player };
  }

  reconnect(roomCode, token, socketId) {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    const player = room.reconnectPlayer(token, socketId);
    if (!player) return null;
    this.socketToRoom.set(socketId, { roomCode: room.code, playerId: player.id });
    return { room, player };
  }

  getSessionBySocket(socketId) {
    const ref = this.socketToRoom.get(socketId);
    if (!ref) return null;
    const room = this.rooms.get(ref.roomCode);
    if (!room) {
      this.socketToRoom.delete(socketId);
      return null;
    }
    const player = room.getPlayerById(ref.playerId);
    if (!player) {
      this.socketToRoom.delete(socketId);
      return null;
    }
    return { room, player };
  }

  handleDisconnect(socketId) {
    const session = this.getSessionBySocket(socketId);
    this.socketToRoom.delete(socketId);
    if (!session) return null;
    session.room.markDisconnected(socketId);
    return session;
  }

  leaveRoom(socketId) {
    const session = this.getSessionBySocket(socketId);
    this.socketToRoom.delete(socketId);
    if (!session) return null;

    const { room, player } = session;
    if (room.phase === 'lobby') {
      room.removePlayer(player.id);
      if (room.players.length === 0) {
        room.clearAllTimers();
        this.rooms.delete(room.code);
      }
    } else {
      // Mid-game leave: mark disconnected so seat remains recoverable via token,
      // unless all players are disconnected for a long time (cleaned up periodically)
      room.markDisconnected(socketId);
    }
    return { room, player };
  }

  kickPlayer(hostSocketId, targetPlayerId) {
    const session = this.getSessionBySocket(hostSocketId);
    if (!session) throw new Error('Sesión no encontrada.');
    const { room, player: host } = session;
    if (!host.isHost) throw new Error('Solo el anfitrión puede expulsar jugadores.');
    if (room.phase !== 'lobby') {
      throw new Error('Solo se pueden expulsar jugadores en el lobby.');
    }
    if (targetPlayerId === host.id) {
      throw new Error('No puedes expulsarte a ti mismo.');
    }
    const target = room.getPlayerById(targetPlayerId);
    if (!target) throw new Error('Jugador no encontrado.');
    const targetSocketId = target.socketId;
    room.removePlayer(targetPlayerId);
    if (targetSocketId) {
      this.socketToRoom.delete(targetSocketId);
    }
    return { room, targetSocketId, targetName: target.name };
  }

  /**
   * Periodic GC for abandoned rooms (all players disconnected > 30 minutes).
   */
  cleanupAbandonedRooms(maxIdleMs = 30 * 60 * 1000) {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = room.players.some((p) => p.connected);
      if (!anyConnected) {
        if (!room.emptySince) {
          room.emptySince = now;
        } else if (now - room.emptySince > maxIdleMs) {
          room.clearAllTimers();
          this.rooms.delete(code);
        }
      } else {
        room.emptySince = null;
      }
    }
  }
}
