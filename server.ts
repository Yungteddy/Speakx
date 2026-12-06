import express from 'express';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';

type TransportMode = 'wifi' | 'bluetooth' | 'sensor';

interface PeerRecord {
  peerId: string;
  callsign: string;
  channel: string;
  transport: TransportMode;
  deviceLabel: string;
  ecdhPublicKey: JsonWebKey | null;
  wifiGroupHash: string;
  joinedAt: number;
  transmitting: boolean;
  socket: WebSocket;
}

interface SensorBumpEntry {
  peerId: string;
  callsign: string;
  acousticToken: string;
  timestamp: number;
}

const PORT = Number(process.env.PORT) || 3000;
const MAX_PAYLOAD_BYTES = 196 * 1024;
const SENSOR_WINDOW_MS = 3500;

function sanitizeText(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeChannel(value: unknown): string {
  if (typeof value !== 'string') return 'CH-01';
  const cleaned = value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'CH-01';
}

function sanitizeTransport(value: unknown): TransportMode {
  if (value === 'bluetooth' || value === 'sensor') return value;
  return 'wifi';
}

function computeWifiGroupHash(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket.remoteAddress || 'local';
  const normalized = rawIp.replace(/^::ffff:/, '');
  // Group by /24 IPv4 prefix or /64 IPv6 prefix without storing raw IP
  const prefix = normalized.includes('.')
    ? normalized.split('.').slice(0, 3).join('.')
    : normalized.split(':').slice(0, 4).join(':');
  return crypto.createHash('sha256').update(`speakx-lan:${prefix}`).digest('hex').slice(0, 10);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_PAYLOAD_BYTES });

  const peers = new Map<string, PeerRecord>();
  const recentSensorBumps: SensorBumpEntry[] = [];

  function serializePeer(peer: PeerRecord, requesterWifiHash: string) {
    return {
      peerId: peer.peerId,
      callsign: peer.callsign,
      channel: peer.channel,
      transport: peer.transport,
      deviceLabel: peer.deviceLabel,
      ecdhPublicKey: peer.ecdhPublicKey,
      sameWifi: peer.wifiGroupHash === requesterWifiHash,
      transmitting: peer.transmitting,
      joinedAt: peer.joinedAt,
    };
  }

  function broadcastPeers() {
    for (const target of peers.values()) {
      if (target.socket.readyState !== WebSocket.OPEN) continue;

      const channelPeers: ReturnType<typeof serializePeer>[] = [];
      const nearbyPeers: ReturnType<typeof serializePeer>[] = [];

      for (const candidate of peers.values()) {
        if (candidate.peerId === target.peerId) continue;
        const serialized = serializePeer(candidate, target.wifiGroupHash);
        if (candidate.channel === target.channel) {
          channelPeers.push(serialized);
        }
        if (candidate.wifiGroupHash === target.wifiGroupHash || candidate.transport !== 'wifi') {
          nearbyPeers.push(serialized);
        }
      }

      target.socket.send(
        JSON.stringify({
          type: 'peers:update',
          channelPeers,
          nearbyPeers,
          totalOnline: peers.size,
        })
      );
    }
  }

  function relayToChannelOrTarget(
    sender: PeerRecord,
    payload: Record<string, unknown>,
    targetPeerId?: string
  ) {
    const serialized = JSON.stringify(payload);
    for (const recipient of peers.values()) {
      if (recipient.peerId === sender.peerId) continue;
      if (recipient.socket.readyState !== WebSocket.OPEN) continue;

      if (targetPeerId) {
        if (recipient.peerId === targetPeerId) {
          recipient.socket.send(serialized);
        }
      } else if (recipient.channel === sender.channel) {
        recipient.socket.send(serialized);
      }
    }
  }

  wss.on('connection', (socket, req) => {
    const wifiGroupHash = computeWifiGroupHash(req);
    let activePeerId: string | null = null;

    socket.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'ping') {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'pong', ts: msg.ts ?? Date.now() }));
        }
        return;
      }

      if (type === 'peer:register') {
        const peerId = sanitizeText(msg.peerId, 48, crypto.randomUUID());
        const callsign = sanitizeText(msg.callsign, 24, `Unit-${peerId.slice(0, 4).toUpperCase()}`);
        const channel = sanitizeChannel(msg.channel);
        const transport = sanitizeTransport(msg.transport);
        const deviceLabel = sanitizeText(msg.deviceLabel, 24, 'Mobile Device');
        const ecdhPublicKey =
          msg.ecdhPublicKey && typeof msg.ecdhPublicKey === 'object'
            ? (msg.ecdhPublicKey as JsonWebKey)
            : null;

        activePeerId = peerId;
        peers.set(peerId, {
          peerId,
          callsign,
          channel,
          transport,
          deviceLabel,
          ecdhPublicKey,
          wifiGroupHash,
          joinedAt: peers.get(peerId)?.joinedAt ?? Date.now(),
          transmitting: false,
          socket,
        });

        socket.send(
          JSON.stringify({
            type: 'peer:ack',
            peerId,
            channel,
            wifiGroupHash,
          })
        );
        broadcastPeers();
        return;
      }

      if (!activePeerId) return;
      const sender = peers.get(activePeerId);
      if (!sender) return;

      if (type === 'peer:update') {
        if (msg.channel !== undefined) sender.channel = sanitizeChannel(msg.channel);
        if (msg.callsign !== undefined) sender.callsign = sanitizeText(msg.callsign, 24, sender.callsign);
        if (msg.transport !== undefined) sender.transport = sanitizeTransport(msg.transport);
        if (typeof msg.transmitting === 'boolean') sender.transmitting = msg.transmitting;
        broadcastPeers();
        return;
      }

      if (type === 'voice:start' || type === 'voice:chunk' || type === 'voice:end') {
        if (type === 'voice:start') {
          sender.transmitting = true;
          broadcastPeers();
        } else if (type === 'voice:end') {
          sender.transmitting = false;
          broadcastPeers();
        }

        const targetPeerId =
          typeof msg.targetPeerId === 'string' ? sanitizeText(msg.targetPeerId, 48, '') : undefined;

        // Forward opaque E2EE audio envelope without inspecting or storing audio
        relayToChannelOrTarget(
          sender,
          {
            ...msg,
            senderId: sender.peerId,
            senderCallsign: sender.callsign,
            senderTransport: sender.transport,
            channel: sender.channel,
            relayedAt: Date.now(),
          },
          targetPeerId || undefined
        );
        return;
      }

      if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') {
        const targetPeerId = sanitizeText(msg.targetPeerId, 48, '');
        if (!targetPeerId) return;
        relayToChannelOrTarget(
          sender,
          {
            ...msg,
            senderId: sender.peerId,
          },
          targetPeerId
        );
        return;
      }

      if (type === 'channel:invite') {
        const targetPeerId = sanitizeText(msg.targetPeerId, 48, '');
        const proposedChannel = sanitizeChannel(msg.proposedChannel);
        if (!targetPeerId) return;
        relayToChannelOrTarget(
          sender,
          {
            type: 'channel:invite',
            senderId: sender.peerId,
            senderCallsign: sender.callsign,
            proposedChannel,
            transport: sender.transport,
          },
          targetPeerId
        );
        return;
      }

      if (type === 'sensor:bump') {
        const now = Date.now();
        const acousticToken = sanitizeText(msg.acousticToken, 16, '');

        // Prune expired entries
        while (recentSensorBumps.length > 0 && now - recentSensorBumps[0].timestamp > SENSOR_WINDOW_MS) {
          recentSensorBumps.shift();
        }

        const matchIndex = recentSensorBumps.findIndex(
          (entry) =>
            entry.peerId !== sender.peerId &&
            (acousticToken && entry.acousticToken
              ? entry.acousticToken === acousticToken
              : now - entry.timestamp <= SENSOR_WINDOW_MS)
        );

        if (matchIndex !== -1) {
          const partner = recentSensorBumps.splice(matchIndex, 1)[0];
          const pairedChannel = `SX-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

          const partnerRecord = peers.get(partner.peerId);
          if (partnerRecord && partnerRecord.socket.readyState === WebSocket.OPEN) {
            partnerRecord.socket.send(
              JSON.stringify({
                type: 'sensor:paired',
                partnerId: sender.peerId,
                partnerCallsign: sender.callsign,
                channel: pairedChannel,
              })
            );
          }

          socket.send(
            JSON.stringify({
              type: 'sensor:paired',
              partnerId: partner.peerId,
              partnerCallsign: partner.callsign,
              channel: pairedChannel,
            })
          );
        } else {
          recentSensorBumps.push({
            peerId: sender.peerId,
            callsign: sender.callsign,
            acousticToken,
            timestamp: now,
          });
        }
      }
    });

    socket.on('close', () => {
      if (activePeerId && peers.get(activePeerId)?.socket === socket) {
        peers.delete(activePeerId);
        broadcastPeers();
      }
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'SpeakX',
      activePeers: peers.size,
      timestamp: Date.now(),
    });
  });

  const isProduction =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RENDER) ||
    Boolean(process.env.RAILWAY_ENVIRONMENT);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SpeakX server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SpeakX server:', err);
  process.exit(1);
});
