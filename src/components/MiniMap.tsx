import { useEffect, useRef } from 'react';
import { WORLD_ZONES } from '../game/catalog';
import { MinimapActor } from '../game/types';

interface MiniMapProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  zoneName: string;
  actors: MinimapActor[];
}

export function MiniMap({ playerX, playerZ, playerHeading, zoneName, actors }: MiniMapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 148;
    const cx = size / 2;
    const cy = size / 2;
    const scale = 0.145; // meters -> px (shows ~500m radius)

    ctx.clearRect(0, 0, size, size);

    // Circular radar clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    // Dark map base
    ctx.fillStyle = '#0c121b';
    ctx.fillRect(0, 0, size, size);

    // Rotate relative to player heading so "up" is always forward!
    ctx.translate(cx, cy);
    ctx.rotate(playerHeading);

    const toX = (wx: number) => (wx - playerX) * scale;
    const toZ = (wz: number) => (wz - playerZ) * scale;

    // Grand Ring Highway circle (r=290)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(toX(0), toZ(0), 290 * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Major cross boulevards
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.32)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(toX(0), toZ(-420));
    ctx.lineTo(toX(0), toZ(420));
    ctx.moveTo(toX(-500), toZ(0));
    ctx.lineTo(toX(430), toZ(0));
    ctx.stroke();

    // Inner city grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1.5;
    for (const d of [-140, 140]) {
      ctx.beginPath();
      ctx.moveTo(toX(d), toZ(-170));
      ctx.lineTo(toX(d), toZ(170));
      ctx.moveTo(toX(-170), toZ(d));
      ctx.lineTo(toX(170), toZ(d));
      ctx.stroke();
    }

    // Airport Runway highlight
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.fillRect(toX(407), toZ(-310), 46 * scale, 520 * scale);

    // Drift Arena circle
    ctx.fillStyle = 'rgba(249, 115, 22, 0.25)';
    ctx.beginPath();
    ctx.arc(toX(0), toZ(420), 102 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Zone markers
    for (const z of WORLD_ZONES) {
      ctx.fillStyle = z.color;
      ctx.beginPath();
      ctx.arc(toX(z.x), toZ(z.z), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Actors (traffic, rivals, checkpoints)
    for (const a of actors) {
      if (a.kind === 'player') continue;
      const ax = toX(a.x);
      const az = toZ(a.z);
      if (a.kind === 'traffic') {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
        ctx.fillRect(ax - 1.5, az - 1.5, 3, 3);
      } else if (a.kind === 'rival') {
        ctx.fillStyle = '#a855f7';
        ctx.beginPath();
        ctx.arc(ax, az, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (a.kind === 'checkpoint' || a.kind === 'parking') {
        ctx.fillStyle = a.kind === 'parking' ? '#22c55e' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(ax, az, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    ctx.restore();

    // Crisp outer ring border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.stroke();

    // Player chevron locked upward at center
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }, [playerX, playerZ, playerHeading, actors]);

  return (
    <div className="flex flex-col items-start gap-1.5 pointer-events-none">
      <div className="relative w-[132px] h-[132px] sm:w-[148px] sm:h-[148px] rounded-full overflow-hidden shadow-lg">
        <canvas ref={canvasRef} width={148} height={148} className="w-full h-full block" />
      </div>
      <div className="hud-surface px-2.5 py-1 rounded text-[11px] font-medium tracking-wide text-slate-200 max-w-[160px] truncate">
        {zoneName}
      </div>
    </div>
  );
}
