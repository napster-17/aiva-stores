//aiva-stores/src/app/api/partners/online-orders/route.ts
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getOrderProductImages } from '@/lib/partners/order-product-images'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 20
const ACTIVE_STATUSES = ['pending', 'accepted', 'out_for_delivery']
const DELIVERY_PRIORITY_STATUSES = ['accepted', 'out_for_delivery']

const PRIORITY_SCAN_BATCH_SIZE = 200
const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
const IST_OFFSET_MS = 330 * MINUTE_MS
const DELIVERY_LOOKAHEAD_MS = 3 * 60 * MINUTE_MS

type DeliveryPriorityOrder = {
  status: string | null
  created_at: string | null
  slot_time: string | null
  slot_type: string | null
  instant_delivery: boolean | null
}

function parseSlotClock(value: string) {
  const match = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i.exec(value.trim())
  if (!match) return null

  const hour = Number(match[1])
  if (hour < 1 || hour > 12) return null

  return (hour % 12) * 60 + Number(match[2]) +
    (match[3].toUpperCase() === 'PM' ? 720 : 0)
}

function getDeliveryPriority(order: DeliveryPriorityOrder, now: number) {
  if (!order.status || !DELIVERY_PRIORITY_STATUSES.includes(order.status)) return null

  if (order.instant_delivery || order.slot_type === 'instant') {
    return { kind: 'instant', startsAt: null } as const
  }

  const parts = order.slot_time?.split(/[-–—]/)
  const placedAt = order.created_at ? Date.parse(order.created_at) : NaN

  if (parts?.length !== 2 || !Number.isFinite(placedAt)) {
    return { kind: 'unknown', startsAt: null } as const
  }

  const start = parseSlotClock(parts[0])
  const end = parseSlotClock(parts[1])

  if (start === null || end === null || start === end) {
    return { kind: 'unknown', startsAt: null } as const
  }

  const placedDayStart = Math.floor((placedAt + IST_OFFSET_MS) / DAY_MS) *
    DAY_MS - IST_OFFSET_MS

  let startsAt = placedDayStart + start * MINUTE_MS
  if (placedAt > startsAt) startsAt += DAY_MS

  const durationMinutes = end > start ? end - start : 1440 - start + end
  const endsAt = startsAt + durationMinutes * MINUTE_MS

  if (now >= endsAt) return { kind: 'missed', startsAt } as const
  if (now >= startsAt) return { kind: 'open', startsAt } as const
  if (startsAt - now <= DELIVERY_LOOKAHEAD_MS) {
    return { kind: 'soon', startsAt } as const
  }

  return null
}

