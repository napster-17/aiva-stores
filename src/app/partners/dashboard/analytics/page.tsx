//src/app/partners/dashboard/analytics/page.tsx
//src/app/partners/dashboard/analytics/page.tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  Check,
  CircleCheck,
  Clock,
  CreditCard,
  Globe,
  IndianRupee,
  Layers,
  Package,
  PieChart,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Store,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { toast } from 'sonner'

type OnlineActivity = {
  totalOnlineOrders: number
  acceptedOrders: number
  deliveredOrders: number
  rejectedOrAutoFailedOrders: number
  failedOrderDeliveries: number
  totalReturns: number
  acceptedOrDeliveredReturns: number
  failedReturnDeliveries: number
  rejectedReturns: number
}

type Hour = {
  hour: number
  display: string
  count: number
}

type AnalyticsData = {
  requestKey: string
  summary?: {
    totalSales: number
    totalOrders: number
    avgOrderValue: number
    totalProfit: number
    avgProfitPerOrder: number
  }
  chart?: { name: string; sales: number }[]
  heatmap?: Hour[]
  customers?: { new: number; returning: number; undefined: number }
  topProducts?: { name: string; qty: number; margin: number }[]
  categories?: { name: string; value: number }[]
  payments?: { name: string; value: number }[]
  onlineActivity?: OnlineActivity | null
}

const CHANNELS = [
  { value: 'combined', label: 'All channels', icon: Layers },
  { value: 'online', label: 'Online', icon: Globe },
  { value: 'walkin', label: 'Offline', icon: Store },
] as const

const RANGES = [
  { label: '24h', value: '24h', description: 'Last 24 hours' },
  { label: '7d', value: '7d', description: 'Last 7 days' },
  { label: '30d', value: '30d', description: 'Last 30 days' },
  { label: '90d', value: '90d', description: 'Last 90 days' },
  { label: '1Y', value: '1y', description: 'Last year' },
  { label: 'All', value: 'all', description: 'All time' },
] as const

type Channel = (typeof CHANNELS)[number]['value']
type Range = (typeof RANGES)[number]['value']

const PANEL =
  'min-w-0 rounded-[1.75rem] border border-slate-200 bg-white shadow-sm'

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FE8C00]'

const TONES = {
  blue: 'border-blue-100 bg-blue-50 text-blue-700',
  orange: 'border-[#FE8C00]/30 bg-[#FE8C00]/10 text-slate-700',
  green: 'border-emerald-100 bg-emerald-50 text-emerald-700',
  red: 'border-rose-100 bg-rose-50 text-rose-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
} as const

type Tone = keyof typeof TONES

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
const compactNumber = new Intl.NumberFormat('en-IN', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

function money(value = 0) {
  return `₹${number.format(value)}`
}

function Shimmer({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-xl bg-slate-100 motion-safe:animate-pulse ${className}`}
    />
  )
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-24 place-items-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm font-medium text-slate-600">
      {children}
    </div>
  )
}

function PanelHeader({
  title,
  icon: Icon,
  tone = 'orange',
  children,
}: {
  title: string
  icon: LucideIcon
  tone?: Tone
  children?: ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl border ${TONES[tone]}`}>
          <Icon size={19} aria-hidden="true" />
        </span>
        <h2 className="text-lg font-extrabold tracking-tight text-slate-950">{title}</h2>
      </div>
      {children}
    </div>
  )
}

