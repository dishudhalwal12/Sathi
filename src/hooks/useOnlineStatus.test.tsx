import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useOnlineStatus } from '@/hooks/useOnlineStatus'

let online = true

beforeEach(() => {
  online = true
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => online,
  })
})

describe('useOnlineStatus', () => {
  it('reports the current connectivity state', () => {
    const { result } = renderHook(() => useOnlineStatus())
    expect(result.current).toBe(true)
  })

  it('updates when the browser goes offline and back online', () => {
    const { result } = renderHook(() => useOnlineStatus())

    act(() => {
      online = false
      window.dispatchEvent(new Event('offline'))
    })
    expect(result.current).toBe(false)

    act(() => {
      online = true
      window.dispatchEvent(new Event('online'))
    })
    expect(result.current).toBe(true)
  })
})
