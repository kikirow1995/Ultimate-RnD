/** The app mark with research agents orbiting it: the welcome screen's centrepiece. */
import type { CSSProperties } from 'react';
import { motion } from 'motion/react';
import { Logo, agentHue } from '@/components/Brand';
import { EASE_OUT, useCalmMotion } from './motion';

function orbStyle(hueIndex: number, angle: number, sizePct: number): CSSProperties {
  const h = agentHue(hueIndex);
  const rad = (angle * Math.PI) / 180;
  return {
    left: `${50 + 50 * Math.cos(rad)}%`,
    top: `${50 + 50 * Math.sin(rad)}%`,
    width: `${sizePct}%`,
    height: `${sizePct}%`,
    background: `radial-gradient(circle at 32% 28%, hsl(${h} 100% 80%), hsl(${h} 88% 55%) 46%, hsl(${(h + 30) % 360} 80% 30%))`,
    boxShadow: `0 0 18px hsl(${h} 95% 60% / 0.55)`,
  };
}

const OUTER = [
  { hue: 1, angle: -90, size: 13 },
  { hue: 2, angle: -18, size: 10 },
  { hue: 3, angle: 54, size: 12 },
  { hue: 4, angle: 126, size: 9 },
  { hue: 6, angle: 198, size: 11 },
];
const INNER = [
  { hue: 0, angle: 30, size: 13 },
  { hue: 5, angle: 150, size: 11 },
  { hue: 7, angle: 270, size: 12 },
];

export function OrbitHero({ size = 200 }: { size?: number }) {
  const reduce = useCalmMotion();
  return (
    <motion.div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      initial={reduce ? false : { opacity: 0, scale: 0.86 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.7, ease: EASE_OUT }}
      aria-hidden
    >
      <div className="absolute inset-[22%] rounded-full bg-accent-gradient opacity-45 blur-3xl animate-breathe" />
      <div className="absolute inset-[4%] rounded-full border border-line-strong" />
      <div className="absolute inset-[23%] rounded-full border border-dashed border-line-strong opacity-70" />
      <div className="absolute inset-[4%] animate-[spin_44s_linear_infinite]">
        {OUTER.map((o) => (
          <span key={o.hue} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full" style={orbStyle(o.hue, o.angle, o.size)} />
        ))}
      </div>
      <div className="absolute inset-[23%] animate-[spin_30s_linear_infinite] [animation-direction:reverse]">
        {INNER.map((o) => (
          <span key={o.hue} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full" style={orbStyle(o.hue, o.angle, o.size)} />
        ))}
      </div>
      <div className="absolute inset-0 grid place-items-center">
        <Logo size={Math.round(size * 0.3)} className="animate-float" />
      </div>
    </motion.div>
  );
}
