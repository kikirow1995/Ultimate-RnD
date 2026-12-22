import { useLayoutEffect, useRef, useState } from 'react';
import type { ChartSpec } from '../spec';
import type { EChartsInstance } from './echarts';
import { echartsNow, loadEcharts } from './load';
import { buildChartOption, chartHeight, type ChartTheme } from './option';

type SetOption = EChartsInstance['setOption'];

const onScreen = (el: Element | null) => {
  const r = el?.getBoundingClientRect();
  return !!r && r.bottom > 0 && r.top < window.innerHeight;
};

/**
 * The live ECharts view (SVG renderer). Rebuilds the option when the spec, theme, width
 * or hidden series change; animates only the first draw, and only where it can be seen.
 */
export function ChartCanvas({
  spec,
  theme,
  width,
  animate,
  compact,
  hidden,
  label,
  onChart,
}: {
  spec: ChartSpec;
  theme: ChartTheme;
  /** Container width in px (0 until measured). */
  width: number;
  animate: boolean;
  compact?: boolean;
  /** Legend entries the reader switched off. */
  hidden: ReadonlySet<string>;
  /** Accessible summary of the chart. */
  label: string;
  onChart?: (chart: EChartsInstance | null) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsInstance | null>(null);
  const drawn = useRef(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const onChartRef = useRef(onChart);
  useLayoutEffect(() => {
    onChartRef.current = onChart;
  });
  const height = width ? chartHeight(spec, width, { compact }) : chartHeight(spec, 720, { compact });

  // Layout effects, so a chart whose engine is here already is on the page in one go (printing can't wait).
  useLayoutEffect(() => {
    let cancelled = false;
    const start = (echarts: NonNullable<ReturnType<typeof echartsNow>>) => {
      if (cancelled || !el.current) return;
      chart.current = echarts.init(el.current, null, { renderer: 'svg' });
      onChartRef.current?.(chart.current);
      setReady(true);
    };
    const now = echartsNow();
    if (now) start(now);
    else loadEcharts().then(start, (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
      chart.current?.dispose();
      chart.current = null;
      drawn.current = false;
      onChartRef.current?.(null);
    };
  }, []);

  useLayoutEffect(() => {
    const c = chart.current;
    if (!ready || !c || !width) return;
    const option = buildChartOption(spec, theme, { width, animate: animate && !drawn.current && onScreen(el.current), htmlLegend: true });
    // The legend lives in HTML beside the chart; an invisible ECharts legend still filters
    // the series (or slices) the reader switched off.
    if (option.legend || hidden.size) {
      const legend = (option.legend ?? {}) as Record<string, unknown>;
      option.legend = { ...legend, show: false, selected: Object.fromEntries([...hidden].map((n) => [n, false])) };
    }
    c.resize({ width, height, animation: { duration: 0 } });
    (c.setOption as SetOption)(option as Parameters<SetOption>[0], { notMerge: true, lazyUpdate: false });
    drawn.current = true;
  }, [ready, spec, theme, width, height, animate, hidden]);

  if (failed) return <p className="chart-failed">The chart could not load. Switch to the table view to see the data.</p>;
  return (
    <div className="chart-canvas" style={{ height }} role="img" aria-label={label} aria-busy={!ready || undefined}>
      <div ref={el} className="chart-canvas-inner" style={{ height }} />
      {!ready && <div className="chart-canvas-loading" aria-hidden />}
    </div>
  );
}
