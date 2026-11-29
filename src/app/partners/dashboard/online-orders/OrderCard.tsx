//src/app/partners/dashboard/online-orders/OrderCard.tsx
'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/button'
import { ChevronDown, LoaderCircle, MapPin, MessageCircle, Phone, ShoppingBag, Truck, } from 'lucide-react'
import OrderChat from './OrderChat'
import {
  actionAreaClass, attentionClass, cardClass, dangerClass, errorClass,
  DeliveryAgentPicker, ItemThumbnail, linkClass, ORDER_RESPONSE_WINDOW_MS,
  OrderResponseTimer, primaryClass, secondaryClass, PendingCountBadge, StatusPill,
} from './OrderWorkspace'

type OrderItem = {
  id: string
  image_url?: string | null
  name: string
  quantity: number
  price: number
  unit: string | null
  unit_value: number | null
  unit_metric: string | null
}

export type Order = {
  id: string
  unreadChatCount?: number | null
  deliveryPriority?: {
    kind: 'instant' | 'soon' | 'open' | 'missed' | 'unknown'
    startsAt: number | null
  } | null  
  status: string | null
  created_at: string
  total_amount: number
  payment_method: string | null
  payment_status: string | null
  slot_type: string | null
  slot_time: string | null
  instant_delivery: boolean | null
  delivery_address: string | null
  delivery_agent_id: string | null
  profiles: { full_name: string | null } | null
  addresses: { receiver_name: string | null; receiver_phone: string | null } | null
  delivery_agents: { full_name: string | null } | null
  order_items: OrderItem[]
}

export type Agent = { id: string; full_name: string }

type OrderAction = 'accept' | 'reject' | 'dispatch' | 'assign'

export type OrderCardState = Omit<
  Order,
  'total_amount' | 'payment_method' | 'order_items' | 'unreadChatCount'
>

type OrderCardUpdate = (orderId: string, saved: OrderCardState | null) => void

export const ORDERS_ENDPOINT = '/api/partners/online-orders'

const actionProgress: Record<OrderAction, string> = {
  accept: 'Accepting…',
  reject: 'Rejecting…',
  assign: 'Saving assignment…',
  dispatch: 'Marking out for delivery…',
}

async function fetchOrderCardState(orderId: string): Promise<OrderCardState | null> {
  const response = await fetch(
    `${ORDERS_ENDPOINT}?orderId=${encodeURIComponent(orderId)}`,
    { cache: 'no-store', signal: AbortSignal.timeout(10_000) },
  )
  const payload = await response.json()

  if (response.status === 404) return null
  if (!response.ok || payload.order?.id !== orderId) {
    throw new Error(payload.error || 'Unable to check the order.')
  }

  return payload.order
}

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
})

const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
})

const statusLabels: Record<string, string> = {
  pending: 'New order',
  accepted: 'Accepted',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  rejected: 'Rejected',
  failed: 'Delivery failed',
  cancelled: 'Cancelled',
}

