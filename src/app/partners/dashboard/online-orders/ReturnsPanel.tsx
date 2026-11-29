//src/app/partners/dashboard/online-orders/ReturnsPanel.tsx
'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/button'
import { createClient } from '@/lib/supabase/client'
import { getReturnSlots } from '@/lib/partners/return-slots'
import { CalendarClock, LoaderCircle, MapPin, Paperclip, Phone, RefreshCw, Truck } from 'lucide-react'
import OrderQueueSkeleton from './OrderQueueSkeleton'
import {
  actionAreaClass, attentionClass, cardClass, dangerClass, errorClass,
  DeliveryAgentPicker, fieldClass, ItemThumbnail, linkClass, primaryClass, QueueFeedback,
  queueFilterActiveClass, queueFilterAttentionClass, queueFilterClass, queueFilterIdleClass,
  queueToolbarClass, secondaryClass, PendingCountBadge, ReplacementSlotPicker, StatusPill,
} from './OrderWorkspace'

const ENDPOINT = '/api/partners/online-orders/returns'

const FILTERS = [
  ['open', 'In progress'],
  ['closed', 'Closed'],
  ['all', 'All'],
] as const

const STATUS_LABELS: Record<string, string> = {
  pending: 'Awaiting review',
  submitted: 'Awaiting review',
  approved: 'Replacement approved',
  out_for_delivery: 'Replacement out for delivery',
  replaced: 'Replaced',
  rejected: 'Rejected',
  cannot_replace: 'Cannot replace',
  failed_replacement_delivery: 'Replacement delivery failed',
  refunded: 'Refunded',
}

type Agent = { id: string; full_name: string }
type Action = 'approve' | 'cannot_replace' | 'assign' | 'dispatch'
type Filter = (typeof FILTERS)[number][0] | 'priority'

type ReturnRequest = {
  id: string
  order_id: string
  status: string
  return_reason: string
  customer_remarks: string | null
  store_comment: string | null
  requested_items: {
    name: string
    quantity: number
    unitPrice?: number | null
    image_url?: string | null
  }[]
  image_urls: string[]
  refund_amount: number | null
  refund_status: string | null
  replacement_eta: string | null
  deliveryPriority: {
    kind: 'soon' | 'open' | 'missed'
    startsAt: number
  } | null  
  delivery_agent_id: string | null
  delivery_agents: { full_name: string } | null
  created_at: string | null
  orders: {
    delivery_address: string | null
    addresses: {
      receiver_name: string | null
      receiver_phone: string | null
      complete_address: string | null
    } | null
  } | null
}

type ReturnList = {
  returns: ReturnRequest[]
  agents: Agent[] | null
  hasMore: boolean
  deliveryPriorityCount: number
}

type ReturnListResult = ReturnList & { filter: Filter }

type ReturnCardState = Pick<
  ReturnRequest,
  'id' | 'status' | 'replacement_eta' | 'delivery_agent_id' | 'delivery_agents' |
  'store_comment' | 'refund_amount' | 'refund_status' | 'deliveryPriority' | 'image_urls'
>

type ReturnCheck = {
  outcome: 'saved' | 'conflict' | 'uncertain'
  message: string
  action: Action
  status: string
  agentId: string | null
  targetAgentId: string | null
  targetSlot: string
  targetComment: string | null
}

type ReturnOperation = {
  action: Action | null
  checking: boolean
  check: ReturnCheck | null
}

const OPEN_RETURN_STATUSES = ['pending', 'submitted', 'approved', 'out_for_delivery']

const ACTION_PROGRESS: Record<Action, string> = {
  approve: 'Approving replacement…',
  cannot_replace: 'Saving decision…',
  assign: 'Saving assignment…',
  dispatch: 'Marking out for delivery…',
}

function matchesReturnFilter(request: ReturnRequest, filter: Filter) {
  if (filter === 'priority') return request.deliveryPriority !== null
  if (filter === 'all') return true

  const open = OPEN_RETURN_STATUSES.includes(request.status)
  return filter === 'open' ? open : !open
}

function returnActionIsVisible(saved: ReturnCardState, check: ReturnCheck) {
  switch (check.action) {
    case 'approve':
      return saved.status === 'approved' &&
        saved.replacement_eta === check.targetSlot &&
        saved.store_comment === check.targetComment
    case 'cannot_replace':
      return saved.status === 'cannot_replace' &&
        saved.store_comment === check.targetComment
    case 'assign':
      return saved.status === 'approved' &&
        saved.delivery_agent_id === check.targetAgentId
    case 'dispatch':
      return saved.status === 'out_for_delivery' &&
        saved.delivery_agent_id === null
  }
}

