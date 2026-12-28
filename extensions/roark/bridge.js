window.addEventListener('roark-coopelectric-probe', event => {
  event.preventDefault()
  try {
    if (!chrome.runtime?.id) return
    const detail = chrome.runtime.getManifest().version
    window.dispatchEvent(new CustomEvent('roark-coopelectric-version', { detail }))
  } catch {
    // La consulta informará si Chrome invalidó esta pestaña durante una actualización.
  }
})

let port
function disconnect() {
  const previous = port
  port = null
  try {
    previous?.disconnect()
  } catch {
    // Un puerto de una versión anterior puede haber dejado de existir.
  }
}

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return
  const { type, period, request } = event.data || {}
  if (type === 'roark-stop') return disconnect()
  if (type !== 'roark-query' || !/^\d{4}-\d{2}$/.test(period)) return
  disconnect()
  function send(reply) {
    window.postMessage({ ...reply, type: 'roark-invoices', request, period }, location.origin)
  }
  try {
    if (!chrome.runtime?.id) return send({ status: 'reload' })
    const current = chrome.runtime.connect({ name: 'invoices' })
    port = current
    let completed = false
    current.onDisconnect.addListener(() => {
      // Chrome expone el error de conexión solo durante este evento.
      const failed = Boolean(chrome.runtime?.lastError)
      if (current !== port) return
      port = null
      if (!completed) send({ status: failed ? 'missing' : 'reload' })
    })
    current.onMessage.addListener(reply => {
      completed = ['ready', 'closed', 'error'].includes(reply.status)
      if (port === current) send(reply)
    })
    current.postMessage(period)
  } catch {
    disconnect()
    send({ status: 'reload' })
  }
})