function OrderActions({
  order,
  now,
  agents,
  onOrderUpdate,
  onActionNotice,
}: {
  order: Order
  now: number
  agents: Agent[] | null
  onOrderUpdate: OrderCardUpdate
  onActionNotice: (message: string, isError: boolean) => void
}) {
  const submitting = useRef(false)
  const [activeAction, setActiveAction] = useState<OrderAction | null>(null)
  const [checking, setChecking] = useState(false)
  const [pendingCheck, setPendingCheck] = useState<{
    message: string
    outcome: 'saved' | 'rejected' | 'uncertain'
    status: Order['status']
    agentId: Order['delivery_agent_id']
  } | null>(null)
  const needsCheck = pendingCheck !== null
  const [error, setError] = useState('')
  const [selection, setSelection] = useState<string | null>(null)
  const busy = activeAction !== null || needsCheck || checking

  const pending = order.status === 'pending'
  const accepted = order.status === 'accepted'
  const canAssign = accepted || order.status === 'out_for_delivery'
  const currentAgent = order.delivery_agent_id ?? ''
  const selectedAgent = selection ?? currentAgent
  const deadline = Date.parse(order.created_at) + ORDER_RESPONSE_WINDOW_MS
  const selectedAgentIsAvailable =
    selectedAgent === '' || agents?.some(agent => agent.id === selectedAgent)

  if (!pending && !canAssign) return null

  async function checkOrder(check: NonNullable<typeof pendingCheck>) {
    setChecking(true)

    try {
      const saved = await fetchOrderCardState(order.id)
      const unchanged = saved !== null &&
        saved.status === check.status &&
        saved.delivery_agent_id === check.agentId

      if (check.outcome === 'uncertain' && unchanged) {
        setPendingCheck(check)
        setError(
          'The order still shows its previous status and assignment. ' +
          'The original action may still finish. Check order status again shortly.',
        )
        return
      }

      setPendingCheck(null)

      if (check.outcome === 'rejected' && unchanged) {
        setError(check.message)
      } else {
        setError('')
        setSelection(null)
        onActionNotice(
          saved
            ? `${check.message} Showing the latest saved order.`
            : 'This order is no longer available.',
          check.outcome !== 'saved',
        )
      }

      onOrderUpdate(order.id, saved)
    } catch {
      setPendingCheck(check)
      setError(`${check.message} Use Check order status to try the check again.`)
    } finally {
      setChecking(false)
    }
  }

  async function submit(action: OrderAction, agentId?: string | null) {
    if (submitting.current || needsCheck) return
    submitting.current = true
    setActiveAction(action)
    setError('')
    onActionNotice('', false)

    const beforeAction = {
      status: order.status,
      agentId: order.delivery_agent_id,
    }
    const uncertainCheck = {
      ...beforeAction,
      outcome: 'uncertain' as const,
      message: 'The action response could not be confirmed.',
    }

    try {
      const response = await fetch(ORDERS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, action, agentId }),
        signal: AbortSignal.timeout(15_000),
      })
      const data = await response.json()

      if (response.ok) {
        if (data.order?.id === order.id) {
          if (action === 'assign') setSelection(null)
          onOrderUpdate(order.id, data.order)

          if (action === 'reject') {
            const status = statusLabels[data.order.status ?? ''] ?? 'Updated'
            onActionNotice(`Order ${order.id.slice(0, 8).toUpperCase()} · ${status}`, false)
          }
        } else {
          await checkOrder({
            ...beforeAction,
            outcome: 'saved',
            message: 'The action was saved.',
          })
        }
      } else if (response.status === 409 || response.status === 404) {
        await checkOrder({
          ...beforeAction,
          outcome: 'rejected',
          message: data.error || 'The order changed.',
        })
      } else if (response.status >= 500 || response.status === 408) {
        await checkOrder(uncertainCheck)
      } else {
        setError(data.error || 'Unable to update the order.')
      }
    } catch {
      await checkOrder(uncertainCheck)
    } finally {
      submitting.current = false
      setActiveAction(null)
    }
  }

  function actionLabel(action: OrderAction, label: string) {
    if (activeAction !== action) return label

    return (
      <>
        <LoaderCircle size={16} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        {checking ? 'Checking order…' : actionProgress[action]}
      </>
    )
  }

  return (
    <div className={`${actionAreaClass} flex flex-wrap items-end gap-2`}>
      {pending && (
        <>
          <Button
            className={primaryClass}
            disabled={busy || !(now < deadline)}
            onClick={() => void submit('accept')}
          >
            {actionLabel('accept', 'Accept order')}
          </Button>
          <Button
            className={dangerClass}
            variant="outline"
            disabled={busy}
            onClick={() => {
              const message = order.payment_method === 'prepaid'
                ? 'Reject this order, release its reserved stock, and queue a refund?'
                : 'Reject this order and release its reserved stock?'

              if (window.confirm(message)) void submit('reject')
            }}
          >
            {actionLabel('reject', 'Reject')}
          </Button>
        </>
      )}

      {canAssign && agents === null && (
        <p className={`${errorClass} w-full`}>
          Delivery agents could not be loaded. Refresh to try again.
        </p>
      )}

      {canAssign && agents !== null && (
        <>
          <DeliveryAgentPicker
            agents={agents}
            currentAgent={currentAgent}
            value={selectedAgent}
            disabled={busy}
            onChange={setSelection}
          />

          <Button
            className={secondaryClass}
            variant="outline"
            disabled={busy || selectedAgent === currentAgent || !selectedAgentIsAvailable}
            onClick={() => void submit('assign', selectedAgent || null)}
          >
            {actionLabel('assign', 'Save assignment')}
          </Button>
        </>
      )}

      {accepted && (
        <Button className={primaryClass} disabled={busy} onClick={() => void submit('dispatch')}>
          {activeAction !== 'dispatch' && <Truck size={16} aria-hidden="true" />}
          {actionLabel('dispatch', 'Mark out for delivery')}
        </Button>
      )}

      <span role="status" className="sr-only">
        {checking ? 'Checking latest order status…' : activeAction ? actionProgress[activeAction] : ''}
      </span>
      {error && <p role="alert" className={`${errorClass} w-full`}>{error}</p>}
      {pendingCheck && (
        <Button
          type="button"
          variant="outline"
          className={secondaryClass}
          disabled={checking}
          onClick={() => {
            setError('')
            void checkOrder(pendingCheck)
          }}
        >
          {checking ? 'Checking order…' : 'Check order status'}
        </Button>
      )}
    </div>
  )
}

