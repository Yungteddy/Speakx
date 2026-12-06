import { useEffect, useRef, useState } from 'react';
import { Lock, Pause, Play, Trash2 } from 'lucide-react';
import type { VoiceMessage } from '../types/speakx';

interface VoiceLogProps {
  messages: VoiceMessage[];
  onClear: () => void;
}

function formatDuration(ms: number): string {
  const secs = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function VoiceLog({ messages, onClear }: VoiceLogProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  function togglePlay(msg: VoiceMessage) {
    if (!msg.audioUrl) return;

    if (playingId === msg.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
    }

    const audio = new Audio(msg.audioUrl);
    audioRef.current = audio;
    setPlayingId(msg.id);

    audio.onended = () => {
      setPlayingId(null);
    };
    audio.onerror = () => {
      setPlayingId(null);
    };
    void audio.play().catch(() => {
      setPlayingId(null);
    });
  }

  return (
    <section className="rounded-2xl bg-white dark:bg-[#191A17] border border-black/[0.07] dark:border-white/[0.08]">
      <div className="flex items-center justify-between px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06]">
        <div>
          <h2 className="text-sm font-semibold text-[#111210] dark:text-[#F4F4F0]">
            Voice Log
          </h2>
          <p className="text-xs text-[#6B6D66] dark:text-[#8E9089] mt-0.5 tabular-nums">
            {messages.length === 0
              ? 'No voice transmissions yet'
              : `${messages.length} encrypted ${messages.length === 1 ? 'message' : 'messages'}`}
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#52544E] dark:text-[#A3A59E] hover:text-[#111210] dark:hover:text-[#F4F4F0] rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {messages.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="text-sm text-[#52544E] dark:text-[#A3A59E]">
            Press and hold the talk button or press Spacebar to send an encrypted voice message.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-black/[0.06] dark:divide-white/[0.06] max-h-[340px] overflow-y-auto">
          {messages.map((msg) => {
            const isPlaying = playingId === msg.id;
            const isOutgoing = msg.direction === 'outgoing';
            return (
              <li
                key={msg.id}
                className="px-5 py-3.5 flex items-center gap-3.5 hover:bg-black/[0.015] dark:hover:bg-white/[0.02] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => togglePlay(msg)}
                  disabled={!msg.audioUrl}
                  aria-label={isPlaying ? `Pause message from ${msg.senderCallsign}` : `Play message from ${msg.senderCallsign}`}
                  className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                    isOutgoing
                      ? 'bg-[#E8481C] text-white hover:bg-[#D43D14]'
                      : 'bg-[#111210] text-white dark:bg-[#F4F4F0] dark:text-[#111210] hover:opacity-90'
                  } disabled:opacity-40`}
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#111210] dark:text-[#F4F4F0] truncate">
                      {isOutgoing ? 'You' : msg.senderCallsign}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#6B6D66] dark:text-[#8E9089] shrink-0">
                      {formatDuration(msg.durationMs)}
                    </span>
                  </div>

                  {/* Real captured RMS amplitude bars */}
                  <div className="h-5 flex items-center gap-1 my-1.5" aria-hidden="true">
                    {msg.waveform.slice(0, 24).map((amp, i) => (
                      <div
                        key={i}
                        className={`flex-1 h-4 rounded-xs origin-center ${
                          isOutgoing
                            ? 'bg-[#E8481C]/65'
                            : 'bg-[#111210]/45 dark:bg-[#F4F4F0]/45'
                        }`}
                        style={{ transform: `scaleY(${Math.max(0.15, Math.min(1, amp))})` }}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#6B6D66] dark:text-[#8E9089] truncate">
                    <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{msg.keyExchange}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{msg.transport}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