function MetricCard({
  label,
  value,
  icon: Icon,
  tone,
  loading,
  featured = false,
  note,
}: {
  label: string
  value: string
  icon: LucideIcon
  tone: Tone
  loading: boolean
  featured?: boolean
  note?: string
}) {
  return (
    <div
      className={`${PANEL} relative isolate flex h-full flex-col overflow-hidden p-4 sm:p-5 ${
        featured ? 'border-[#FE8C00]/35 bg-gradient-to-br from-white via-white to-[#FE8C00]/15' : ''
      }`}
    >
      {featured && (
        <span
          aria-hidden="true"
          className="absolute inset-y-5 left-0 w-1 rounded-r-full bg-[#FE8C00]"
        />
      )}
      <div className="flex items-center gap-2.5">
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl border ${TONES[tone]}`}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <p className="text-sm font-semibold text-slate-600">{label}</p>
      </div>
      <div className="mt-3 break-words text-2xl font-extrabold tracking-tight text-slate-950 tabular-nums sm:text-3xl">
        {loading ? <Shimmer className="h-9 w-28 max-w-full" /> : value}
      </div>
      {!loading && note && (
        <p className="mt-3 text-xs leading-relaxed text-slate-600">{note}</p>
      )}
    </div>
  )
}

function SalesTrend({
  chart,
  loading,
  period,
}: {
  chart: NonNullable<AnalyticsData['chart']>
  loading: boolean
  period: string
}) {
  return (
    <section className={`${PANEL} flex flex-col p-4 sm:p-6`} aria-label="Sales trend">
      <PanelHeader title="Sales trend" icon={TrendingUp}>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
          {period}
        </span>
      </PanelHeader>
      <div className="min-h-[18rem] flex-1 rounded-2xl bg-gradient-to-b from-slate-50/80 to-white pt-3 sm:min-h-[21rem]">
        {loading ? (
          <Shimmer className="h-[17rem] w-full" />
        ) : chart.length === 0 ? (
          <Empty>No sales to chart for this selection.</Empty>
        ) : (
          <div className="h-[17rem] min-w-0 sm:h-[20rem]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart} margin={{ top: 12, right: 18, bottom: 4, left: 0 }}>
                <defs>
                  <linearGradient id="analytics-sales-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FE8C00" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#FE8C00" stopOpacity={0.025} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#E2E8F0" strokeDasharray="4 5" />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  minTickGap={22}
                  tick={{ fill: '#475569', fontSize: 11 }}
                />
                <YAxis
                  width={58}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#475569', fontSize: 11 }}
                  tickFormatter={(value: number) => `₹${compactNumber.format(value)}`}
                />
                <Tooltip
                  cursor={{ stroke: '#94A3B8', strokeDasharray: '4 4' }}
                  contentStyle={{
                    borderRadius: '14px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.10)',
                  }}
                  formatter={value => [money(Number(value)), 'Sales']}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#FE8C00"
                  strokeWidth={3}
                  fill="url(#analytics-sales-fill)"
                  dot={chart.length === 1 ? { r: 4, fill: '#FE8C00' } : false}
                  activeDot={{ r: 5, fill: '#FF7900', stroke: '#fff', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  )
}

const ONLINE_GROUPS = [
  {
    title: 'Order outcomes',
    icon: ShoppingBag,
    metrics: [
      { key: 'acceptedOrders', label: 'Orders accepted', icon: Check, tone: 'blue' },
      { key: 'deliveredOrders', label: 'Orders delivered', icon: CircleCheck, tone: 'green' },
      { key: 'rejectedOrAutoFailedOrders', label: 'Rejected / auto-failed', icon: Clock, tone: 'orange' },
      { key: 'failedOrderDeliveries', label: 'Failed order deliveries', icon: Truck, tone: 'red' },
    ],
  },
  {
    title: 'Returns',
    icon: RotateCcw,
    metrics: [
      { key: 'totalReturns', label: 'Total return requests', icon: Package, tone: 'blue' },
      { key: 'acceptedOrDeliveredReturns', label: 'Approved / replaced', icon: CircleCheck, tone: 'green' },
      { key: 'failedReturnDeliveries', label: 'Failed replacement deliveries', icon: Truck, tone: 'red' },
      { key: 'rejectedReturns', label: 'Rejected / cannot replace', icon: AlertCircle, tone: 'orange' },
    ],
  },
] as const satisfies readonly {
  title: string
  icon: LucideIcon
  metrics: readonly { key: keyof OnlineActivity; label: string; icon: LucideIcon; tone: Tone }[]
}[]

function OnlineActivitySection({
  activity,
  loading,
}: {
  activity: OnlineActivity | null | undefined
  loading: boolean
}) {
  if (!loading && !activity) {
    return (
      <p
        role="status"
        className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700"
      >
        Order and return counts are unavailable. Use Refresh Data to try again.
      </p>
    )
  }

  return (
    <section aria-label="Online order and return activity">
      <div className="grid gap-4 lg:grid-cols-2">
        {ONLINE_GROUPS.map(({ title, icon, metrics }) => (
          <div key={title} className={`${PANEL} p-4 sm:p-5`}>
            <PanelHeader title={title} icon={icon} tone="orange" />
            <dl className="grid grid-cols-2 gap-2 sm:gap-3">
              {metrics.map(({ key, label, icon: Icon, tone }) => (
                <div key={key} className={`min-w-0 rounded-2xl border p-3 ${TONES[tone]}`}>
                  <dt className="flex flex-col items-start gap-1.5 text-xs font-semibold leading-snug sm:flex-row sm:items-center">
                    <Icon size={15} className="shrink-0" aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950 tabular-nums">
                    {loading ? <Shimmer className="h-8 w-12 bg-white/80" /> : activity?.[key]?.toLocaleString('en-IN') ?? '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <p className="mt-2 px-1 text-xs leading-relaxed text-slate-600">
        Counts use the date each order or return request was created. Accepted orders can also appear under delivered or failed deliveries.
      </p>
    </section>
  )
}

const DENSITY_COLORS = [
  'bg-slate-100',
  'bg-[#FE8C00]/20',
  'bg-[#FE8C00]/50',
  'bg-[#FE8C00]',
  'bg-[#FF6500]',
]

function densityLevel(count: number, max: number) {
  if (count === 0) return 0
  const intensity = count / max
  if (intensity <= 0.25) return 1
  if (intensity <= 0.5) return 2
  if (intensity <= 0.75) return 3
  return 4
}

function OrderDensity({ hours, loading }: { hours: Hour[]; loading: boolean }) {
  const [selectedHour, setSelectedHour] = useState<number | null>(null)
  const [hoveredHour, setHoveredHour] = useState<number | null>(null)
  const peak = hours.reduce<Hour | undefined>(
    (previous, current) => !previous || current.count >= previous.count ? current : previous,
    undefined,
  )
  const max = peak?.count ?? 0
  const activeHour = hours.find(hour => hour.hour === (hoveredHour ?? selectedHour))
    ?? (max > 0 ? peak : undefined)

  return (
    <section className={`${PANEL} p-4 sm:p-5`} aria-label="Order density">
      <PanelHeader title="Order density" icon={Clock}>
        {!loading && peak && max > 0 && (
          <span className="rounded-full border border-[#FE8C00]/30 bg-[#FE8C00]/10 px-3 py-1 text-xs font-bold text-slate-700">
            Peak · {peak.display}
          </span>
        )}
      </PanelHeader>
      {loading ? (
        <Shimmer className="h-36 w-full" />
      ) : hours.length === 0 ? (
        <Empty>No hourly activity to display.</Empty>
      ) : (
        <>
          <div className="grid gap-2" onMouseLeave={() => setHoveredHour(null)}>
            {[
              { label: 'AM', hours: hours.slice(0, 12) },
              { label: 'PM', hours: hours.slice(12, 24) },
            ].map(row => (
              <div key={row.label} className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-6 shrink-0 text-[11px] font-bold text-slate-600">{row.label}</span>
                <div className="grid min-w-0 flex-1 grid-cols-12 gap-0.5 sm:gap-1">
                  {row.hours.map(hour => {
                    const selected = selectedHour === hour.hour
                    return (
                      <button
                        key={hour.hour}
                        type="button"
                        aria-label={`${hour.display}, ${number.format(hour.count)} orders`}
                        aria-pressed={selected}
                        onMouseEnter={() => setHoveredHour(hour.hour)}
                        onFocus={() => setHoveredHour(hour.hour)}
                        onBlur={() => setHoveredHour(null)}
                        onClick={() => setSelectedHour(selected ? null : hour.hour)}
                        className={`${FOCUS} group grid h-10 min-w-0 place-items-center rounded-md ${
                          selected ? 'ring-2 ring-inset ring-[#FF6500]' : ''
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-7 w-full max-w-9 rounded-md motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 ${
                            DENSITY_COLORS[densityLevel(hour.count, max)]
                          }`}
                        />
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-sm font-semibold text-slate-700" aria-live="polite">
              {activeHour
                ? `${activeHour.display} · ${number.format(activeHour.count)} ${activeHour.count === 1 ? 'order' : 'orders'}`
                : 'Select an hour to see its order count'}
            </p>
            <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600" aria-hidden="true">
              Less
              {DENSITY_COLORS.map(color => (
                <span key={color} className={`size-2.5 rounded-sm ${color}`} />
              ))}
              More
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function CustomerRetention({
  customers,
  loading,
}: {
  customers: AnalyticsData['customers']
  loading: boolean
}) {
  const newCustomers = customers?.new ?? 0
  const returning = customers?.returning ?? 0
  const unidentified = customers?.undefined ?? 0
  const identified = newCustomers + returning
  const total = identified + unidentified || 1
  const retention = identified > 0 ? Math.round((returning / identified) * 100) : 0

  const groups = [
    { label: 'New', value: newCustomers, color: 'bg-blue-500' },
    { label: 'Returning', value: returning, color: 'bg-emerald-500' },
    { label: 'Unidentified', value: unidentified, color: 'bg-slate-300' },
  ]

  return (
    <section className={`${PANEL} p-4 sm:p-5`} aria-label="Customer retention">
      <PanelHeader title="Customer retention" icon={Users} tone="green" />
      {loading ? (
        <Shimmer className="h-36 w-full" />
      ) : (
        <>
          <dl className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <dt className="text-xs font-semibold text-slate-600">Identified customers</dt>
              <dd className="text-3xl font-extrabold tracking-tight text-slate-950 tabular-nums">
                {number.format(identified)}
              </dd>
            </div>
            <div className="rounded-xl bg-emerald-50 px-3 py-2">
              <dt className="text-xs font-semibold text-emerald-800">Retention rate</dt>
              <dd className="text-xl font-extrabold text-emerald-800 tabular-nums">{retention}%</dd>
            </div>
          </dl>
          <div aria-hidden="true" className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-slate-100">
            {groups.map(group => (
              <span
                key={group.label}
                className={`${group.color} motion-safe:transition-[width] motion-safe:duration-300`}
                style={{ width: `${(group.value / total) * 100}%` }}
              />
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-2">
            {groups.map(group => (
              <div key={group.label} className="min-w-0">
                <dt className="flex items-center gap-1.5 break-words text-xs font-semibold text-slate-600">
                  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${group.color}`} />
                  {group.label}
                </dt>
                <dd className="mt-1 font-bold text-slate-950 tabular-nums">
                  {number.format(group.value)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
            Unidentified orders have no customer ID or saved contact details for this report.
          </p>
        </>
      )}
    </section>
  )
}

