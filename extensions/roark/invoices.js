let authenticated = false
let retried = false

function readInvoices(period) {
  const hashRoute = location.hash.startsWith("#/")
  const route = new URL(hashRoute ? location.hash.slice(1) : location.pathname + (location.search || ""), 'https://oficinavirtual.coopelectric.com.ar/')
  if (route.pathname === '/ingresar' || route.pathname === '/login' || document.querySelector('input[type=password]')) {
    const expired = authenticated || route.searchParams.get('motivo') === 'sesion-vencida'
    return { status: expired ? 'expired' : 'login' }
  }
  if (!['/inicio', '/facturas'].includes(route.pathname) && !document.querySelector('app-authenticated-layout')) {
    return { status: route.pathname === '/' ? 'loading' : 'navigate' }
  }
  authenticated = true
  if (route.pathname !== '/facturas' || route.searchParams.get('impagas') !== '0') {
    location.replace((hashRoute ? '#' : '') + '/facturas?impagas=0')
    return { status: 'loading' }
  }
  const cards = document.querySelectorAll('app-invoice-card')
  const progress = cards.length
  if (document.querySelector('.scope-loading, [aria-busy=true].list')) {
    return { status: 'loading', progress }
  }
  const failures = Array.from(document.querySelectorAll('ui-alert .failed button'))
    .filter(button => button.textContent.trim() === 'Reintentar')
  if (failures.length && !retried) {
    retried = true
    for (const button of failures) button.click()
    return { status: 'loading', progress }
  }
  const more = Array.from(document.querySelectorAll('button'))
    .find(button => button.textContent.includes('Ver más comprobantes'))
  if (more) {
    more.click()
    return { status: 'loading', progress, expanding: true }
  }
  if (!cards.length && !/No hay facturas para mostrar|No hay comprobantes con estos filtros|no tenés suministros/i.test(document.body.innerText)) {
    if (/No pudimos cargar/i.test(document.body.innerText)) return { status: 'error', cause: 'office' }
    return { status: 'loading', progress }
  }
  const invoices = []
  const periods = new Set()
  let skipped = 0
  const [year, month] = period.split('-')
  for (const card of cards) {
    const field = selector => card.querySelector(selector)?.textContent.trim()
    const type = field('.type')
    if (type && !/^factura\b/i.test(type)) continue
    const cardMonth = field('.period strong')
    const cardYear = field('.period .year')?.replace(/^\/\s*/, '')
    if (!cardMonth || !cardYear) {
      skipped++
      continue
    }
    if (/^\d{4}$/.test(cardYear) && /^(0?[1-9]|1[0-2])$/.test(cardMonth)) {
      periods.add(cardYear + '-' + cardMonth.padStart(2, '0'))
    }
    if (cardMonth.padStart(2, '0') !== month || cardYear !== year) continue
    const category = card.matches('.is-water') ? 'water' : card.matches('.is-energy') ? 'electricity' : null
    if (!category) continue
    const supply = field('.service')?.match(/(?:·|N[.º°]*)\s*(?:N[.º°]*\s*)?([0-9][0-9./-]*)\s*$/i)?.[1]
    const amount = field('.amount')
    if (!supply || !amount) {
      skipped++
      continue
    }
    invoices.push({ category, supply, amount })
  }
  return { status: 'ready', invoices, skipped, progress, failed: failures.length, latestPeriod: [...periods].sort().pop() }
}


let logoutClicked = false
function closeSession() {
  const path = location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname
  if (/^\/(ingresar|login)(\?|$)/.test(path)) return { status: 'loggedOut' }
  const menu = document.querySelector('app-user-menu')
  if (menu && !logoutClicked) {
    const exit = Array.from(menu.querySelectorAll('button.action'))
      .find(button => button.textContent.trim() === 'Cerrar sesión')
    if (exit) {
      logoutClicked = true
      exit.click()
    } else {
      menu.querySelector('button[aria-controls="menu-cuenta"]:not([aria-expanded="true"])')?.click()
    }
  }
  return { status: 'closing' }
}

chrome.runtime.onMessage.addListener(({ period, logout }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !/^\d{4}-\d{2}$/.test(period)) return
  if (logout) return respond(closeSession())
  const reply = readInvoices(period)
  respond({ ...reply, authenticated: authenticated && reply.status === 'loading' })
})
