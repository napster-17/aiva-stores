// File: src/app/partners/dashboard/page.tsx: Main dashboard page
'use client'
import {
  AlertCircle, ArrowDownUp, ArrowUpRight, BarChart3, Bell, ChevronRight,
  Info, Package, ScanBarcode, Settings, ShoppingBag,
} from 'lucide-react'
import Link from 'next/link'
import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { checkStoreEligibility } from '@/lib/partners/utils'
import { toast } from 'sonner'
import dayjs from 'dayjs'
import { createClient } from '@/lib/supabase/supabaseClient'
import { usePartnerProfile } from '@/components/partners/PartnerProfileProvider'
import RequirementsModal from '@/components/partners/settings/RequirementsModal'
import GoOnlineConfirmationModal from '@/components/partners/settings/GoOnlineConfirmationModal'
import { usePartnerNotifications } from '@/components/partners/PartnerNotificationsProvider'

export default function PartnerDashboard() {
  const { profile, refreshProfile } = usePartnerProfile()
  const supabase = createClient()
  const { notifications, openNotifications } = usePartnerNotifications()
  const [salesData, setSalesData] = useState({ online: 0, offline: 0 })
  const [lowStockItems, setLowStockItems] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [failedChecks, setFailedChecks] = useState<any>(null)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)

  // Logic: Load Sales and Stock
  const loadStats = async () => {
    if (!profile?.id) return
    try {
      const todayStart = dayjs().startOf('day').toISOString();

      // 1. Fetch Today's Online Sales (Only counting non-cancelled/non-rejected)
      const onlineQuery = supabase
        .from('orders')
        .select('total_amount')
        .eq('store_id', profile.id)
        .gte('created_at', todayStart)
        .not('status', 'in', '("cancelled","rejected")');

      // 2. Fetch Today's Offline Sales
      const offlineQuery = supabase
        .from('walkin_orders')
        .select('total_amount')
        .eq('store_id', profile.id)
        .gte('created_at', todayStart);

      // 3. Fetch Low Stock
      const stockQuery = supabase
        .from('products')
        .select(`
          name, 
          stock_quantity, 
          image_url, 
          unit_value, 
          unit_metric,
          global_categories(name)
        `)
        .eq('store_id', profile.id)
        .lte('stock_quantity', 3)
        .order('stock_quantity', { ascending: true })
        .limit(10);

      const [onlineRes, offlineRes, stockRes] = await Promise.all([
        onlineQuery,
        offlineQuery,
        stockQuery
      ]);

      // Calculate Totals
      const totalOnline = onlineRes.data?.reduce((sum, item) => sum + Number(item.total_amount), 0) || 0;
      const totalOffline = offlineRes.data?.reduce((sum, item) => sum + Number(item.total_amount), 0) || 0;

      setSalesData({
        online: totalOnline,
        offline: totalOffline
      });

      setLowStockItems(stockRes.data || []);
      
    } catch (err) {
      console.error("Dashboard Stats Error:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadStats()
  }, [profile?.id])

  const handleToggleOnline = async () => {
    if (!profile?.id) return;

    const nextState = !profile.is_online;
    
    if (nextState === true) {
      const { isValid, checks } = await checkStoreEligibility(profile);
      if (!isValid) {
        setFailedChecks(checks);
        setIsModalOpen(true);
        return;
      }
      // Instead of updating immediately, show confirmation modal
      setIsConfirmModalOpen(true);
    } else {
      // If going offline, do it immediately
      performStatusUpdate(false);
    }
  };

  const performStatusUpdate = async (status: boolean) => {
    try {
      const { error } = await supabase
        .from('store_profiles')
        .update({ is_online: status })
        .eq('id', profile?.id);

      if (error) throw error;
      
      if (refreshProfile) {
        await refreshProfile();
      }
      
      toast.success(`Store is now ${status ? 'Online' : 'Offline'}`);
    } catch (err) {
      toast.error("Failed to update status");
      console.error(err);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 pb-10 sm:space-y-6">
      <header className="relative isolate rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-0.5 bg-gradient-to-r from-[#FE8C00] via-[#FE8C00]/35 to-transparent sm:inset-x-8"
        />

        <div className="flex min-w-0 items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-600">Hello 👋</p>
            <h1 className="mt-1 break-words text-3xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-4xl">
              {profile?.store_name || 'Your store'}
            </h1>
          </div>

          <button
            type="button"
            onClick={openNotifications}
            aria-label={notifications.length > 0 ? `Notifications (${notifications.length})` : 'Notifications'}
            className={`relative grid size-12 shrink-0 place-items-center rounded-2xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FE8C00] ${
              notifications.length > 0
                ? 'border-[#FE8C00] bg-[#FE8C00] text-white hover:bg-[#FF7900]'
                : 'border-slate-200 bg-white text-slate-700 hover:border-[#FE8C00]'
            }`}
          >
            <Bell aria-hidden="true" size={22} />
            {notifications.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-2 -top-2 grid h-6 min-w-6 place-items-center rounded-full border border-[#FE8C00] bg-white px-1.5 text-[11px] font-extrabold tabular-nums text-slate-950 shadow-sm"
              >
                {notifications.length}
              </span>
            )}
          </button>
        </div>

        <div className="mt-5 grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <div className="flex min-w-0 items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 sm:gap-3 sm:px-4">
            <span
              aria-hidden="true"
              className={`size-2.5 shrink-0 rounded-full ring-4 ${
                profile?.is_online
                  ? 'bg-emerald-500 ring-emerald-100'
                  : 'bg-slate-400 ring-slate-200'
              }`}
            />

            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-slate-950">
                {profile?.is_online ? 'Store is live' : 'Store is offline'}
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-600">
                {profile?.is_online ? 'Take store offline' : 'Take store online'}
              </p>
            </div>

            <div className="group/status relative shrink-0">
              <span
                tabIndex={0}
                aria-label="About store visibility"
                aria-describedby="dashboard-store-visibility"
                className="grid size-8 cursor-help place-items-center rounded-lg text-slate-500 hover:bg-white focus-visible:outline-2 focus-visible:outline-[#FE8C00]"
              >
                <Info aria-hidden="true" size={17} />
              </span>
              <span id="dashboard-store-visibility" className="sr-only">
                Controls visibility on the customer app. Ensure the Aiva Partners App is active on your device.
              </span>
              <span
                aria-hidden="true"
                className="pointer-events-none invisible absolute right-0 top-full z-30 mt-2 w-48 rounded-xl bg-slate-900 p-3 text-xs leading-relaxed text-white opacity-0 shadow-lg transition-opacity group-hover/status:visible group-hover/status:opacity-100 group-focus-within/status:visible group-focus-within/status:opacity-100"
              >
                Controls visibility on the customer app. Ensure the Aiva Partners App is active on your device.
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-label="Store online status"
              aria-checked={Boolean(profile?.is_online)}
              onClick={() => !loading && handleToggleOnline()}
              disabled={loading}
              className="grid h-11 w-12 shrink-0 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FE8C00] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className={`relative block h-6 w-11 rounded-full transition-colors ${
                  profile?.is_online ? 'bg-emerald-600' : 'bg-slate-500'
                }`}
              >
                <motion.span
                  initial={false}
                  animate={{ x: profile?.is_online ? 24 : 4 }}
                  transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                  className="absolute left-0 top-1 size-4 rounded-full bg-white shadow-sm"
                />
              </span>
            </button>
          </div>

          <section
            aria-labelledby="dashboard-sales-title"
            className="min-w-0 rounded-2xl border border-slate-200 px-3 py-3 sm:px-4"
          >
            <h2 id="dashboard-sales-title" className="text-sm font-extrabold text-slate-950">
              Today&apos;s sales
            </h2>

            <dl className="mt-2 grid min-w-0 grid-cols-2 divide-x divide-slate-200">
              <div className="min-w-0 pr-3">
                <dt className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[#FE8C00]" />
                  Online
                </dt>
                <dd className="mt-0.5 break-words text-xl font-extrabold leading-tight tracking-tight text-slate-950 tabular-nums sm:text-2xl">
                  ₹{salesData.online.toLocaleString()}
                </dd>
              </div>
              <div className="min-w-0 pl-3 sm:pl-4">
                <dt className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-blue-500" />
                  Walk-in
                </dt>
                <dd className="mt-0.5 break-words text-xl font-extrabold leading-tight tracking-tight text-slate-950 tabular-nums sm:text-2xl">
                  ₹{salesData.offline.toLocaleString()}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </header>

      <section
        aria-label="Billing and online orders"
        className="grid min-w-0 gap-4 md:grid-cols-2 lg:gap-5"
      >
        {[
          {
            title: 'Quick Bill',
            description: 'Create bills for walk-in customers.',
            href: '/partners/dashboard/walkin-billing',
            icon: ScanBarcode,
            cardClass: 'border-blue-200 from-white via-white to-blue-100/80 hover:border-blue-400',
            iconClass: 'border-blue-100 bg-white text-blue-700',
            arrowClass: 'border-blue-200 bg-white text-blue-700 group-hover:bg-blue-50',
            artClass: 'border-blue-300/65 text-blue-500/35',
            lineClass: 'bg-blue-500',
          },
          {
            title: 'Online Orders',
            description: 'Manage orders, dispatch deliveries, and handle returns.',
            href: '/partners/dashboard/online-orders',
            icon: ShoppingBag,
            cardClass: 'border-[#FE8C00]/30 from-white via-white to-[#FE8C00]/10 hover:border-[#FE8C00]',
            iconClass: 'border-[#FE8C00]/25 bg-white text-[#FE8C00]',
            arrowClass: 'border-[#FE8C00] bg-[#FE8C00] text-white group-hover:bg-[#FF7900]',
            artClass: 'border-[#FE8C00]/35 text-[#FE8C00]/40',
            lineClass: 'bg-[#FE8C00]',
          },
        ].map(({
          title,
          description,
          href,
          icon: Icon,
          cardClass,
          iconClass,
          arrowClass,
          artClass,
          lineClass,
        }) => (
          <Link
            key={href}
            href={href}
            className={`group relative isolate flex min-h-[172px] min-w-0 flex-col justify-between gap-5 overflow-hidden rounded-[1.75rem] border bg-gradient-to-br p-5 shadow-sm transition-[border-color,box-shadow] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FE8C00] sm:min-h-[186px] sm:p-6 ${cardClass}`}
          >
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -bottom-12 -right-7 -z-10 hidden size-48 rotate-12 place-items-center rounded-[3rem] border bg-white/45 motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:rotate-6 sm:grid ${artClass}`}
            >
              <Icon size={82} strokeWidth={1} />
            </div>

            <div className="flex items-start justify-between gap-4">
              <span className={`grid size-12 shrink-0 place-items-center rounded-2xl border shadow-sm ${iconClass}`}>
                <Icon aria-hidden="true" size={24} />
              </span>
              <span className={`grid size-10 shrink-0 place-items-center rounded-xl border transition-colors ${arrowClass}`}>
                <ArrowUpRight aria-hidden="true" size={19} />
              </span>
            </div>

            <div className="min-w-0 sm:pr-16">
              <span aria-hidden="true" className={`mb-2 block h-0.5 w-6 rounded-full ${lineClass}`} />
              <h2 className="text-2xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-[1.75rem]">
                {title}
              </h2>
              <p className="mt-1 max-w-[34ch] text-sm font-medium leading-relaxed text-slate-600">
                {description}
              </p>
            </div>
          </Link>
        ))}
      </section>

      <div className="grid min-w-0 items-stretch gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section
          aria-labelledby="critical-stock-title"
          className="min-w-0 overflow-hidden rounded-[1.75rem] border border-slate-200 bg-white shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-100 bg-gradient-to-r from-[#FE8C00]/[0.07] to-white px-4 py-3.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#FE8C00]/25 bg-white text-[#FE8C00]">
                <AlertCircle aria-hidden="true" size={20} />
              </span>
              <div>
                <h2 id="critical-stock-title" className="text-lg font-extrabold tracking-tight text-slate-950">
                  Critical stock
                </h2>
                <p className="text-xs font-medium text-slate-600">3 units or fewer</p>
              </div>
            </div>

            <Link
              href="/partners/dashboard/products"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900 transition-colors hover:border-[#FE8C00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FE8C00]"
            >
              View Inventory
              <ArrowUpRight aria-hidden="true" size={15} className="shrink-0 text-[#FE8C00]" />
            </Link>
          </div>

          {lowStockItems.length > 0 ? (
            <ul className="flex snap-x snap-proximity gap-3 overflow-x-auto px-4 pb-4 pt-4 sm:px-5">
              {lowStockItems.map((item, idx) => (
                <li key={idx} className="w-52 shrink-0 snap-start">
                  <Link
                    href="/partners/dashboard/products"
                    className={`group flex h-full min-h-[125px] flex-col justify-between gap-3 rounded-2xl border p-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FE8C00] ${
                      item.stock_quantity <= 0
                        ? 'border-red-100 bg-red-50/40 hover:border-red-300'
                        : 'border-slate-200 bg-white hover:border-[#FE8C00]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="size-12 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-white">
                        {item.image_url ? (
                          <img
                            src={item.image_url}
                            alt=""
                            className="size-full object-contain p-1 motion-safe:transition-transform motion-safe:group-hover:scale-105"
                          />
                        ) : (
                          <span className="grid size-full place-items-center text-slate-500">
                            <Package aria-hidden="true" size={20} />
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-600">
                          {item.global_categories?.name || 'Product'}
                        </p>
                        <h3 className="mt-0.5 line-clamp-2 text-sm font-bold leading-tight text-slate-950">
                          {item.name}
                        </h3>
                      </div>
                    </div>

                    <div className="flex min-w-0 items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
                      <span className="min-w-0 truncate text-xs text-slate-600">
                        {item.unit_value} {item.unit_metric}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-bold tabular-nums ${
                          item.stock_quantity <= 0
                            ? 'bg-red-100 text-red-800'
                            : 'border border-[#FE8C00]/40 bg-white text-slate-900'
                        }`}
                      >
                        {item.stock_quantity > 0 && (
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-[#FE8C00]" />
                        )}
                        {item.stock_quantity <= 0 ? 'Out of stock' : `${item.stock_quantity} left`}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="p-4 sm:p-5">
              <div className="flex min-h-24 items-center justify-center gap-2.5 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 text-center">
                <Package aria-hidden="true" size={20} className="shrink-0 text-slate-500" />
                <p className="text-sm font-medium text-slate-600">
                  {loading ? 'Loading stock levels…' : 'No critical stock items to display'}
                </p>
              </div>
            </div>
          )}
        </section>

        <section
          aria-labelledby="store-tools-title"
          className="min-w-0 rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
        >
          <h2 id="store-tools-title" className="text-lg font-extrabold tracking-tight text-slate-950">
            Store tools
          </h2>

          <ul className="mt-2 divide-y divide-slate-100">
            {[
              {
                title: 'Store Ledger',
                description: 'Track accounts and settlements',
                href: '/partners/dashboard/ledger',
                icon: ArrowDownUp,
                iconClass: 'bg-emerald-50 text-emerald-700',
              },
              {
                title: 'Analytics',
                description: 'View sales trends and performance',
                href: '/partners/dashboard/analytics',
                icon: BarChart3,
                iconClass: 'bg-blue-50 text-blue-700',
              },
              {
                title: 'Store Settings',
                description: 'Edit store hours, profile, and delivery zones',
                href: '/partners/dashboard/settings',
                icon: Settings,
                iconClass: 'bg-[#FE8C00]/10 text-[#FE8C00]',
              },
            ].map(({ title, description, href, icon: Icon, iconClass }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="group flex min-w-0 items-center gap-3 rounded-xl px-1 py-2.5 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FE8C00] sm:px-2"
                >
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${iconClass}`}>
                    <Icon aria-hidden="true" size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold text-slate-950">{title}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">
                      {description}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    size={17}
                    className="shrink-0 text-slate-500 transition-colors group-hover:text-[#FE8C00]"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <RequirementsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        checks={failedChecks}
      />
      <GoOnlineConfirmationModal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={() => {
          setIsConfirmModalOpen(false);
          performStatusUpdate(true);
        }}
      />
    </div>
  )
}