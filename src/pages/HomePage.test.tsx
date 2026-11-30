import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { HomePage } from '@/pages/HomePage'

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  )
}

describe('<HomePage />', () => {
  it('renders the greeting headline', () => {
    renderHome()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
  })

  it('shows the install call to action', () => {
    renderHome()
    expect(screen.getByRole('heading', { name: 'Install Sathi' })).toBeInTheDocument()
  })

  it('exposes a link into Explore and Settings', () => {
    renderHome()
    expect(screen.getByRole('link', { name: /open explore/i })).toHaveAttribute('href', '/explore')
    expect(screen.getByRole('link', { name: /open settings/i })).toHaveAttribute(
      'href',
      '/settings',
    )
  })
})
