import assert from 'node:assert/strict'
import test from 'node:test'
import {
  GoogleCalendarApiError,
  getGoogleCalendarProfile,
  insertOrUpdateManagedGoogleCalendarEvent,
} from '../src/services/googleCalendarApi.ts'

const resource = {
  id: '0'.repeat(52),
  summary: 'Acme — Interview',
  description: 'Company: Acme',
  start: { dateTime: '2026-12-05T15:00:00.000Z', timeZone: 'America/Indiana/Indianapolis' },
  end: { dateTime: '2026-12-05T16:00:00.000Z', timeZone: 'America/Indiana/Indianapolis' },
  extendedProperties: { private: { tracklineKey: '0'.repeat(52) } },
}

test('Calendar identity uses the OpenID userinfo endpoint with the access token', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init }
    return new Response(JSON.stringify({ sub: 'google-subject', email: 'person@example.com', email_verified: true }))
  }
  try {
    const profile = await getGoogleCalendarProfile('test-access-token')
    assert.equal(profile.sub, 'google-subject')
    assert.equal(request.url, 'https://www.googleapis.com/oauth2/v3/userinfo')
    assert.equal(request.init.headers.Authorization, 'Bearer test-access-token')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('an ambiguous insert conflict only updates an existing event with Trackline ownership metadata', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), method: init.method, headers: init.headers })
    if (init.method === 'POST') return new Response('{}', { status: 409 })
    if (init.method === 'GET') {
      return new Response(JSON.stringify({
        id: resource.id,
        status: 'confirmed',
        etag: '"calendar-v1"',
        extendedProperties: { private: { tracklineKey: resource.id } },
      }))
    }
    return new Response(JSON.stringify({
      id: resource.id,
      status: 'confirmed',
      htmlLink: 'https://calendar.google.com/calendar/event?eid=example',
      extendedProperties: { private: { tracklineKey: resource.id } },
    }))
  }
  try {
    const event = await insertOrUpdateManagedGoogleCalendarEvent('test-access-token', 'calendar@example.com', resource)
    assert.equal(event.id, resource.id)
    assert.deepEqual(requests.map(({ method }) => method), ['POST', 'GET', 'PATCH'])
    assert.equal(requests[2].headers['If-Match'], '"calendar-v1"')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a cancelled Trackline event is restored with the latest details before it can be linked', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), method: init.method, headers: init.headers, body: init.body })
    if (init.method === 'POST') return new Response('{}', { status: 409 })
    if (init.method === 'GET') {
      return new Response(JSON.stringify({
        id: resource.id,
        status: 'cancelled',
        etag: '"calendar-v1"',
        extendedProperties: { private: { tracklineKey: resource.id } },
      }))
    }
    return new Response(JSON.stringify({
      id: resource.id,
      status: 'confirmed',
      htmlLink: 'https://calendar.google.com/calendar/event?eid=restored',
      extendedProperties: { private: { tracklineKey: resource.id } },
    }))
  }
  try {
    const event = await insertOrUpdateManagedGoogleCalendarEvent(
      'test-access-token',
      'calendar@example.com',
      { ...resource, summary: 'Updated interview details' },
    )
    assert.equal(event.status, 'confirmed')
    assert.deepEqual(requests.map(({ method }) => method), ['POST', 'GET', 'PATCH'])
    assert.equal(JSON.parse(requests[2].body).status, 'confirmed')
    assert.equal(JSON.parse(requests[2].body).summary, 'Updated interview details')
    assert.equal(requests[2].headers['If-Match'], '"calendar-v1"')
  } finally { globalThis.fetch = originalFetch }
})

test('a cancelled event that remains inactive after restoration is not returned as success', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_url, init) => init.method === 'POST'
    ? new Response('{}', { status: 409 })
    : init.method === 'GET'
      ? new Response(JSON.stringify({
          id: resource.id,
          status: 'cancelled',
          extendedProperties: { private: { tracklineKey: resource.id } },
        }))
      : new Response(JSON.stringify({
          id: resource.id,
          status: 'cancelled',
          extendedProperties: { private: { tracklineKey: resource.id } },
        }))
  try {
    await assert.rejects(
      insertOrUpdateManagedGoogleCalendarEvent('test-access-token', 'calendar@example.com', resource),
      /did not confirm restoration/,
    )
  } finally { globalThis.fetch = originalFetch }
})

test('a rejected cancellation restoration preserves the Calendar API error', async () => {
  const originalFetch = globalThis.fetch
  const methods = []
  globalThis.fetch = async (_url, init) => {
    methods.push(init.method)
    if (init.method === 'POST') return new Response('{}', { status: 409 })
    if (init.method === 'GET') {
      return new Response(JSON.stringify({
        id: resource.id,
        status: 'cancelled',
        extendedProperties: { private: { tracklineKey: resource.id } },
      }))
    }
    return new Response('{}', { status: 400 })
  }
  try {
    await assert.rejects(
      insertOrUpdateManagedGoogleCalendarEvent('test-access-token', 'calendar@example.com', resource),
      (error) => error instanceof GoogleCalendarApiError && error.kind === 'request',
    )
    assert.deepEqual(methods, ['POST', 'GET', 'PATCH'])
  } finally { globalThis.fetch = originalFetch }
})

test('an event without a status in the insert response is fetched before being returned', async () => {
  const originalFetch = globalThis.fetch
  const methods = []
  globalThis.fetch = async (_url, init) => {
    methods.push(init.method)
    return init.method === 'POST'
      ? new Response(JSON.stringify({ id: resource.id }))
      : new Response(JSON.stringify({ id: resource.id, status: 'confirmed' }))
  }
  try {
    const event = await insertOrUpdateManagedGoogleCalendarEvent('test-access-token', 'calendar@example.com', resource)
    assert.equal(event.status, 'confirmed')
    assert.deepEqual(methods, ['POST', 'GET'])
  } finally { globalThis.fetch = originalFetch }
})

test('a conflicting event without a Trackline marker is never overwritten', async () => {
  const originalFetch = globalThis.fetch
  const methods = []
  globalThis.fetch = async (_url, init) => {
    methods.push(init.method)
    return init.method === 'POST'
      ? new Response('{}', { status: 409 })
      : new Response(JSON.stringify({
          id: resource.id,
          status: 'confirmed',
          extendedProperties: { private: { tracklineKey: 'another-owner' } },
        }))
  }
  try {
    await assert.rejects(
      insertOrUpdateManagedGoogleCalendarEvent('test-access-token', 'calendar@example.com', resource),
      /not managed by Trackline/,
    )
    assert.deepEqual(methods, ['POST', 'GET'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('authorization failures are classified without returning response bodies', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'private server response' }), { status: 401 })
  try {
    await assert.rejects(
      getGoogleCalendarProfile('test-access-token'),
      (error) => error instanceof GoogleCalendarApiError
        && error.kind === 'unauthorized'
        && !error.message.includes('private server response'),
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
