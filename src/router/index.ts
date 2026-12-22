import { studioPaymentReturn } from '@/utils/studioPaymentReturn'
import { createRouter, createWebHistory } from 'vue-router'
import { resolveCoinTab } from '@/utils/coinTabs'
import { isDesktopLoginPath } from '@/utils/desktopLogin'
const HomeView = () => import('../views/HomeView.vue')
import { useAccountStore } from '@/stores/web3'
import { useModalStore, useStateStore } from '@/stores/common'
import { GlobalModalType } from '@/types'
const HomeTagDetail = () => import('@/views/tag-detail/HomeTagDetail.vue')
const BuyAndSellView = () => import('@/views/buy-sell/BuyAndSellView.vue')
const TweetSpaceDetail = () => import('@/views/space-detail/TweetSpaceDetail.vue')
const TweetPostDetail = () => import('@/views/post-detail/TweetPostDetail.vue')
const ProfileView = () => import('@/views/profile/ProfileView.vue')
const WalletView = () => import('@/views/wallet/WalletView.vue')
const NotificationView = () => import('@/views/notification/NotificationView.vue')
const LoginCallBack = () => import('@/views/LoginCallBack.vue')
const ClankerDetail = () => import('@/views/clanker/ClankerDetail.vue')
const TipTokenRecord = () => import('@/views/wallet/TipTokenRecord.vue')
const UserView = () => import('@/views/profile/UserView.vue')
const PredictDetail = () => import('@/views/predict-detail/Index.vue')
const PredictEventDetail = () => import('@/views/predict-event-detail/Index.vue')
const MindShareIndex = () => import('@/views/mind-share/Index.vue')
const BuidlerView = () => import('@/views/buidler/BuidlerView.vue')
import { useChainStore } from '@/stores/chain'
import { getChainIdFromSlug, getChainPath, isProductChain } from '@/config/chains'

const chainPrefix = '/:chain(bsc|rh)?'

