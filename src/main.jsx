import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { AccountProvider } from './utils/account'

// Images fade in once loaded (see the img rules at the end of App.css).
// load and error don't bubble, so listen in the capture phase. Images that
// were already loaded when added (from cache) are marked straight away.
const markLoaded = img => img.setAttribute('data-loaded', '')
document.addEventListener('load', e => { if (e.target.tagName === 'IMG') markLoaded(e.target) }, true)
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') markLoaded(e.target) }, true)
new MutationObserver(records => {
  for (const r of records) for (const n of r.addedNodes) {
    if (n.nodeType !== 1) continue
    for (const img of n.tagName === 'IMG' ? [n] : n.querySelectorAll('img')) if (img.complete) markLoaded(img)
  }
}).observe(document.documentElement, { childList: true, subtree: true })

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AccountProvider>
      <App />
    </AccountProvider>
  </React.StrictMode>
)
