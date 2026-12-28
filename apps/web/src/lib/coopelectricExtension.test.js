import { setImmediate } from 'node:timers'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { invoicePreview, invoiceInput } from './coopelectric.js'

test('sesión activa en la oficina virtual con rutas #, minimización e importe de agua', () => {
  const source = readFileSync(new URL('../../../../extensions/roark/invoices.js', import.meta.url), 'utf8')
  const location = { pathname: '/', hash: '#/inicio', replace(hash) { this.hash = hash } }
  const fields = { '.period strong': '12', '.period .year': '/2026', '.service': 'Agua · N.º 1075', '.amount': '$ 2.345,00' }
  const card = {
    matches: selector => selector === '.is-water',
    querySelector: selector => fields[selector] && { textContent: fields[selector] },
  }
  let receive, result
  runInNewContext(source, {
    URL, URLSearchParams, location,
    document: { querySelector: () => null, querySelectorAll: selector => selector === 'app-invoice-card' ? [card, { ...card, matches: () => false }] : [] },
    chrome: { runtime: { id: 'test', onMessage: { addListener: listener => { receive = listener } } } },
  })
  const query = () => receive({ period: '2026-12' }, { id: 'test' }, reply => { result = { ...reply, period: '2026-12' } })
  query()
  assert.equal(location.hash, '#/facturas?impagas=0')
  assert.equal(result.authenticated, true)
  query()
  const preview = invoicePreview(result, '2026-12', 'water', '1075')
  assert.equal(invoiceInput(preview, {}, { configured: true, amount: 100 }), '$ 2.345,00')
  location.hash = '#/ingresar?motivo=sesion-vencida'
  query()
  assert.equal(result.status, 'expired')
})

test('desde una página autenticada abre facturas con o sin ruta en el fragmento', () => {
  const source = readFileSync(new URL('../../../../extensions/roark/invoices.js', import.meta.url), 'utf8')
  for (const prefix of ['#', '']) {
    let destination, receive, result
    const location = {
      pathname: prefix ? '/' : '/suministros', hash: prefix ? '#/suministros' : '',
      replace(url) { destination = url },
    }
    runInNewContext(source, {
      URL, location,
      document: { querySelector: selector => selector === 'app-authenticated-layout' ? {} : null },
      chrome: { runtime: { id: 'test', onMessage: { addListener: listener => { receive = listener } } } },
    })
    receive({ period: '2026-12' }, { id: 'test' }, reply => { result = reply })
    assert.equal(destination, prefix + '/facturas?impagas=0')
    assert.equal(result.authenticated, true)
  }
})

test('Chrome y el proceso de fondo admiten HTTPS de desarrollo solo en el origen autorizado', () => {
  const read = file => readFileSync(new URL('../../../../extensions/roark/' + file, import.meta.url), 'utf8')
  const bridge = JSON.parse(read('manifest.json')).content_scripts.find(script => script.js.includes('bridge.js'))
  assert.ok(bridge.matches.includes('https://dev.roark.uno/*'))
  let connect
  runInNewContext(read('background.js'), {
    chrome: { runtime: { onConnect: { addListener: listener => { connect = listener } } } },
  })
  for (const origin of ['https://dev.roark.uno', 'http://dev.roark.uno', 'https://dev.roark.uno.example']) {
    let accepted = false
    connect({ name: 'invoices', sender: { origin, frameId: 0 }, disconnect() {},
      onDisconnect: { addListener() {} }, onMessage: { addListener() { accepted = true } } })
    assert.equal(accepted, !origin.endsWith('.example'))
  }
})

