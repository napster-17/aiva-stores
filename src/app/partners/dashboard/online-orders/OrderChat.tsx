//aiva-stores/src/app/partners/dashboard/online-orders/OrderChat.tsx
'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Button } from '@/components/button'
import { createClient } from '@/lib/supabase/client'
import { ChevronDown, MessageCircle, Send, X, Zap } from 'lucide-react'
import { errorClass, primaryClass } from './OrderWorkspace'

const QUICK_REPLIES = [
  'Your order is ready.',
  'Your order is out for delivery.',
  "I'm at your doorstep.",
  "I'm unable to find your address.",
  'The door is locked, and no one is answering.',
  'Thank you for your order!',
]

const timeFormat = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})

type Message = {
  id: string
  message: string
  sender_id: string
  sent_at: string
  read_at: string | null
}

type Conversation = {
  storeId: string
  messages: Message[]
  hasOlder: boolean
}

const ENDPOINT = '/api/partners/online-orders/chat'

type OutgoingMessage = {
  id: string
  text: string
  createdAt: string
}

function readPendingSend(key: string): OutgoingMessage | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (
      value &&
      typeof value.id === 'string' &&
      typeof value.text === 'string' &&
      typeof value.createdAt === 'string' &&
      Number.isFinite(Date.parse(value.createdAt))
    ) {
      return value
    }
  } catch {
    // The current dialog can still retain the message in memory.
  }

  return null
}

function writePendingSend(key: string, message: OutgoingMessage | null) {
  try {
    if (message) sessionStorage.setItem(key, JSON.stringify(message))
    else sessionStorage.removeItem(key)
  } catch {
    // The current dialog can still retain the message in memory.
  }
}