function ProductList({
  items,
  loading,
}: {
  items: NonNullable<AnalyticsData['topProducts']>
  loading: boolean
}) {
  return (
    <section className={`${PANEL} p-4 sm:p-5`} aria-label="Top selling items">
      <PanelHeader title="Top selling items" icon={Package} tone="orange" />
      {loading ? (
        <Shimmer className="h-44 w-full" />
      ) : items.length === 0 ? (
        <Empty>No items sold in this selection.</Empty>
      ) : (
        <ol className="divide-y divide-slate-100">
          {items.map((item, index) => (
            <li key={item.name} className="flex min-w-0 items-center gap-3 py-3">
              <span
                aria-hidden="true"
                className={`grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold tabular-nums ${
                  index === 0
                    ? 'border border-[#FE8C00]/40 bg-[#FE8C00]/15 text-slate-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900">
                {item.name}
              </span>
              <div className="max-w-[40%] shrink-0 break-words text-right tabular-nums">
                <p className="text-sm font-bold text-slate-950">{item.qty} sold</p>
                {item.margin > 0 && (
                  <p className="text-xs font-semibold text-emerald-700">
                    ₹{Number(item.margin).toFixed(0)} margin
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function CategoryAndPayment({
  data,
  loading,
}: {
  data: AnalyticsData | null
  loading: boolean
}) {
  const categories = data?.categories ?? []
  const payments = data?.payments ?? []

  return (
    <div className="grid min-w-0 content-start gap-4">
      <section className={`${PANEL} p-4 sm:p-5`} aria-label="Category sales">
        <PanelHeader title="Category sales" icon={PieChart} />
        {loading ? (
          <Shimmer className="h-24 w-full" />
        ) : categories.length === 0 ? (
          <Empty>No category sales to display.</Empty>
        ) : (
          <ul className="space-y-4">
            {categories.map(category => (
              <li key={category.name}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 break-words text-sm font-semibold text-slate-700">
                    {category.name}
                  </span>
                  <span className="text-sm font-bold text-slate-950 tabular-nums">
                    {money(category.value)}
                  </span>
                </div>
                <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#FE8C00] motion-safe:transition-[width] motion-safe:duration-300"
                    style={{
                      width: `${Math.min(100, (category.value / (data?.summary?.totalSales || 1)) * 100)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={`${PANEL} p-4 sm:p-5`} aria-label="Payment methods">
        <PanelHeader title="Payment methods" icon={CreditCard} tone="green" />
        {loading ? (
          <Shimmer className="h-24 w-full" />
        ) : payments.length === 0 ? (
          <Empty>No payment methods to display.</Empty>
        ) : (
          <dl className="grid grid-cols-2 gap-2 sm:gap-3">
            {payments.map(payment => (
              <div key={payment.name} className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="break-words text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {payment.name}
                </dt>
                <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
                  <span className="break-words text-xl font-extrabold text-slate-950 tabular-nums">
                    {number.format(payment.value)}
                  </span>
                  <span className="text-xs font-medium text-slate-600">
                    {payment.value === 1 ? 'order' : 'orders'}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  )
}

export default function AnalyticsPage() {
  const [range, setRange] = useState<Range>('7d')
  const [type, setType] = useState<Channel>('combined')
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const activeRequest = useRef<AbortController | null>(null)

  const fetchData = useCallback(async (isRefresh = false) => {
    activeRequest.current?.abort()
    const request = new AbortController()
    activeRequest.current = request

    setRefreshing(isRefresh)
    setLoading(!isRefresh)

    const requestKey = `${range}:${type}`

    try {
      const res = await fetch(`/api/partners/analytics?range=${range}&type=${type}`, {
        signal: request.signal,
      })

      if (!res.ok) throw new Error('Analytics request failed')

      const json = await res.json()
      if (request.signal.aborted) return

      setData({ ...json, requestKey })

      if (isRefresh) {
        if (type === 'online' && json.onlineActivity == null) {
          toast.error('Order and return counts are unavailable')
        } else {
          toast.success('Data updated successfully')
        }
      }
    } catch {
      if (request.signal.aborted) return

      setData({ requestKey })
      toast.error('Failed to load analytics')
    } finally {
      if (!request.signal.aborted) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [range, type])

  useEffect(() => {
    void fetchData()
    return () => activeRequest.current?.abort()
  }, [fetchData])

  const requestKey = `${range}:${type}`
  const currentData = data?.requestKey === requestKey ? data : null
  const reportLoading = loading || currentData === null
  const onlineActivityLoading = reportLoading || refreshing
  const onlineActivity = currentData?.onlineActivity
  const summary = currentData?.summary
  const orderCount = type === 'online' ? onlineActivity?.totalOnlineOrders : summary?.totalOrders
  const period = RANGES.find(option => option.value === range)?.description ?? ''
  const costNote = 'Values may be inaccurate if Cost Price is missing from products in inventory.'

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 pb-10 text-slate-950 sm:space-y-5">
      <header className={`${PANEL} relative isolate overflow-hidden p-4 sm:p-6`}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-5 top-0 h-0.5 bg-gradient-to-r from-[#FE8C00] via-[#FE8C00]/30 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/5 bg-gradient-to-l from-[#FE8C00]/15 to-transparent"
        />

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden size-12 shrink-0 place-items-center rounded-2xl border border-[#FE8C00]/30 bg-white text-[#FE8C00] sm:grid">
              <BarChart3 size={23} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
                Store performance
              </h1>
              <p className="mt-1 text-sm font-medium text-slate-600">
                Sales, orders and customer activity
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchData(true)}
            disabled={refreshing || loading}
            aria-label="Refresh Data"
            className={`${FOCUS} inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#FE8C00] bg-[#FE8C00] px-3 text-sm font-extrabold text-white shadow-sm transition-colors hover:border-[#FF7900] hover:bg-[#FF7900] disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={refreshing ? 'motion-safe:animate-spin' : ''}
            />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div
            role="group"
            aria-label="Sales channel"
            className="inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-slate-200 bg-slate-50 p-1"
          >
            {CHANNELS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => setType(value)}
                className={`${FOCUS} inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition-colors sm:px-3 sm:text-sm ${
                  type === value
                    ? 'bg-[#FE8C00] text-white shadow-sm hover:bg-[#FF7900]'
                    : 'text-slate-700 hover:bg-[#FE8C00]/10'
                }`}
              >
                <Icon size={15} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2">
            <CalendarDays size={17} className="hidden text-slate-500 sm:block" aria-hidden="true" />
            <div
              role="group"
              aria-label="Date range"
              className="inline-flex max-w-full flex-wrap gap-0.5 rounded-2xl border border-slate-200 bg-white p-1"
            >
              {RANGES.map(({ label, value, description }) => (
                <button
                  key={value}
                  type="button"
                  aria-label={description}
                  aria-pressed={range === value}
                  onClick={() => setRange(value)}
                  className={`${FOCUS} min-h-10 min-w-9 rounded-xl px-2 text-xs font-bold transition-colors sm:min-w-10 ${
                    range === value
                      ? 'bg-[#FE8C00]/15 text-slate-800 ring-1 ring-inset ring-[#FE8C00]/60'
                      : 'text-slate-700 hover:bg-[#FE8C00]/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <div className="grid min-w-0 items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,0.38fr)]">
        <section
          aria-label="Sales summary"
          className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 xl:order-last xl:grid-cols-1"
        >
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <MetricCard
              label="Total revenue"
              value={money(summary?.totalSales)}
              icon={IndianRupee}
              tone="orange"
              loading={reportLoading}
              featured
            />
          </div>
          <MetricCard
            label="Total orders"
            value={orderCount?.toLocaleString('en-IN') ?? '—'}
            icon={ShoppingBag}
            tone="orange"
            loading={type === 'online' ? onlineActivityLoading : reportLoading}
          />
          <MetricCard
            label="Average order value"
            value={money(summary?.avgOrderValue)}
            icon={BarChart3}
            tone="green"
            loading={reportLoading}
            note={type === 'online' ? 'Based on delivered online orders.' : undefined}
          />
        </section>

        <SalesTrend chart={currentData?.chart ?? []} loading={reportLoading} period={period} />
      </div>

      {type === 'online' ? (
        <>
          <OnlineActivitySection activity={onlineActivity} loading={onlineActivityLoading} />
          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-slate-600">
            <AlertCircle size={15} className="shrink-0 text-blue-700" aria-hidden="true" />
            Profit analytics are available for offline (walk-in) orders only.
          </p>
        </>
      ) : (
        <section aria-label="Estimated profit" className="grid gap-4 sm:grid-cols-2">
          <MetricCard
            label={type === 'combined' ? 'Total profit (offline only)' : 'Total estimated profit'}
            value={money(summary?.totalProfit)}
            icon={TrendingUp}
            tone="green"
            loading={reportLoading}
            note={costNote}
          />
          <MetricCard
            label={type === 'combined' ? 'Average profit (offline only)' : 'Average profit per order'}
            value={money(summary?.avgProfitPerOrder)}
            icon={BarChart3}
            tone="blue"
            loading={reportLoading}
            note={costNote}
          />
        </section>
      )}

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <OrderDensity
          key={requestKey}
          hours={currentData?.heatmap ?? []}
          loading={reportLoading}
        />
        <CustomerRetention customers={currentData?.customers} loading={reportLoading} />
      </div>

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <ProductList items={currentData?.topProducts ?? []} loading={reportLoading} />
        <CategoryAndPayment data={currentData} loading={reportLoading} />
      </div>
    </div>
  )
}