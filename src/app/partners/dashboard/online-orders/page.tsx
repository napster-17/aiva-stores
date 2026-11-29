//src/app/partners/dashboard/online-orders/page.tsx
'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ChevronLeft, CircleCheck, CircleX, Clock3, Layers,
  RefreshCw, RotateCcw, ShoppingBag, Truck,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/button'
import OrderCard, { ORDERS_ENDPOINT } from './OrderCard'
import type { Agent, Order, OrderCardState } from './OrderCard'
import OrderQueueSkeleton from './OrderQueueSkeleton'
import ReturnsPanel from './ReturnsPanel'
import {
  errorClass, QueueFeedback, queueFilterActiveClass, queueFilterClass,
  queueFilterIdleClass, queueToolbarClass, secondaryClass, PendingCountBadge,
  queueFilterAttentionClass,
} from './OrderWorkspace'

const FILTERS = [
  ['active', 'Active', Clock3],
  ['delivered', 'Delivered', CircleCheck],
  ['unsuccessful', 'Rejected / Failed', CircleX],
  ['all', 'All', Layers],
] as const

type Filter = (typeof FILTERS)[number][0] | 'priority'

function orderMatchesFilter(order: Order, filter: Filter) {
  switch (filter) {
    case 'active':
      return ['pending', 'accepted', 'out_for_delivery'].includes(order.status ?? '')
    case 'delivered':
      return order.status === 'delivered'
    case 'unsuccessful':
      return order.status === 'rejected' || order.status === 'failed'
    case 'priority':
      return Boolean(order.deliveryPriority && order.deliveryPriority.kind !== 'unknown')
    case 'all':
      return true
  }
}

type PendingCounts = {
  orders: number | null
  returns: number | null
}

type OrdersResponse = {
  storeId: string
  orders: Order[]
  hasMore: boolean
  agents: Agent[] | null
  pendingCounts?: PendingCounts
  deliveryPriorityCount?: number
}

type OrdersResult = OrdersResponse & { filter: Filter }

