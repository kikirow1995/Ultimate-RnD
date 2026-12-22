import type { CSSProperties, ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { cn, hashHue } from '@/lib/utils';
import type { AgentStatus, FolderColor } from '@/types';

/** App mark: a lab flask with a spark, on the accent gradient. */
export function Logo({ size = 32, className, plain }: { size?: number; className?: string; plain?: boolean }) {
  return (
    <span
      className={cn('relative inline-grid shrink-0 place-items-center overflow-hidden', !plain && 'bg-accent-gradient shadow-glow forced-color-adjust-none', className)}
      style={{ width: size, height: size, borderRadius: size * 0.3 }}
      aria-hidden
    >
      <svg
        viewBox="0 0 32 32"
        width={size * 0.74}
        height={size * 0.74}
        fill="none"
        stroke={plain ? 'currentColor' : 'var(--on-accent)'}
        strokeWidth="2.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M12.6 4.6V12.2L5.9 24.1A2.7 2.7 0 0 0 8.3 28H23.7A2.7 2.7 0 0 0 26.1 24.1L19.4 12.2V4.6" />
        <path d="M10.9 4.6H21.1" />
        <path
          d="M8.2 20.6H23.8L26.1 24.1A2.7 2.7 0 0 1 23.7 28H8.3A2.7 2.7 0 0 1 5.9 24.1Z"
          fill={plain ? 'currentColor' : 'var(--on-accent)'}
          stroke="none"
        />
        <path d="M16 11.2Q16 15.3 20.1 15.3Q16 15.3 16 19.4Q16 15.3 11.9 15.3Q16 15.3 16 11.2Z" fill={plain ? 'currentColor' : 'var(--on-accent)'} stroke="none" />
      </svg>
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <Logo size={30} />
      <span className="text-[16px] font-semibold tracking-tight text-fg">
        Ultimate <span className="text-gradient">R&amp;D</span>
      </span>
    </span>
  );
}

/* ───────────── Document cover art ───────────── */

/**
 * Deterministic generative cover for a document: a soft gradient field with light
 * blooms and a faint grid, plus the document's emoji. No images needed.
 */
export function DocCover({
  hue,
  seed,
  emoji,
  className,
  variant = 'card',
  children,
}: {
  hue?: number;
  /** Used for hue/pattern when hue is missing (e.g. the title). */
  seed?: string;
  emoji?: string;
  className?: string;
  variant?: 'card' | 'hero' | 'thumb';
  children?: ReactNode;
}) {
  const h = hue ?? hashHue(seed ?? 'x');
  const h2 = (h + 38) % 360;
  const h3 = (h + 320) % 360;
  const s = hashHue((seed ?? '') + h);
  const bx = 15 + (s % 55);
  const by = 10 + ((s >> 3) % 50);
  const style: CSSProperties = {
    backgroundColor: `hsl(${h} 45% 22%)`,
    backgroundImage: [
      `radial-gradient(60% 80% at ${bx}% ${by}%, hsl(${h2} 95% 68% / 0.75), transparent 60%)`,
      `radial-gradient(55% 70% at ${100 - bx}% ${100 - by / 2}%, hsl(${h3} 90% 60% / 0.6), transparent 62%)`,
      `linear-gradient(135deg, hsl(${h} 70% 38%), hsl(${h2} 65% 26%))`,
    ].join(', '),
  };
  return (
    <div className={cn('relative isolate overflow-hidden', className)} style={style}>
      <div
        className="absolute inset-0 opacity-[0.16] mix-blend-overlay"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,.55) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.55) 1px, transparent 1px)',
          backgroundSize: variant === 'thumb' ? '8px 8px' : '22px 22px',
        }}
        aria-hidden
      />
      {emoji && (
        <span
          className={cn(
            'absolute drop-shadow-[0_6px_18px_rgba(0,0,0,0.35)] select-none',
            variant === 'thumb' && 'inset-0 grid place-items-center text-[22px]',
            variant === 'card' && 'right-4 bottom-3 text-[40px] leading-none',
            variant === 'hero' && 'right-6 bottom-5 text-[64px] leading-none sm:right-10 sm:text-[88px]',
          )}
          aria-hidden
        >
          {emoji}
        </span>
      )}
      {children}
    </div>
  );
}

