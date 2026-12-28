import { useEffect, useEffectEvent, useState } from 'react'

export const extensionUrl = '/roark-coopelectric-0.7.5.zip'

const messages = {
  opening: 'Abriendo la oficina virtual…',
  login: 'Iniciá sesión en Coopelectric',
  loading: 'Consultando facturas…',
  navigate: 'Abrí Facturas y pagos en Coopelectric',
  expired: 'Venció la sesión de Coopelectric. Volvé a ingresar en la ventana de la oficina virtual. La consulta continuará automáticamente.',
  error: 'No se pudieron leer las facturas',
  ready: 'Vista previa de Coopelectric · Sin guardar',
  waiting: 'Esperando la extensión Roark…',
  reload: 'La pestaña perdió la conexión con la extensión. Guardá los cambios, recargá Roark con Ctrl + F5 y volvé a conectar.',
  missing: 'No respondió la extensión. Recargá la extensión en chrome://extensions y actualizá esta página.',
  closed: 'Se cerró la oficina antes de leer las facturas.',
}

export function useCoopelectric(period, rows) {
  const visibleIds = useEffectEvent(() => new Set(rows.map(row => row.id)))
  const [connection, setConnection] = useState(0)
  const [result, setResult] = useState(null)
  function connect() {
    setResult(null)
    setConnection(value => value + 1)
  }
  useEffect(() => {
    if (!connection) return
    const rowIds = visibleIds()
    const request = connection + '-' + performance.now()
    // Las versiones anteriores pueden atender la consulta sin anunciar su versión.
    let version
    function onVersion(event) { version = event.detail }
    window.addEventListener('roark-coopelectric-version', onVersion)
    const detected = !window.dispatchEvent(new Event('roark-coopelectric-probe', { cancelable: true }))
    window.removeEventListener('roark-coopelectric-version', onVersion)
    const timer = setTimeout(() => setResult({ period, status: detected ? 'missing' : 'install' }), detected ? 8000 : 2000)
    function receive(event) {
      const data = event.data
      if (event.source !== window || event.origin !== location.origin ||
          data?.type !== 'roark-invoices' || data.request !== request || data.period !== period) return
      clearTimeout(timer)
      setResult({ ...data, rowIds, legacy: detected && (!version || ['0.6.0', '0.7.0', '0.7.1', '0.7.2', '0.7.3', '0.7.4'].includes(version)) })
    }
    window.addEventListener('message', receive)
    window.postMessage({ type: 'roark-query', period, request }, location.origin)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      window.postMessage({ type: 'roark-stop' }, location.origin)
    }
  }, [connection, period])
  const current = result?.period === period ? result : null
  let message = current ? messages[current.status] : connection ? messages.waiting : ''
  if (current?.status === 'loading' && current.progress) message += ` ${current.progress} comprobantes visibles`
  if (current?.status === 'error') {
    const reasons = {
      office: 'La oficina virtual informó un error al cargar los datos.',
      timeout: 'La oficina dejó de responder durante la lectura.',
      access: 'Verificá el acceso de la extensión a la oficina virtual.',
    }
    message = reasons[current.cause] || message
    if (current.legacy) message += ' Actualizá la extensión a la versión 0.7.5.'
  }
  const status = current?.status ?? (connection ? 'waiting' : 'idle')
  return { connect, result: current, message, status }
}
