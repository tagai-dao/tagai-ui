import { ElNotification } from 'element-plus'
import i18n from '@/lang'

export function watchForUpdates() {
  if (!import.meta.env.PROD || location.protocol !== 'https:' || !('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker
  let controller = workers.controller
  let pending = false
  let lastCheck = Date.now()

  function check() {
    if (document.hidden) return
    if (pending) {
      pending = false
      ElNotification({ title: 'TagAI', message: i18n.global.t('pwaUpdate'), type: 'info', duration: 10000 })
    }
    if (!navigator.onLine || Date.now() - lastCheck < 5 * 60_000) return
    lastCheck = Date.now()
    workers.getRegistration().then(reg => {
      if (reg && !reg.installing) return reg.update()
    }).catch(() => { /* Retain the active release while offline. */ })
  }

  workers.addEventListener('controllerchange', () => {
    const next = workers.controller
    if (controller && next && next !== controller) pending = true
    controller = next
    check()
  })
  document.addEventListener('visibilitychange', check)
  window.addEventListener('online', check)
  window.setInterval(check, 30 * 60_000)
}
