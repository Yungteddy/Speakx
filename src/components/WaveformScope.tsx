interface WaveformScopeProps {
  bars: number[];
  mode: 'idle' | 'transmitting' | 'receiving';
  activeSpeaker: string | null;
}

export function WaveformScope({ bars, mode, activeSpeaker }: WaveformScopeProps) {
  const normalizedBars = bars.length === 20 ? bars : Array.from({ length: 20 }, () => 0.08);

  return (
    <div className="w-full rounded-2xl bg-[#EBEBE6] dark:bg-[#191A17] border border-black/[0.06] dark:border-white/[0.07] px-5 py-4">
      <div className="flex items-center justify-between gap-4 mb-3">
        <span className="text-xs font-medium text-[#52544E] dark:text-[#A3A59E]">
          {mode === 'transmitting'
            ? 'Transmitting encrypted voice'
            : mode === 'receiving'
              ? `Receiving from ${activeSpeaker ?? 'Peer'}`
              : 'Channel clear'}
        </span>
        <span className="font-mono text-xs tabular-nums text-[#6B6D66] dark:text-[#8E9089]">
          {mode === 'transmitting' ? 'TX' : mode === 'receiving' ? 'RX' : 'IDLE'}
        </span>
      </div>

      <div
        className="h-14 flex items-center justify-between gap-1.5"
        aria-label="Live audio amplitude meter"
      >
        {normalizedBars.map((level, idx) => {
          const clamped = Math.max(0.08, Math.min(1, level));
          const isHot = mode === 'transmitting' || mode === 'receiving';
          return (
            <div
              key={idx}
              className="flex-1 h-full flex items-center justify-center"
            >
              <div
                className={`w-full h-12 rounded-sm origin-center transition-transform duration-100 ${
                  mode === 'transmitting'
                    ? 'bg-[#E8481C]'
                    : mode === 'receiving'
                      ? 'bg-[#111210] dark:bg-[#F4F4F0]'
                      : 'bg-[#111210]/18 dark:bg-[#F4F4F0]/18'
                }`}
                style={{
                  transform: `scaleY(${isHot ? clamped : 0.12})`,
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
