import type { IncomingMessage, ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

interface RoomEntry {
  code: string;
  status: 'waiting' | 'playing';
  hostMeta?: Record<string, unknown>;
  guestMeta?: Record<string, unknown>;
  gameState?: Record<string, unknown> | null;
  updatedAt: number;
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString();
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function ktPvpRoomPlugin(): Plugin {
  const rooms = new Map<string, RoomEntry>();

  const attachMiddleware = (middlewares: {
    use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
  }) => {
    middlewares.use(async (req, res, next) => {
      const url = req.url || '';
      if (!url.startsWith('/api/rooms')) {
        next();
        return;
      }

      if (req.method === 'POST' && url === '/api/rooms/create') {
        const body = await readJsonBody(req);
        let code = String(Math.floor(1000 + Math.random() * 9000));
        while (rooms.has(code)) {
          code = String(Math.floor(1000 + Math.random() * 9000));
        }
        const entry: RoomEntry = {
          code,
          status: 'waiting',
          hostMeta: body.hostMeta as Record<string, unknown>,
          updatedAt: Date.now(),
        };
        rooms.set(code, entry);
        sendJson(res, 200, { ok: true, room: entry });
        return;
      }

      const match = url.match(/^\/api\/rooms\/(\d{4})(\/[a-z]+)?$/);
      if (match) {
        const code = match[1];
        const sub = match[2] || '';
        const room = rooms.get(code);
        if (!room) {
          sendJson(res, 404, { ok: false, error: '房间号不存在或已过期' });
          return;
        }

        if (req.method === 'GET' && sub === '') {
          sendJson(res, 200, { ok: true, room });
          return;
        }

        if (req.method === 'POST' && sub === '/join') {
          const body = await readJsonBody(req);
          room.guestMeta = body.guestMeta as Record<string, unknown>;
          room.status = 'playing';
          room.updatedAt = Date.now();
          sendJson(res, 200, { ok: true, room });
          return;
        }

        if (req.method === 'POST' && sub === '/state') {
          const body = await readJsonBody(req);
          if (body.gameState) {
            room.gameState = body.gameState as Record<string, unknown>;
            room.status = 'playing';
            room.updatedAt = Date.now();
          }
          sendJson(res, 200, { ok: true, room });
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: 'Unknown endpoint' });
    });
  };

  return {
    name: 'kt-pvp-room-plugin',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), ktPvpRoomPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
});
