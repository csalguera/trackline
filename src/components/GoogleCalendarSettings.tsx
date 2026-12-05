import { Icon } from './Icon'
import { useGoogleCalendar } from '../hooks/useGoogleCalendar'

export function GoogleCalendarSettings() {
  const calendar = useGoogleCalendar()
  const savedSettings = calendar.settings
  const isConfigured = Boolean(savedSettings?.calendarId)
  const isStaleSetup = calendar.canRecoverSetup

  const recoverSetup = () => {
    if (!window.confirm('The previous calendar creation may have succeeded. Trackline cannot safely identify a calendar by display name alone. Continue only after verifying that no previous Trackline calendar was created; cancel if unsure.')) return
    void calendar.connect({ recoverSetup: true })
  }

  return <section className="settings-card" id="calendar">
    <div className="settings-card-title">
      <h2>Google Calendar</h2>
      <p>Export events manually to a dedicated Trackline calendar. Trackline does not sync event changes automatically.</p>
    </div>
    <div className="connection-row">
      <span className="google-calendar-icon"><Icon name="calendar" /></span>
      <div>
        <b>{savedSettings?.setupState
          ? 'Calendar setup needs attention'
          : isConfigured
            ? calendar.isAuthorized ? 'Connected to Google Calendar' : 'Calendar configured'
            : 'Calendar not connected'}</b>
        <small>{savedSettings?.setupState
          ? `${savedSettings.googleAccountEmail} · Setup state: ${savedSettings.setupState}. No new calendar is created automatically.`
          : isConfigured
            ? `${savedSettings?.googleAccountEmail} · ${savedSettings?.calendarName} calendar`
            : calendar.isConfigured
              ? 'Authorize the Google account linked to your Trackline sign-in.'
              : 'Add a Google OAuth web client ID to enable Calendar access.'}</small>
      </div>
      {savedSettings?.setupState
        ? isStaleSetup
          ? <button className="secondary-button" disabled={!calendar.isIdentityServicesReady || calendar.isAuthorizing} onClick={recoverSetup}>{calendar.isAuthorizing ? 'Checking…' : 'Review and retry setup'}</button>
          : <button className="secondary-button" disabled>{calendar.isAuthorizing ? 'Setting up…' : 'Setup in progress'}</button>
        : isConfigured
          ? calendar.isAuthorized
            ? <button className="secondary-button" disabled={calendar.isAuthorizing} onClick={() => void calendar.disconnect()}>{calendar.isAuthorizing ? 'Disconnecting…' : 'Disconnect'}</button>
            : <button className="primary-button" disabled={!calendar.isIdentityServicesReady || calendar.isAuthorizing} onClick={() => void calendar.connect()}>{calendar.isAuthorizing ? 'Connecting…' : 'Reauthorize'}</button>
          : <button className="primary-button" disabled={!calendar.isConfigured || !calendar.isIdentityServicesReady || calendar.isAuthorizing} onClick={() => void calendar.connect()}>{calendar.isAuthorizing ? 'Connecting…' : 'Connect Google Calendar'}</button>}
    </div>
    {calendar.calendarMissing && savedSettings?.calendarId && !savedSettings.setupState && <div className="calendar-setup-warning" role="status">
      <p>The configured Trackline calendar could not be found. Create a replacement only if you want to continue exporting events.</p>
      <button className="secondary-button" disabled={!calendar.isIdentityServicesReady || calendar.isAuthorizing} onClick={() => void calendar.connect({ replaceMissingCalendar: true })}>
        {calendar.isAuthorizing ? 'Creating replacement…' : 'Create replacement calendar'}
      </button>
    </div>}
    {calendar.pendingCalendarSave && <div className="calendar-setup-warning" role="alert">
      <p>The calendar was created, but its identifier has not yet been saved to Trackline. Retry saving to avoid creating a duplicate.</p>
      <button className="secondary-button" disabled={calendar.isAuthorizing} onClick={() => void calendar.retrySaveCalendar()}>
        {calendar.isAuthorizing ? 'Saving…' : 'Retry saving calendar'}
      </button>
    </div>}
    {calendar.settingsError && <p className="form-error calendar-settings-message" role="alert">{calendar.settingsError}</p>}
    {calendar.error && <p className="form-error calendar-settings-message" role="alert">{calendar.error}</p>}
    <p className="calendar-privacy-note">Trackline requests only the permission needed to manage events in its own calendar. Access tokens stay in memory and are discarded when you disconnect or sign out. Disconnecting does not delete events already exported to Google Calendar.</p>
  </section>
}
