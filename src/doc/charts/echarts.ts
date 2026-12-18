/**
 * Tree-shaken ECharts: only the chart types, components and the SVG renderer the
 * document charts use. Imported lazily (ChartCanvas, renderChartSvg) so the reading path
 * stays light until a document has a chart.
 */
import * as echarts from 'echarts/core';
import { BarChart, FunnelChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart, TreemapChart } from 'echarts/charts';
import {
  DataZoomSliderComponent,
  GraphicComponent,
  GridComponent,
  LegendPlainComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapContinuousComponent,
} from 'echarts/components';
import { LabelLayout } from 'echarts/features';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  RadarChart,
  GaugeChart,
  HeatmapChart,
  TreemapChart,
  FunnelChart,
  GridComponent,
  TooltipComponent,
  LegendPlainComponent,
  DataZoomSliderComponent,
  VisualMapContinuousComponent,
  MarkLineComponent,
  GraphicComponent,
  LabelLayout,
  SVGRenderer,
]);

export { echarts };
export type EChartsInstance = ReturnType<typeof echarts.init>;
