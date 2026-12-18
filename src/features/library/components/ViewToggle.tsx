import { LayoutGrid, List } from 'lucide-react';
import { Segmented } from '@/components/ui';
import { useSettings } from '@/stores/settings';

/** Grid / list switch bound to the shared library view setting. */
export function ViewToggle({ className }: { className?: string }) {
  const view = useSettings((s) => s.libraryView);
  const set = useSettings((s) => s.set);
  return (
    <Segmented
      size="sm"
      ariaLabel="View"
      value={view}
      onChange={(v) => set({ libraryView: v })}
      className={className}
      options={[
        { value: 'grid', icon: LayoutGrid, label: <span className="sr-only">Grid</span>, title: 'Grid view' },
        { value: 'list', icon: List, label: <span className="sr-only">List</span>, title: 'List view' },
      ]}
    />
  );
}