export default function OnlineOrdersPage() {
  const [supabase] = useState(createClient)
  const [view, setView] = useState<'orders' | 'returns'>('orders')
  const [filter, setFilter] = useState<Filter>('active')
  const initialFilterResolved = useRef(false)
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<OrdersResult | null>(null)
  const [pendingCounts, setPendingCounts] = useState<PendingCounts | null>(null)
  const [deliveryPriorityCount, setDeliveryPriorityCount] = useState(0)
  const [storeId, setStoreId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [countsRefresh, setCountsRefresh] = useState(0)
  const [returnsVisited, setReturnsVisited] = useState(false)
  const [actionNotice, setActionNotice] = useState({ message: '', isError: false })
  const listRequest = useRef<AbortController | null>(null)
  const listRefreshTimer = useRef<number | null>(null)
  const unreadRequests = useRef(new Map<string, number>())
  const [now, setNow] = useState(Date.now)

  const refreshCounts = useCallback(() => setCountsRefresh(value => value + 1), [])

  const reportAction = useCallback((message: string, isError: boolean) => {
    setActionNotice({ message, isError })
  }, [])

  const scheduleListRefresh = useCallback(() => {
    if (listRefreshTimer.current !== null) return

    listRefreshTimer.current = window.setTimeout(() => {
      listRefreshTimer.current = null
      setRefresh(value => value + 1)
    }, 350)
  }, [])

  useEffect(() => () => {
    if (listRefreshTimer.current !== null) window.clearTimeout(listRefreshTimer.current)
  }, [])

  function applyOrderUpdate(orderId: string, saved: OrderCardState | null) {
    // A list request started before this read-back may contain the older state.
    listRequest.current?.abort()

    setResult(previous => {
      if (!previous) return previous

      return {
        ...previous,
        orders: previous.orders.flatMap(order => {
          if (order.id !== orderId) return [order]
          if (!saved) return []

          const contactable = saved.status === 'accepted' || saved.status === 'out_for_delivery'
          const updated: Order = {
            ...order,
            ...saved,
            unreadChatCount: contactable ? order.unreadChatCount : 0,
          }

          return orderMatchesFilter(updated, previous.filter) ? [updated] : []
        }),
      }
    })

    scheduleListRefresh()
  }

  const refreshUnread = useCallback((orderId: string) => {
    const requestNumber = (unreadRequests.current.get(orderId) ?? 0) + 1
    unreadRequests.current.set(orderId, requestNumber)

    void fetch(`${ORDERS_ENDPOINT}/chat?orderId=${encodeURIComponent(orderId)}&unreadOnly=1`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    }).then(async response => {
      if (!response.ok) return
      const { unreadChatCount } = await response.json()
      if (unreadRequests.current.get(orderId) !== requestNumber ||
          typeof unreadChatCount !== 'number') return

      setResult(previous => previous && {
        ...previous,
        orders: previous.orders.map(order =>
          order.id === orderId &&
          (order.status === 'accepted' || order.status === 'out_for_delivery')
            ? { ...order, unreadChatCount }
            : order,
        ),
      })
    }).catch(() => {
      // The next queue refresh also reconciles unread counts.
    })
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    listRequest.current = controller

    async function load() {
      try {
        const response = await fetch(`${ORDERS_ENDPOINT}?filter=${filter}&page=${page}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Unable to load orders.')
        if (controller.signal.aborted) return

        setPendingCounts(payload.pendingCounts ?? null)
        setDeliveryPriorityCount(payload.deliveryPriorityCount ?? 0)
        setStoreId(payload.storeId)
        setError('')

        if (!initialFilterResolved.current) {
          initialFilterResolved.current = true

          if (filter === 'active' && page === 0 && payload.orders.length === 0) {
            setFilter('all')
            return
          }
        }

        setResult({ ...payload, filter })
      } catch (cause) {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : 'Unable to load orders.')
      }
    }

    void load()
    return () => controller.abort()
  }, [filter, page, refresh])

  useEffect(() => {
    if (countsRefresh === 0) return

    const controller = new AbortController()
    void fetch(`${ORDERS_ENDPOINT}?countsOnly=1`, {
      cache: 'no-store',
      signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return
      const payload = await response.json()
      if (!controller.signal.aborted) {
        setStoreId(payload.storeId)
        setPendingCounts(payload.pendingCounts ?? null)
      }
    }).catch(() => {
      // Keep the last known counts until the next refresh.
    })

    return () => controller.abort()
  }, [countsRefresh])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (view === 'orders') scheduleListRefresh()
      else refreshCounts()
    }, 15_000)

    return () => window.clearInterval(timer)
  }, [view, scheduleListRefresh, refreshCounts])

  useEffect(() => {
    if (!storeId) return

    const channel = supabase
      .channel(`partner-online-orders-${storeId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `store_id=eq.${storeId}`,
      }, scheduleListRefresh)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'returns',
        filter: `store_id=eq.${storeId}`,
      }, refreshCounts)

    let subscribedBefore = false
    channel.subscribe(status => {
      if (status !== 'SUBSCRIBED') return
      if (subscribedBefore) scheduleListRefresh()
      subscribedBefore = true
    })

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [storeId, supabase, scheduleListRefresh, refreshCounts])

  const watchedChatOrderIds = (result?.orders ?? [])
    .filter(order => order.status === 'accepted' || order.status === 'out_for_delivery')
    .map(order => order.id)
    .sort()
    .join(',')

  useEffect(() => {
    if (!storeId || !watchedChatOrderIds) return

    const chatFilter = `order_id=in.(${watchedChatOrderIds})`
    const channel = supabase.channel(
      `partner-order-card-chats-${storeId}-${watchedChatOrderIds}`,
    )

    function onMessageChange(payload: { new: Record<string, unknown> }) {
      const { order_id: orderId, sender_id: senderId } = payload.new
      if (typeof orderId === 'string' && senderId !== storeId) {
        refreshUnread(orderId)
      }
    }

    channel
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'order_chats',
        filter: chatFilter,
      }, onMessageChange)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'order_chats',
        filter: chatFilter,
      }, onMessageChange)
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [storeId, watchedChatOrderIds, supabase, refreshUnread])

  function changeFilter(nextFilter: Filter) {
    initialFilterResolved.current = true
    if (filter === nextFilter) return

    setResult(null)
    setError('')
    setPage(0)
    setFilter(nextFilter)
  }

  function changePage(nextPage: number) {
    if (nextPage === page) return
    setResult(null)
    setPage(nextPage)
  }

  return (
    <main className="mx-auto max-w-6xl space-y-4 rounded-[28px] bg-[#F7F8FA] p-3 text-[#202733] sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <Link
            href="/partners/dashboard"
            aria-label="Back to dashboard"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition-colors hover:border-orange-300 hover:text-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-2xl font-black tracking-tight">Online orders</h1>
            {view === 'orders' && <p className="text-sm text-slate-600">Last 30 days</p>}
          </div>
        </div>

        <nav aria-label="Online order views" className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1">
          {([
            ['orders', 'Orders', ShoppingBag],
            ['returns', 'Returns', RotateCcw],
          ] as const).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => {
                if (value === 'returns') setReturnsVisited(true)
                setView(value)
              }}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                (pendingCounts?.[value] ?? 0) > 0
                  ? queueFilterAttentionClass
                  : view === value
                    ? queueFilterActiveClass
                    : queueFilterIdleClass
              }`}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
              <PendingCountBadge
                count={pendingCounts?.[value]}
                label={value === 'orders' ? 'active orders' : 'returns in progress'}
              />
            </button>
          ))}
        </nav>
      </header>

      {returnsVisited && (
        <div hidden={view !== 'returns'}>
          <ReturnsPanel
            active={view === 'returns'}
            storeId={storeId}
            pendingCount={pendingCounts?.returns ?? null}
            onRefreshCounts={refreshCounts}
          />
        </div>
      )}

      <div hidden={view !== 'orders'}>
        <div className="space-y-4">
          <div className={queueToolbarClass}>
            <div role="group" aria-label="Filter orders" className="flex flex-wrap gap-1">
              {FILTERS.map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => changeFilter(value)}
                  className={`${queueFilterClass} inline-flex items-center gap-2 ${
                    value === 'active' && (pendingCounts?.orders ?? 0) > 0
                      ? queueFilterAttentionClass
                      : filter === value
                        ? queueFilterActiveClass
                        : queueFilterIdleClass
                  }`}
                >
                  <Icon size={16} aria-hidden="true" />
                  {label}
                  {value === 'active' && (
                    <PendingCountBadge
                      count={pendingCounts?.orders}
                      label="active orders"
                    />
                  )}
                </button>
              ))}
            </div>

            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                aria-pressed={filter === 'priority'}
                onClick={() => changeFilter('priority')}
                className={`${queueFilterClass} inline-flex items-center gap-2 border ${
                  deliveryPriorityCount > 0
                    ? 'border-red-700 bg-red-700 text-white hover:bg-red-800 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-white'
                    : filter === 'priority'
                      ? 'border-red-400 bg-red-50 text-red-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-red-300 hover:text-red-800'
                }`}
              >
                <Truck size={15} aria-hidden="true" />
                Delivery Priority
                <PendingCountBadge
                  count={deliveryPriorityCount}
                  label="priority deliveries"
                />
              </button>

              <Button
                variant="outline"
                className={secondaryClass}
                onClick={() => setRefresh(value => value + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </div>

          {actionNotice.message && (
            <p
              role={actionNotice.isError ? 'alert' : 'status'}
              className={actionNotice.isError
                ? errorClass
                : 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700'}
            >
              {actionNotice.message}
            </p>
          )}
          {error && <p role="alert" className={errorClass}>{error}</p>}
          {!result && !error && <OrderQueueSkeleton />}
          {result?.orders.length === 0 && !error && <QueueFeedback kind="orders" />}

          {!!result?.orders.length && (
            <div className="grid gap-3">
              {result.orders.map(order => (
                <OrderCard
                  key={order.id}
                  order={order}
                  now={now}
                  agents={result.agents}
                  onOrderUpdate={applyOrderUpdate}
                  onActionNotice={reportAction}
                  onUnreadRefresh={refreshUnread}
                />
              ))}
            </div>
          )}

          {(page > 0 || result?.hasMore) && (
            <nav aria-label="Order pages" className="flex flex-wrap items-center justify-end gap-3">
              <Button variant="outline" className={secondaryClass} disabled={page === 0} onClick={() => changePage(page - 1)}>
                Previous
              </Button>
              <span className="text-sm font-semibold tabular-nums text-slate-700">Page {page + 1}</span>
              <Button variant="outline" className={secondaryClass} disabled={!result?.hasMore} onClick={() => changePage(page + 1)}>
                Next
              </Button>
            </nav>
          )}
        </div>
      </div>
    </main>
  )
}