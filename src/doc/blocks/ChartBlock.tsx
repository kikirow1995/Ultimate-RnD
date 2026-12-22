import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChartColumn, Download, FileImage, Table2, ClipboardList } from 'lucide-react';
import type { MenuItem } from '@/components/ui';
import { toast } from '@/stores/ui';
import type { BlockProps } from './types';
import { BlockFrame } from './BlockFrame';
import { ChartCanvas } from '../charts/ChartCanvas';
import { ChartLegend } from '../charts/ChartLegend';
import { ChartTable } from '../charts/ChartTable';
import { chartLegend, useChartTheme } from '../charts/option';
import { describeChart } from '../charts/describe';
import { chartToCsv } from '../charts/table';
import { downloadChartCsv, downloadChartPng, downloadChartSvg } from '../charts/download';
import type { EChartsInstance } from '../charts/echarts';
import { isPaper } from './parts/paper';
import { copyWithToast, prefersReducedMotion } from '../markdown/dom';
import '../charts/charts.css';

type View = 'chart' | 'table';

/** An interactive chart with a table view, legend toggles and downloads. */
export function ChartBlock({ spec, raw, sources, onCitationClick, streaming, compact }: BlockProps<'chart'>) {
  const theme = useChartTheme();
  const [view, setView] = useState<View>('chart');
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsInstance | null>(null);
  // Animate the first draw only when the document is not streaming and motion is welcome.
  const [animate] = useState(() => !streaming && !isPaper() && !prefersReducedMotion());

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  const legend = useMemo(() => (width ? chartLegend(spec, theme, width) : []), [spec, theme, width]);
  const label = useMemo(() => describeChart(spec), [spec]);

  const toggle = useCallback(
    (name: string) =>
      setHidden((cur) => {
        const next = new Set(cur);
        if (next.has(name)) next.delete(name);
        else if (legend.length - next.size > 1) next.add(name);
        return next;
      }),
    [legend.length],
  );
  // Pies list slices (data names) in the legend; other charts list series.
  const bySlice = spec.type === 'pie' || spec.type === 'donut';
  const hover = useCallback(
    (name: string | null) => {
      const c = chart.current;
      if (!c) return;
      c.dispatchAction({ type: 'downplay' });
      if (name) c.dispatchAction(bySlice ? { type: 'highlight', name } : { type: 'highlight', seriesName: name });
    },
    [bySlice],
  );

  const failed = (what: string) => (err: unknown) => {
    console.error(`[chart] ${what} failed`, err);
    toast({ title: `Could not ${what}`, description: 'Try again, or copy the data instead.', tone: 'danger' });
  };
  const menuItems: MenuItem[] = [
    { label: 'Download PNG', icon: FileImage, onSelect: () => void downloadChartPng(spec, theme).catch(failed('download the image')) },
    { label: 'Download SVG', icon: Download, onSelect: () => void downloadChartSvg(spec, theme).catch(failed('download the image')) },
    { label: 'Copy data as CSV', icon: ClipboardList, onSelect: () => void copyWithToast(chartToCsv(spec), 'CSV copied') },
    { label: 'Download CSV', icon: Download, onSelect: () => downloadChartCsv(spec) },
  ];

  const toolbar = (
    <div className="chart-view-toggle" role="group" aria-label="Show as">
      <button type="button" aria-pressed={view === 'chart'} onClick={() => setView('chart')} title="Chart">
        <ChartColumn size={15} aria-hidden />
        <span className="sr-only">Chart</span>
      </button>
      <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')} title="Table">
        <Table2 size={15} aria-hidden />
        <span className="sr-only">Table</span>
      </button>
    </div>
  );

  return (
    <BlockFrame
      lang="chart"
      title={spec.title}
      subtitle={spec.subtitle}
      source={spec.source}
      note={spec.note}
      raw={raw}
      sources={sources}
      onCitationClick={onCitationClick}
      toolbar={toolbar}
      menuItems={menuItems}
      ariaLabel={label}
    >
      <div ref={box} className="chart-body">
        {view === 'chart' ? (
          <>
            <ChartLegend entries={legend} hidden={hidden} onToggle={toggle} onHover={hover} />
            <ChartCanvas
              spec={spec}
              theme={theme}
              width={width}
              animate={animate}
              compact={compact}
              hidden={hidden}
              label={label}
              onChart={(c) => (chart.current = c)}
            />
          </>
        ) : (
          <ChartTable spec={spec} />
        )}
      </div>
    </BlockFrame>
  );
}
