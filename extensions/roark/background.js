// Cada consulta controla exclusivamente la pestaña creada por la extensión.
chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'invoices' || port.sender.frameId !== 0) return
  const origin = port.sender.origin || new URL(port.sender.url).origin
  if (!['https://app.roark.uno', 'https://dev.roark.uno', 'http://dev.roark.uno', 'http://dev.roark.uno:5173',
        'http://localhost:5173', 'http://127.0.0.1:5173'].includes(origin)) {
    port.disconnect()
    return
  }

  let stopped = false
  let tabId
  let timer
  function stop() {
    stopped = true
    clearTimeout(timer)
    if (tabId) chrome.tabs.remove(tabId).catch(() => {})
    tabId = null
  }
  port.onDisconnect.addListener(stop)
  port.onMessage.addListener(async period => {
    if (!/^\d{4}-\d{2}$/.test(period) || stopped) return
    try {
      port.postMessage({ status: 'opening' })
      const popup = await chrome.windows.create({
        url: 'https://oficinavirtual.coopelectric.com.ar/', type: 'popup', width: 460, height: 650,
      })
      tabId = popup.tabs[0].id
      if (stopped) return stop()
      let lastProgress = -1
      let lastChange = Date.now()
      let minimized = false
      let waitingForLogin = false
      let completed
      let logoutDeadline
      async function poll() {
        if (stopped) return
        const reply = await chrome.tabs.sendMessage(tabId, { period, logout: Boolean(completed) }).catch(() => null)
        if (stopped) return
        if (completed) {
          const loggedOut = reply?.status === 'loggedOut'
          if (loggedOut || Date.now() >= logoutDeadline) {
            port.postMessage({ ...completed, loggedOut })
            return stop()
          }
          timer = setTimeout(poll, 200)
          return
        }
        if (!reply && !await chrome.tabs.get(tabId).catch(() => null)) {
          port.postMessage({ status: 'closed' })
          return stop()
        }
        const status = reply?.status || 'loading'
        const login = status === 'login' || status === 'expired'
        if (waitingForLogin || status !== 'loading' || (reply?.progress ?? -1) > lastProgress) {
          lastProgress = reply?.progress ?? -1
          lastChange = Date.now()
        }
        if (Date.now() - lastChange > 90000) {
          port.postMessage({ status: 'error', cause: reply ? 'timeout' : 'access', progress: lastProgress })
          return stop()
        }
        waitingForLogin = login
        if (login && minimized) {
          await chrome.windows.update(popup.id, { state: 'normal', focused: true })
            .then(() => { minimized = false })
            .catch(() => {})
        } else if (reply?.authenticated && !minimized) {
          minimized = true
          await chrome.windows.update(popup.id, { state: 'minimized' }).catch(() => {})
        }
        if (stopped) return
        if (status === 'ready') {
          completed = reply
          logoutDeadline = Date.now() + 5000
          return poll()
        }
        port.postMessage(reply || { status })
        if (status === 'error') return stop()
        timer = setTimeout(poll, reply?.expanding ? 120 : 700)
      }
      poll()
    } catch {
      if (!stopped) port.postMessage({ status: 'error' })
      stop()
    }
  })
})
