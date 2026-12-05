import { useEffect, useRef, useState } from 'react'
import {
  getBackendConnectionErrorMessage,
  verifyBackendConnection,
} from '../services/backendConnectionService'
import './BackendConnectionCheck.css'

type CheckState = {
  status: 'idle' | 'checking' | 'success' | 'error'
  message: string
}

export function BackendConnectionCheck() {
  const [check, setCheck] = useState<CheckState>({
    status: 'idle',
    message: 'Not tested',
  })
  const requestId = useRef(0)
  const mounted = useRef(false)
  const pending = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      requestId.current += 1
    }
  }, [])

  const runCheck = async () => {
    if (pending.current) return
    pending.current = true
    const currentRequestId = ++requestId.current
    setCheck({ status: 'checking', message: 'Checking authenticated connection…' })

    try {
      await verifyBackendConnection()
      if (mounted.current && requestId.current === currentRequestId) {
        setCheck({ status: 'success', message: 'Authenticated backend connection succeeded.' })
      }
    } catch (error) {
      if (mounted.current && requestId.current === currentRequestId) {
        setCheck({ status: 'error', message: getBackendConnectionErrorMessage(error) })
      }
    } finally {
      pending.current = false
    }
  }

  return (
    <aside className="backend-connection-check" aria-label="Local backend diagnostic">
      <strong>Local backend test</strong>
      <button
        type="button"
        disabled={check.status === 'checking'}
        onClick={() => void runCheck()}
      >
        {check.status === 'checking' ? 'Testing…' : 'Test backend connection'}
      </button>
      <p className={`backend-connection-check-result is-${check.status}`} role="status" aria-live="polite">
        {check.message}
      </p>
    </aside>
  )
}
