import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  KeyRound,
  Lock,
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  Volume2,
  VolumeX,
  Waves,
  Wifi,
} from 'lucide-react';
import { NearbyPanel } from './components/NearbyPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SecurityPanel } from './components/SecurityPanel';
import { ShareModal } from './components/ShareModal';
import { VoiceLog } from './components/VoiceLog';
import { WaveformScope } from './components/WaveformScope';
import { buildWavBlobFromChunks, SpeakXAudioEngine } from './lib/audio';
import {
  computePairwiseFingerprint,
  decryptPcmFrame,
  deriveChannelAesKey,
  derivePairwiseAesKey,
  encryptPcmFrame,
  generateIdentityKeyPair,
  type IdentityKeyPair,
} from './lib/crypto';
import { P2PMeshManager } from './lib/p2p';
import {
  detectDeviceLabel,
  isBluetoothSupported,
  requestMotionSensorPermission,
  scanNearbyBluetoothDevice,
} from './lib/transports';
import type {
  BluetoothDeviceInfo,
  EncryptedPacketInspect,
  IncomingInvite,
  PeerInfo,
  TransportMode,
  VoiceMessage,
} from './types/speakx';

type MobileTab = 'radio' | 'nearby' | 'security';

const PRESET_CHANNELS = ['CH-01', 'CH-02', 'CH-03', 'CH-04'];

function getInitialChannel(): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('ch');
  if (fromUrl) {
    const cleaned = fromUrl.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
    if (cleaned) return cleaned;
  }
  return 'CH-01';
}

