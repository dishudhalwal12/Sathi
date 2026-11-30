import { Suspense } from 'react'
import { RouterProvider } from 'react-router-dom'

import { router } from '@/app/router'
import { AppSplash } from '@/components/system/AppSplash'
import { OnlineStatusListener } from '@/components/system/OnlineStatusListener'
import { ThemeSync } from '@/components/system/ThemeSync'

/**
 * Application entry point.
 *
 * Everything that must live above the router (global listeners, theme sync,
 * connectivity plumbing) is mounted here.
 */
export default function App() {
  return (
    <>
      <ThemeSync />
      <OnlineStatusListener />

      <Suspense fallback={<AppSplash />}>
        <RouterProvider router={router} />
      </Suspense>
    </>
  )
}
