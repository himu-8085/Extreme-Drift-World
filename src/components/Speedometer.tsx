interface SpeedometerProps {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
}

export function Speedometer({
  speedKmh,
  rpm,
  redlineRpm,
  gear,
  nitro,
  nitroActive,
}: SpeedometerProps) {
  const rpmRatio = Math.min(1, Math.max(0, rpm / Math.max(1, redlineRpm)));
  const isRedline = rpmRatio > 0.86;
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  // 240-degree sweep arc
  const arcLen = circumference * (240 / 360);
  const dashOffset = arcLen * (1 - rpmRatio);
  const gearLabel = gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear);

  return (
    <div className="hud-surface rounded-2xl p-3 sm:p-3.5 w-[178px] sm:w-[202px] pointer-events-none select-none">
      <div className="relative w-full h-[112px] sm:h-[124px] flex items-center justify-center">
        <svg viewBox="0 0 144 132" className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="rpmGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="58%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#ef4444" />
            </linearGradient>
          </defs>
          {/* Background track arc */}
          <circle
            cx="72"
            cy="74"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${arcLen} ${circumference}`}
            transform="rotate(150 72 74)"
          />
          {/* Active RPM arc */}
          <circle
            cx="72"
            cy="74"
            r={radius}
            fill="none"
            stroke={isRedline ? '#ef4444' : 'url(#rpmGrad)'}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${arcLen} ${circumference}`}
            strokeDashoffset={dashOffset}
            transform="rotate(150 72 74)"
          />
        </svg>

        {/* Center digital readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pt-3">
          <div className="font-display font-extrabold text-[40px] sm:text-[46px] leading-none tracking-tight text-white font-mono-num">
            {speedKmh}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[10px] font-semibold tracking-widest text-slate-400">KM/H</span>
            <span
              className={`font-display font-bold text-sm px-1.5 py-0.5 rounded leading-none ${
                gear < 0
                  ? 'bg-red-500/25 text-red-300'
                  : isRedline
                  ? 'bg-red-500 text-white'
                  : 'bg-orange-500/20 text-orange-300'
              }`}
            >
              {gearLabel}
            </span>
          </div>
          <div className="text-[10px] font-mono-num text-slate-400 mt-0.5">
            {(rpm / 1000).toFixed(1)}k RPM
          </div>
        </div>
      </div>

      {/* Nitro Boost Bar */}
      <div className="mt-1">
        <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider mb-1">
          <span className={nitroActive ? 'text-sky-300' : 'text-slate-400'}>NITRO</span>
          <span className="font-mono-num text-slate-300">{Math.round(nitro)}%</span>
        </div>
        <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-75 ${
              nitroActive
                ? 'bg-gradient-to-r from-sky-400 to-white'
                : 'bg-gradient-to-r from-sky-500 to-cyan-300'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, nitro))}%` }}
          />
        </div>
      </div>
    </div>
  );
}