function returnActionCanStillApply(saved: ReturnCardState, check: ReturnCheck) {
  switch (check.action) {
    case 'approve':
    case 'cannot_replace':
      return saved.status === 'pending' || saved.status === 'submitted'
    case 'assign':
      return saved.status === 'approved' && saved.delivery_agent_id === check.agentId
    case 'dispatch':
      return saved.status === 'approved' &&
        saved.delivery_agent_id === null &&
        Boolean(saved.replacement_eta)
  }
}

function returnCheckNotice(id: string, saved: ReturnCardState | null, check: ReturnCheck) {
  const label = `Return #${id.slice(0, 8).toUpperCase()}`

  if (!saved) {
    return { message: `${label} is no longer available.`, isError: true }
  }

  if (check.outcome === 'uncertain') {
    return returnActionIsVisible(saved, check)
      ? { message: `${label} shows the requested update.`, isError: false }
      : {
          message: `${label} changed. Review its latest status and assignment before acting.`,
          isError: true,
        }
  }

  return {
    message: `${label} · ${check.message} Showing the latest saved return.`,
    isError: check.outcome === 'conflict',
  }
}

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })

const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
})

function ReturnCard({
  request, agents, operation, onSubmit, onCheck,
}: {
  request: ReturnRequest
  agents: Agent[] | null
  operation: ReturnOperation | undefined
  onSubmit: (
    request: ReturnRequest,
    action: Action,
    input: { comment: string; slot: string; agentId: string | null },
  ) => Promise<boolean>
  onCheck: (id: string) => void
}) {
  const [comment, setComment] = useState('')
  const [slot, setSlot] = useState('')
  const [agentDraft, setAgentDraft] = useState<{ value: string; basedOn: string } | null>(null)
  const busy = operation !== undefined

  const review = request.status === 'pending' || request.status === 'submitted'
  const approved = request.status === 'approved'
  const selfDelivery = request.delivery_agent_id === null
  const currentAgent = request.delivery_agent_id ?? ''
  const selectedAgent = agentDraft?.basedOn === currentAgent
    ? agentDraft.value
    : currentAgent
  const slots = getReturnSlots()
  const selectedSlot = slots.some(option => option.value === slot) ? slot : ''
  const address = request.orders?.addresses
  const phone = address?.receiver_phone
  const dial = phone?.replace(/[^\d+]/g, '')
  const refundComplete = request.status === 'refunded' || ['done', 'completed'].includes(request.refund_status ?? '')
  const refundReview = ['cannot_replace', 'failed_replacement_delivery'].includes(request.status)

  async function submit(action: Action) {
    const saved = await onSubmit(request, action, {
      comment,
      slot: selectedSlot,
      agentId: selectedAgent || null,
    })

    if (!saved) return

    if (action === 'approve' || action === 'cannot_replace') {
      setComment('')
      setSlot('')
    }

    if (action === 'assign') setAgentDraft(null)
  }

  function actionLabel(action: Action, label: string) {
    if (operation?.action !== action) return label

    return (
      <>
        <LoaderCircle size={16} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />
        {operation.checking ? 'Checking return status…' : ACTION_PROGRESS[action]}
      </>
    )
  }

  const priority = request.deliveryPriority
  const priorityLabel = priority ? {
    soon: 'Replacement due soon',
    open: 'Replacement window open',
    missed: 'Missed replacement window',
  }[priority.kind] : null

  const cardBorder = priority ? 'border-red-400' : review ? attentionClass : 'border-slate-200'
  const showActionColumn = review || approved || refundReview || refundComplete || busy
  const requestedItems = request.requested_items.map(item => ({
    ...item,
    amount: item.unitPrice != null ? item.unitPrice * item.quantity : null,
  }))
  const requestedTotal = requestedItems.length > 0 && requestedItems.every(item => item.amount != null)
    ? requestedItems.reduce((total, item) => total + (item.amount ?? 0), 0)
    : null

  return (
    <article
      className={`${cardClass} ${cardBorder}`}
      style={priority?.kind === 'missed' ? { backgroundColor: '#FFF5F4' } : undefined}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-[#202733]">
            Return #{request.id.slice(0, 8).toUpperCase()}
          </h2>
          <p className="text-xs text-[#667085]">
            Order #{request.order_id.slice(0, 8).toUpperCase()}
            {request.created_at && ` · ${dateTime.format(new Date(request.created_at))}`}
          </p>
        </div>
        <StatusPill
          status={refundComplete ? 'refunded' : request.status}
          label={refundComplete ? 'Refunded' : STATUS_LABELS[request.status] ?? request.status}
        />
      </header>

      {priorityLabel && (
        <p className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800">
          {priorityLabel}
        </p>
      )}

      <div className={`grid gap-4 ${showActionColumn ? 'lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.72fr)]' : ''}`}>
        <div className="min-w-0 space-y-3">
      <div className="space-y-1 rounded-2xl bg-[#F4F6FA] p-3 text-sm">
        <p className="text-xs font-semibold text-[#667085]">Return reason</p>
        <p className="break-words font-semibold text-slate-900">{request.return_reason}</p>
        {request.customer_remarks && (
          <p className="whitespace-pre-wrap break-words text-slate-700">{request.customer_remarks}</p>
        )}
        {request.store_comment && (
          <p className="whitespace-pre-wrap break-words text-slate-600">Store note · {request.store_comment}</p>
        )}
      </div>

          <h3 className="text-sm font-bold text-[#202733]">
            Requested products <span className="font-medium text-[#667085]">· {request.requested_items.length}</span>
          </h3>
          <div className="rounded-2xl border border-slate-200">
            <ul aria-label="Requested products" className="divide-y divide-slate-100 px-3">
              {requestedItems.map((item, index) => (
                <li key={index} className="flex flex-wrap items-center gap-2.5 py-2.5 text-sm">
                  <ItemThumbnail url={item.image_url} />

                  <div className="min-w-[90px] flex-1">
                    <p className="break-words font-semibold text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-600">
                      Qty {item.quantity}
                      {item.unitPrice != null && ` · ${money.format(item.unitPrice)} each`}
                    </p>
                  </div>

                  <span className="ml-auto shrink-0 text-right font-semibold tabular-nums text-slate-800">
                    {item.amount != null ? money.format(item.amount) : 'Amount unavailable'}
                  </span>
                </li>
              ))}
            </ul>

            {requestedTotal != null && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-3 py-2.5 text-sm">
                <span className="font-medium text-slate-600">Requested items total</span>
                <strong className="tabular-nums text-slate-900">{money.format(requestedTotal)}</strong>
              </div>
            )}
          </div>

      {request.image_urls.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="w-full text-sm font-bold text-[#202733]">Evidence</h3>
          {request.image_urls.map((url, index) => (
            <a
              key={`${url}-${index}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              <Paperclip size={14} aria-hidden="true" />
              Attachment {index + 1}
            </a>
          ))}
        </div>
      )}

      {(request.orders || request.replacement_eta || approved || request.status === 'out_for_delivery') && (
        <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50 p-3 text-sm text-slate-700">
          {request.orders && (
            <div className="flex items-start gap-2">
              <MapPin size={16} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
              <div className="min-w-0 break-words">
                {address?.receiver_name && <p className="font-semibold text-slate-900">{address.receiver_name}</p>}
                <p>{address?.complete_address || request.orders.delivery_address || 'Address unavailable'}</p>
                {dial && (
                  <a href={`tel:${dial}`} className={`${linkClass} mt-2`}>
                    <Phone size={14} aria-hidden="true" />
                    <span className="break-words">Call · {phone}</span>
                  </a>
                )}
              </div>
            </div>
          )}
          {!approved && request.replacement_eta && (
            <p className="flex items-start gap-2">
              <CalendarClock size={16} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="min-w-0 break-words">Replacement slot · {request.replacement_eta}</span>
            </p>
          )}
          {request.status === 'out_for_delivery' && (
            <p className="flex items-start gap-2">
              <Truck size={16} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="min-w-0 break-words">
                {selfDelivery ? 'Store delivery' : request.delivery_agents?.full_name || 'Assigned to an agent'}
              </span>
            </p>
          )}
        </div>
      )}

        </div>

        {showActionColumn && (
          <div className="min-w-0 space-y-3">
      {(refundReview || refundComplete) && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-sm ${
          refundComplete ? 'bg-[#ECFDF3] text-[#166534]' : 'bg-[#EFF8FF] text-[#175CD3]'
        }`}>
          <span>{refundComplete ? 'Refund recorded' : 'Refund awaiting admin processing'}</span>
          {request.refund_amount != null && (
            <strong className="tabular-nums">{money.format(request.refund_amount)}</strong>
          )}
        </div>
      )}

      {review && (
        <div className={`${actionAreaClass} grid gap-3`}>
          <h3 className="text-sm font-bold text-[#202733]">Review request</h3>
          <ReplacementSlotPicker
            slots={slots}
            value={selectedSlot}
            disabled={busy}
            onChange={setSlot}
          />
          <p className="text-xs text-slate-600">A replacement slot is required to approve.</p>
          <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
            Store comment (optional)
            <textarea
              className={fieldClass}
              rows={2}
              maxLength={500}
              value={comment}
              onChange={event => setComment(event.target.value)}
              disabled={busy}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button className={primaryClass} disabled={busy || !selectedSlot} onClick={() => void submit('approve')}>
              {actionLabel('approve', 'Approve replacement')}
            </Button>
            <Button
              variant="outline"
              className={dangerClass}
              disabled={busy}
              onClick={() => {
                if (window.confirm('Mark this request as unable to replace and calculate the refund?')) {
                  void submit('cannot_replace')
                }
              }}
            >
              {actionLabel('cannot_replace', 'Cannot replace')}
            </Button>
          </div>
        </div>
      )}

      {approved && (
        <div className={`${actionAreaClass} space-y-3`}>
          <div>
            <h3 className="text-sm font-bold text-[#202733]">Arrange replacement delivery</h3>
            <p className="text-xs text-slate-600">
              {request.replacement_eta}
              {' · '}
              {selfDelivery
                ? 'Store delivery'
                : request.delivery_agents?.full_name ||
                  agents?.find(agent => agent.id === request.delivery_agent_id)?.full_name ||
                  'Assigned to an agent'}
            </p>
          </div>          
          {agents === null ? (
            <p className={errorClass}>Delivery agents could not be loaded. Refresh to try again.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <DeliveryAgentPicker
                agents={agents}
                currentAgent={currentAgent}
                value={selectedAgent}
                disabled={busy}
                onChange={value => setAgentDraft({ value, basedOn: currentAgent })}
              />
              <Button
                variant="outline"
                className={secondaryClass}
                disabled={busy || selectedAgent === currentAgent ||
                  (selectedAgent !== '' && !agents.some(agent => agent.id === selectedAgent))}
                onClick={() => void submit('assign')}
              >
                {actionLabel('assign', 'Save assignment')}
              </Button>
            </div>
          )}
          {selfDelivery && (
            <Button
              className={primaryClass}
              disabled={busy || !request.replacement_eta || selectedAgent !== currentAgent}
              onClick={() => void submit('dispatch')}
            >
              {operation?.action !== 'dispatch' && <Truck size={16} aria-hidden="true" />}
              {actionLabel('dispatch', 'Mark out for delivery')}
            </Button>
          )}
        </div>
      )}

      <span role="status" className="sr-only">
        {operation?.checking
          ? 'Checking return status…'
          : operation?.action ? ACTION_PROGRESS[operation.action] : ''}
      </span>
      {operation?.check && !operation.action && (
        <div className="space-y-2">
          <p className={errorClass} role="alert">{operation.check.message}</p>
          <Button
            type="button"
            variant="outline"
            className={secondaryClass}
            disabled={operation.checking}
            onClick={() => onCheck(request.id)}
          >
            {operation.checking ? 'Checking return status…' : 'Check return status'}
          </Button>
        </div>
      )}
          </div>
        )}
      </div>
    </article>
  )
}