const router = createRouter({
  // @ts-ignore
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/:chain(bsc)/account/login',
      alias: '/:chain(bsc)/desktop-account',
      name: 'desktop-login',
      component: () => import('@/views/DesktopAccount.vue'),
      meta: { tabBar: false, topBar: false },
    },
    {
      path: '/:chain(bsc)/games/:id',
      component: () => import('@/views/DesktopGame.vue'),
      meta: { tabBar: false, topBar: true },
    },
    {
      path: `${chainPrefix}/:commerceid?`,
      name: 'home',
      component: HomeView,
      meta: { tabBar: true, topBar: true, keepAlive: true, mainMenu: 'coin' }
    },
    {
      path: '/:chain(bsc)/pokemon/gacha',
      component: () => import('@/views/PokemonGacha.vue'),
      meta: { tabBar: false, topBar: false },
    },
    {
      path: '/:chain(bsc)/pokemon/wallet',
      component: () => import('@/views/PokemonWallet.vue'),
      meta: { tabBar: false, topBar: false },
    },
    {
      path: '/:chain(bsc)/distribution-checkout',
      alias: '/:chain(bsc)/studio-privy-checkout',
      component: () => import('@/views/DistributionCheckout.vue'),
      meta: { tabBar: false, topBar: false },
    },
    {
      path: '/:chain(bsc)/pokemon/nft-checkout',
      component: () => import('@/views/PokemonNftCheckout.vue'),
      meta: { tabBar: false, topBar: false },
    },
    {
      path: `${chainPrefix}/pokemon`,
      name: 'pokemon-entry',
      alias: '/pokemon-login.html',
      component: () => import('@/views/PokemonEntry.vue'),
      meta: { tabBar: false, topBar: false }
    },
    {
      path: `${chainPrefix}/feed`,
      name: 'feed',
      component: HomeView,
      meta: { tabBar: true, topBar: true, keepAlive: true, mainMenu: 'tag' }
    },
    {
      path: `${chainPrefix}/buidler`,
      name: 'buidler',
      component: BuidlerView,
      meta: { tabBar: true, topBar: true, keepAlive: true }
    },
    {
      path: `${chainPrefix}/coins`,
      name: 'coins',
      redirect: to => ({
        name: to.query.tab === 'ip' ? 'buidler' : 'home',
        params: { chain: to.params.chain },
        query: to.query.tab === 'ip' ? { tab: 'ipshare' } : to.query,
      }),
    },
    {
      path: `${chainPrefix}/predictions`,
      name: 'predictions',
      redirect: to => ({ name: 'home', params: { chain: to.params.chain } })
    },
    {
      path: `${chainPrefix}/commerce/:commerceid?`,
      name: 'commerce',
      component: () => import('@/views/BlinkLanding.vue'),
      meta: { tabBar: true, topBar: true, mainMenu: 'tag' }
    },
    {
      path: '/:chain(bsc)/studio/game-economy/:gameId([a-f0-9]{64})',
      name: 'studio-game-economy',
      component: () => import('@/views/tag-detail/GameCommunity.vue'),
      meta: { tabBar: true, topBar: true, mainMenu: 'tag' },
    },
    {
      path: '/:chain(bsc)/tag-detail/:id/games/:gameId([a-f0-9]{64})',
      name: 'game-community',
      component: () => import('@/views/tag-detail/GameCommunity.vue'),
      meta: { tabBar: true, topBar: true, mainMenu: 'tag' },
    },
    {
      path: `${chainPrefix}/tag-detail/:id/:sellsman?`,
      name: 'tag-detail',
      component: HomeTagDetail,
      meta: { tabBar: true, topBar: true, keepAlive: true }
    },
    {
      path: `${chainPrefix}/buy-sell/:id/:sellsman?`,
      name: 'buy-sell',
      component: BuyAndSellView
    },
    {
      path: `${chainPrefix}/space-detail/:id`,
      name: 'space-detail',
      component: TweetSpaceDetail
    },
    {
      path: `${chainPrefix}/post-detail/:id`,
      name: 'post-detail',
      component: TweetPostDetail
    },
    {
      path: `${chainPrefix}/profile`,
      name: 'profile',
      component: ProfileView,
      meta: { tabBar: true, topBar: true, gotoHome: true, keepAlive: true }
    },
    {
      path: '/:chain(bsc)/social-user/:accountId([1-9][0-9]{0,19})',
      name: 'social-user',
      component: () => import('@/views/profile/SocialProfile.vue'),
      meta: { tabBar: true, topBar: true }
    },
    {
      path: `${chainPrefix}/user/:username`,
      name: 'user',
      component: UserView,
      meta: { tabBar: true, topBar: true }
    },
    {
      path: `${chainPrefix}/wallet`,
      name: 'wallet',
      component: WalletView,
      meta: { tabBar: true, topBar: true, gotoHome: true, keepAlive: true }
    },
    {
      path: `${chainPrefix}/notification`,
      name: 'notification',
      component: NotificationView
    },
    {
      path: `${chainPrefix}/login`,
      name: 'login-call-back',
      component: () => import('@/views/LoginCallBack.vue')
    },
    {
      path: `${chainPrefix}/clanker/token/:token`,
      name: 'clanker-token',
      component: ClankerDetail,
      meta: { tabBar: true, topBar: true }
    },
    {
      path: `${chainPrefix}/tip-record`,
      name: 'tip-record',
      component: TipTokenRecord
    },
    {
      path: `${chainPrefix}/callback`,
      name: 'privy-callback',
      component: () => import("@/views/Callback.vue")
    },
    {
      path: `${chainPrefix}/predict/battle/:id`,
      name: 'predict-battle',
      component: PredictDetail
    },
    {
      path: `${chainPrefix}/mindshare`,
      name: 'mindshare',
      component: MindShareIndex
    },
    {
      path: `${chainPrefix}/predict/event/:id`,
      name: 'predict-event',
      component: PredictEventDetail
    },
    {
      path: `${chainPrefix}/about`,
      // Retired page: preserve the chain for bookmarks and shared links.
      redirect: to => ({ name: 'home', params: { chain: to.params.chain } })
    },
    {
      path: `${chainPrefix}/baskets`,
      name: 'baskets',
      redirect: to => ({ name: 'home', params: { chain: to.params.chain }, query: { tab: 'baskets' } })
    },
    {
      path: `${chainPrefix}/baskets/:address/fees`,
      name: 'basket-fees',
      component: () => import('@/views/baskets/BasketFeesView.vue'),
      meta: { tabBar: true, topBar: true }
    },
    {
      path: `${chainPrefix}/baskets/:address`,
      name: 'basket-detail',
      component: () => import('@/views/baskets/BasketDetailView.vue'),
      meta: { tabBar: true, topBar: true }
    }
  ]
})

