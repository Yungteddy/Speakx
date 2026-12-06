import { Bluetooth, Check, Lock, Radio, Smartphone, Waves, Wifi } from 'lucide-react';
import type { BluetoothDeviceInfo, PeerInfo, TransportMode } from '../types/speakx';

interface NearbyPanelProps {
  transport: TransportMode;
  onSelectTransport: (mode: TransportMode) => void;
  channel: string;
  channelPeers: PeerInfo[];
  nearbyPeers: PeerInfo[];
  directPeerId: string | null;
  onToggleDirectPeer: (peer: PeerInfo) => void;
  onInvitePeer: (peerId: string) => void;
  onJoinPeerChannel: (channel: string) => void;
  // Bluetooth
  bluetoothSupported: boolean;
  bluetoothScanning: boolean;
  bluetoothDevices: BluetoothDeviceInfo[];
  bluetoothMessage: string | null;
  onScanBluetooth: () => void;
  // Sensor
  sensorListening: boolean;
  motionEnabled: boolean;
  sensorMessage: string | null;
  onTriggerSensorPair: () => void;
  onToggleMotionListener: () => void;
}

export function NearbyPanel({
  transport,
  onSelectTransport,
  channel,
  channelPeers,
  nearbyPeers,
  directPeerId,
  onToggleDirectPeer,
  onInvitePeer,
  onJoinPeerChannel,
  bluetoothSupported,
  bluetoothScanning,
  bluetoothDevices,
  bluetoothMessage,
  onScanBluetooth,
  sensorListening,
  motionEnabled,
  sensorMessage,
  onTriggerSensorPair,
  onToggleMotionListener,
}: NearbyPanelProps) {
  return (
    <section className="rounded-2xl bg-white dark:bg-[#191A17] border border-black/[0.07] dark:border-white/[0.08]">
      <div className="px-5 pt-4 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#111210] dark:text-[#F4F4F0]">
              Nearby Connectivity
            </h2>
            <p className="text-xs text-[#6B6D66] dark:text-[#8E9089] mt-0.5 tabular-nums">
              {channelPeers.length} on {channel} · {nearbyPeers.length} nearby
            </p>
          </div>
        </div>

        {/* Interactive Transport Segmented Control */}
        <div
          role="tablist"
          aria-label="Nearby connection transport"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#EBEBE6] dark:bg-[#111210]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={transport === 'wifi'}
            onClick={() => onSelectTransport('wifi')}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              transport === 'wifi'
                ? 'bg-white dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] shadow-xs'
                : 'text-[#52544E] dark:text-[#A3A59E] hover:text-[#111210] dark:hover:text-[#F4F4F0]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            <span>Wi-Fi</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={transport === 'bluetooth'}
            onClick={() => onSelectTransport('bluetooth')}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              transport === 'bluetooth'
                ? 'bg-white dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] shadow-xs'
                : 'text-[#52544E] dark:text-[#A3A59E] hover:text-[#111210] dark:hover:text-[#F4F4F0]'
            }`}
          >
            <Bluetooth className="w-3.5 h-3.5 shrink-0" />
            <span>Bluetooth</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={transport === 'sensor'}
            onClick={() => onSelectTransport('sensor')}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              transport === 'sensor'
                ? 'bg-white dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] shadow-xs'
                : 'text-[#52544E] dark:text-[#A3A59E] hover:text-[#111210] dark:hover:text-[#F4F4F0]'
            }`}
          >
            <Waves className="w-3.5 h-3.5 shrink-0" />
            <span>Sensor</span>
          </button>
        </div>
      </div>

      {/* Wi-Fi & Direct Mesh Discovery */}
      {transport === 'wifi' && (
        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {nearbyPeers.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm text-[#52544E] dark:text-[#A3A59E]">
                No nearby phones detected on this network yet.
              </p>
              <p className="text-xs text-[#6B6D66] dark:text-[#8E9089] mt-1">
                Open SpeakX on another phone on the same Wi-Fi or share your channel link.
              </p>
            </div>
          ) : (
            nearbyPeers.map((peer) => {
              const isSameChannel = peer.channel === channel;
              const isDirectLocked = directPeerId === peer.peerId;
              return (
                <div
                  key={peer.peerId}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#EBEBE6] dark:bg-[#242521] flex items-center justify-center shrink-0">
                      <Smartphone className="w-4 h-4 text-[#111210] dark:text-[#F4F4F0]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#111210] dark:text-[#F4F4F0] truncate">
                          {peer.callsign}
                        </span>
                        {peer.transmitting && (
                          <span className="text-xs font-medium text-[#E8481C] shrink-0">
                            Speaking
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6B6D66] dark:text-[#8E9089] truncate">
                        {peer.deviceLabel}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{peer.channel}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{peer.p2pConnected ? 'WebRTC P2P' : peer.sameWifi ? 'Same Wi-Fi' : 'Relay'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isSameChannel ? (
                      <button
                        type="button"
                        onClick={() => onToggleDirectPeer(peer)}
                        className={`min-h-[40px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                          isDirectLocked
                            ? 'bg-[#E8481C] text-white'
                            : 'bg-[#EBEBE6] dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] hover:bg-[#DFDFD8] dark:hover:bg-[#2E302A]'
                        }`}
                      >
                        {isDirectLocked ? <Check className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        <span>{isDirectLocked ? 'Direct' : 'Lock 1:1'}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onJoinPeerChannel(peer.channel)}
                          className="min-h-[40px] px-3 rounded-lg text-xs font-medium bg-[#EBEBE6] dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] hover:bg-[#DFDFD8] dark:hover:bg-[#2E302A] transition-colors whitespace-nowrap shrink-0"
                        >
                          Tune {peer.channel}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInvitePeer(peer.peerId)}
                          className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-[#52544E] dark:text-[#A3A59E] hover:text-[#111210] dark:hover:text-[#F4F4F0] transition-colors whitespace-nowrap shrink-0"
                        >
                          Invite
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Bluetooth Nearby Discovery */}
      {transport === 'bluetooth' && (
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <p className="text-xs leading-relaxed text-[#52544E] dark:text-[#A3A59E]">
              Scan for nearby Bluetooth Low Energy devices to verify physical proximity before opening an encrypted channel.
            </p>
          </div>

          <button
            type="button"
            onClick={onScanBluetooth}
            disabled={bluetoothScanning}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] text-sm font-medium inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all disabled:opacity-50 whitespace-nowrap"
          >
            <Bluetooth className="w-4 h-4" />
            <span>{bluetoothScanning ? 'Scanning nearby Bluetooth...' : 'Scan Bluetooth Devices'}</span>
          </button>

          {!bluetoothSupported && (
            <p className="text-xs text-[#6B6D66] dark:text-[#8E9089]">
              Your current browser does not expose the Web Bluetooth API. Use Chrome or Edge on Android/Desktop, or switch to Wi-Fi or Sensor pairing.
            </p>
          )}

          {bluetoothMessage && (
            <p className="text-xs text-[#52544E] dark:text-[#A3A59E]">
              {bluetoothMessage}
            </p>
          )}

          {bluetoothDevices.length > 0 && (
            <ul className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-black/[0.06] dark:border-white/[0.06] pt-2">
              {bluetoothDevices.map((dev) => (
                <li key={dev.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#111210] dark:text-[#F4F4F0] truncate">
                      {dev.name}
                    </p>
                    <p className="font-mono text-xs text-[#6B6D66] dark:text-[#8E9089] truncate">
                      BLE · {dev.connected ? 'GATT Connected' : 'Paired'}
                    </p>
                  </div>
                  <Radio className="w-4 h-4 text-[#E8481C] shrink-0" />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Acoustic & Motion Sensor Pairing */}
      {transport === 'sensor' && (
        <div className="p-5 space-y-4">
          <p className="text-xs leading-relaxed text-[#52544E] dark:text-[#A3A59E]">
            Bring two phones close together and tap Pair via Sensor—or shake both phones simultaneously—to match an acoustic &amp; motion handshake window and generate a private frequency.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onTriggerSensorPair}
              disabled={sensorListening}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E8481C] text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#D43D14] active:scale-[0.99] transition-all disabled:opacity-60 whitespace-nowrap"
            >
              <Waves className="w-4 h-4" />
              <span>{sensorListening ? 'Listening 3.5s...' : 'Pair via Sensor'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMotionListener}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                motionEnabled
                  ? 'bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210]'
                  : 'bg-[#EBEBE6] dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] hover:bg-[#DFDFD8] dark:hover:bg-[#2E302A]'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>{motionEnabled ? 'Shake-to-Pair On' : 'Enable Shake Sensor'}</span>
            </button>
          </div>

          {sensorMessage && (
            <p className="text-xs text-[#52544E] dark:text-[#A3A59E]">
              {sensorMessage}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
