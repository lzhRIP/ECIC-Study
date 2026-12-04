import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './features/vocab/vocab.css'
import { applyReduceMotion, readReduceMotion } from './lib/motion'

applyReduceMotion(readReduceMotion())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)