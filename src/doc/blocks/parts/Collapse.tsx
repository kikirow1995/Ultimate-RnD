import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Animated show/hide with a smooth height transition (grid-rows 0fr ↔ 1fr). Closed content
 * stays mounted but is inert: hidden from assistive tech, focus and find-in-page.
 */
export function Collapse({
  open,
  id,
  labelledBy,
  children,
  className,
}: {
  open: boolean;
  id?: string;
  /** Id of the control that names this region. */
  labelledBy?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      id={id}
      role={labelledBy ? 'region' : undefined}
      aria-labelledby={labelledBy}
      inert={!open}
      className={cn(
        'grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        className,
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
