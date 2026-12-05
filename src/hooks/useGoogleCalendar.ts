import { useContext } from 'react'
import { GoogleCalendarContext } from '../contexts/googleCalendarContextValue'

export function useGoogleCalendar() {
  const context = useContext(GoogleCalendarContext)
  if (!context) throw new Error('Google Calendar features must be rendered inside GoogleCalendarProvider.')
  return context
}