function getOrCreatePeerId(): string {
  const random = crypto.randomUUID ? crypto.randomUUID() : `sx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return random;
}

export default function App() {
  const [peerId] = useState<string>(() => getOrCreatePeerId());
  const [deviceLabel] = useState<string>(() => detectDeviceLabel());
  const [callsign, setCallsign] = useState<string>(() => {
    const suffix = Math.floor(10 + Math.random() * 90);
    return `Unit-${suffix}`;
  });

  const [channel, setChannel] = useState<string>(() => getInitialChannel());
  const [passphrase, setPassphrase] = useState<string>('');
  const [transport, setTransport] = useState<TransportMode>('wifi');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<MobileTab>('radio');
  const [desktopRightMode, setDesktopRightMode] = useState<'nearby' | 'security'>('nearby');
  const [shareOpen, setShareOpen] = useState<boolean>(false);

  // Crypto State
  const [identity, setIdentity] = useState<IdentityKeyPair | null>(null);
  const [channelKey, setChannelKey] = useState<CryptoKey | null>(null);
  const [channelKeyFingerprint, setChannelKeyFingerprint] = useState<string>('');
  const [directPeerId, setDirectPeerId] = useState<string | null>(null);
  const [directFingerprint, setDirectFingerprint] = useState<string | null>(null);
  const pairwiseKeysRef = useRef<Map<string, CryptoKey>>(new Map());
  const [lastPacket, setLastPacket] = useState<EncryptedPacketInspect | null>(null);

  // Network & Peers
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [channelPeers, setChannelPeers] = useState<PeerInfo[]>([]);
  const [nearbyPeers, setNearbyPeers] = useState<PeerInfo[]>([]);
  const [p2pStateMap, setP2pStateMap] = useState<Record<string, boolean>>({});
  const [incomingInvite, setIncomingInvite] = useState<IncomingInvite | null>(null);

  // Transceiver & Audio State
  const [isTransmitting, setIsTransmitting] = useState<boolean>(false);
  const [receivingSpeaker, setReceivingSpeaker] = useState<string | null>(null);
  const [txDurationMs, setTxDurationMs] = useState<number>(0);
  const [latchMode, setLatchMode] = useState<boolean>(false);
  const [rogerBeepEnabled, setRogerBeepEnabled] = useState<boolean>(true);
  const [selfTestEnabled, setSelfTestEnabled] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [spectrumBars, setSpectrumBars] = useState<number[]>(() => Array.from({ length: 20 }, () => 0.08));
  const [voiceMessages, setVoiceMessages] = useState<VoiceMessage[]>([]);

  // Bluetooth & Sensor State
  const [bluetoothSupported] = useState<boolean>(() => isBluetoothSupported());
  const [bluetoothScanning, setBluetoothScanning] = useState<boolean>(false);
  const [bluetoothDevices, setBluetoothDevices] = useState<BluetoothDeviceInfo[]>([]);
  const [bluetoothMessage, setBluetoothMessage] = useState<string | null>(null);
  const [sensorListening, setSensorListening] = useState<boolean>(false);
  const [motionEnabled, setMotionEnabled] = useState<boolean>(false);
  const [sensorMessage, setSensorMessage] = useState<string | null>(null);

  // Refs for real-time audio & socket callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const audioEngineRef = useRef<SpeakXAudioEngine | null>(null);
  const p2pRef = useRef<P2PMeshManager | null>(null);
  const isTransmittingRef = useRef<boolean>(false);
  const activeStreamRef = useRef<{
    streamId: string;
    seq: number;
    startedAt: number;
    chunks: Int16Array[];
    waveform: number[];
  } | null>(null);

  const incomingStreamsRef = useRef<
    Map<
      string,
      {
        senderId: string;
        senderCallsign: string;
        transport: TransportMode;
        keyExchange: 'ECDH P-256' | 'PBKDF2-SHA256';
        startedAt: number;
        chunks: Int16Array[];
        waveform: number[];
      }
    >
  >(new Map());

  const latestStateRef = useRef({
    peerId,
    callsign,
    channel,
    transport,
    identity,
    channelKey,
    directPeerId,
    channelPeers,
    rogerBeepEnabled,
    selfTestEnabled,
  });

  latestStateRef.current = {
    peerId,
    callsign,
    channel,
    transport,
    identity,
    channelKey,
    directPeerId,
    channelPeers,
    rogerBeepEnabled,
    selfTestEnabled,
  };

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Generate ECDH P-256 Identity Keypair on mount
  useEffect(() => {
    let active = true;
    generateIdentityKeyPair().then((pair) => {
      if (active) setIdentity(pair);
    });
    audioEngineRef.current = new SpeakXAudioEngine();
    return () => {
      active = false;
      audioEngineRef.current?.stopMicCapture();
    };
  }, []);

  // Derive channel AES-256-GCM key whenever channel or passphrase changes
  useEffect(() => {
    let cancelled = false;
    deriveChannelAesKey(channel, passphrase).then(({ key, keyFingerprint }) => {
      if (!cancelled) {
        setChannelKey(key);
        setChannelKeyFingerprint(keyFingerprint);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [channel, passphrase]);

  // Derive pairwise ECDH AES-256-GCM keys for all peers with public keys
  useEffect(() => {
    if (!identity) return;
    for (const peer of channelPeers) {
      if (peer.ecdhPublicKey && !pairwiseKeysRef.current.has(peer.peerId)) {
        derivePairwiseAesKey(identity.privateKey, peer.ecdhPublicKey)
          .then((aesKey) => {
            pairwiseKeysRef.current.set(peer.peerId, aesKey);
          })
          .catch(() => {
            // Ignore malformed peer JWK
          });
      }
    }

    if (directPeerId) {
      const target = channelPeers.find((p) => p.peerId === directPeerId);
      if (!target) {
        setDirectPeerId(null);
        setDirectFingerprint(null);
      } else if (target.ecdhPublicKey) {
        computePairwiseFingerprint(identity.publicKeyJwk, target.ecdhPublicKey).then(setDirectFingerprint);
      }
    }
  }, [channelPeers, identity, directPeerId]);

  const sendWsJson = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const handleEncryptedEnvelope = useCallback(
    async (msg: Record<string, unknown>, transportPath: 'WebRTC P2P' | 'Wi-Fi Relay') => {
      const type = msg.type;
      const streamId = typeof msg.streamId === 'string' ? msg.streamId : '';
      const senderId = typeof msg.senderId === 'string' ? msg.senderId : '';
      const senderCallsign =
        typeof msg.senderCallsign === 'string' ? msg.senderCallsign : 'Peer';
      const msgTransport: TransportMode =
        msg.senderTransport === 'bluetooth' || msg.senderTransport === 'sensor'
          ? msg.senderTransport
          : 'wifi';
      const keyMode = msg.keyMode === 'ecdh' ? 'ECDH P-256' : 'PBKDF2-SHA256';

      if (!streamId || !senderId) return;

      if (type === 'voice:start') {
        setReceivingSpeaker(senderCallsign);
        audioEngineRef.current?.resetPlaybackQueue();
        if (latestStateRef.current.rogerBeepEnabled) {
          audioEngineRef.current?.playToneCue('rx-squelch');
        }
        incomingStreamsRef.current.set(streamId, {
          senderId,
          senderCallsign,
          transport: msgTransport,
          keyExchange: keyMode,
          startedAt: Date.now(),
          chunks: [],
          waveform: [],
        });
        return;
      }

      if (type === 'voice:chunk') {
        const ivBase64 = typeof msg.iv === 'string' ? msg.iv : '';
        const ciphertextBase64 = typeof msg.ciphertext === 'string' ? msg.ciphertext : '';
        const seq = typeof msg.seq === 'number' ? msg.seq : 0;
        const msgChannel = typeof msg.channel === 'string' ? msg.channel : latestStateRef.current.channel;
        if (!ivBase64 || !ciphertextBase64) return;

        let decryptKey: CryptoKey | null = null;
        if (keyMode === 'ECDH P-256') {
          decryptKey = pairwiseKeysRef.current.get(senderId) ?? null;
          if (!decryptKey && latestStateRef.current.identity) {
            const peer = latestStateRef.current.channelPeers.find((p) => p.peerId === senderId);
            if (peer?.ecdhPublicKey) {
              decryptKey = await derivePairwiseAesKey(
                latestStateRef.current.identity.privateKey,
                peer.ecdhPublicKey
              );
              pairwiseKeysRef.current.set(senderId, decryptKey);
            }
          }
        } else {
          decryptKey = latestStateRef.current.channelKey;
        }

        if (!decryptKey) return;

        const aad = `${senderId}:${msgChannel}:${seq}`;
        const pcm = await decryptPcmFrame(decryptKey, ivBase64, ciphertextBase64, aad);
        if (!pcm) return;

        audioEngineRef.current?.scheduleIncomingPcm(pcm);

        const rms = typeof msg.rms === 'number' ? msg.rms : 0.3;
        setSpectrumBars((prev) => [...prev.slice(1), Math.max(0.1, Math.min(1, rms))]);
        setLastPacket({
          streamId,
          seq,
          algorithm: 'AES-256-GCM',
          keyExchange: keyMode,
          ivHex: typeof msg.ivHex === 'string' ? msg.ivHex : 'aes-gcm-96',
          cipherPreviewHex: typeof msg.cipherPreviewHex === 'string' ? msg.cipherPreviewHex : 'encrypted',
          bytes: typeof msg.bytes === 'number' ? msg.bytes : pcm.byteLength,
          transportPath,
          timestamp: Date.now(),
        });

        let streamEntry = incomingStreamsRef.current.get(streamId);
        if (!streamEntry) {
          streamEntry = {
            senderId,
            senderCallsign,
            transport: msgTransport,
            keyExchange: keyMode,
            startedAt: Date.now(),
            chunks: [],
            waveform: [],
          };
          incomingStreamsRef.current.set(streamId, streamEntry);
        }
        streamEntry.chunks.push(pcm);
        streamEntry.waveform.push(rms);
        return;
      }

      if (type === 'voice:end') {
        setReceivingSpeaker(null);
        setSpectrumBars(Array.from({ length: 20 }, () => 0.08));
        if (latestStateRef.current.rogerBeepEnabled) {
          audioEngineRef.current?.playToneCue('roger-beep');
        }

        const finished = incomingStreamsRef.current.get(streamId);
        incomingStreamsRef.current.delete(streamId);
        if (finished && finished.chunks.length > 0) {
          const wavBlob = buildWavBlobFromChunks(finished.chunks);
          const audioUrl = URL.createObjectURL(wavBlob);
          const durationMs = Math.max(400, Date.now() - finished.startedAt);
          const bars =
            finished.waveform.length >= 24
              ? finished.waveform.slice(0, 24)
              : [
                  ...finished.waveform,
                  ...Array.from({ length: 24 - finished.waveform.length }, () => 0.18),
                ];

          setVoiceMessages((prev) => [
            {
              id: streamId,
              streamId,
              senderId: finished.senderId,
              senderCallsign: finished.senderCallsign,
              direction: 'incoming',
              channel: latestStateRef.current.channel,
              transport: finished.transport,
              keyExchange: finished.keyExchange,
              durationMs,
              waveform: bars,
              audioUrl,
              verified: true,
              timestamp: Date.now(),
            },
            ...prev.slice(0, 29),
          ]);
        }
      }
    },
    []
  );

  // Initialize WebRTC P2P Mesh Manager
  useEffect(() => {
    const mesh = new P2PMeshManager({
      onChannelStateChange: (targetId, connected) => {
        setP2pStateMap((prev) => ({ ...prev, [targetId]: connected }));
      },
      onDataMessage: (_senderId, raw) => {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          void handleEncryptedEnvelope(parsed, 'WebRTC P2P');
        } catch {
          // Ignore malformed P2P frame
        }
      },
      sendSignal: (targetPeerId, payload) => {
        sendWsJson({ ...payload, targetPeerId });
      },
    });
    p2pRef.current = mesh;
    return () => {
      mesh.closeAll();
      p2pRef.current = null;
    };
  }, [handleEncryptedEnvelope, sendWsJson]);

  // Connect & maintain WebSocket connection
  useEffect(() => {
    let closedByCleanup = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    function connect() {
      if (closedByCleanup) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        const state = latestStateRef.current;
        ws.send(
          JSON.stringify({
            type: 'peer:register',
            peerId: state.peerId,
            callsign: state.callsign,
            channel: state.channel,
            transport: state.transport,
            deviceLabel,
            ecdhPublicKey: state.identity?.publicKeyJwk ?? null,
          })
        );

        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 4000);
        ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = msg.type;
        if (type === 'pong' && typeof msg.ts === 'number') {
          setLatencyMs(Math.max(1, Date.now() - msg.ts));
          return;
        }

        if (type === 'peers:update') {
          const cPeers = Array.isArray(msg.channelPeers) ? (msg.channelPeers as PeerInfo[]) : [];
          const nPeers = Array.isArray(msg.nearbyPeers) ? (msg.nearbyPeers as PeerInfo[]) : [];
          setChannelPeers(cPeers);
          setNearbyPeers(nPeers);

          // Initiate WebRTC P2P DataChannel with lower peerId acting as offerer to avoid glare
          for (const p of cPeers) {
            if (p.sameWifi && latestStateRef.current.peerId < p.peerId) {
              void p2pRef.current?.connectToPeer(p.peerId);
            }
          }
          return;
        }

        if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') {
          const senderId = typeof msg.senderId === 'string' ? msg.senderId : '';
          if (senderId) {
            void p2pRef.current?.handleSignal(senderId, msg as { type: string });
          }
          return;
        }

        if (type === 'channel:invite') {
          const senderId = typeof msg.senderId === 'string' ? msg.senderId : '';
          const senderCallsign = typeof msg.senderCallsign === 'string' ? msg.senderCallsign : 'Peer';
          const proposedChannel = typeof msg.proposedChannel === 'string' ? msg.proposedChannel : '';
          const invTransport: TransportMode =
            msg.transport === 'bluetooth' || msg.transport === 'sensor' ? msg.transport : 'wifi';
          if (senderId && proposedChannel) {
            setIncomingInvite({
              senderId,
              senderCallsign,
              proposedChannel,
              transport: invTransport,
            });
          }
          return;
        }

        if (type === 'sensor:paired') {
          const pairedChannel = typeof msg.channel === 'string' ? msg.channel : '';
          const partnerName = typeof msg.partnerCallsign === 'string' ? msg.partnerCallsign : 'Nearby Phone';
          if (pairedChannel) {
            setSensorListening(false);
            setChannel(pairedChannel);
            setSensorMessage(`Paired with ${partnerName} on private frequency ${pairedChannel}.`);
          }
          return;
        }

        if (type === 'voice:start' || type === 'voice:chunk' || type === 'voice:end') {
          void handleEncryptedEnvelope(msg, 'Wi-Fi Relay');
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        if (!closedByCleanup) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };
    }

    connect();
    return () => {
      closedByCleanup = true;
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [deviceLabel, handleEncryptedEnvelope]);

  // Re-register when ECDH key finishes generating or channel/callsign/transport changes
  useEffect(() => {
    if (!wsConnected) return;
    sendWsJson({
      type: 'peer:register',
      peerId,
      callsign,
      channel,
      transport,
      deviceLabel,
      ecdhPublicKey: identity?.publicKeyJwk ?? null,
    });
  }, [wsConnected, peerId, callsign, channel, transport, deviceLabel, identity, sendWsJson]);

  // TX timer
  useEffect(() => {
    if (!isTransmitting) {
      setTxDurationMs(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => {
      setTxDurationMs(Date.now() - start);
    }, 100);
    return () => clearInterval(id);
  }, [isTransmitting]);

  const sendEncryptedChunk = useCallback(
    async (pcm: Int16Array, rms: number) => {
      const stream = activeStreamRef.current;
      if (!stream) return;

      const seq = stream.seq++;
      stream.chunks.push(pcm);
      stream.waveform.push(rms);

      const {
        peerId: myId,
        callsign: myName,
        channel: myChannel,
        transport: myTransport,
        channelKey: chKey,
        directPeerId: targetId,
        channelPeers: peersList,
        selfTestEnabled: loopback,
      } = latestStateRef.current;

      const usingDirectEcdh = Boolean(targetId && pairwiseKeysRef.current.has(targetId));
      const keyToUse = usingDirectEcdh
        ? pairwiseKeysRef.current.get(targetId!)!
        : chKey;
      if (!keyToUse) return;

      const aad = `${myId}:${myChannel}:${seq}`;
      const encrypted = await encryptPcmFrame(keyToUse, pcm, aad);
      const keyMode = usingDirectEcdh ? 'ecdh' : 'channel';
      const keyLabel = usingDirectEcdh ? 'ECDH P-256' : 'PBKDF2-SHA256';

      const envelope = {
        type: 'voice:chunk',
        streamId: stream.streamId,
        seq,
        iv: encrypted.ivBase64,
        ciphertext: encrypted.ciphertextBase64,
        ivHex: encrypted.ivHex,
        cipherPreviewHex: encrypted.cipherPreviewHex,
        bytes: encrypted.bytes,
        rms,
        keyMode,
        channel: myChannel,
        senderId: myId,
        senderCallsign: myName,
        senderTransport: myTransport,
        ...(targetId ? { targetPeerId: targetId } : {}),
      };

      // Self-Test Loopback: decrypt with our own key and play locally
      if (loopback) {
        const verifiedPlain = await decryptPcmFrame(
          keyToUse,
          encrypted.ivBase64,
          encrypted.ciphertextBase64,
          aad
        );
        if (verifiedPlain) {
          audioEngineRef.current?.scheduleIncomingPcm(verifiedPlain);
        }
      }

      // Prefer WebRTC DataChannel for peers where P2P is open; fallback to WS relay
      let usedP2P = false;
      if (targetId) {
        usedP2P = p2pRef.current?.sendToPeer(targetId, envelope) ?? false;
        if (!usedP2P) sendWsJson(envelope);
      } else {
        const allP2PReady =
          peersList.length > 0 && peersList.every((p) => p2pRef.current?.isConnected(p.peerId));
        if (allP2PReady) {
          for (const p of peersList) {
            p2pRef.current?.sendToPeer(p.peerId, envelope);
          }
          usedP2P = true;
        } else {
          sendWsJson(envelope);
        }
      }

      setLastPacket({
        streamId: stream.streamId,
        seq,
        algorithm: 'AES-256-GCM',
        keyExchange: keyLabel,
        ivHex: encrypted.ivHex,
        cipherPreviewHex: encrypted.cipherPreviewHex,
        bytes: encrypted.bytes,
        transportPath: usedP2P ? 'WebRTC P2P' : 'Wi-Fi Relay',
        timestamp: Date.now(),
      });
    },
    [sendWsJson]
  );

  const startTransmitting = useCallback(async () => {
    if (isTransmittingRef.current) return;
    setMicError(null);
    isTransmittingRef.current = true;
    setIsTransmitting(true);

    const streamId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeStreamRef.current = {
      streamId,
      seq: 0,
      startedAt: Date.now(),
      chunks: [],
      waveform: [],
    };

    if (latestStateRef.current.rogerBeepEnabled) {
      audioEngineRef.current?.playToneCue('tx-start');
    }

    const startEnvelope = {
      type: 'voice:start',
      streamId,
      keyMode: latestStateRef.current.directPeerId ? 'ecdh' : 'channel',
      senderId: latestStateRef.current.peerId,
      senderCallsign: latestStateRef.current.callsign,
      senderTransport: latestStateRef.current.transport,
      ...(latestStateRef.current.directPeerId
        ? { targetPeerId: latestStateRef.current.directPeerId }
        : {}),
    };
    sendWsJson(startEnvelope);

    try {
      await audioEngineRef.current?.startMicCapture(
        (pcm, rms) => {
          void sendEncryptedChunk(pcm, rms);
        },
        (bars) => {
          setSpectrumBars(bars);
        }
      );
    } catch (err) {
      isTransmittingRef.current = false;
      setIsTransmitting(false);
      activeStreamRef.current = null;
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone access denied. Enable mic permission to transmit.';
      setMicError(msg);
      sendWsJson({ type: 'voice:end', streamId });
    }
  }, [sendEncryptedChunk, sendWsJson]);

  const stopTransmitting = useCallback(() => {
    if (!isTransmittingRef.current) return;
    isTransmittingRef.current = false;
    setIsTransmitting(false);
    setSpectrumBars(Array.from({ length: 20 }, () => 0.08));

    const stream = activeStreamRef.current;
    audioEngineRef.current?.stopMicCapture((remaining, rms) => {
      void sendEncryptedChunk(remaining, rms);
    });

    if (latestStateRef.current.rogerBeepEnabled) {
      audioEngineRef.current?.playToneCue('roger-beep');
    }

    if (stream) {
      const endEnvelope = {
        type: 'voice:end',
        streamId: stream.streamId,
        senderId: latestStateRef.current.peerId,
        senderCallsign: latestStateRef.current.callsign,
        senderTransport: latestStateRef.current.transport,
        ...(latestStateRef.current.directPeerId
          ? { targetPeerId: latestStateRef.current.directPeerId }
          : {}),
      };
      sendWsJson(endEnvelope);

      if (stream.chunks.length > 0) {
        const wavBlob = buildWavBlobFromChunks(stream.chunks);
        const audioUrl = URL.createObjectURL(wavBlob);
        const durationMs = Math.max(400, Date.now() - stream.startedAt);
        const bars =
          stream.waveform.length >= 24
            ? stream.waveform.slice(0, 24)
            : [
                ...stream.waveform,
                ...Array.from({ length: 24 - stream.waveform.length }, () => 0.18),
              ];

        setVoiceMessages((prev) => [
          {
            id: stream.streamId,
            streamId: stream.streamId,
            senderId: latestStateRef.current.peerId,
            senderCallsign: latestStateRef.current.callsign,
            direction: 'outgoing',
            channel: latestStateRef.current.channel,
            transport: latestStateRef.current.transport,
            keyExchange: latestStateRef.current.directPeerId ? 'ECDH P-256' : 'PBKDF2-SHA256',
            durationMs,
            waveform: bars,
            audioUrl,
            verified: true,
            timestamp: Date.now(),
          },
          ...prev.slice(0, 29),
        ]);
      }
    }
    activeStreamRef.current = null;
  }, [sendEncryptedChunk, sendWsJson]);

  // Spacebar Push-To-Talk keyboard shortcut
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      if (latchMode) {
        if (isTransmittingRef.current) stopTransmitting();
        else void startTransmitting();
      } else {
        void startTransmitting();
      }
    }

    function onKeyUp(e: KeyboardEvent) {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      if (!latchMode) {
        stopTransmitting();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [latchMode, startTransmitting, stopTransmitting]);

  // Trigger Bluetooth device scan
  const handleScanBluetooth = useCallback(async () => {
    setBluetoothScanning(true);
    setBluetoothMessage(null);
    const result = await scanNearbyBluetoothDevice();
    setBluetoothScanning(false);
    setBluetoothMessage(result.message);
    if (result.device) {
      setBluetoothDevices((prev) => {
        const filtered = prev.filter((d) => d.id !== result.device!.id);
        return [result.device!, ...filtered];
      });
    }
  }, []);

  // Trigger Acoustic & Sensor pairing handshake
  const handleTriggerSensorPair = useCallback(() => {
    setSensorListening(true);
    setSensorMessage('Emitting acoustic cue & listening for nearby phone handshake...');
    audioEngineRef.current?.playToneCue('sensor-chirp');
    sendWsJson({
      type: 'sensor:bump',
      acousticToken: '',
    });
    window.setTimeout(() => {
      setSensorListening((still) => {
        if (still) {
          setSensorMessage('No simultaneous sensor handshake detected. Try tapping both phones together.');
        }
        return false;
      });
    }, 3600);
  }, [sendWsJson]);

  // Shake-to-Pair Motion Sensor Listener
  useEffect(() => {
    if (!motionEnabled) return;
    let lastTrigger = 0;

    function handleMotion(event: DeviceMotionEvent) {
      const acc = event.accelerationIncludingGravity;
      if (!acc) return;
      const magnitude = Math.sqrt((acc.x ?? 0) ** 2 + (acc.y ?? 0) ** 2 + (acc.z ?? 0) ** 2);
      if (magnitude > 21 && Date.now() - lastTrigger > 3800) {
        lastTrigger = Date.now();
        handleTriggerSensorPair();
      }
    }

    window.addEventListener('devicemotion', handleMotion);
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, [motionEnabled, handleTriggerSensorPair]);

  const handleToggleMotionListener = useCallback(async () => {
    if (motionEnabled) {
      setMotionEnabled(false);
      setSensorMessage('Shake-to-Pair motion sensor turned off.');
      return;
    }
    const granted = await requestMotionSensorPermission();
    if (granted) {
      setMotionEnabled(true);
      setSensorMessage('Motion sensor active. Shake two phones together to pair.');
    } else {
      setSensorMessage('Motion sensor permission unavailable on this device.');
    }
  }, [motionEnabled]);

  const enrichedChannelPeers = useMemo(
    () =>
      channelPeers.map((p) => ({
        ...p,
        p2pConnected: Boolean(p2pStateMap[p.peerId]),
      })),
    [channelPeers, p2pStateMap]
  );

  const enrichedNearbyPeers = useMemo(
    () =>
      nearbyPeers.map((p) => ({
        ...p,
        p2pConnected: Boolean(p2pStateMap[p.peerId]),
      })),
    [nearbyPeers, p2pStateMap]
  );

  const directPeer = useMemo(
    () => enrichedChannelPeers.find((p) => p.peerId === directPeerId) ?? null,
    [enrichedChannelPeers, directPeerId]
  );

  const scopeMode = isTransmitting ? 'transmitting' : receivingSpeaker ? 'receiving' : 'idle';

  const formattedTxTime = useMemo(() => {
    const secs = Math.floor(txDurationMs / 1000);
    const tenths = Math.floor((txDurationMs % 1000) / 100);
    return `${String(secs).padStart(2, '0')}.${tenths}s`;
  }, [txDurationMs]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F4F0] dark:bg-[#111210] text-[#111210] dark:text-[#F4F4F0]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-12 lg:h-14 bg-[#F4F4F0]/90 dark:bg-[#111210]/90 backdrop-blur-md border-b border-black/[0.07] dark:border-white/[0.08]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <a
            href="#transceiver"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('radio');
            }}
            className="text-lg font-bold tracking-tight text-[#111210] dark:text-[#F4F4F0] whitespace-nowrap shrink-0"
          >
            SpeakX
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#52544E] dark:text-[#A3A59E]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('radio');
                setDesktopRightMode('nearby');
              }}
              className={`hover:text-[#111210] dark:hover:text-[#F4F4F0] transition-colors whitespace-nowrap shrink-0 ${
                desktopRightMode === 'nearby' ? 'text-[#111210] dark:text-[#F4F4F0] underline underline-offset-8 decoration-[#E8481C] decoration-2' : ''
              }`}
            >
              Transceiver
            </button>
            <button
              type="button"
              onClick={() => {
                setDesktopRightMode('nearby');
                setTransport('wifi');
              }}
              className="hover:text-[#111210] dark:hover:text-[#F4F4F0] transition-colors whitespace-nowrap shrink-0"
            >
              Nearby
            </button>
            <button
              type="button"
              onClick={() => setDesktopRightMode('security')}
              className={`hover:text-[#111210] dark:hover:text-[#F4F4F0] transition-colors whitespace-nowrap shrink-0 ${
                desktopRightMode === 'security' ? 'text-[#111210] dark:text-[#F4F4F0] underline underline-offset-8 decoration-[#E8481C] decoration-2' : ''
              }`}
            >
              Security
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="hover:text-[#111210] dark:hover:text-[#F4F4F0] transition-colors whitespace-nowrap shrink-0"
            >
              Channels
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              Pair Device
            </button>
          </div>
        </div>
      </header>

      {/* Incoming Channel Invite Banner */}
      {incomingInvite && (
        <div className="bg-[#111210] dark:bg-[#1E201C] text-white border-b border-white/10">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
            <p className="text-xs sm:text-sm truncate">
              <span className="font-semibold">{incomingInvite.senderCallsign}</span> invited you to encrypted channel{' '}
              <span className="font-mono font-semibold text-[#E8481C]">{incomingInvite.proposedChannel}</span>
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setChannel(incomingInvite.proposedChannel);
                  setIncomingInvite(null);
                }}
                className="min-h-[36px] px-3 rounded-lg bg-[#E8481C] text-white text-xs font-medium whitespace-nowrap"
              >
                Tune In
              </button>
              <button
                type="button"
                onClick={() => setIncomingInvite(null)}
                className="min-h-[36px] px-3 rounded-lg bg-white/10 text-white text-xs font-medium whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Grid */}
      <main
        id="transceiver"
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start"
      >
        {/* Left Column: Minimalist Walkie-Talkie Transceiver */}
        <div
          className={`lg:col-span-7 space-y-5 ${
            activeTab !== 'radio' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Frequency & Encryption Card */}
          <section className="rounded-2xl bg-white dark:bg-[#191A17] border border-black/[0.07] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
            {/* Frequency Header & Unboxed Metadata */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-baseline gap-3">
                  <h1 className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight tabular-nums text-[#111210] dark:text-[#F4F4F0]">
                    {channel}
                  </h1>
                  <span className="text-xs font-medium text-[#52544E] dark:text-[#A3A59E]">
                    {directPeer ? `Locked to ${directPeer.callsign}` : `${enrichedChannelPeers.length} connected`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B6D66] dark:text-[#8E9089] mt-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    <span>AES-256-GCM</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 capitalize">
                    {transport === 'wifi' && <Wifi className="w-3 h-3" aria-hidden="true" />}
                    {transport === 'bluetooth' && <Bluetooth className="w-3 h-3" aria-hidden="true" />}
                    {transport === 'sensor' && <Waves className="w-3 h-3" aria-hidden="true" />}
                    <span>{transport === 'wifi' ? 'Wi-Fi' : transport}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {wsConnected ? (latencyMs ? `${latencyMs} ms` : 'Connected') : 'Reconnecting'}
                  </span>
                </div>
              </div>

              {/* Channel Passphrase Lock */}
              <div className="w-full sm:w-52">
                <label htmlFor="channel-passphrase" className="sr-only">
                  Channel secret passphrase
                </label>
                <div className="relative flex items-center">
                  <KeyRound className="w-3.5 h-3.5 text-[#6B6D66] dark:text-[#8E9089] absolute left-3 pointer-events-none" />
                  <input
                    id="channel-passphrase"
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Channel secret (optional)"
                    className="w-full min-h-[40px] pl-8 pr-3 rounded-xl bg-[#F4F4F0] dark:bg-[#111210] border border-black/[0.07] dark:border-white/[0.08] text-xs text-[#111210] dark:text-[#F4F4F0] placeholder:text-[#6B6D66] focus:outline-none focus:ring-2 focus:ring-[#E8481C]/40"
                  />
                </div>
              </div>
            </div>

            {/* Channel Presets */}
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#EBEBE6] dark:bg-[#111210] overflow-x-auto">
              {PRESET_CHANNELS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    setDirectPeerId(null);
                    setDirectFingerprint(null);
                    setChannel(ch);
                  }}
                  className={`flex-1 min-h-[40px] px-3 rounded-lg font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    channel === ch
                      ? 'bg-white dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] shadow-xs'
                      : 'text-[#52544E] dark:text-[#A3A59E] hover:text-[#111210] dark:hover:text-[#F4F4F0]'
                  }`}
                >
                  {ch}
                </button>
              ))}
              {!PRESET_CHANNELS.includes(channel) && (
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="flex-1 min-h-[40px] px-3 rounded-lg font-mono text-xs font-medium bg-white dark:bg-[#242521] text-[#E8481C] shadow-xs whitespace-nowrap shrink-0"
                >
                  {channel}
                </button>
              )}
            </div>

            {/* Live Acoustic Scope */}
            <WaveformScope
              bars={spectrumBars}
              mode={scopeMode}
              activeSpeaker={receivingSpeaker}
            />

            {/* Hero Focal Anchor: Tactile Push-To-Talk Actuator */}
            <div className="py-4 flex flex-col items-center justify-center gap-5">
              <div className="relative flex items-center justify-center">
                {/* Outer recessed hardware ring */}
                <div
                  className={`w-48 h-48 sm:w-52 sm:h-52 rounded-full flex items-center justify-center transition-colors duration-150 ${
                    isTransmitting
                      ? 'bg-[#E8481C]/14'
                      : 'bg-[#EBEBE6] dark:bg-[#111210]'
                  } border border-black/[0.06] dark:border-white/[0.07]`}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      if (latchMode) {
                        if (isTransmittingRef.current) stopTransmitting();
                        else void startTransmitting();
                      } else {
                        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                        void startTransmitting();
                      }
                    }}
                    onPointerUp={() => {
                      if (!latchMode) stopTransmitting();
                    }}
                    onPointerCancel={() => {
                      if (!latchMode) stopTransmitting();
                    }}
                    aria-label={isTransmitting ? 'Transmitting voice' : 'Hold to talk'}
                    className={`w-40 h-40 sm:w-44 sm:h-44 rounded-full flex flex-col items-center justify-center gap-2 touch-none select-none transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E8481C] ${
                      isTransmitting
                        ? 'bg-[#E8481C] text-white scale-[0.96]'
                        : 'bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] hover:scale-[1.01] active:scale-[0.96]'
                    }`}
                  >
                    {isTransmitting ? (
                      <>
                        <Mic className="w-8 h-8" />
                        <span className="font-mono text-sm font-semibold tabular-nums">
                          {formattedTxTime}
                        </span>
                        <span className="text-xs opacity-90">
                          {latchMode ? 'Tap to Stop' : 'Release to Send'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-8 h-8" />
                        <span className="text-sm font-semibold">
                          {latchMode ? 'Tap to Talk' : 'Hold to Talk'}
                        </span>
                        <span className="text-xs opacity-70">Spacebar</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {micError && (
                <p role="alert" className="text-xs text-[#E8481C] text-center max-w-sm">
                  {micError}
                </p>
              )}

              {/* Compact Hardware Mode Switches */}
              <div className="w-full flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setLatchMode((v) => !v)}
                  aria-pressed={latchMode}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    latchMode
                      ? 'bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210]'
                      : 'bg-[#EBEBE6] dark:bg-[#242521] text-[#52544E] dark:text-[#A3A59E]'
                  }`}
                >
                  {latchMode ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                  <span>Latch: {latchMode ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setRogerBeepEnabled((v) => !v)}
                  aria-pressed={rogerBeepEnabled}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    rogerBeepEnabled
                      ? 'bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210]'
                      : 'bg-[#EBEBE6] dark:bg-[#242521] text-[#52544E] dark:text-[#A3A59E]'
                  }`}
                >
                  {rogerBeepEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span>Roger Beep</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelfTestEnabled((v) => !v)}
                  aria-pressed={selfTestEnabled}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    selfTestEnabled
                      ? 'bg-[#E8481C] text-white'
                      : 'bg-[#EBEBE6] dark:bg-[#242521] text-[#52544E] dark:text-[#A3A59E]'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Echo Test: {selfTestEnabled ? 'On' : 'Off'}</span>
                </button>

                <PWAInstallButton compact />
              </div>
            </div>
          </section>

          {/* Voice Message Log directly below transceiver on desktop/mobile */}
          <VoiceLog
            messages={voiceMessages}
            onClear={() => {
              voiceMessages.forEach((m) => {
                if (m.audioUrl) URL.revokeObjectURL(m.audioUrl);
              });
              setVoiceMessages([]);
            }}
          />
        </div>

        {/* Right Column: Nearby Connectivity & Security Inspector */}
        <div
          className={`lg:col-span-5 space-y-5 ${
            activeTab === 'radio' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className={activeTab === 'security' ? 'hidden lg:block' : 'block'}>
            {desktopRightMode === 'nearby' || activeTab === 'nearby' ? (
              <NearbyPanel
                transport={transport}
                onSelectTransport={setTransport}
                channel={channel}
                channelPeers={enrichedChannelPeers}
                nearbyPeers={enrichedNearbyPeers}
                directPeerId={directPeerId}
                onToggleDirectPeer={(peer) => {
                  if (directPeerId === peer.peerId) {
                    setDirectPeerId(null);
                    setDirectFingerprint(null);
                  } else {
                    setDirectPeerId(peer.peerId);
                  }
                }}
                onInvitePeer={(targetPeerId) => {
                  sendWsJson({
                    type: 'channel:invite',
                    targetPeerId,
                    proposedChannel: channel,
                  });
                }}
                onJoinPeerChannel={(targetCh) => {
                  setDirectPeerId(null);
                  setChannel(targetCh);
                }}
                bluetoothSupported={bluetoothSupported}
                bluetoothScanning={bluetoothScanning}
                bluetoothDevices={bluetoothDevices}
                bluetoothMessage={bluetoothMessage}
                onScanBluetooth={handleScanBluetooth}
                sensorListening={sensorListening}
                motionEnabled={motionEnabled}
                sensorMessage={sensorMessage}
                onTriggerSensorPair={handleTriggerSensorPair}
                onToggleMotionListener={handleToggleMotionListener}
              />
            ) : null}
          </div>

          <div
            className={
              desktopRightMode === 'security' || activeTab === 'security'
                ? 'block'
                : 'hidden lg:block'
            }
          >
            <SecurityPanel
              callsign={callsign}
              onChangeCallsign={setCallsign}
              deviceFingerprint={identity?.fingerprint ?? ''}
              channel={channel}
              channelKeyFingerprint={channelKeyFingerprint}
              directPeerName={directPeer?.callsign ?? null}
              directFingerprint={directFingerprint}
              lastPacket={lastPacket}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
            />
          </div>
        </div>
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Bar (<= 15% combined viewport cap with h-12 top bar) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#F4F4F0]/95 dark:bg-[#111210]/95 backdrop-blur-md border-t border-black/[0.08] dark:border-white/[0.08] grid grid-cols-3 items-center"
      >
        <button
          type="button"
          onClick={() => setActiveTab('radio')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'radio'
              ? 'text-[#E8481C]'
              : 'text-[#52544E] dark:text-[#A3A59E]'
          }`}
        >
          <Radio className="w-5 h-5" />
          <span>Radio</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('nearby')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'nearby'
              ? 'text-[#E8481C]'
              : 'text-[#52544E] dark:text-[#A3A59E]'
          }`}
        >
          <Wifi className="w-5 h-5" />
          <span>Nearby ({nearbyPeers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'security'
              ? 'text-[#E8481C]'
              : 'text-[#52544E] dark:text-[#A3A59E]'
          }`}
        >
          <ShieldCheck className="w-5 h-5" />
          <span>Security</span>
        </button>
      </nav>

      <ShareModal
        open={shareOpen}
        channel={channel}
        onClose={() => setShareOpen(false)}
        onSelectChannel={(nextCh) => {
          setDirectPeerId(null);
          setChannel(nextCh);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