export default function ReturnsPanel({
  active,
  storeId,
  pendingCount,
  onRefreshCounts,
}: {
  active: boolean
  storeId: string | null
  pendingCount: number | null
  onRefreshCounts: () => void
}) {
  const [supabase] = useState(createClient)
  const [filter, setFilter] = useState<Filter>('open')
  const initialFilterResolved = useRef(false)
  const [page, setPage] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<ReturnListResult | null>(null)
  const [deliveryPriorityCount, setDeliveryPriorityCount] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ message: string; isError: boolean } | null>(null)
  const operations = useRef(new Map<string, ReturnOperation>())
  const [visibleOperations, setVisibleOperations] = useState(operations.current)
  const listRequest = useRef<AbortController | null>(null)
  const refreshTimer = useRef<number | null>(null)

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== null) return

    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null
      setRefresh(value => value + 1)
    }, 350)
  }, [])

  useEffect(() => () => {
    if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current)
    refreshTimer.current = null
  }, [])

  const setOperation = useCallback((id: string, operation: ReturnOperation | null) => {
    const next = new Map(operations.current)
    if (operation) next.set(id, operation)
    else next.delete(id)

    operations.current = next
    setVisibleOperations(next)
  }, [])

  function patchReturn(id: string, saved: ReturnCardState | null) {
    listRequest.current?.abort()

    setResult(previous => {
      if (!previous) return previous

      return {
        ...previous,
        returns: previous.returns.flatMap(request => {
          if (request.id !== id) return [request]
          if (!saved) return []

          const updated: ReturnRequest = {
            ...request,
            ...saved,
            orders: OPEN_RETURN_STATUSES.includes(saved.status) ? request.orders : null,
          }

          return matchesReturnFilter(updated, previous.filter) ? [updated] : []
        }),
      }
    })

    scheduleRefresh()
    onRefreshCounts()
  }

  async function checkReturn(id: string, check: ReturnCheck) {
    const operation = operations.current.get(id)
    if (operation?.checking) return

    setOperation(id, { action: operation?.action ?? null, checking: true, check })

    try {
      const response = await fetch(`${ENDPOINT}?returnId=${encodeURIComponent(id)}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      })
      const payload = await response.json()
      const missing = response.status === 404 && payload.returnRequest === null
      if (!missing && (!response.ok || payload.returnRequest?.id !== id)) {
        throw new Error('Unable to check the return.')
      }

      const saved: ReturnCardState | null = missing ? null : payload.returnRequest

      if (
        check.outcome === 'uncertain' &&
        saved &&
        !returnActionIsVisible(saved, check) &&
        returnActionCanStillApply(saved, check)
      ) {
        setOperation(id, {
          action: null,
          checking: false,
          check: {
            ...check,
            message: 'The first action may still finish. Check return status again shortly.',
          },
        })
        scheduleRefresh()
        return
      }

      patchReturn(id, saved)
      setOperation(id, null)
      setNotice(returnCheckNotice(id, saved, check))
    } catch {
      setOperation(id, {
        action: null,
        checking: false,
        check: {
          ...check,
          message: 'Could not check the return status. Check your connection and try again.',
        },
      })
      scheduleRefresh()
    }
  }

  async function submitReturn(
    request: ReturnRequest,
    action: Action,
    input: { comment: string; slot: string; agentId: string | null },
  ): Promise<boolean> {
    if (operations.current.has(request.id)) return false

    setOperation(request.id, { action, checking: false, check: null })
    setNotice(null)

    const before = {
      action,
      status: request.status,
      agentId: request.delivery_agent_id,
      targetAgentId: input.agentId,
      targetSlot: input.slot,
      targetComment: input.comment.trim() || null,
    }

    const uncertain: ReturnCheck = {
      ...before,
      outcome: 'uncertain',
      message: 'The action response could not be confirmed.',
    }

    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnId: request.id, action, ...input }),
        signal: AbortSignal.timeout(15_000),
      })
      const payload = await response.json()

      if (response.ok && payload.returnRequest?.id === request.id) {
        const saved: ReturnCardState = payload.returnRequest
        patchReturn(request.id, saved)
        setOperation(request.id, null)
        setNotice({
          message: `Return #${request.id.slice(0, 8).toUpperCase()} · ${
            action === 'assign' ? 'Assignment saved' : STATUS_LABELS[saved.status] ?? 'Updated'
          }`,
          isError: false,
        })
        return true
      }

      if (response.ok) {
        await checkReturn(request.id, {
          ...before,
          outcome: 'saved',
          message: 'The action was saved.',
        })
        return true
      }

      if (response.status === 409 || response.status === 404) {
        await checkReturn(request.id, {
          ...before,
          outcome: 'conflict',
          message: payload.error || 'The return changed.',
        })
        return false
      }

      if (response.status === 408 || response.status >= 500) {
        await checkReturn(request.id, uncertain)
        return false
      }

      setOperation(request.id, null)
      setNotice({
        message: payload.error || 'Unable to update the return.',
        isError: true,
      })
      return false
    } catch {
      await checkReturn(request.id, uncertain)
      return false
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    listRequest.current = controller

    async function load() {
      try {
        const response = await fetch(`${ENDPOINT}?filter=${filter}&page=${page}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Unable to load returns.')
        if (controller.signal.aborted) return

        setDeliveryPriorityCount(payload.deliveryPriorityCount ?? 0)
        setError('')

        if (!initialFilterResolved.current) {
          initialFilterResolved.current = true

          if (filter === 'open' && page === 0 && payload.returns.length === 0) {
            setFilter('all')
            return
          }
        }

        const loaded: ReturnList = payload
        setResult({ ...loaded, filter })

        for (const saved of loaded.returns) {
          const operation = operations.current.get(saved.id)
          const check = operation?.check
          if (!operation || operation.action || operation.checking || !check) continue

          if (
            check.outcome === 'uncertain' &&
            !returnActionIsVisible(saved, check) &&
            returnActionCanStillApply(saved, check)
          ) continue

          setOperation(saved.id, null)
          setNotice(returnCheckNotice(saved.id, saved, check))
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Unable to load returns.')
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [filter, page, refresh, storeId, setOperation])

  useEffect(() => {
    if (!active) return

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        scheduleRefresh()
      }
    }, 15_000)

    return () => window.clearInterval(timer)
  }, [active, scheduleRefresh])

  useEffect(() => {
    if (!storeId) return

    const channel = supabase.channel(`partner-returns-${storeId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'returns',
        filter: `store_id=eq.${storeId}`,
      }, scheduleRefresh)
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [storeId, supabase, scheduleRefresh])

  function refreshReturns() {
    scheduleRefresh()
    onRefreshCounts()
  }

  function checkPendingReturn(id: string) {
    const check = operations.current.get(id)?.check
    if (check) void checkReturn(id, check)
  }

  const displayedIds = new Set(result?.returns.map(request => request.id))
  const checksOutsideList = [...visibleOperations.entries()].filter(([id, operation]) =>
    operation.check && !operation.action && !displayedIds.has(id),
  )

  function goToPage(nextPage: number) {
    setResult(null)
    setError('')
    setPage(nextPage)
  }

  function changeFilter(nextFilter: Filter) {
    initialFilterResolved.current = true
    if (filter === nextFilter) return

    goToPage(0)
    setFilter(nextFilter)
  }
    
  return (
    <section aria-label="Return requests" className="space-y-4">
      <div className={queueToolbarClass}>
        <div role="group" aria-label="Filter returns" className="flex flex-wrap gap-1">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => changeFilter(value)}
              className={`${queueFilterClass} inline-flex items-center gap-2 ${
                value === 'open' && (pendingCount ?? 0) > 0
                  ? queueFilterAttentionClass
                  : filter === value
                    ? queueFilterActiveClass
                    : queueFilterIdleClass
              }`}
            >
              {label}
              {value === 'open' && (
                <PendingCountBadge
                  count={pendingCount}
                  label="returns in progress"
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
              label="priority replacements"
            />
          </button>

          <Button variant="outline" className={secondaryClass} onClick={refreshReturns}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {notice && (
        <p
          role={notice.isError ? 'alert' : 'status'}
          className={notice.isError
            ? errorClass
            : 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700'}
        >
          {notice.message}
        </p>
      )}

      {checksOutsideList.map(([id, operation]) => (
        <div key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-white px-3 py-2">
          <div>
            <p className="text-sm font-semibold text-slate-800">
              Return #{id.slice(0, 8).toUpperCase()}
            </p>
            <p className="text-sm text-slate-600" role="status">
              {operation.check?.message}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className={secondaryClass}
            disabled={operation.checking}
            onClick={() => checkPendingReturn(id)}
          >
            {operation.checking ? 'Checking return status…' : 'Check return status'}
          </Button>
        </div>
      ))}
      
      {error && <p role="alert" className={errorClass}>{error}</p>}
      {!result && !error && <OrderQueueSkeleton kind="returns" />}
      {result?.returns.length === 0 && !error && <QueueFeedback kind="returns" />}

      {!!result?.returns.length && (
        <div className="grid gap-3">
          {result.returns.map(request => (
          <ReturnCard
            key={request.id}
            request={request}
            agents={result.agents}
            operation={visibleOperations.get(request.id)}
            onSubmit={submitReturn}
            onCheck={checkPendingReturn}
          />
          ))}
        </div>
      )}

      {(page > 0 || result?.hasMore) && (
        <nav aria-label="Return pages" className="flex flex-wrap items-center justify-end gap-3">
          <Button variant="outline" className={secondaryClass} disabled={page === 0} onClick={() => goToPage(page - 1)}>
            Previous
          </Button>
          <span className="text-sm font-semibold tabular-nums text-slate-700">Page {page + 1}</span>
          <Button variant="outline" className={secondaryClass} disabled={!result?.hasMore} onClick={() => goToPage(page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </section>
  )
}