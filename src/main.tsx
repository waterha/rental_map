import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import './account.css'

const AdminApp = lazy(() => import('./AdminApp'))
const isAdminRoute = /^\/adminer\/?$/.test(window.location.pathname)
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{isAdminRoute ? <Suspense fallback={<div role="status" style={{ padding: 40 }}>正在加载管理控制台…</div>}><AdminApp /></Suspense> : <App />}</React.StrictMode>)
