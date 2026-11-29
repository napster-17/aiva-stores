//src/app/api/partners/online-orders/returns/route.ts
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getReturnSlots } from '@/lib/partners/return-slots'
import { getOrderProductImages } from '@/lib/partners/order-product-images'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PAGE_SIZE = 20
const OPEN_STATUSES = ['pending', 'submitted', 'approved', 'out_for_delivery']
const PRIORITY_STATUSES = ['approved', 'out_for_delivery']
const PRIORITY_SCAN_BATCH_SIZE = 200
const PRIORITY_LOOKAHEAD_MS = 3 * 60 * 60 * 1000

function getReplacementPriority(slot: string | null, now: number) {
  const match = slot?.trim().match(
    /^(\d{4}-\d{2}-\d{2})\s+(1[0-2]|[1-9])\s*[-–—]\s*(1[0-2]|[1-9])\s*(AM|PM)$/i,
  )
  if (!match) return null

  const [, date, startLabel, endLabel, period] = match
  const calendarDate = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(calendarDate.getTime()) ||
      calendarDate.toISOString().slice(0, 10) !== date) {
    return null
  }

  // The slot picker writes one-hour windows and prints AM/PM for the end hour.
  const endHour = Number(endLabel) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0)
  const startHour = endHour - 1
  if (startHour < 0 || (startHour % 12 || 12) !== Number(startLabel)) return null

  const midnightIst = Date.parse(`${date}T00:00:00+05:30`)
  const startsAt = midnightIst + startHour * 60 * 60 * 1000
  const endsAt = midnightIst + endHour * 60 * 60 * 1000

  if (now >= endsAt) return { kind: 'missed', startsAt } as const
  if (now >= startsAt) return { kind: 'open', startsAt } as const
  if (startsAt - now <= PRIORITY_LOOKAHEAD_MS) return { kind: 'soon', startsAt } as const

  return null
}
const ACTIONS = ['approve', 'cannot_replace', 'assign', 'dispatch', 'complete', 'fail']
const PROOF_BUCKET = 'failed-delivery-proofs'

class ReturnError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

function errorResponse(error: unknown) {
  if (error instanceof ReturnError) return json({ error: error.message }, error.status)
  console.error('Partner return request failed', error)
  return json({ error: 'Unable to process the request. Refresh and check the latest status.' }, 500)
}

async function requirePartner() {
  const supabase = createRouteHandlerClient({ cookies })
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new ReturnError('Please sign in.', 401)

  const { data: store, error } = await supabase
    .from('store_profiles')
    .select('id')
    .eq('id', user.id)
    .maybeSingle()

  if (error) throw error
  if (!store) throw new ReturnError('Partner account required.', 403)
  return { supabase, storeId: user.id }
}

function asArray(value: unknown): unknown[] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return []
    }
  }
  return Array.isArray(value) ? value : []
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function firstRelatedRow<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null
}

function isProofUrl(value: unknown, returnId: string) {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (typeof value !== 'string' || !projectUrl) return false

  try {
    const url = new URL(value)
    const prefix = `/storage/v1/object/public/${PROOF_BUCKET}/${PROOF_BUCKET}/${returnId}/`
    return url.protocol === 'https:' &&
      url.origin === new URL(projectUrl).origin &&
      url.pathname.startsWith(prefix) &&
      /^[a-f0-9-]+\.(jpg|png|webp|mp4|mov)$/i.test(url.pathname.slice(prefix.length)) &&
      !url.search &&
      !url.hash
  } catch {
    return false
  }
}

type SavedItem = {
  id: string
  quantity: number
  price: number
  original_price: number | null
}

type RefundOrder = {
  total_amount: number
  item_value_total: number | null
  instant_fee: number | null
  customer_platform_fee: number | null
  customer_convenience_fee: number | null
  order_items: SavedItem[]
}

