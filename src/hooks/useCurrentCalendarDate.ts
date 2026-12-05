import { useEffect, useState } from 'react'
import { getCalendarDate, getMillisecondsUntilNextCalendarDate } from '../utils/applicationGoal.mjs'

export function useCurrentCalendarDate(timeZone: string) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let timer: number | null = null
    const scheduleNextDate = () => {
      const currentTime = new Date()
      const delay = getMillisecondsUntilNextCalendarDate(currentTime, timeZone)
      timer = window.setTimeout(() => {
        setNow(Date.now())
        scheduleNextDate()
      }, delay + 1000)
    }
    const refresh = () => {
      if (timer !== null) window.clearTimeout(timer)
      setNow(Date.now())
      scheduleNextDate()
    }
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }

    scheduleNextDate()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [timeZone])

  return getCalendarDate(new Date(now), timeZone)
}
