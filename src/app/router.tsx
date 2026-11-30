import { createBrowserRouter } from 'react-router-dom'

import { AppShell } from '@/components/layout/AppShell'
import { ErrorBoundary } from '@/components/system/ErrorBoundary'

/**
 * Route table. Pages are code-split with `route.lazy`, so the initial bundle
 * only carries the app shell.
 */
export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <ErrorBoundary />,
    children: [
      {
        index: true,
        lazy: async () => {
          const { HomePage } = await import('@/pages/HomePage')
          return { Component: HomePage }
        },
      },
      {
        path: 'explore',
        lazy: async () => {
          const { ExplorePage } = await import('@/pages/ExplorePage')
          return { Component: ExplorePage }
        },
      },
      {
        path: 'profile',
        lazy: async () => {
          const { ProfilePage } = await import('@/pages/ProfilePage')
          return { Component: ProfilePage }
        },
      },
      {
        path: 'settings',
        lazy: async () => {
          const { SettingsPage } = await import('@/pages/SettingsPage')
          return { Component: SettingsPage }
        },
      },
      {
        path: '*',
        lazy: async () => {
          const { NotFoundPage } = await import('@/pages/NotFoundPage')
          return { Component: NotFoundPage }
        },
      },
    ],
  },
])
