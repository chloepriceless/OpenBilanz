import { useEffect, useRef } from 'react'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { init, use } from 'echarts/core'
import type { State } from '../../packages/core/schema.ts'
import { cashflow } from '../../packages/reporting/index.ts'
import { money } from '../../packages/ui/index.tsx'
use([BarChart, GridComponent, TooltipComponent, SVGRenderer])
import { months } from './months.ts'
export default function Chart({ s, choose }: { s: State; choose: (month: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current!,
      chart = init(node, undefined, { renderer: 'svg' }),
      data = cashflow(s)
    const small = node.clientWidth < 500
    const muted = getComputedStyle(node).getPropertyValue('--muted')
    chart.setOption({
      animation: false,
      grid: { left: small ? 35 : 53, right: 5, bottom: 29, top: 15 },
      tooltip: { trigger: 'axis', renderMode: 'richText', valueFormatter: (v: number) => money(v) },
      xAxis: {
        type: 'category',
        data: months,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, interval: small ? 1 : 0 },
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: {
          fontSize: 11,
          color: muted,
          formatter: (v: number) =>
            Math.abs(v) >= 100000 ? (v / 100000).toLocaleString('de-DE') + 'k' : v / 100,
        },
        splitLine: { lineStyle: { type: 'dashed', color: muted, opacity: 0.23 } },
      },
      series: (['incoming', 'outgoing'] as const).map((field, i) => ({
        name: i ? 'Ausgänge' : 'Eingänge',
        type: 'bar',
        barMaxWidth: 17,
        barGap: '16%',
        barCategoryGap: '30%',
        data: data.map((r) => r[field]),
        itemStyle: { borderRadius: [4, 4, 0, 0], color: i ? '#aabbe9' : '#139780' },
      })),
    })
    chart.on('click', (p) => choose(p.dataIndex + 1))
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(node)
    return () => {
      observer.disconnect()
      chart.dispose()
    }
  }, [s, choose])
  return (
    <div
      ref={ref}
      className="chart"
      role="img"
      aria-label="Monatliche Bankeingänge und Ausgänge in Euro"
    />
  )
}
