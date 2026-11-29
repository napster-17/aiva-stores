//aiva-stores/src/app/api/partners/online-orders/chat/route.ts
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const MESSAGE_FIELDS = 'id, message, sender_id, sent_at, read_at'
const MESSAGE_LIMIT = 100
const MAX_MESSAGE_LENGTH = 2000

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

async function openChat(orderId: string) {
  const supabase = createRouteHandlerClient({ cookies })
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return { response: json({ error: 'Please sign in to use order chat.' }, 401) }
  }

  const { data: order, error } = await supabase
    .from('orders')
    .select('customer_id, status')
    .eq('id', orderId)
    .eq('store_id', user.id)
    .maybeSingle()

  if (error) throw error
  if (!order) {
    return { response: json({ error: 'Order not found.' }, 404) }
  }

  if (
    !order.customer_id ||
    (order.status !== 'accepted' && order.status !== 'out_for_delivery')
  ) {
    return { response: json({ error: 'Chat is unavailable for this order.' }, 409) }
  }

  return { supabase, storeId: user.id, customerId: order.customer_id }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const orderId = params.get('orderId')
  if (!isUuid(orderId)) return json({ error: 'Invalid order ID.' }, 400)

  try {
    const chat = await openChat(orderId)
    if (chat.response) return chat.response

    if (params.get('unreadOnly') === '1') {
      const { count, error } = await chat.supabase
        .from('order_chats')
        .select('id', { count: 'exact', head: true })
        .eq('order_id', orderId)
        .eq('sender_id', chat.customerId)
        .is('read_at', null)

      if (error) throw error
      return json({ unreadChatCount: count ?? 0 })
    }

    const { data, error } = await chat.supabase
      .from('order_chats')
      .select(MESSAGE_FIELDS)
      .eq('order_id', orderId)
      .order('sent_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(MESSAGE_LIMIT + 1)

    if (error) throw error

    const rows = data ?? []
    return json({
      storeId: chat.storeId,
      messages: rows.slice(0, MESSAGE_LIMIT).reverse(),
      hasOlder: rows.length > MESSAGE_LIMIT,
    })
  } catch (error) {
    console.error('Partner order chat fetch failed', error)
    return json({ error: 'Unable to load this conversation.' }, 500)
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const orderId = body?.orderId
  const messageId = body?.messageId
  const message = typeof body?.message === 'string' ? body.message.trim() : ''

  if (!isUuid(orderId) || !message || message.length > MAX_MESSAGE_LENGTH) {
    return json({ error: 'Enter a message of 1 to 2,000 characters.' }, 400)
  }

  if (messageId !== undefined && !isUuid(messageId)) {
    return json({ error: 'Invalid message ID.' }, 400)
  }

  try {
    const chat = await openChat(orderId)
    if (chat.response) return chat.response

    const { data: saved, error } = await chat.supabase
      .from('order_chats')
      .insert({
        order_id: orderId,
        sender_id: chat.storeId,
        message,
        ...(messageId === undefined ? {} : { id: messageId }),
      })
      .select(MESSAGE_FIELDS)
      .single()

    if (!error) return json({ success: true, message: saved }, 201)

    if (error.code !== '23505' || messageId === undefined) throw error

    const { data: existing, error: lookupError } = await chat.supabase
      .from('order_chats')
      .select(MESSAGE_FIELDS)
      .eq('id', messageId)
      .eq('order_id', orderId)
      .eq('sender_id', chat.storeId)
      .maybeSingle()

    if (lookupError) throw lookupError

    if (!existing || existing.message !== message) {
      return json({ error: 'This message ID cannot be reused for this send.' }, 409)
    }

    return json({ success: true, message: existing })
  } catch (error) {
    console.error('Partner order chat send failed', error)
    return json({ error: 'Unable to confirm the send.' }, 500)
  }
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null)
  const orderId = body?.orderId
  const messageIds: unknown = body?.messageIds

  if (
    !isUuid(orderId) ||
    !Array.isArray(messageIds) ||
    messageIds.length === 0 ||
    messageIds.length > MESSAGE_LIMIT ||
    !messageIds.every(isUuid)
  ) {
    return json({ error: 'Invalid read receipt request.' }, 400)
  }

  try {
    const chat = await openChat(orderId)
    if (chat.response) return chat.response

    const { error } = await chat.supabase
      .from('order_chats')
      .update({ read_at: new Date().toISOString() })
      .eq('order_id', orderId)
      .eq('sender_id', chat.customerId)
      .is('read_at', null)
      .in('id', messageIds)

    if (error) throw error
    return json({ success: true })
  } catch (error) {
    console.error('Partner order chat read receipt failed', error)
    return json({ error: 'Unable to update read receipts.' }, 500)
  }
}