import { useState } from 'react';
import { Check, Copy, Link2, X } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface ShareModalProps {
  open: boolean;
  channel: string;
  onClose: () => void;
  onSelectChannel: (channel: string) => void;
}

export function ShareModal({ open, channel, onClose, onSelectChannel }: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [customCode, setCustomCode] = useState(channel);

  if (!open) return null;

  const shareUrl = `${window.location.origin}/?ch=${encodeURIComponent(channel)}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  }

  function handleJoinCustom(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = customCode.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
    if (cleaned) {
      onSelectChannel(cleaned);
      onClose();
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pair or Invite Device"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#191A17] border border-black/[0.08] dark:border-white/[0.09] p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#111210] dark:text-[#F4F4F0]">
              Pair Another Phone
            </h2>
            <p className="text-xs text-[#6B6D66] dark:text-[#8E9089] mt-0.5">
              Share this frequency link or enter a matching channel code
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing dialog"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#52544E] dark:text-[#A3A59E] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-[#F4F4F0] dark:bg-[#111210] p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <Link2 className="w-4 h-4 text-[#E8481C] shrink-0" />
            <span className="font-mono text-xs text-[#111210] dark:text-[#F4F4F0] truncate">
              {shareUrl}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[40px] px-3 rounded-lg bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] text-xs font-medium inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <form onSubmit={handleJoinCustom} className="space-y-2.5">
          <label
            htmlFor="custom-channel-code"
            className="block text-xs font-medium text-[#52544E] dark:text-[#A3A59E]"
          >
            Jump to Custom Channel
          </label>
          <div className="flex items-center gap-2">
            <input
              id="custom-channel-code"
              type="text"
              value={customCode}
              onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
              placeholder="e.g. ALPHA-9"
              maxLength={16}
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#F4F4F0] dark:bg-[#111210] border border-black/[0.08] dark:border-white/[0.09] font-mono text-sm text-[#111210] dark:text-[#F4F4F0] focus:outline-none focus:ring-2 focus:ring-[#E8481C]/40"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-[#E8481C] text-white text-xs font-medium hover:bg-[#D43D14] transition-colors whitespace-nowrap shrink-0"
            >
              Tune In
            </button>
          </div>
        </form>

        <PWAInstallButton />
      </div>
    </div>
  );
}
