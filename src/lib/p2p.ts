export interface P2PHandlers {
  onChannelStateChange: (peerId: string, connected: boolean) => void;
  onDataMessage: (peerId: string, data: string) => void;
  sendSignal: (targetPeerId: string, payload: Record<string, unknown>) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export class P2PMeshManager {
  private connections = new Map<string, RTCPeerConnection>();
  private channels = new Map<string, RTCDataChannel>();
  private handlers: P2PHandlers;

  constructor(handlers: P2PHandlers) {
    this.handlers = handlers;
  }

  isConnected(peerId: string): boolean {
    return this.channels.get(peerId)?.readyState === 'open';
  }

  sendToPeer(peerId: string, payload: unknown): boolean {
    const ch = this.channels.get(peerId);
    if (ch && ch.readyState === 'open') {
      try {
        ch.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async connectToPeer(peerId: string): Promise<void> {
    if (this.connections.has(peerId)) return;
    const pc = this.createPeerConnection(peerId);
    const channel = pc.createDataChannel('speakx-e2ee', { ordered: true });
    this.bindDataChannel(peerId, channel);

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.handlers.sendSignal(peerId, {
        type: 'rtc:offer',
        sdp: pc.localDescription,
      });
    } catch {
      this.closePeer(peerId);
    }
  }

  async handleSignal(
    senderId: string,
    msg: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  ): Promise<void> {
    if (msg.type === 'rtc:offer' && msg.sdp) {
      let pc = this.connections.get(senderId);
      if (!pc) {
        pc = this.createPeerConnection(senderId);
      }
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.handlers.sendSignal(senderId, {
          type: 'rtc:answer',
          sdp: pc.localDescription,
        });
      } catch {
        this.closePeer(senderId);
      }
    } else if (msg.type === 'rtc:answer' && msg.sdp) {
      const pc = this.connections.get(senderId);
      if (pc) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        } catch {
          // Ignore invalid state race
        }
      }
    } else if (msg.type === 'rtc:ice' && msg.candidate) {
      const pc = this.connections.get(senderId);
      if (pc) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    }
  }

  closePeer(peerId: string): void {
    const ch = this.channels.get(peerId);
    if (ch) {
      try {
        ch.close();
      } catch {
        // ignore
      }
      this.channels.delete(peerId);
    }
    const pc = this.connections.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      this.connections.delete(peerId);
    }
    this.handlers.onChannelStateChange(peerId, false);
  }

  closeAll(): void {
    for (const peerId of Array.from(this.connections.keys())) {
      this.closePeer(peerId);
    }
  }

  private createPeerConnection(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.connections.set(peerId, pc);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.handlers.sendSignal(peerId, {
          type: 'rtc:ice',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ondatachannel = (event) => {
      this.bindDataChannel(peerId, event.channel);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.handlers.onChannelStateChange(peerId, false);
      }
    };

    return pc;
  }

  private bindDataChannel(peerId: string, channel: RTCDataChannel): void {
    this.channels.set(peerId, channel);
    channel.onopen = () => {
      this.handlers.onChannelStateChange(peerId, true);
    };
    channel.onclose = () => {
      this.handlers.onChannelStateChange(peerId, false);
    };
    channel.onmessage = (event) => {
      if (typeof event.data === 'string') {
        this.handlers.onDataMessage(peerId, event.data);
      }
    };
  }
}
