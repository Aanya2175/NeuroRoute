import { useCallback, useEffect, useRef, useState } from 'react'

export function useAsync<T>(fn: () => Promise<T>, pollMs?: number, onError?: (e: Error) => void) {
  const [data, setData] = useState<T | undefined>()
  const [error, setError] = useState<Error | undefined>()
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn); fnRef.current = fn
  const errRef = useRef(onError); errRef.current = onError
  const failed = useRef(false)
  const load = useCallback(async () => {
    try {
      const d = await fnRef.current(); setData(d); setError(undefined); failed.current = false
    } catch (e) {
      const err = e as Error; setError(err)
      if (!failed.current) errRef.current?.(err) // toast once per outage
      failed.current = true
    } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    void load()
    if (!pollMs) return
    const t = setInterval(() => { if (!document.hidden) void load() }, pollMs)
    return () => clearInterval(t)
  }, [load, pollMs])
  return { data, error, loading, reload: load }
}
