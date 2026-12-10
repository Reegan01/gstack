import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { PRODUCT } from './lib/brand'

document.title = PRODUCT.replace(/^./, (c) => c.toUpperCase())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