function calculateRefund(order: RefundOrder, rawRequestedItems: unknown) {
  const requested = asArray(rawRequestedItems)
  const purchased = new Map(order.order_items.map(item => [item.id, item]))
  const quantities = new Map<string, number>()
  let itemsTotal = 0
  let returnedOriginalTotal = 0

  for (const request of requested) {
    if (!isRecord(request) || typeof request.order_item_id !== 'string') {
      throw new ReturnError('A requested item could not be verified.', 409)
    }

    const item = purchased.get(request.order_item_id)
    const quantity = Number(request.quantity)

    if (
      !item ||
      quantities.has(item.id) ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > Number(item.quantity)
    ) {
      throw new ReturnError('A requested quantity does not match the original order.', 409)
    }

    quantities.set(item.id, quantity)
    itemsTotal += Number(item.price) * quantity
    returnedOriginalTotal += Number(item.original_price ?? item.price) * quantity
  }

  if (quantities.size === 0) throw new ReturnError('The return has no valid items.', 409)

  const full = order.order_items.every(item => quantities.get(item.id) === Number(item.quantity))
  const originalTotal = order.order_items.reduce(
    (sum, item) => sum + Number(item.original_price ?? item.price) * Number(item.quantity),
    0,
  )
  const savedItemsTotal = Number(order.item_value_total ?? 0)
  const discount = originalTotal - savedItemsTotal
  const total = full ? Number(order.total_amount) : itemsTotal

  if (!Number.isFinite(total) || total < 0) {
    throw new ReturnError('The saved order prices need review before calculating a refund.', 409)
  }

  return {
    items_total: full ? savedItemsTotal : itemsTotal,
    delivery_fee: full ? Number(order.instant_fee ?? 0) : 0,
    platform_fee: full ? Number(order.customer_platform_fee ?? 0) : 0,
    convenience_fee: full ? Number(order.customer_convenience_fee ?? 0) : 0,
    store_discount: full ? discount : originalTotal > 0
      ? returnedOriginalTotal / originalTotal * discount
      : 0,
    is_full_return: full,
    total_refund: total,
  }
}

const RETURN_ACTION_FIELDS = `
  id, status, replacement_eta, delivery_agent_id, store_comment,
  refund_amount, refund_status, image_urls,
  delivery_agents!returns_delivery_agent_id_fkey(full_name)
` as const

function savedReturnCard<T extends {
  id: string
  status: string
  replacement_eta: string | null
  image_urls: unknown
}>(row: T) {
  return {
    ...row,
    deliveryPriority: PRIORITY_STATUSES.includes(row.status)
      ? getReplacementPriority(row.replacement_eta, Date.now())
      : null,
    image_urls: asArray(row.image_urls).filter((value): value is string =>
      typeof value === 'string' && value.startsWith('https://'),
    ),
  }
}