export default function OrderCard({
  order, now, agents, onOrderUpdate, onActionNotice, onUnreadRefresh,
}: {
  order: Order
  now: number
  agents: Agent[] | null
  onOrderUpdate: OrderCardUpdate
  onActionNotice: (message: string, isError: boolean) => void
  onUnreadRefresh: (orderId: string) => void
}) {
  const [chatOpen, setChatOpen] = useState(false)
  const [phoneOpen, setPhoneOpen] = useState(false)
  const phoneDisclosureId = `order-phone-${order.id}`
  const pending = order.status === 'pending'
  const canContact = order.status === 'accepted' || order.status === 'out_for_delivery'
  const hasActions = pending || canContact
  const deadline = Date.parse(order.created_at) + ORDER_RESPONSE_WINDOW_MS
  const customer = order.addresses?.receiver_name || order.profiles?.full_name
  const phone = canContact ? order.addresses?.receiver_phone : null
  const unreadChatCount = order.unreadChatCount ?? 0
  const hasUnreadChat = unreadChatCount > 0  
  const dialNumber = phone?.replace(/[^\d+]/g, '')
  const payment = order.payment_method === 'cod'
    ? 'Cash on delivery'
    : order.payment_method === 'prepaid' ? 'Prepaid' : 'Payment method unavailable'
  const delivery = order.instant_delivery || order.slot_type === 'instant'
    ? 'Instant delivery'
    : order.slot_time || 'Standard delivery'
  const orderNumber = order.id.slice(0, 8).toUpperCase()
  const itemCount = order.order_items.length

  const priority = order.deliveryPriority
  const priorityLabel = priority ? {
    instant: 'Instant delivery',
    soon: 'Delivery due soon',
    open: 'Delivery window open',
    missed: 'Missed delivery window',
    unknown: 'Check delivery slot',
  }[priority.kind] : null

  const urgentDelivery = Boolean(priority && priority.kind !== 'unknown')
  const cardBorder = urgentDelivery
    ? 'border-red-400'
    : pending ? attentionClass : 'border-slate-200'

  useEffect(() => {
    if (!canContact) setChatOpen(false)
  }, [canContact])

  return (
    <article
      className={`${cardClass} ${cardBorder}`}
      style={priority?.kind === 'missed' ? { backgroundColor: '#FFF5F4' } : undefined}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#F1F4F8] text-[#475467]">
            <ShoppingBag size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold leading-tight tracking-tight text-[#202733]">
              Order #{orderNumber}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              {dateTime.format(new Date(order.created_at))}
            </p>
          </div>
        </div>

        <StatusPill
          status={order.status ?? ''}
          label={statusLabels[order.status ?? ''] ?? 'Processing'}
        />
      </header>

      {priorityLabel && (
        <div className={`mb-4 rounded-xl px-3 py-2 text-sm ${
          urgentDelivery ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'
        }`}>
          <p className="font-bold">{priorityLabel}</p>
          {priority?.startsAt != null && (
            <p className="text-xs">
              Estimated slot · {dateTime.format(priority.startsAt)} IST
            </p>
          )}
        </div>
      )}

      <div className={`grid gap-4 ${hasActions ? 'lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.62fr)]' : ''}`}>
        <div className="grid content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#667085]">Order total</p>
              <p className="text-2xl font-bold tracking-tight tabular-nums text-[#202733]">
                {money.format(order.total_amount)}
              </p>
            </div>
            <span className="rounded-full bg-[#F1F4F8] px-3 py-1.5 text-xs font-semibold text-[#344054]">
              {payment}{order.payment_status === 'paid' ? ' · Paid' : ''}
            </span>
          </div>

          <div className="grid gap-2 text-sm text-[#475467]">
            <div className="flex items-start gap-2">
              <Truck size={16} className="mt-0.5 shrink-0 text-[#175CD3]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="break-words font-semibold text-[#202733]">{delivery}</p>
                {(canContact || order.delivery_agent_id) && (
                  <p className="mt-0.5 break-words text-sm text-slate-600">
                    {order.delivery_agent_id ? (
                      <>
                        Delivery agent · <span className="font-semibold text-slate-800">
                          {order.delivery_agents?.full_name ||
                            agents?.find(agent => agent.id === order.delivery_agent_id)?.full_name ||
                            'Name unavailable'}
                        </span>
                      </>
                    ) : 'Store delivery'}
                  </p>
                )}
              </div>
            </div>
            {(customer || order.delivery_address) && (
              <div className="flex items-start gap-2">
                <MapPin size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0 break-words">
                  {customer && <p className="font-semibold text-[#202733]">{customer}</p>}
                  {order.delivery_address && <p>{order.delivery_address}</p>}
                </div>
              </div>
            )}
          </div>

          <details className="group rounded-2xl border border-slate-200">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FE8C00] [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 text-sm font-semibold text-[#202733]">
                {itemCount} {itemCount === 1 ? 'product' : 'products'}
                {itemCount > 0 && (
                  <span className="block truncate text-xs font-normal text-[#667085]">
                    {order.order_items[0].name}
                    {itemCount > 1 && ` +${itemCount - 1} more`}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span aria-hidden="true" className="hidden gap-1 sm:flex group-open:hidden">
                  {order.order_items.slice(0, 3).map(item => (
                    <ItemThumbnail key={item.id} url={item.image_url} />
                  ))}
                </span>
                <ChevronDown size={16} aria-hidden="true" className="text-slate-500 group-open:rotate-180" />
              </span>
            </summary>
            {itemCount > 0 && (
              <ul className="divide-y divide-slate-100 border-t border-slate-100 px-3">
                {order.order_items.map(item => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2.5 py-2.5 text-sm">
                    <ItemThumbnail url={item.image_url} />
                    <div className="min-w-[90px] flex-1">
                      <p className="break-words font-semibold text-[#202733]">{item.name}</p>
                      <p className="break-words text-xs text-[#667085]">
                        Qty {item.quantity}{item.unit ? ` · ${item.unit}` : ''}
                      </p>
                    </div>
                    <span className="ml-auto shrink-0 font-semibold tabular-nums text-[#202733]">
                      {money.format(item.quantity * item.price)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>

        {hasActions && (
          <div className={`grid min-w-0 content-start gap-2 ${pending ? 'max-lg:row-start-1' : ''}`}>
            {pending && <OrderResponseTimer deadline={deadline} now={now} />}

            {canContact && (
              <div
                className={`relative grid gap-2 ${
                  dialNumber ? 'grid-cols-[minmax(44px,1fr)_minmax(0,4fr)]' : 'grid-cols-1'
                }`}
              >
                {dialNumber && (
                  <button
                    type="button"
                    aria-label={phoneOpen ? 'Hide customer phone number' : 'Show customer phone number'}
                    aria-expanded={phoneOpen}
                    aria-controls={phoneDisclosureId}
                    onClick={() => setPhoneOpen(open => !open)}
                    className={`grid h-14 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FE8C00] ${
                      phoneOpen
                        ? 'border-orange-300 bg-orange-50 text-orange-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700'
                    }`}
                  >
                    <Phone size={18} aria-hidden="true" />
                  </button>
                )}

                <Button
                  type="button"
                  variant={hasUnreadChat ? 'default' : 'outline'}
                  className={`h-14 min-w-0 w-full justify-start gap-2 px-3 text-left ${
                    hasUnreadChat ? primaryClass : secondaryClass
                  }`}
                  aria-haspopup="dialog"
                  onClick={() => setChatOpen(true)}
                >
                  <MessageCircle size={18} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 whitespace-normal leading-tight">
                    Chat with customer
                  </span>
                  <PendingCountBadge
                    count={unreadChatCount}
                    label={unreadChatCount === 1
                      ? 'unread customer message'
                      : 'unread customer messages'}
                  />
                </Button>
                {dialNumber && (
                  <div id={phoneDisclosureId} hidden={!phoneOpen} className="col-span-full">
                    <a
                      className={`${linkClass} w-full justify-center border-orange-200 bg-orange-50 hover:bg-orange-100`}
                      href={`tel:${dialNumber}`}
                    >
                      <Phone size={15} className="shrink-0 text-orange-600" aria-hidden="true" />
                      <span className="min-w-0 break-words">Call · {phone}</span>
                    </a>
                  </div>
                )}
              </div>
            )}

            <OrderActions
              key={`${order.status}:${order.delivery_agent_id ?? ''}`}
              order={order}
              now={now}
              agents={agents}
              onOrderUpdate={onOrderUpdate}
              onActionNotice={onActionNotice}
            />
          </div>
        )}
      </div>

      {canContact && chatOpen && (
        <OrderChat
          key={order.id}
          onReadReceiptsSaved={() => onUnreadRefresh(order.id)}
          orderId={order.id}
          orderNumber={orderNumber}
          customerName={customer}
          onClose={() => setChatOpen(false)}
        />
      )}
    </article>
  )
}