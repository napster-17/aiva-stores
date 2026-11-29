//src/app/partners/dashboard/online-orders/OrderQueueSkeleton.tsx
'use client'

import { cardClass } from './OrderWorkspace'

export default function OrderQueueSkeleton({
  kind = 'orders',
}: {
  kind?: 'orders' | 'returns'
}) {
  return (
    <div role="status" className="grid gap-3">
      <span className="sr-only">Loading {kind}…</span>
      {[0, 1].map(index => (
        <div
          key={index}
          aria-hidden="true"
          className={`${cardClass} relative overflow-hidden border-slate-200`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-orange-50">
            <div className="order-skeleton-shimmer h-full w-1/3 bg-gradient-to-r from-transparent via-orange-300 to-transparent" />
          </div>

          <div className="mb-4 flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="h-11 w-11 shrink-0 rounded-2xl bg-slate-100" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-4 w-32 max-w-full rounded bg-slate-200" />
              <div className="h-3 w-24 max-w-full rounded bg-slate-100" />
            </div>
            <div className="h-6 w-20 shrink-0 rounded-full bg-slate-100" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.62fr)]">
            <div className="space-y-3">
              <div className="h-7 w-24 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-100" />
              <div className="h-12 rounded-2xl border border-slate-100 bg-slate-50" />
            </div>
            <div className="h-24 rounded-2xl bg-slate-100" />
          </div>
        </div>
      ))}
      <style jsx>{`
        .order-skeleton-shimmer {
          animation: order-skeleton-sweep 1.45s ease-in-out infinite;
        }

        @keyframes order-skeleton-sweep {
          from { transform: translateX(-100%); }
          to { transform: translateX(400%); }
        }

        @media (prefers-reduced-motion: reduce) {
          .order-skeleton-shimmer { animation: none; }
        }
      `}</style>
    </div>
  )
}