export async function GET(request: Request) {
  try {
    const { supabase, storeId } = await requirePartner()
    const params = new URL(request.url).searchParams
    const returnId = params.get('returnId')

    if (returnId !== null) {
      if (!UUID.test(returnId)) {
        throw new ReturnError('Invalid return ID.', 400)
      }

      const { data: row, error } = await supabase
        .from('returns')
        .select(`${RETURN_ACTION_FIELDS}, orders!inner(id)`)
        .eq('id', returnId)
        .eq('store_id', storeId)
        .eq('orders.store_id', storeId)
        .maybeSingle()

      if (error) throw error
      if (!row) {
        return json({ returnRequest: null, error: 'Return request not found.' }, 404)
      }

      const { orders: originalOrder, ...card } = row
      if (!originalOrder) {
        return json({ returnRequest: null, error: 'Return request not found.' }, 404)
      }

      return json({ returnRequest: savedReturnCard(card) })
    }

    const filter = params.get('filter') ?? 'open'
    const page = Number(params.get('page') ?? 0)

    if (!['open', 'closed', 'all', 'priority'].includes(filter) ||
        !Number.isSafeInteger(page) || page < 0 || page > 10_000) {
      throw new ReturnError('Invalid return filter or page.', 400)
    }

    const now = Date.now()
    const offset = page * PAGE_SIZE
    const priorityById = new Map<
      string,
      NonNullable<ReturnType<typeof getReplacementPriority>>
    >()

    for (let start = 0; ; start += PRIORITY_SCAN_BATCH_SIZE) {
      const { data: candidates, error: scanError } = await supabase
        .from('returns')
        .select('id, replacement_eta, orders!inner(id)')
        .eq('store_id', storeId)
        .eq('orders.store_id', storeId)
        .in('status', PRIORITY_STATUSES)
        .not('replacement_eta', 'is', null)
        .order('id', { ascending: true })
        .range(start, start + PRIORITY_SCAN_BATCH_SIZE - 1)

      if (scanError) throw scanError

      for (const candidate of candidates ?? []) {
        const priority = getReplacementPriority(candidate.replacement_eta, now)
        if (priority) priorityById.set(candidate.id, priority)
      }

      if (!candidates || candidates.length < PRIORITY_SCAN_BATCH_SIZE) break
    }

    const rank = { missed: 0, open: 1, soon: 2 }
    const priorityPageIds = filter === 'priority'
      ? [...priorityById.entries()]
          .sort(([idA, a], [idB, b]) =>
            rank[a.kind] - rank[b.kind] ||
            a.startsAt - b.startsAt ||
            idA.localeCompare(idB),
          )
          .slice(offset, offset + PAGE_SIZE)
          .map(([id]) => id)
      : []

    let query = supabase
      .from('returns')
      .select(`
        id, order_id, status, return_reason, customer_remarks, store_comment,
        requested_items, image_urls, refund_amount, refund_status,
        replacement_eta, delivery_agent_id, created_at,
        orders!inner (
          delivery_address,
          addresses!orders_address_id_fkey(receiver_name, receiver_phone, complete_address),
          order_items(id, product_id, price)
        ),
        delivery_agents!returns_delivery_agent_id_fkey(full_name)
      `)
      .eq('store_id', storeId)
      .eq('orders.store_id', storeId)
      .order('created_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })

    if (filter === 'open') query = query.in('status', OPEN_STATUSES)
    if (filter === 'closed') query = query.not('status', 'in', `(${OPEN_STATUSES.join(',')})`)

    const listRequest = filter === 'priority'
      ? priorityPageIds.length > 0
        ? query.in('status', PRIORITY_STATUSES).in('id', priorityPageIds)
        : Promise.resolve({ data: [], error: null })
      : query.range(offset, offset + PAGE_SIZE)

    const [returnsResult, agentsResult] = await Promise.all([
      listRequest,
      supabase.from('delivery_agents')
        .select('id, full_name')
        .eq('store_id', storeId)
        .eq('is_active', true)
        .order('full_name'),
    ])

    if (returnsResult.error) throw returnsResult.error
    if (agentsResult.error) console.error('Return agents fetch failed', agentsResult.error)

    const rows = returnsResult.data ?? []
    const rowsById = new Map(rows.map(row => [row.id, row]))
    const pageRows = filter === 'priority'
      ? priorityPageIds.flatMap(id => {
          const row = rowsById.get(id)
          return row && getReplacementPriority(row.replacement_eta, now) ? [row] : []
        })
      : rows.slice(0, PAGE_SIZE)

    const preparedReturns = pageRows.map(row => {
      const order = firstRelatedRow(row.orders)
      const orderItemsById = new Map(
        (order?.order_items ?? []).map(item => [item.id, item] as const),
      )

      const requestedItems = asArray(row.requested_items).filter(isRecord).map(item => {
        const originalItem = typeof item.order_item_id === 'string'
          ? orderItemsById.get(item.order_item_id)
          : undefined

        const rawPrice: unknown = originalItem?.price
        const unitPrice = typeof rawPrice === 'number' ||
          (typeof rawPrice === 'string' && rawPrice.trim() !== '')
          ? Number(rawPrice)
          : NaN

        return {
          name: typeof item.name === 'string' ? item.name : 'Item',
          quantity: Number(item.quantity) || 0,
          unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : null,
          productId: typeof originalItem?.product_id === 'string'
            ? originalItem.product_id
            : undefined,
        }
      })

      return { row, order, requestedItems }
    })

    const productImages = await getOrderProductImages(
      supabase,
      storeId,
      preparedReturns.flatMap(({ requestedItems }) =>
        requestedItems.flatMap(item => item.productId ? [item.productId] : []),
      ),
    )

    const returns = preparedReturns.map(({ row, order, requestedItems }) => ({
      ...row,
      deliveryPriority: PRIORITY_STATUSES.includes(row.status)
        ? getReplacementPriority(row.replacement_eta, now)
        : null,
      orders: OPEN_STATUSES.includes(row.status) && order
        ? {
            delivery_address: order.delivery_address,
            addresses: firstRelatedRow(order.addresses),
          }
        : null,
      requested_items: requestedItems.map(({ productId, ...item }) => ({
        ...item,
        image_url: productId ? productImages.get(productId) ?? null : null,
      })),
      image_urls: asArray(row.image_urls).filter((value): value is string =>
        typeof value === 'string' && value.startsWith('https://')),
    }))

    return json({
      returns,
      agents: agentsResult.error ? null : agentsResult.data ?? [],
      deliveryPriorityCount: priorityById.size,
      hasMore: filter === 'priority'
        ? offset + PAGE_SIZE < priorityById.size
        : rows.length > PAGE_SIZE,
    })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!isRecord(body)) throw new ReturnError('Invalid return action.', 400)

    const { returnId, action, agentId, slot, proofUrls } = body
    const comment = typeof body.comment === 'string' ? body.comment.trim() : ''

    if (typeof returnId !== 'string' || !UUID.test(returnId) ||
        typeof action !== 'string' || !ACTIONS.includes(action) ||
        comment.length > 500) {
      throw new ReturnError('Invalid return action.', 400)
    }

    const { supabase, storeId } = await requirePartner()
    const { data: current, error: readError } = await supabase
      .from('returns')
      .select(`${RETURN_ACTION_FIELDS}, order_id, customer_id`)
      .eq('id', returnId)
      .eq('store_id', storeId)
      .maybeSingle()

    if (readError) throw readError
    if (!current) throw new ReturnError('Return request not found.', 404)

    const originalOrder = supabase
      .from('orders')

    const verifyOriginalOrder = (columns: 'id') => originalOrder
      .select(columns)
      .eq('id', current.order_id)
      .eq('store_id', storeId)
      .eq('customer_id', current.customer_id)
      .eq('status', 'delivered')
      .maybeSingle()

    if (action !== 'cannot_replace' && action !== 'fail') {
      const { data: order, error: orderError } = await verifyOriginalOrder('id')
      if (orderError) throw orderError
      if (!order) throw new ReturnError('The original delivered order could not be verified.', 409)
    }

    const review = ['pending', 'submitted'].includes(current.status)
    const approved = current.status === 'approved'
    const selfDelivery = current.delivery_agent_id === null
    const selfDeliveryInProgress = selfDelivery && current.status === 'out_for_delivery'
    const now = new Date().toISOString()
    let updates: Record<string, unknown>

    switch (action) {
      case 'approve':
        if (!review) throw new ReturnError('This request has already been reviewed.', 409)
        if (typeof slot !== 'string' || !getReturnSlots().some(option => option.value === slot)) {
          throw new ReturnError('Choose an available replacement slot.', 400)
        }
        updates = {
          status: 'approved',
          store_comment: comment || null,
          replacement_eta: slot,
          processed_at: now,
        }
        break

      case 'assign': {
        if (!approved) throw new ReturnError('Only approved returns can be assigned.', 409)
        if (agentId !== null && (typeof agentId !== 'string' || !UUID.test(agentId))) {
          throw new ReturnError('Choose a delivery agent or Deliver myself.', 400)
        }
        if (agentId === current.delivery_agent_id) {
          return json({
            status: current.status,
            returnRequest: savedReturnCard({
              id: current.id,
              status: current.status,
              replacement_eta: current.replacement_eta,
              delivery_agent_id: current.delivery_agent_id,
              delivery_agents: current.delivery_agents,
              store_comment: current.store_comment,
              refund_amount: current.refund_amount,
              refund_status: current.refund_status,
              image_urls: current.image_urls,
            }),
          })
        }

        if (agentId !== null) {
          const { data: agent, error } = await supabase.from('delivery_agents')
            .select('id')
            .eq('id', agentId)
            .eq('store_id', storeId)
            .eq('is_active', true)
            .maybeSingle()

          if (error) throw error
          if (!agent) throw new ReturnError('Choose an active agent from your store.', 409)
        }
        updates = { delivery_agent_id: agentId }
        break
      }

      case 'dispatch':
        if (!approved || !selfDelivery || !current.replacement_eta) {
          throw new ReturnError('Dispatch requires an approved self-delivery with a replacement slot.', 409)
        }
        updates = { status: 'out_for_delivery', out_for_delivery_at: now }
        break

      case 'complete':
        if (!selfDeliveryInProgress) {
          throw new ReturnError('Only a self-delivery in progress can be completed here.', 409)
        }
        updates = { status: 'replaced', resolved_at: now }
        break

      case 'cannot_replace':
      case 'fail': {
        if (action === 'cannot_replace' ? !review : !selfDeliveryInProgress) {
          throw new ReturnError('This request can no longer be changed from this screen.', 409)
        }

        if (action === 'fail' && (
          !comment ||
          !Array.isArray(proofUrls) ||
          proofUrls.length < 1 ||
          proofUrls.length > 3 ||
          !proofUrls.every(url => isProofUrl(url, returnId))
        )) {
          throw new ReturnError('Enter a failure reason and upload 1 to 3 proof files.', 400)
        }

        const { data: source, error } = await supabase.from('returns')
          .select('requested_items')
          .eq('id', returnId)
          .eq('store_id', storeId)
          .single()

        if (error) throw error

        const { data: order, error: orderError } = await supabase
          .from('orders')
          .select(`
            total_amount, item_value_total, instant_fee,
            customer_platform_fee, customer_convenience_fee,
            order_items(id, quantity, price, original_price)
          `)
          .eq('id', current.order_id)
          .eq('store_id', storeId)
          .eq('customer_id', current.customer_id)
          .eq('status', 'delivered')
          .maybeSingle()

        if (orderError) throw orderError
        if (!order) throw new ReturnError('The original delivered order could not be verified.', 409)

        const breakdown = calculateRefund(order, source.requested_items)

        updates = {
          status: action === 'fail' ? 'failed_replacement_delivery' : 'cannot_replace',
          store_comment: comment || null,
          resolved_at: now,
          refund_amount: breakdown.total_refund,
          refund_breakdown: breakdown,
        }

        if (action === 'fail') {
          updates.image_urls = [...new Set([...asArray(current.image_urls), ...(proofUrls as string[])])]
          updates.delivery_agent_id = null
        }
        break
      }

      default:
        throw new ReturnError('Invalid return action.', 400)
    }

    let update = supabase.from('returns')
      .update(updates)
      .eq('id', returnId)
      .eq('store_id', storeId)
      .eq('status', current.status)

    update = current.delivery_agent_id === null
      ? update.is('delivery_agent_id', null)
      : update.eq('delivery_agent_id', current.delivery_agent_id)

    const { data: saved, error } = await update.select(RETURN_ACTION_FIELDS).maybeSingle()
    if (error) throw error
    if (!saved) throw new ReturnError('The return changed. Review the latest request before trying again.', 409)

    return json({
      status: saved.status,
      returnRequest: savedReturnCard(saved),
    })
  } catch (error) {
    return errorResponse(error)
  }
}