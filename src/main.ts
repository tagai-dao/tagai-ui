import "element-plus/dist/index.css"
import "element-plus/theme-chalk/dark/css-vars.css"
import "element-plus/theme-chalk/dark/css-vars.css"

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import VueApexCharts from "vue3-apexcharts";
import i18n from "@/lang";

import { watchForUpdates } from './service-worker/updates'
import App from './App.vue'
import router from './router'
import './assets/style/main.css'
import { VueQrcodeReader } from 'vue-qrcode-reader';
import { initTheme } from '@/composables/useTheme'
import { initNativeApp } from '@/utils/native'

import { isDesktopLoginPath } from '@/utils/desktopLogin'
import { prepareLoginStorage } from '@/utils/publicSnapshot'
if (/^\/(?:pokemon-login\.html|(?:bsc|rh)\/pokemon)\/?$/.test(location.pathname) ||
    new URLSearchParams(location.search).has('privy_oauth_state')) {
    prepareLoginStorage()
}

// 在挂载前应用主题，避免暗/亮闪烁
initTheme()

import { createRoot } from 'react-dom/client'
import { setVeauryOptions } from 'veaury'
setVeauryOptions({
    react: {
        createRoot
    }
})

watchForUpdates()
const app = createApp(App)
app.config.globalProperties.$apexcharts = VueApexCharts;

app.use(createPinia())
app.use(router)
app.use(i18n)
app.use(VueApexCharts as any)
app.use(VueQrcodeReader)

// Register the native return listener before Privy mounts (including cold starts).
initNativeApp(router).catch(() => {
    console.error('Failed to initialize native app handlers')
}).finally(async () => {
    // Finish the root -> /bsc/callback redirect before Privy consumes the
    // single-use query. A late router navigation can restore a spent code.
    if (new URLSearchParams(location.search).has('privy_oauth_state') &&
        isDesktopLoginPath(sessionStorage.getItem('login-redirect'))) {
        await router.isReady().catch(() => {})
    }
    app.mount('#app')
})

void import('@/utils/androidUpdates').then(({ initAndroidUpdates }) => initAndroidUpdates())
    .catch(error => console.warn('Update checker initialization failed:', error))