/* ───────────── Folders ───────────── */

export const FOLDER_COLORS: FolderColor[] = ['slate', 'red', 'orange', 'amber', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'pink'];

export const folderColorVar = (c?: FolderColor) => `var(--folder-${c && FOLDER_COLORS.includes(c) ? c : 'slate'})`;

/** Folder glyph tinted with the folder's colour, with optional emoji. */
export function FolderGlyph({ color, emoji, size = 40, className }: { color?: FolderColor; emoji?: string; size?: number; className?: string }) {
  const c = folderColorVar(color);
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center', className)} style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 40 40" width={size} height={size}>
        <path d="M4 11.5A4.5 4.5 0 0 1 8.5 7h7.4a4 4 0 0 1 3 1.35L21 10.7h10.5A4.5 4.5 0 0 1 36 15.2v14.3a4.5 4.5 0 0 1-4.5 4.5h-23A4.5 4.5 0 0 1 4 29.5Z" fill={c} opacity="0.9" />
        <path d="M4 15.5A3.5 3.5 0 0 1 7.5 12h25a3.5 3.5 0 0 1 3.5 3.5v14A4.5 4.5 0 0 1 31.5 34h-23A4.5 4.5 0 0 1 4 29.5Z" fill={c} />
        <path d="M4 15.5A3.5 3.5 0 0 1 7.5 12h25a3.5 3.5 0 0 1 3.5 3.5v2H4Z" fill="#fff" opacity="0.16" />
      </svg>
      {emoji && (
        <span className="absolute top-[52%] left-1/2 -translate-x-1/2 -translate-y-1/2 leading-none" style={{ fontSize: size * 0.4 }}>
          {emoji}
        </span>
      )}
    </span>
  );
}

/* ───────────── Agents ───────────── */

const agentHues = [24, 200, 150, 280, 340, 45, 175, 230, 310, 95, 5, 260];

export function agentHue(index: number): number {
  return agentHues[index % agentHues.length];
}

/** Glowing orb that represents one research agent, with a status ring. */
export function AgentOrb({
  index,
  status,
  size = 40,
  label,
  className,
}: {
  index: number;
  status: AgentStatus | 'lead';
  size?: number;
  /** Initials or a short glyph shown in the orb. */
  label?: string;
  className?: string;
}) {
  const h = status === 'lead' ? 30 : agentHue(index);
  const running = status === 'running' || status === 'lead';
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center', className)} style={{ width: size, height: size }}>
      {running && (
        <span
          className="absolute -inset-[3px] animate-spin-slow rounded-full"
          style={{ background: `conic-gradient(from 0deg, hsl(${h} 95% 62%), transparent 35%, hsl(${(h + 40) % 360} 95% 62%) 60%, transparent 85%)` }}
          aria-hidden
        />
      )}
      <span
        className={cn('relative grid size-full place-items-center rounded-full text-[11px] font-bold text-white', status === 'waiting' && 'opacity-45 grayscale')}
        style={{
          background: `radial-gradient(circle at 32% 28%, hsl(${h} 100% 78%), hsl(${h} 85% 52%) 45%, hsl(${(h + 30) % 360} 80% 28%))`,
          boxShadow: running ? `0 0 22px hsl(${h} 95% 60% / 0.55)` : `0 2px 8px rgba(0,0,0,0.3)`,
        }}
      >
        <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">{label}</span>
      </span>
      {status === 'done' && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-[18px] place-items-center rounded-full border-2 border-surface bg-success text-white">
          <Check size={10} strokeWidth={3.5} />
        </span>
      )}
      {(status === 'error' || status === 'declined') && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-[18px] place-items-center rounded-full border-2 border-surface bg-danger text-white">
          <X size={10} strokeWidth={3.5} />
        </span>
      )}
    </span>
  );
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '•';
}
