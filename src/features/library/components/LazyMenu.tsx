import { useState } from 'react';
import { MenuPopover, type MenuAnchor, type MenuItem } from '@/components/ui';

/**
 * A MenuPopover that is only mounted once it has been opened (lists render hundreds of
 * cards), then stays mounted so its closing animation can play.
 */
export function LazyMenu({
  menu,
  onClose,
  title,
  align,
}: {
  menu: { anchor: MenuAnchor; items: MenuItem[] } | null;
  onClose: () => void;
  title?: string;
  align?: 'start' | 'end';
}) {
  const [mounted, setMounted] = useState(false);
  if (menu && !mounted) setMounted(true);
  if (!mounted && !menu) return null;
  return <MenuPopover open={!!menu} anchor={menu?.anchor ?? null} items={menu?.items ?? []} onClose={onClose} title={title} align={align} />;
}
