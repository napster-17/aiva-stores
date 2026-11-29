//src/components/partners/PartnerNotificationsProvider.tsx
'use client'

import React, { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Bell, X } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { createClient } from '@/lib/supabase/supabaseClient'
import { usePartnerProfile } from '@/components/partners/PartnerProfileProvider'
import NotificationSheet from '@/components/partners/NotificationSheet'
import { AppNotification, fetchNotifications, playNotificationSound, } from '@/lib/partners/notification-utils'

interface PartnerNotificationsContextValue {
  notifications: AppNotification[]
  notificationCount: number
  showNotifications: boolean
  openNotifications: () => void
  closeNotifications: () => void
  refreshNotifications: () => Promise<void>
}

const PartnerNotificationsContext = createContext<PartnerNotificationsContextValue | null>(null)

export const usePartnerNotifications = () => {
  const context = useContext(PartnerNotificationsContext)

  if (!context) {
    throw new Error('usePartnerNotifications must be used inside PartnerNotificationsProvider')
  }

  return context
}

export default function PartnerNotificationsProvider({ children }: { children: React.ReactNode }) {
  const { profile } = usePartnerProfile()
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const pathname = usePathname()

  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [showNotifications, setShowNotifications] = useState(false)
  const [latestNotification, setLatestNotification] = useState<AppNotification | null>(null)
  const [showFloatingCard, setShowFloatingCard] = useState(false)

  const partnerId = profile?.id
  const notificationCount = notifications.length
  const refreshVersion = useRef(0)
  const deletedNotificationIds = useRef(new Set<string>())

  const refreshNotifications = useCallback(async () => {
    if (!partnerId) return

    const version = ++refreshVersion.current

    try {
      const data = await fetchNotifications(partnerId)

      if (version === refreshVersion.current) {
        setNotifications(data.filter(item => !deletedNotificationIds.current.has(item.id)))
      }
    } catch (error) {
      if (version === refreshVersion.current) {
        console.error('Failed to load partner notifications:', error)
      }
    }
  }, [partnerId])

  const openNotifications = () => {
    setShowFloatingCard(false)

    if (pathname !== '/partners/dashboard') {
      router.push('/partners/dashboard')
    }

    setShowNotifications(true)
  }

  const closeNotifications = () => {
    setShowNotifications(false)
  }

  const openOnlineOrders = () => {
    setShowFloatingCard(false)
    setShowNotifications(false)

    const onlineOrdersPath = '/partners/dashboard/online-orders'

    if (pathname !== onlineOrdersPath) {
      router.push(onlineOrdersPath)
    }
  }

  useEffect(() => {
    if (!partnerId) return

    let active = true

    const changes = {
      schema: 'public',
      table: 'app_notifications',
      filter: `user_id=eq.${partnerId}`,
    }

    const refresh = () => {
      if (active) void refreshNotifications()
    }

    const channel = supabase
      .channel(`partner-notifications-${partnerId}`)
      .on('postgres_changes', { ...changes, event: 'INSERT' }, (payload) => {
        if (!active) return

        const notification = payload.new as AppNotification
        if (notification.user_id !== partnerId || notification.role !== 'partner') return

        // Discard any snapshot requested before this notification arrived.
        refreshVersion.current += 1
        setNotifications(current => [
          notification,
          ...current.filter(item => item.id !== notification.id),
        ])

        setLatestNotification(notification)
        setShowFloatingCard(true)
        playNotificationSound()

        refresh()
      })
      .on('postgres_changes', { ...changes, event: 'UPDATE' }, (payload) => {
        const notification = payload.new as AppNotification

        if (notification.role === 'partner') refresh()
      })
      .on(
        'postgres_changes',
        { schema: 'public', table: 'app_notifications', event: 'DELETE' },
        (payload) => {
          if (!active || typeof payload.old.id !== 'string') return

          const deletedId = payload.old.id
          deletedNotificationIds.current.add(deletedId)
          setNotifications(current => current.filter(item => item.id !== deletedId))
          setLatestNotification(current => current?.id === deletedId ? null : current)
        }
      )
      .subscribe((status, error) => {
        if (!active) return

        if (status === 'SUBSCRIBED') {
          refresh()
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          console.warn('[Partner notifications] Realtime channel:', status, error)
        }
      })

    refresh()

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }

    document.addEventListener('visibilitychange', refreshWhenVisible)

    return () => {
      active = false
      refreshVersion.current += 1
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      void supabase.removeChannel(channel)
    }
  }, [partnerId, refreshNotifications, supabase])

  useEffect(() => {
    if (!showFloatingCard) return

    const timer = window.setTimeout(() => {
      setShowFloatingCard(false)
    }, 8000)

    return () => window.clearTimeout(timer)
  }, [showFloatingCard, latestNotification?.id])

  const value: PartnerNotificationsContextValue = {
    notifications,
    notificationCount,
    showNotifications,
    openNotifications,
    closeNotifications,
    refreshNotifications,
  }

  return (
    <PartnerNotificationsContext.Provider value={value}>
      {children}

      <AnimatePresence>
        {showFloatingCard && latestNotification && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.96 }}
            transition={{ duration: 0.25 }}
            className="fixed top-6 right-6 z-[9998] w-[360px] max-w-[calc(100vw-2rem)]"
          >
            <button
              type="button"
              onClick={openOnlineOrders}
              className="w-full text-left bg-white border border-orange-100 rounded-[1.75rem] shadow-[0_20px_60px_-15px_rgba(255,133,0,0.45)] overflow-hidden hover:shadow-xl transition-all"
            >
              <div className="p-4 flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#FF8500] text-white flex items-center justify-center shrink-0 shadow-lg shadow-orange-100">
                  <Bell size={18} fill="currentColor" />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#FF8500] mb-1">
                    New Store Alert
                  </p>
                  <h4 className="text-sm font-black text-gray-900 leading-tight line-clamp-1">
                    {latestNotification.title}
                  </h4>
                  <p className="text-xs font-medium text-gray-500 leading-snug mt-1 line-clamp-2">
                    {latestNotification.body}
                  </p>
                  <p className="text-[10px] font-bold text-gray-300 uppercase tracking-widest mt-3">
                    Go to Orders
                  </p>
                </div>

                <span
                  onClick={(event) => {
                    event.stopPropagation()
                    setShowFloatingCard(false)
                  }}
                  className="p-1.5 rounded-full text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                >
                  <X size={14} strokeWidth={3} />
                </span>
              </div>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {showNotifications && profile?.id && (
        <NotificationSheet
          notifications={notifications}
          userId={profile.id}
          onClose={closeNotifications}
          refresh={refreshNotifications}
        />
      )}
    </PartnerNotificationsContext.Provider>
  )
}