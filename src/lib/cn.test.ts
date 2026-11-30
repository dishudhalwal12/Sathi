import { describe, expect, it } from 'vitest'

import { cn } from '@/lib/cn'

describe('cn', () => {
  it('joins plain strings', () => {
    expect(cn('a', 'b')).toBe('a b')
  })

  it('ignores falsy values', () => {
    expect(cn('a', false, null, undefined, '', 'b')).toBe('a b')
  })

  it('flattens arrays', () => {
    expect(cn('a', ['b', ['c', false]], 'd')).toBe('a b c d')
  })

  it('includes truthy object keys only', () => {
    expect(cn({ active: true, hidden: false }, 'extra')).toBe('active extra')
  })

  it('returns an empty string when nothing matches', () => {
    expect(cn()).toBe('')
  })
})