const ORDER_ACTIONS = ['accept', 'reject', 'dispatch', 'assign']
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const FILTERS: Record<string, string[]> = {
  active: ACTIVE_STATUSES,
  priority: DELIVERY_PRIORITY_STATUSES,
  delivered: ['delivered'],
  unsuccessful: ['rejected', 'failed'],
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

function createOrdersRouteClient() {
  return createRouteHandlerClient({ cookies })
}

async function readOrderCardState(
  supabase: ReturnType<typeof createOrdersRouteClient>,
  storeId: string,
  orderId: string,
) {
  const { data: row, error } = await supabase
    .from('orders')
    .select(`
      id, status, created_at, accepted_at, out_for_delivery_at,
      delivered_at, rejected_at, cancelled_at, failed_delivery_at,
      payment_status, slot_time, slot_type, instant_delivery,
      delivery_address, delivery_lat, delivery_lng, delivery_agent_id,
      profiles:profiles!orders_customer_id_fkey(full_name),
      addresses:addresses!orders_address_id_fkey(receiver_name, receiver_phone),
      delivery_agents:delivery_agents!orders_delivery_agent_id_fkey(full_name)
    `)
    .eq('store_id', storeId)
    .eq('id', orderId)
    .maybeSingle()

  if (error) throw error
  if (!row) return null

  const contactable = row.status === 'accepted' || row.status === 'out_for_delivery'
  const pending = row.status === 'pending'
  const showAddress = contactable || pending

  return {
    ...row,
    deliveryPriority: getDeliveryPriority(row, Date.now()),
    profiles: showAddress ? row.profiles : null,
    addresses: contactable
      ? row.addresses
      : pending && row.addresses
        ? { ...row.addresses, receiver_phone: null }
        : null,
    delivery_address: showAddress ? row.delivery_address : null,
    delivery_lat: showAddress ? row.delivery_lat : null,
    delivery_lng: showAddress ? row.delivery_lng : null,
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const orderId = params.get('orderId')
  const filter = params.get('filter') ?? 'active'
  const page = Number(params.get('page') ?? '0')

  if (orderId !== null && !UUID.test(orderId)) {
    return json({ error: 'Invalid order ID.' }, 400)
  }

  if (
    (filter !== 'all' && !Object.hasOwn(FILTERS, filter)) ||
    !Number.isSafeInteger(page) ||
    page < 0 ||
    page > 10_000
  ) {
    return json({ error: 'Invalid order filter or page.' }, 400)
  }

  try {
    const supabase = createOrdersRouteClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError || !user) {
      return json({ error: 'Please sign in to view orders.' }, 401)
    }

    const { data: store, error: storeError } = await supabase
      .from('store_profiles')
      .select('id')
      .eq('id', user.id)
      .maybeSingle()

    if (storeError) throw storeError
    if (!store) return json({ error: 'Partner account required.' }, 403)

    if (orderId !== null) {
      const order = await readOrderCardState(supabase, store.id, orderId)
      return order
        ? json({ order })
        : json({ order: null, error: 'Order not found.' }, 404)
    }

    const now = Date.now()
    const cutoff = new Date(now - 30 * DAY_MS).toISOString()

    async function loadPendingCounts(storeId: string) {
      const [pendingOrders, pendingReturns] = await Promise.all([
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('store_id', storeId)
          .in('status', ACTIVE_STATUSES)
          .gte('created_at', cutoff),
        supabase
          .from('returns')
          .select('id, orders!inner(id)', { count: 'exact', head: true })
          .eq('store_id', storeId)
          .eq('orders.store_id', storeId)
          // Keep these aligned with OPEN_STATUSES in ./returns/route.ts.
          .in('status', ['pending', 'submitted', 'approved', 'out_for_delivery']),
      ])

      if (pendingOrders.error) {
        console.error('Partner pending order count failed', pendingOrders.error)
      }

      if (pendingReturns.error) {
        console.error('Partner pending return count failed', pendingReturns.error)
      }

      return {
        orders: pendingOrders.error ? null : pendingOrders.count,
        returns: pendingReturns.error ? null : pendingReturns.count,
      }
    }

    if (params.get('countsOnly') === '1') {
      return json({ storeId: store.id, pendingCounts: await loadPendingCounts(store.id) })
    }

    const priorityMatches: { id: string; rank: number; time: number }[] = []

    for (let start = 0; ; start += PRIORITY_SCAN_BATCH_SIZE) {
      const { data: candidates, error: candidatesError } = await supabase
        .from('orders')
        .select('id, status, created_at, slot_time, slot_type, instant_delivery')
        .eq('store_id', store.id)
        .in('status', DELIVERY_PRIORITY_STATUSES)
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(start, start + PRIORITY_SCAN_BATCH_SIZE - 1)

      if (candidatesError) throw candidatesError
      if (!candidates?.length) break

      for (const candidate of candidates) {
        const priority = getDeliveryPriority(candidate, now)

        switch (priority?.kind) {
          case 'missed':
          case 'instant':
          case 'open':
          case 'soon': {
            const rank = { missed: 0, instant: 1, open: 2, soon: 3 }
            priorityMatches.push({
              id: candidate.id,
              rank: rank[priority.kind],
              time: priority.startsAt ?? Date.parse(candidate.created_at),
            })
            break
          }
        }
      }

      if (candidates.length < PRIORITY_SCAN_BATCH_SIZE) break
    }

    const offset = page * PAGE_SIZE
    const priorityPageIds = filter === 'priority'
      ? priorityMatches
          .sort((a, b) => a.rank - b.rank || a.time - b.time || a.id.localeCompare(b.id))
          .slice(offset, offset + PAGE_SIZE)
          .map(match => match.id)
      : []

    let query = supabase
      .from('orders')
      .select(`
        id, store_id, customer_id, status, created_at, accepted_at, out_for_delivery_at,
        delivered_at, rejected_at, cancelled_at, failed_delivery_at,
        total_amount, item_value_total, customer_platform_fee,
        customer_convenience_fee, instant_fee, instant_delivery,
        payment_method, payment_status, slot_type, slot_time,
        delivery_address, delivery_lat, delivery_lng, delivery_agent_id,
        order_items(id, product_id, name, quantity, price, original_price,
          unit, unit_type, unit_value, unit_metric),
        profiles:profiles!orders_customer_id_fkey(full_name),
        addresses:addresses!orders_address_id_fkey(receiver_name, receiver_phone),
        delivery_agents:delivery_agents!orders_delivery_agent_id_fkey(full_name)
      `)
      .eq('store_id', store.id)
      .gte('created_at', cutoff)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })

    if (filter !== 'all') query = query.in('status', FILTERS[filter])

    // Skip the detail query for an empty priority page.
    const { data, error } = filter === 'priority'
      ? priorityPageIds.length > 0
        ? await query.in('id', priorityPageIds)
        : { data: [], error: null }
      : await query.range(offset, offset + PAGE_SIZE)

    if (error) throw error

    const rows = data ?? []
    const rowsById = new Map(rows.map(row => [row.id, row]))
    const pageOrders = filter === 'priority'
      ? priorityPageIds.flatMap(id => {
          const row = rowsById.get(id)
          return row ? [row] : []
        })
      : rows.slice(0, PAGE_SIZE)
    const productImages = await getOrderProductImages(
      supabase,
      store.id,
      pageOrders.flatMap(order => order.order_items.map(item => item.product_id)),
    )

    const orders = await Promise.all(pageOrders.map(async row => {
      const { customer_id: customerId, ...orderFields } = row
      const chatAvailable = row.status === 'accepted' || row.status === 'out_for_delivery'
      let unreadChatCount: number | null = 0

      if (chatAvailable && customerId) {
        const { count, error: unreadError } = await supabase
          .from('order_chats')
          .select('id', { count: 'exact', head: true })
          .eq('order_id', row.id)
          .eq('sender_id', customerId)
          .is('read_at', null)

        if (unreadError) {
          console.error('Partner unread chat count failed', {
            orderId: row.id,
            error: unreadError,
          })
        }

        unreadChatCount = unreadError ? null : count
      }

      const order = {
        ...orderFields,
        unreadChatCount,
        deliveryPriority: getDeliveryPriority(row, now),
        order_items: row.order_items.map(item => ({
          ...item,
          image_url: productImages.get(item.product_id) ?? null,
        })),
      }
      if (order.status === 'accepted' || order.status === 'out_for_delivery') {
        return order
      }

      if (order.status === 'pending') {
        return {
          ...order,
          addresses: order.addresses
            ? { ...order.addresses, receiver_phone: null }
            : null,
        }
      }

      return {
        ...order,
        profiles: null,
        addresses: null,
        delivery_address: null,
        delivery_lat: null,
        delivery_lng: null,
      }
    }))

    const { data: agents, error: agentsError } = await supabase
      .from('delivery_agents')
      .select('id, full_name')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('full_name')

    if (agentsError) console.error('Partner delivery agents fetch failed', agentsError)

    return json({
      storeId: store.id,
      orders,
      hasMore: filter === 'priority'
        ? offset + PAGE_SIZE < priorityMatches.length
        : rows.length > PAGE_SIZE,
      deliveryPriorityCount: priorityMatches.length,
      agents: agentsError ? null : agents ?? [],
      pendingCounts: await loadPendingCounts(store.id),
    })
  } catch (error) {
    console.error('Partner online orders fetch failed', error)
    return json({ error: 'Unable to load online orders.' }, 500)
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const { orderId, action, agentId } = body ?? {}

  if (
    typeof orderId !== 'string' ||
    !UUID.test(orderId) ||
    typeof action !== 'string' ||
    !ORDER_ACTIONS.includes(action) ||
    (action === 'assign' &&
      agentId !== null &&
      (typeof agentId !== 'string' || !UUID.test(agentId)))
  ) {
    return json({ error: 'Invalid order action.' }, 400)
  }

  try {
    const supabase = createOrdersRouteClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError || !user) {
      return json({ error: 'Please sign in to manage orders.' }, 401)
    }

    const { data: store, error: storeError } = await supabase
      .from('store_profiles')
      .select('id')
      .eq('id', user.id)
      .maybeSingle()

    if (storeError) throw storeError
    if (!store) return json({ error: 'Partner account required.' }, 403)

    const { data: status, error } = await supabase.rpc('manage_online_order', {
      p_order_id: orderId,
      p_action: action,
      p_agent_id: action === 'assign' ? agentId : null,
    })

    if (error) {
      if (error.code === 'PT409') return json({ error: error.message }, 409)
      if (error.code === 'P0002') return json({ error: 'Order not found.' }, 404)
      if (error.code === '42501') return json({ error: 'Order action unavailable.' }, 403)
      throw error
    }

    try {
      const order = await readOrderCardState(supabase, store.id, orderId)
      return json({ status, order })
    } catch (readError) {
      console.error('Partner order action saved but card read failed', readError)
      return json({ status })
    }
  } catch (error) {
    console.error('Partner online order action failed', error)
    return json({ error: 'Unable to update the order. Refresh and check its status.' }, 500)
  }
}