test('restaura la ventana al vencer la sesión y retoma el mismo período tras el ingreso', async () => {
  const source = readFileSync(new URL('../../../../extensions/roark/background.js', import.meta.url), 'utf8')
  let connect, start, next, now = 0
  const states = [], messages = [], closed = []
  const loading = { status: 'loading', authenticated: true }
  const replies = [{ status: 'login' }, loading, { status: 'expired' }, { status: 'expired' }, loading, { status: 'ready' }, { status: 'loggedOut' }]
  runInNewContext(source, {
    Date: { now: () => now },
    setTimeout(callback) { next = callback },
    clearTimeout() { next = null },
    chrome: {
      runtime: { onConnect: { addListener(listener) { connect = listener } } },
      windows: {
        create: async () => ({ id: 7, tabs: [{ id: 8 }] }),
        update: async (id, options) => { states.push([id, options.state]) },
      },
      tabs: {
        sendMessage: async (id, query) => {
          assert.equal(id, 8)
          assert.equal(query.period, '2026-12')
          assert.equal(query.logout, replies.length === 1)
          return replies.shift()
        },
        remove: async id => closed.push(id),
      },
    },
  })
  connect({ name: 'invoices', sender: { frameId: 0, origin: 'https://dev.roark.uno' },
    onDisconnect: { addListener() {} }, onMessage: { addListener(listener) { start = listener } },
    postMessage: message => messages.push(message.status),
  })
  await start('2026-12')
  await new Promise(resolve => setImmediate(resolve))
  await next()
  await next()
  now += 180000
  await next()
  assert.deepEqual(closed, [])
  assert.deepEqual(states, [[7, 'minimized'], [7, 'normal']])
  await next()
  await next()
  assert.deepEqual(states.at(-1), [7, 'minimized'])
  assert.deepEqual(messages, ['opening', 'login', 'loading', 'expired', 'expired', 'loading', 'ready'])
  assert.deepEqual(closed, [8])
  assert.equal(next, null)
})

test('si Chrome invalida la extensión, pide recargar la pestaña y permite desconectar', () => {
  const source = readFileSync(new URL('../../../../extensions/roark/bridge.js', import.meta.url), 'utf8')
  for (const id of [undefined, 'test']) {
    const listeners = {}, messages = []
    const window = {
      addEventListener(name, fn) { listeners[name] = fn },
      postMessage(data) { messages.push(data) },
    }
    const runtime = { id, connect() { throw new Error('Extension context invalidated.') } }
    const origin = 'https://dev.roark.uno'
    runInNewContext(source, { window, location: { origin }, chrome: { runtime } })
    const data = { type: 'roark-query', period: '2026-12', request: 'abc' }
    listeners.message({ source: window, origin, data })
    assert.deepEqual({ ...messages[0] }, { ...data, type: 'roark-invoices', status: 'reload' })
    listeners.message({ source: window, origin, data: { type: 'roark-stop' } })
  }
})

test('al finalizar abre la cuenta, cierra sesión y confirma el regreso al ingreso', () => {
  let receive, reply, open = false
  const location = { hash: '#/facturas?impagas=0' }
  const menu = {
    querySelectorAll: () => open ? [{ textContent: ' Cerrar sesión ', click() { location.hash = '#/ingresar' } }] : [],
    querySelector: () => ({ click() { open = true } }),
  }
  runInNewContext(readFileSync(new URL('../../../../extensions/roark/invoices.js', import.meta.url), 'utf8'), {
    URL, location, document: { querySelector: selector => selector === 'app-user-menu' ? menu : null },
    chrome: { runtime: { id: 'test', onMessage: { addListener(listener) { receive = listener } } } },
  })
  for (const expected of ['closing', 'closing', 'loggedOut']) {
    receive({ period: '2026-12', logout: true }, { id: 'test' }, result => { reply = result })
    assert.equal(reply.status, expected)
  }
})

test('reintenta suministros fallidos una vez y conserva las facturas disponibles', () => {
  const source = readFileSync(new URL('../../../../extensions/roark/invoices.js', import.meta.url), 'utf8')
  const fields = { '.period strong': '11', '.period .year': '/2026', '.service': 'Agua · N.º 1075', '.amount': '$ 2.345,00' }
  const card = {
    matches: selector => selector === '.is-water',
    querySelector: selector => fields[selector] && { textContent: fields[selector] },
  }
  let receive, result, clicks = 0
  const retry = { textContent: 'Reintentar', click() { clicks++ } }
  const document = {
    querySelector: () => null,
    querySelectorAll: selector => selector === 'app-invoice-card' ? [card] : selector === 'ui-alert .failed button' ? [retry] : [],
  }
  runInNewContext(source, {
    URL, document, location: { hash: '#/facturas?impagas=0' },
    chrome: { runtime: { id: 'test', onMessage: { addListener: listener => { receive = listener } } } },
  })
  const query = () => receive({ period: '2026-12' }, { id: 'test' }, reply => { result = reply })
  query()
  assert.equal(result.status, 'loading')
  fields['.period strong'] = '12'
  query()
  assert.equal(clicks, 1)
  assert.equal(result.failed, 1)
  assert.equal(result.invoices[0].amount, '$ 2.345,00')
})
