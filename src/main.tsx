import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@fontsource/tajawal/400.css'
import '@fontsource/tajawal/500.css'
import '@fontsource/tajawal/700.css'
import '@fontsource/tajawal/800.css'
import './styles.css'
import { AuthProvider } from './app/session'
import { AppRoutes } from './app/routes'

const query = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 4000, refetchOnWindowFocus: true } } })
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={query}>
  <AuthProvider><BrowserRouter><AppRoutes /></BrowserRouter></AuthProvider>
</QueryClientProvider></StrictMode>)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined) })
}
