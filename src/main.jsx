import React from 'react'
import ReactDOM from 'react-dom/client'
import { AccountProvider } from './utils/account'
import { installPressed } from './utils/pressed'
import { installNativeLocation } from './utils/native-location'
import { applyLiveData, refreshLiveData } from './utils/liveData'

installPressed()
installNativeLocation()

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

// layeredcity.com/app-signin: an emailed sign-in link requested from the iOS
// app lands here and is handed to the app (layeredcity://signin?…). Someone
// without the app can request a new link on the website instead.
function AppSignin() {
  const appUrl = 'layeredcity://signin' + window.location.search
  React.useEffect(() => { window.location.href = appUrl }, [appUrl])
  return (
    <div className="app-signin">
      <img src="/favicon.svg" alt="" width="56" height="56" />
      <h1>Opening Layered City…</h1>
      <p>If the app doesn’t open, tap the button below on the iPhone where you asked for the link.</p>
      <a className="app-signin__btn" href={appUrl}>Open the app</a>
      <p className="app-signin__fine">Not using the app? <a href="/account">Sign in on the website</a> to get a new link.</p>
    </div>
  )
}

// In the iOS app, newer data downloaded on an earlier launch is applied before
// App and the modules it imports load (src/utils/liveData.js).
async function start() {
  await applyLiveData()
  const { default: App } = await import('./App.jsx')
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      {window.location.pathname === '/app-signin' ? <AppSignin /> : (
        <AccountProvider>
          <App />
        </AccountProvider>
      )}
    </React.StrictMode>
  )
  setTimeout(refreshLiveData, 4000)
}
start()
