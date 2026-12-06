export type TransportMode = 'wifi' | 'bluetooth' | 'sensor';

export interface PeerInfo {
  peerId: string;
  callsign: string;
  channel: string;
  transport: TransportMode;
  deviceLabel: string;
  ecdhPublicKey: JsonWebKey | null;
  sameWifi: boolean;
  transmitting: boolean;
  joinedAt: number;
  p2pConnected?: boolean;
}

export interface EncryptedPacketInspect {
  streamId: string;
  seq: number;
  algorithm: 'AES-256-GCM';
  keyExchange: 'ECDH P-256' | 'PBKDF2-SHA256';
  ivHex: string;
  cipherPreviewHex: string;
  bytes: number;
  transportPath: 'WebRTC P2P' | 'Wi-Fi Relay';
  timestamp: number;
}

export interface VoiceMessage {
  id: string;
  streamId: string;
  senderId: string;
  senderCallsign: string;
  direction: 'outgoing' | 'incoming';
  channel: string;
  transport: TransportMode;
  keyExchange: 'ECDH P-256' | 'PBKDF2-SHA256';
  durationMs: number;
  waveform: number[];
  audioUrl: string | null;
  verified: boolean;
  timestamp: number;
}

export interface BluetoothDeviceInfo {
  id: string;
  name: string;
  connected: boolean;
  pairedAt: number;
}

export interface IncomingInvite {
  senderId: string;
  senderCallsign: string;
  proposedChannel: string;
  transport: TransportMode;
}