router.beforeEach(async (to, from, next) => {
  const chainStore = useChainStore()
  const routeChain = Array.isArray(to.params.chain) ? to.params.chain[0] : to.params.chain
  const routeChainId = getChainIdFromSlug(routeChain)
  const queryChainId = Number(Array.isArray(to.query.chainId) ? to.query.chainId[0] : to.query.chainId)

  if (to.name === 'pokemon-entry' && to.path === '/pokemon-login.html') {
    const bsc = getChainIdFromSlug('bsc')
    if (bsc && chainStore.activeChainId !== bsc) chainStore.setActiveChain(bsc, { reload: false })
    next()
    return
  }

  // Older clients may have interpreted /bsc/pokemon as a short Blinks link.
  if (to.name === 'commerce' && to.params.commerceid === 'pokemon' &&
      typeof to.query.state === 'string' && /^[0-9a-f-]{36}$/.test(to.query.state)) {
    next({ name: 'pokemon-entry', params: { chain: routeChain }, query: { state: to.query.state }, replace: true })
    return
  }

  // Preserve Privy's authorization parameters while the persistent SDK consumes them.
  // A pending game login returns to the existing callback page, even when Privy sends it to /.
  const gameReturn = sessionStorage.getItem('login-redirect')
  if (to.name !== 'privy-callback' && gameReturn &&
      (/^\/(bsc|rh)\/pokemon\?state=[0-9a-f-]{36}$/.test(gameReturn) || isDesktopLoginPath(gameReturn) || studioPaymentReturn(gameReturn)) &&
      to.query.privy_oauth_code && to.query.privy_oauth_state && ['twitter','google'].includes(String(to.query.privy_oauth_provider))) {
    next({ name: 'privy-callback', params: { chain: gameReturn.split('/')[1] }, query: to.query, replace: true })
    return
  }

  // 兼容旧链接：URL 路径链 > ?chainId= > 浏览器记忆，并统一重定向到 /bsc 或 /rh 前缀。
  if (!routeChainId) {
    const chainId = isProductChain(queryChainId) ? queryChainId : chainStore.activeChainId
    const query = { ...to.query }
    delete query.chainId
    // Initial deep links should be canonicalized in place. Internal navigation must
    // remain a push so the browser Back action returns to the page that opened it.
    next({
      path: getChainPath(chainId, to.path),
      query,
      hash: to.hash,
      replace: !from.name,
    })
    return
  }

  if (routeChainId !== chainStore.activeChainId) {
    // 只切换页面数据链；用户发起交易时再由现有流程同步钱包网络。
    chainStore.setActiveChain(routeChainId, { reload: false })
  }

  // 路径已经明确链时移除旧 query，避免同一个链接出现两个相互冲突的链标识。
  if ('chainId' in to.query) {
    const query = { ...to.query }
    delete query.chainId
    next({ path: to.path, query, hash: to.hash, replace: true })
    return
  }

  const predictionRoutes = new Set(['predictions', 'predict-battle', 'predict-event'])
  const predictionFeatures = chainStore.deployment.features
  const predictionUnavailable = predictionRoutes.has(String(to.name)) && !predictionFeatures.prediction
  const predictionMainUnavailable = to.name === 'predictions' && !predictionFeatures.predictionMainEntry
  if (predictionUnavailable || predictionMainUnavailable) {
    next({ path: '/' })
    return
  }
  // 隐藏 MindShare 页面：任何访问都重定向回首页
  if (to.path === '/mindshare' || to.name === 'mindshare') {
    next({ path: '/' })
    return
  }

  const account = useAccountStore().getAccountInfo
  if (to.meta.gotoHome && !account?.twitterId) {
    // 记录目标页，登录成功后回跳（App.vue 监听 login 事件处理）
    sessionStorage.setItem('login-redirect', to.fullPath)
    useModalStore().setModalVisible(true, GlobalModalType.Login)
    next({
      path: from.fullPath
    })
    return
  }

  // 主菜单路由化：/、/coins、/predictions 共用 HomeView，由路由 meta 驱动菜单状态
  if (to.meta.mainMenu) {
    const stateStore = useStateStore()
    stateStore.setActiveMainMenu(to.meta.mainMenu as 'tag' | 'coin' | 'prediction')
    if (to.meta.mainMenu === 'coin') {
      const coinTab = to.query.tab
      stateStore.setCoinSubMenu(resolveCoinTab(coinTab, !!account?.twitterId))
    }
  }
  next();
})

export default router
