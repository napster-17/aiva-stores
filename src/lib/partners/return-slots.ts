//src/lib/partners/return-slots.ts
const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

function hourLabel(hour: number) {
  return String(hour % 12 || 12)
}

export function getReturnSlots(now = new Date()) {
  const parts = indiaClock.formatToParts(now)
  const part = (type: string) => parts.find(entry => entry.type === type)?.value ?? ''
  const today = `${part('year')}-${part('month')}-${part('day')}`
  const hour = Number(part('hour'))
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10)

  return [today, tomorrow].flatMap((date, dayIndex) =>
    Array.from({ length: 13 }, (_, index) => index + 8)
      .filter(start => dayIndex > 0 || start + 1 > hour)
      .map(start => {
        const end = start + 1
        const slot = `${hourLabel(start)}–${hourLabel(end)} ${end < 12 ? 'AM' : 'PM'}`
        return {
          value: `${date} ${slot}`,
          label: `${dayIndex === 0 ? 'Today' : 'Tomorrow'}, ${slot}`,
        }
      }),
  )
}