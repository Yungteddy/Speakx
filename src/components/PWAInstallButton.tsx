import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'min-h-[40px] px-3.5 rounded-xl bg-[#E8481C] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#D43D14] transition-colors whitespace-nowrap shrink-0'
            : 'w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E8481C] text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#D43D14] active:scale-[0.99] transition-all whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install SpeakX App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'min-h-[40px] px-3.5 rounded-xl bg-[#EBEBE6] dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#DFDFD8] dark:hover:bg-[#2E302A] transition-colors whitespace-nowrap shrink-0'
              : 'w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#EBEBE6] dark:bg-[#242521] text-[#111210] dark:text-[#F4F4F0] text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#DFDFD8] dark:hover:bg-[#2E302A] transition-colors whitespace-nowrap'
          }
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Install on iPhone</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install SpeakX on iOS"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          >
            <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#191A17] border border-black/[0.08] dark:border-white/[0.09] p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-[#111210] dark:text-[#F4F4F0]">
                  Install SpeakX on iPhone
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#52544E] dark:text-[#A3A59E] hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#52544E] dark:text-[#A3A59E] leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] text-sm font-medium"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