function ChatDialog({
  orderNumber,
  customerName,
  onClose,
  children,
}: {
  orderNumber: string
  customerName?: string | null
  onClose: () => void
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="order-chat-title"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 h-[min(88dvh,680px)] max-h-none w-full max-w-none overflow-hidden rounded-t-3xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40 backdrop:backdrop-blur-sm sm:inset-0 sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-[600px] sm:rounded-3xl"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-100 bg-white px-4 py-3 sm:px-5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#FF8500] text-white shadow-sm">
            <MessageCircle size={21} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="order-chat-title" className="truncate text-base font-bold tracking-tight">
              {customerName || 'Customer chat'}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500">Order #{orderNumber}</p>
          </div>
          <button
            type="button"
            aria-label="Close customer chat"
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export default function OrderChat({
  orderId,
  orderNumber,
  onReadReceiptsSaved,
  customerName,
  onClose,
}: {
  orderId: string
  orderNumber: string
  onReadReceiptsSaved?: () => void
  customerName?: string | null
  onClose: () => void
}) {
  const [supabase] = useState(createClient)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [outgoing, setOutgoing] = useState<OutgoingMessage | null>(null)
  const [loadingError, setLoadingError] = useState('')
  const [sendError, setSendError] = useState('')
  const [closed, setClosed] = useState(false)
  const [hasNewMessages, setHasNewMessages] = useState(false)
  const sendingRef = useRef(false)
  const outgoingRef = useRef<OutgoingMessage | null>(null)
  const messageList = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const scrollOnSend = useRef(false)
  const previousMessageIds = useRef<Set<string> | null>(null)
  const readReceiptsInFlight = useRef(false)
  const acknowledgedReadIds = useRef(new Set<string>())
  const reloadConversation = useRef<() => void>(() => {})
  const sendRevision = useRef(0)
  const onReadReceiptsSavedRef = useRef(onReadReceiptsSaved)

  const savedMessages = conversation?.messages
  const pendingBubble = outgoing && !savedMessages?.some(message => message.id === outgoing.id)
    ? outgoing
    : null
  const sendBlocked = sending || closed || outgoing !== null

  useEffect(() => {
    onReadReceiptsSavedRef.current = onReadReceiptsSaved
  }, [onReadReceiptsSaved])  

  useEffect(() => {
    let disposed = false
    let controller: AbortController | null = null
    let refreshQueued = false
    let timer: number | undefined

    function scheduleReload() {
      if (disposed || document.visibilityState !== 'visible') return

      if (controller) {
        refreshQueued = true
        return
      }

      if (timer === undefined) {
        timer = window.setTimeout(() => {
          timer = undefined
          void load()
        }, 150)
      }
    }

    async function load() {
      if (disposed || controller) return

      const request = new AbortController()
      controller = request
      const revision = sendRevision.current
      const timeout = window.setTimeout(() => request.abort(), 15_000)

      try {
        const response = await fetch(`${ENDPOINT}?orderId=${encodeURIComponent(orderId)}`, {
          cache: 'no-store',
          signal: request.signal,
        })
        const payload = await response.json()
        if (disposed || request.signal.aborted) return

        if ([401, 403, 404, 409].includes(response.status)) {
          setConversation(null)
          setClosed(true)
        }

        if (!response.ok) throw new Error(payload.error || 'Unable to load chat.')

        // A GET started before a confirmed send can contain an older snapshot.
        if (revision !== sendRevision.current) {
          refreshQueued = true
          return
        }

        const loaded: Conversation = payload
        const key = `aiva-order-chat-send:${loaded.storeId}:${orderId}`
        const pending = outgoingRef.current ?? readPendingSend(key)

        if (pending && loaded.messages.some(message =>
          message.id === pending.id && message.sender_id === loaded.storeId,
        )) {
          outgoingRef.current = null
          writePendingSend(key, null)
          setOutgoing(null)
          setSendError('')
        } else if (pending && !outgoingRef.current) {
          outgoingRef.current = pending
          setOutgoing(pending)
          setSendError('Send unconfirmed. You can retry this message.')
        }

        setConversation(loaded)
        setClosed(false)
        setLoadingError('')
      } catch (error) {
        if (!disposed) {
          setLoadingError(request.signal.aborted
            ? 'The conversation took too long to load. Reconnecting…'
            : error instanceof Error ? error.message : 'Unable to load chat.')
        }
      } finally {
        window.clearTimeout(timeout)
        controller = null
        if (refreshQueued) {
          refreshQueued = false
          scheduleReload()
        }
      }
    }

    reloadConversation.current = scheduleReload
    void load()

    const poll = window.setInterval(scheduleReload, 5000)
    window.addEventListener('focus', scheduleReload)
    window.addEventListener('online', scheduleReload)
    document.addEventListener('visibilitychange', scheduleReload)

    const channel = supabase
      .channel(`partner-order-chat-${orderId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'order_chats',
        filter: `order_id=eq.${orderId}`,
      }, scheduleReload)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'order_chats',
        filter: `order_id=eq.${orderId}`,
      }, scheduleReload)
      .subscribe(status => {
        if (status === 'SUBSCRIBED') scheduleReload()
      })

    return () => {
      disposed = true
      controller?.abort()
      if (timer !== undefined) window.clearTimeout(timer)
      window.clearInterval(poll)
      window.removeEventListener('focus', scheduleReload)
      window.removeEventListener('online', scheduleReload)
      document.removeEventListener('visibilitychange', scheduleReload)
      void supabase.removeChannel(channel)
    }
  }, [orderId, supabase])

  function jumpToLatest() {
    const list = messageList.current
    if (list) list.scrollTop = list.scrollHeight
    nearBottom.current = true
    setHasNewMessages(false)
  }

  useLayoutEffect(() => {
    if (!savedMessages) return

    const list = messageList.current
    if (!list) return

    const previous = previousMessageIds.current
    previousMessageIds.current = new Set(savedMessages.map(message => message.id))

    const hasNewIncoming = previous !== null &&
      savedMessages.some(message =>
        message.sender_id !== conversation?.storeId && !previous.has(message.id),
      )

    if (previous === null || scrollOnSend.current || (hasNewIncoming && nearBottom.current)) {
      list.scrollTop = list.scrollHeight
      nearBottom.current = true
      scrollOnSend.current = false
      setHasNewMessages(false)
    } else if (hasNewIncoming) {
      setHasNewMessages(true)
    }
  }, [savedMessages, pendingBubble?.id, conversation?.storeId])

  useEffect(() => {
    if (
      !conversation ||
      readReceiptsInFlight.current ||
      document.visibilityState !== 'visible' ||
      !document.hasFocus()
    ) return

    const messageIds = conversation.messages
      .filter(message =>
        message.sender_id !== conversation.storeId &&
        !message.read_at &&
        !acknowledgedReadIds.current.has(message.id),
      )
      .map(message => message.id)

    if (messageIds.length === 0) return

    readReceiptsInFlight.current = true
    void fetch(ENDPOINT, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, messageIds }),
      signal: AbortSignal.timeout(10_000),
    }).then(response => {
      if (!response.ok) return

      for (const id of messageIds) acknowledgedReadIds.current.add(id)
      onReadReceiptsSavedRef.current?.()
      reloadConversation.current()
    }).catch(() => {
      // A later conversation refresh can retry the receipt.
    }).finally(() => {
      readReceiptsInFlight.current = false
    })
  }, [conversation, orderId])

  async function sendOutgoing(item: OutgoingMessage) {
    if (closed || !conversation || sendingRef.current) return

    const { storeId } = conversation
    const key = `aiva-order-chat-send:${storeId}:${orderId}`

    sendingRef.current = true
    outgoingRef.current = item
    writePendingSend(key, item)
    setOutgoing(item)
    setSending(true)
    setSendError('')
    scrollOnSend.current = true

    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, messageId: item.id, message: item.text }),
        signal: AbortSignal.timeout(15_000),
      })
      const payload = await response.json()

      if ([401, 403, 404].includes(response.status)) {
        setConversation(null)
        setClosed(true)
      }

      if (!response.ok) {
        throw new Error(payload.error || 'Unable to confirm the send.')
      }

      const saved: Message | undefined = payload.message
      if (!saved || saved.id !== item.id || saved.sender_id !== storeId) {
        throw new Error('Unable to confirm the send.')
      }

      sendRevision.current += 1
      setConversation(previous => {
        if (!previous) return previous

        const current = previous.messages.find(message => message.id === saved.id)
        const confirmed = current?.read_at ? current : saved
        const messages = [
          ...previous.messages.filter(message => message.id !== confirmed.id),
          confirmed,
        ].sort((a, b) =>
          Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.id.localeCompare(b.id),
        )

        return {
          ...previous,
          messages: messages.slice(-100),
          hasOlder: previous.hasOlder || messages.length > 100,
        }
      })

      outgoingRef.current = null
      writePendingSend(key, null)
      setOutgoing(null)
    } catch (error) {
      // A conversation refresh may already have confirmed this ID.
      if (outgoingRef.current?.id === item.id) {
        setSendError(error instanceof Error ? error.message : 'Unable to confirm the send.')
      }
    } finally {
      sendingRef.current = false
      setSending(false)
      reloadConversation.current()
    }
  }

  function send(text: string, clearDraft: boolean) {
    const message = text.trim()
    if (!message || closed || !conversation || sendingRef.current || outgoingRef.current) return

    const item = {
      id: crypto.randomUUID(),
      text: message,
      createdAt: new Date().toISOString(),
    }

    if (clearDraft) setDraft('')
    void sendOutgoing(item)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void send(draft, true)
  }

  return (
    <ChatDialog orderNumber={orderNumber} customerName={customerName} onClose={onClose}>
      <div
        ref={messageList}
        role="log"
        aria-label="Order conversation"
        tabIndex={0}
        onScroll={event => {
          const list = event.currentTarget
          nearBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 48
          if (nearBottom.current) setHasNewMessages(false)
        }}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[#F7F8FA] px-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 sm:px-5"
      >
        {loadingError && <p role="alert" className={errorClass}>{loadingError}</p>}

        {!conversation && !loadingError && (
          <p role="status" className="py-8 text-center text-sm text-slate-600">
            Loading conversation…
          </p>
        )}

        {conversation?.hasOlder && (
          <p className="mx-auto w-fit rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
            Showing the latest 100 messages
          </p>
        )}

        {conversation?.messages.length === 0 && !pendingBubble && (
          <div className="grid justify-items-center gap-2 py-10 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl border border-slate-200 bg-white text-orange-600">
              <MessageCircle size={22} aria-hidden="true" />
            </span>
            <p className="text-sm font-semibold text-slate-700">No messages yet</p>
          </div>
        )}

        {conversation?.messages.map(message => {
          const mine = message.sender_id === conversation.storeId

          return (
            <div
              key={message.id}
              className={`flex flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl border px-3.5 py-2.5 text-sm leading-6 shadow-sm ${
                  mine
                    ? 'rounded-br-md border-[#D5E6FF] bg-[#EDF5FF] text-slate-900'
                    : 'rounded-bl-md border-slate-200 bg-white text-slate-900'
                }`}
              >
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.message}</p>
              </div>
              <p className="max-w-[85%] px-1 text-xs tabular-nums text-slate-500">
                {timeFormat.format(new Date(message.sent_at))}
                {mine && (
                  <span className={message.read_at ? 'font-medium text-blue-700' : ''}>
                    {message.read_at ? ' · Read' : ' · Sent'}
                  </span>
                )}
              </p>
            </div>
          )
        })}

        {pendingBubble && (
          <div className="flex flex-col items-end gap-1">
            <div className="max-w-[85%] rounded-2xl rounded-br-md border border-[#D5E6FF] bg-[#EDF5FF] px-3.5 py-2.5 text-sm leading-6 text-slate-900">
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{pendingBubble.text}</p>
            </div>
            <p className="px-1 text-xs text-slate-600" role="status">
              {sending ? 'Sending…' : 'Send unconfirmed'}
            </p>
          </div>
        )}
      </div>

      {hasNewMessages && (
        <div className="flex shrink-0 justify-center border-t border-slate-100 bg-white py-1">
          <button
            type="button"
            onClick={jumpToLatest}
            className="min-h-9 rounded-full px-3 text-sm font-semibold text-orange-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            New messages <ChevronDown size={14} className="inline" aria-hidden="true" />
          </button>
        </div>
      )}

      {(conversation || sendError || outgoing) && (
        <footer className="shrink-0 space-y-2 border-t border-slate-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-5">
          {sendError && <p role="alert" className={errorClass}>{sendError}</p>}

        {pendingBubble && !sending && !closed && conversation && (
          <Button
            type="button"
            variant="outline"
            disabled={sending}
            onClick={() => void sendOutgoing(pendingBubble)}
          >
            Retry send
          </Button>
        )}

          {conversation && (
            <>
              <details className="group">
                <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-full border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:border-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 [&::-webkit-details-marker]:hidden">
                  <Zap size={14} className="text-orange-600" aria-hidden="true" />
                  Quick replies
                  <ChevronDown size={14} className="text-slate-500 group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="mt-2 grid max-h-[min(22dvh,150px)] gap-1.5 overflow-y-auto overscroll-contain sm:grid-cols-2">
                  {QUICK_REPLIES.map(reply => (
                    <button
                      key={reply}
                      type="button"
                      disabled={sendBlocked}
                      onClick={() => void send(reply, false)}
                      className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium leading-4 text-slate-700 transition-colors hover:border-orange-300 hover:text-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 disabled:opacity-50"
                    >
                      {reply}
                    </button>
                  ))}
                </div>
              </details>

              <form
                onSubmit={submit}
                className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-[#F7F8FA] p-1.5 transition-colors focus-within:border-orange-400 focus-within:bg-white"
              >
                <textarea
                  aria-label="Message to customer"
                  className="min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-sm leading-5 text-slate-900 outline-none placeholder:text-slate-500 disabled:opacity-60"
                  rows={2}
                  maxLength={2000}
                  value={draft}
                  disabled={sendBlocked}
                  placeholder="Message customer…"
                  onChange={event => setDraft(event.target.value)}
                />
                <Button
                  type="submit"
                  className={`${primaryClass} shrink-0`}
                  disabled={sendBlocked || !draft.trim()}
                >
                  <Send size={16} aria-hidden="true" />
                  {sending ? 'Sending…' : 'Send'}
                </Button>
              </form>
            </>
          )}
        </footer>
      )}
    </ChatDialog>
  )
}