import { cn, domainOf, hashHue } from '@/lib/utils';

/** A tinted letter tile standing in for a website's icon (no third-party favicon calls). */
export function DomainAvatar({ url, size = 20, radius = 6, className }: { url: string; size?: number; radius?: number; className?: string }) {
  const domain = domainOf(url);
  const h = hashHue(domain);
  return (
    <span
      aria-hidden
      className={cn('grid shrink-0 place-items-center leading-none font-bold text-white uppercase', className)}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        fontSize: Math.round(size * 0.5),
        background: `linear-gradient(135deg, hsl(${h} 62% 54%), hsl(${(h + 32) % 360} 68% 38%))`,
      }}
    >
      {domain.charAt(0) || '•'}
    </span>
  );
}
