import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-18 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#111210] dark:bg-[#F4F4F0] text-white dark:text-[#111210] px-3.5 py-2 text-xs font-medium shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#E8481C] shrink-0" />
      <span>Offline — Cached interface active</span>
    </div>
  );
}
