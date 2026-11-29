//src/app/partners/dashboard/online-orders/OrderWorkspace.tsx
'use client'

import { useId, useRef, useState } from 'react'
import { CalendarClock, Check, ChevronDown, Clock3, Package, PackageOpen, Truck, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export const cardClass =
  'min-w-0 rounded-[24px] border bg-white p-4 shadow-[0_3px_16px_rgba(15,23,42,0.05)] sm:p-5'

export const attentionClass =
  'border-[#FE8C00]'

export const actionAreaClass =
  'rounded-2xl bg-[#F4F6FA] p-3 sm:p-4'

export const fieldClass =
  'min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#202733] outline-none focus:border-[#FE8C00] focus:ring-2 focus:ring-[#FE8C00]/30 disabled:opacity-60'

export const primaryClass =
  'min-h-11 whitespace-normal rounded-xl bg-[#FF8500] font-bold text-white shadow-sm transition-colors hover:bg-[#E67700] hover:text-white focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:opacity-50'

export const secondaryClass =
  'min-h-11 whitespace-normal rounded-xl border-slate-200 bg-white font-semibold text-[#202733] hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-[#FE8C00]'

export const dangerClass =
  'min-h-11 whitespace-normal rounded-xl border-slate-200 bg-white text-[#B42318] hover:border-red-200 hover:bg-red-50 hover:text-red-800 focus-visible:ring-red-500'

export const linkClass =
  'inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#202733] hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FE8C00]'

export const queueToolbarClass =
  'flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2'

export const queueFilterClass =
  'min-h-11 rounded-xl px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FE8C00]'

export const queueFilterActiveClass =
  'bg-white text-[#A84300] ring-1 ring-inset ring-orange-200 shadow-sm'

export const queueFilterIdleClass =
  'text-slate-600 hover:bg-slate-100'

export const queueFilterAttentionClass =
  'bg-[#FF8500] text-white hover:bg-[#E67700] aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-white'

export function PendingCountBadge({
  count,
  label,
}: {
  count: number | null | undefined
  label: string
}) {
  if (count == null || count <= 0) return null

  return (
    <span className="inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-white px-1.5 text-xs font-bold tabular-nums text-[#B84700]">
      {count}
      <span className="sr-only"> {label}</span>
    </span>
  )
}

export const errorClass =
  'rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800'

const statusColors: Record<string, string> = {
  pending: 'border border-orange-200 bg-white text-[#A84300]',
  submitted: 'border border-orange-200 bg-white text-[#A84300]',
  accepted: 'bg-[#ECFDF3] text-[#166534]',
  approved: 'bg-[#ECFDF3] text-[#166534]',
  out_for_delivery: 'bg-[#EFF8FF] text-[#175CD3]',
  delivered: 'bg-[#ECFDF3] text-[#166534]',
  replaced: 'bg-[#ECFDF3] text-[#166534]',
  refunded: 'bg-[#ECFDF3] text-[#166534]',
  cancelled: 'bg-[#FEF3F2] text-[#B42318]',
  rejected: 'bg-[#FEF3F2] text-[#B42318]',
  failed: 'bg-[#FEF3F2] text-[#B42318]',
  failed_replacement_delivery: 'bg-[#FEF3F2] text-[#B42318]',
  cannot_replace: 'bg-[#F1F4F8] text-[#344054]',
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
        statusColors[status] ?? 'bg-slate-100 text-slate-700'
      }`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {label}
    </span>
  )
}

type PickerOption = {
  value: string
  label: string
  icon: LucideIcon
  disabled?: boolean
}

export function WorkspacePicker({
  label,
  placeholder,
  icon: TriggerIcon,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string
  placeholder: string
  icon: LucideIcon
  options: readonly PickerOption[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const expanded = open && !disabled
  const selectedLabel = options.find(option => option.value === value)?.label ?? placeholder

  function closeAndFocus() {
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div
      className="relative min-w-0 flex-1 basis-full"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && expanded) {
          event.preventDefault()
          closeAndFocus()
        }
      }}
    >
      <p id={`${id}-label`} className="mb-1.5 text-xs font-semibold text-slate-600">
        {label}
      </p>

      <button
        ref={triggerRef}
        type="button"
        aria-labelledby={`${id}-label ${id}-value`}
        aria-expanded={expanded}
        aria-controls={expanded ? `${id}-options` : undefined}
        disabled={disabled}
        onClick={() => setOpen(previous => !previous)}
        className={`flex min-h-12 w-full items-center gap-3 rounded-xl border bg-white px-3 text-left shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-60 ${
          expanded ? 'border-orange-500' : 'border-slate-200 hover:border-orange-300'
        }`}
      >
        <TriggerIcon size={17} className="shrink-0 text-orange-600" aria-hidden="true" />
        <span id={`${id}-value`} className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
          {selectedLabel}
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-slate-500 motion-safe:transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div
          id={`${id}-options`}
          role="group"
          aria-labelledby={`${id}-label`}
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-64 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.28)]"
        >
          {options.map(({ value: optionValue, label: optionLabel, icon: Icon, disabled: optionDisabled }) => {
            const selected = optionValue === value

            return (
              <button
                key={optionValue}
                type="button"
                aria-pressed={selected}
                disabled={optionDisabled}
                onClick={() => {
                  onChange(optionValue)
                  closeAndFocus()
                }}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 disabled:opacity-50 ${
                  selected ? 'bg-slate-100' : 'hover:bg-slate-50'
                }`}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-100 bg-white text-orange-600">
                  <Icon size={15} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-800">
                  {optionLabel}
                </span>
                {selected && <Check size={16} className="shrink-0 text-orange-600" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function DeliveryAgentPicker({
  agents,
  currentAgent,
  value,
  disabled,
  onChange,
}: {
  agents: readonly { id: string; full_name: string }[]
  currentAgent: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const options: PickerOption[] = [
    { value: '', label: 'Deliver myself', icon: Truck },
    ...agents.map(agent => ({ value: agent.id, label: agent.full_name, icon: UserRound })),
  ]

  if (currentAgent && !agents.some(agent => agent.id === currentAgent)) {
    options.push({
      value: currentAgent,
      label: 'Current agent unavailable',
      icon: UserRound,
      disabled: true,
    })
  }

  return (
    <WorkspacePicker
      label="Delivery assignment"
      placeholder="Choose an agent"
      icon={Truck}
      options={options}
      value={value}
      disabled={disabled}
      onChange={onChange}
    />
  )
}

export function ReplacementSlotPicker({
  slots,
  value,
  disabled,
  onChange,
}: {
  slots: readonly { value: string; label: string }[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <WorkspacePicker
      label="Replacement slot"
      placeholder="Select a slot"
      icon={CalendarClock}
      options={[
        { value: '', label: 'Select a slot', icon: CalendarClock },
        ...slots.map(slot => ({ ...slot, icon: CalendarClock })),
      ]}
      value={value}
      disabled={disabled}
      onChange={onChange}
    />
  )
}

export const ORDER_RESPONSE_WINDOW_MS = 10 * 60 * 1000

export function OrderResponseTimer({ deadline, now }: {
  deadline: number
  now: number
}) {
  const remainingMs = Number.isFinite(deadline)
    ? Math.max(0, deadline - now)
    : 0
  const remainingSeconds = Math.ceil(remainingMs / 1000)
  const expired = remainingSeconds === 0
  const urgent = remainingSeconds <= 60
  const minutes = String(Math.floor(remainingSeconds / 60)).padStart(2, '0')
  const seconds = String(remainingSeconds % 60).padStart(2, '0')
  const progress = Math.min(100, (remainingMs / ORDER_RESPONSE_WINDOW_MS) * 100)
  const label = expired
    ? 'Acceptance window closed'
    : urgent
      ? 'Final minute to accept'
      : 'Time left to accept'

  return (
    <div
      className={`rounded-2xl border px-4 py-3 ${
        urgent ? 'border-[#FECDCA] bg-[#FFF5F4]' : 'border-slate-200 bg-[#F8FAFC]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
              urgent ? 'bg-[#FEE4E2] text-[#B42318]' : 'bg-[#FF8500] text-white'
            }`}
          >
            <Clock3 size={17} />
          </span>

          <p className={`text-sm font-semibold ${urgent ? 'text-[#B42318]' : 'text-slate-700'}`}>
            {label}
          </p>
        </div>

        <span
          role="timer"
          aria-label={label}
          className={`ml-auto whitespace-nowrap text-[32px] font-bold leading-none tracking-tight tabular-nums ${
            urgent ? 'text-[#B42318]' : 'text-[#202733]'
          }`}
        >
          {minutes}:{seconds}
        </span>
      </div>

      <div
        aria-hidden="true"
        className={`mt-3 h-1.5 overflow-hidden rounded-full ${
          urgent ? 'bg-[#FEE4E2]' : 'bg-slate-200'
        }`}
      >
        <div
          className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700 motion-safe:ease-linear ${
            urgent ? 'bg-[#D92D20]' : 'bg-[#FE8C00]'
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  )
}

export function ItemThumbnail({ url }: { url?: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  return (
    <span
      aria-hidden="true"
      className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-white text-slate-400"
    >
      {url && url !== failedUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- Catalog URLs can span multiple hosts.
        <img
          src={url}
          alt=""
          width={44}
          height={44}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain p-1"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <Package size={18} />
      )}
    </span>
  )
}

export function QueueFeedback({ kind, loading }: {
  kind: 'orders' | 'returns'
  loading?: boolean
}) {
  if (loading) {
    return (
      <div role="status" className="grid gap-4 xl:grid-cols-2">
        <span className="sr-only">Loading {kind}…</span>
        {[0, 1].map(key => (
          <div
            key={key}
            aria-hidden="true"
            className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 motion-safe:animate-pulse"
          >
            <div className="h-4 w-1/3 rounded bg-slate-200" />
            <div className="h-3 w-1/2 rounded bg-slate-100" />
            <div className="h-14 rounded-2xl bg-slate-100" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="grid justify-items-center gap-3 rounded-3xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center">
      <span className="rounded-2xl border border-orange-200 bg-white p-3 text-orange-600">
        <PackageOpen size={23} aria-hidden="true" />
      </span>
      <p className="text-sm font-semibold text-slate-700">No {kind} in this view</p>
    </div>
  )
}