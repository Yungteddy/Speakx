import { useState } from 'react';
import { Check, KeyRound, Moon, ShieldCheck, Sun } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { EncryptedPacketInspect } from '../types/speakx';

interface SecurityPanelProps {
  callsign: string;
  onChangeCallsign: (name: string) => void;
  deviceFingerprint: string;
  channel: string;
  channelKeyFingerprint: string;
  directPeerName: string | null;
  directFingerprint: string | null;
  lastPacket: EncryptedPacketInspect | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export function SecurityPanel({
  callsign,
  onChangeCallsign,
  deviceFingerprint,
  channel,
  channelKeyFingerprint,
  directPeerName,
  directFingerprint,
  lastPacket,
  darkMode,
  onToggleDarkMode,
}: SecurityPanelProps) {
  const [draftName, setDraftName] = useState(callsign);
  const [savedFeedback, setSavedFeedback] = useState(false);

  function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = draftName.trim().slice(0, 24);
    if (!cleaned) return;
    onChangeCallsign(cleaned);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 1500);
  }

  return (
    <section className="rounded-2xl bg-white dark:bg-[#191A17] border border-black/[0.07] dark:border-white/[0.08] p-5 space-y-6">
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-black/[0.06] dark:border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#E8481C] shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-[#111210] dark:text-[#F4F4F0]">
              End-to-End Encryption
            </h2>
            <p className="text-xs text-[#6B6D66] dark:text-[#8E9089]">
              Audio is encrypted in your browser before transmission
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light field theme' : 'Switch to dark field theme'}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#EBEBE6] dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] text-xs font-medium inline-flex items-center gap-2 hover:bg-[#DFDFD8] dark:hover:bg-[#2E302A] transition-colors whitespace-nowrap shrink-0"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{darkMode ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      {/* Identity & Callsign */}
      <form onSubmit={handleSaveName} className="space-y-2">
        <label
          htmlFor="callsign-input"
          className="block text-xs font-medium text-[#52544E] dark:text-[#A3A59E]"
        >
          Unit Callsign
        </label>
        <div className="flex items-center gap-2">
          <input
            id="callsign-input"
            type="text"
            maxLength={24}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#F4F4F0] dark:bg-[#111210] border border-black/[0.08] dark:border-white/[0.09] text-sm text-[#111210] dark:text-[#F4F4F0] focus:outline-none focus:ring-2 focus:ring-[#E8481C]/40"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            {savedFeedback ? <Check className="w-3.5 h-3.5" /> : null}
            <span>{savedFeedback ? 'Saved' : 'Update'}</span>
          </button>
        </div>
      </form>

      {/* Cryptographic Fingerprints */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-4 py-2 border-b border-black/[0.05] dark:border-white/[0.05]">
          <span className="text-xs text-[#6B6D66] dark:text-[#8E9089]">Device ECDH P-256 Key</span>
          <span className="font-mono text-xs tabular-nums text-[#111210] dark:text-[#F4F4F0]">
            {deviceFingerprint || 'Generating...'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 py-2 border-b border-black/[0.05] dark:border-white/[0.05]">
          <span className="text-xs text-[#6B6D66] dark:text-[#8E9089]">
            {directPeerName ? `Direct Lock (${directPeerName})` : `Channel Key (${channel})`}
          </span>
          <span className="font-mono text-xs tabular-nums text-[#111210] dark:text-[#F4F4F0]">
            {directFingerprint || channelKeyFingerprint || 'Deriving...'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 py-2 border-b border-black/[0.05] dark:border-white/[0.05]">
          <span className="text-xs text-[#6B6D66] dark:text-[#8E9089]">Cipher Suite</span>
          <span className="font-mono text-xs text-[#111210] dark:text-[#F4F4F0]">
            AES-256-GCM · 96-bit IV
          </span>
        </div>
      </div>

      {/* Live Encrypted Packet Inspector */}
      <div className="rounded-xl bg-[#F4F4F0] dark:bg-[#111210] p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#111210] dark:text-[#F4F4F0] inline-flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#E8481C]" />
            <span>Latest Encrypted Frame</span>
          </span>
          {lastPacket && (
            <span className="font-mono text-xs tabular-nums text-[#6B6D66] dark:text-[#8E9089]">
              #{lastPacket.seq} · {lastPacket.bytes} B · {lastPacket.transportPath}
            </span>
          )}
        </div>

        {lastPacket ? (
          <div className="space-y-1 font-mono text-xs text-[#52544E] dark:text-[#A3A59E] break-all">
            <div>IV: {lastPacket.ivHex}</div>
            <div>CT: {lastPacket.cipherPreviewHex}…</div>
          </div>
        ) : (
          <p className="text-xs text-[#6B6D66] dark:text-[#8E9089]">
            Send or receive voice audio to inspect real AES-256-GCM ciphertext metadata.
          </p>
        )}
      </div>

      <PWAInstallButton />
    </section>
  );
}
