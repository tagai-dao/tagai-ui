<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAccountStore } from '@/stores/web3'
import { useChainStore } from '@/stores/chain'
import { useModalStore } from '@/stores/common'
import { BACKEND_API_URL } from '@/config'
import { post } from '@/apis/axios'
import { signLink } from '@/utils/steemLink'
import RegisterSteem from './RegisterSteem.vue'

const { locale } = useI18n()
const tr = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
const account = useAccountStore()
const modal = useModalStore()
const chain = useChainStore()
const chainId = chain.activeChainId
const version = account.sessionVersion
const twitterId = String(account.getAccountInfo.twitterId)
const resume = modal.modalParams?.resume
const registering = ref(false)
const busy = ref(false)
const error = ref('')
const wif = ref('')
const username = ref('')
const checkedName = ref('')
const votes = ref(false)
const posts = ref(false)
const removing = ref(false)
const state = ref<{name: string, linked: boolean, votes: boolean, posts: boolean, canSync: boolean}>()
const legacy = computed(() => state.value?.name && !state.value.linked)
const postingAccount = computed(() => state.value?.name || checkedName.value)
let mounted = true
function current() {
  return mounted && modal.modalVisible && account.isSessionCurrent(version) &&
    String(account.getAccountInfo?.twitterId) === twitterId && chain.activeChainId === chainId
}
function close(proceed = false) {
  if (!current()) return
  wif.value = ''
  modal.setModalVisible(false)
  if (proceed) resume?.()
}
function changeUsername() {
  checkedName.value = ''
  wif.value = ''
  error.value = ''
}
watch([() => account.getAccountInfo?.twitterId, () => account.sessionVersion, () => chain.activeChainId], () => {
  wif.value = ''
  modal.setModalVisible(false)
})
onUnmounted(() => { mounted = false; wif.value = '' })

async function request(action: string, params: object = {}) {
  if (!current()) throw new Error('SESSION')
  const result: any = await post(BACKEND_API_URL + '/register/steem', { action, twitterId, ...params },
    { refreshAuth: false, 'axios-retry': { retries: 0 }, headers: { 'X-Chain-Id': String(chainId) } })
    .catch(e => {
      if (e?.status === 401) throw new Error('SESSION')
      throw e
    })
  if (!current()) throw new Error('SESSION')
  if (result?.c !== 0) throw new Error(result?.m || 'UNAVAILABLE')
  return result.d
}
async function run(action: 'status' | 'checkName' | 'save' | 'unlink') {
  if (busy.value) return
  busy.value = true
  error.value = ''
  let stage: 'challenge' | 'sign' | 'save' | undefined
  try {
    if (action === 'checkName') {
      const name = username.value.trim().replace(/^@/, '').toLowerCase()
      const result = await request(action, { name })
      checkedName.value = result.name
      return
    }
    if (action === 'save') {
      const name = postingAccount.value
      if (!name) return
      stage = 'challenge'
      const { nonce } = await request('challenge')
      stage = 'sign'
      const proof = await signLink(wif.value, twitterId, name, nonce, votes.value, posts.value)
      stage = 'save'
      state.value = await request(action, proof)
    } else {
      state.value = await request(action, { name: state.value?.name })
    }
    const next = state.value!
    votes.value = next.votes
    posts.value = next.posts
    account.setAccount({ ...account.getAccountInfo, steemId: next.name || null })
    if (action !== 'status') close(action === 'save')
  } catch (e) {
    const messages: Record<string, string> = {
      SESSION: tr('TagAI 登录已过期，请重新登录后重试。', 'Your TagAI session expired. Sign in again and retry.'),
      INVALID: tr('请检查 Posting 私钥及账号。密钥必须能独立签名，且不能兼作其他权限。', 'Check your posting key and account. Use a dedicated key with sufficient weight.'),
      INVALID_NAME: tr('请输入有效的 Steem 用户名。', 'Enter a valid Steem username.'),
      NAME_TAKEN: tr('该 Steem 账号已绑定其他 TagAI 账号或正在注册，请使用其他账号。', 'This Steem account is linked to another TagAI account or awaiting registration. Use another account.'),
      RPC: tr('Steem 节点暂不可用，请稍后重试。', 'Steem is unavailable. Try again later.'),
      CONFLICT: tr('账号已关联或正在注册，请先核对原账户。', 'Account linked or registration pending. Check your original account.'),
      EXPIRED: tr('验证已过期，请重新确认。', 'Verification expired. Confirm again.'),
      SYNC_DISABLED: tr('自动同步暂不可用。', 'Automatic sync is unavailable.')
    }
    const fallback = {
      challenge: tr('无法发起 Steem 绑定验证，请稍后重试。', 'Could not start Steem verification. Try again later.'),
      sign: tr('本机未能完成 Steem 签名，请检查 Posting 私钥。', 'Could not sign on this device. Check your Steem posting key.'),
      save: tr('暂时无法确认 Steem 绑定结果。请重新打开「我的 → Steem」查看状态，再决定是否重试。',
        'Could not confirm the Steem link. Reopen Profile → Steem to check its status before retrying.')
    }
    error.value = messages[e instanceof Error ? e.message : ''] ||
      (stage ? fallback[stage] : tr('操作失败，请稍后重试。', 'Could not complete this action. Retry later.'))
  } finally { busy.value = false }
}
onMounted(() => run('status'))
</script>

<template>
  <RegisterSteem v-if="registering" />
  <section v-else class="steem-link">
    <header><strong>{{ tr('连接 Steem', 'Connect Steem') }}</strong>
      <button :aria-label="tr('关闭','Close')" @click="close()">×</button>
    </header>
    <template v-if="state">
      <div v-if="!state.name" class="tabs">
        <b>{{ tr('绑定已有账号', 'Link existing') }}</b>
        <button :disabled="busy" @click="wif = ''; registering = true">{{ tr('注册新账号', 'Register new') }}</button>
      </div>
      <a v-else :href="'https://steemit.com/@' + encodeURIComponent(state.name)" target="_blank" rel="noopener noreferrer">Steem · @{{ state.name }} ↗</a>
      <p v-if="legacy">{{ tr('此账号已关联或正在注册。', 'This account is linked or pending registration.') }}</p>
      <template v-else-if="removing">
        <p>{{ tr('解除绑定将删除托管密钥并停止后续同步，已上链的内容会保留。', 'Unlinking deletes the stored key and stops future sync. Published content remains on Steem.') }}</p>
        <button class="primary" :disabled="busy" @click="run('unlink')">{{ tr('确认解除绑定', 'Confirm unlink') }}</button>
        <button :disabled="busy" @click="removing = false">{{ tr('取消', 'Cancel') }}</button>
      </template>
      <form v-else-if="!postingAccount" class="name-step" @submit.prevent="run('checkName')">
        <label>{{ tr('Steem 用户名', 'Steem username') }}
          <input v-model.trim="username" autocomplete="off" autocapitalize="off" :spellcheck="false"
            :disabled="busy" placeholder="@username" @input="error = ''" />
        </label>
        <button type="submit" class="primary" :disabled="busy || !username">{{ tr('下一步', 'Next') }}</button>
      </form>
      <template v-else>
        <div v-if="!state.linked" class="account-step">
          <strong>@{{ postingAccount }}</strong>
          <button :disabled="busy" @click="changeUsername">{{ tr('修改用户名', 'Change username') }}</button>
        </div>
        <label>{{ state.linked ? tr('修改授权或换密钥时重新验证', 'Verify to change access or rotate key') : 'Private Posting Key' }}
          <input v-model.trim="wif" type="password" autocomplete="new-password" autocapitalize="off" :spellcheck="false" :disabled="busy"
            placeholder="Private Posting Key" @input="error = ''" />
        </label>
        <p>{{ tr('仅绑定时私钥留在本机。请勿输入主密码、Owner、Active 或 Memo 密钥。', 'Link only keeps your key on device. Never enter your master password, Owner, Active or Memo key.') }}</p>
        <fieldset :disabled="busy || !state.canSync">
          <label><input type="checkbox" v-model="votes" /> {{ tr('同步新点赞和策展投票', 'Sync new likes and votes') }}</label>
          <label><input type="checkbox" v-model="posts" /> {{ tr('同步新帖子和策展评论', 'Sync new posts and curation replies') }}</label>
        </fieldset>
        <p v-if="!state.canSync">{{ tr('自动同步暂不可用，可仅绑定。', 'Sync unavailable. Link only is available.') }}</p>
        <p v-if="votes || posts">{{ tr('开启同步将上传 Posting 私钥，由 TagAI 加密保存并代签。', 'Sync uploads your posting key for encrypted storage and automatic signing by TagAI.') }}</p>
        <p>{{ tr('绑定已有账号后，同步的帖子和评论的作者收益 100% 归你。', 'With an existing account, you keep 100% of author rewards on synced posts and replies.') }}</p>
        <button class="primary" :disabled="busy || !wif" @click="run('save')">
          {{ votes || posts ? tr('确认并授权同步', 'Confirm and allow sync') : tr('仅绑定，不同步', 'Link without sync') }}
        </button>
        <button v-if="state.linked" :disabled="busy" @click="wif = ''; removing = true">{{ tr('解除绑定', 'Unlink') }}</button>
      </template>
    </template>
    <p v-if="busy" role="status">{{ tr('正在验证…', 'Checking…') }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="!state && !busy" @click="run('status')">{{ tr('重试','Retry') }}</button>
    <button v-if="resume" :disabled="busy && !!state" @click="close(true)">{{ tr('继续策展', 'Continue to curation') }}</button>
  </section>
</template>

<style scoped>
.steem-link { display:grid; gap:14px; color:var(--el-text-color-primary); padding:8px; }
header,.tabs,.account-step { display:flex; justify-content:space-between; align-items:center; }
.name-step { display:grid; gap:14px; }
.account-step button { color:#df6700; }
header { font-size:21px; }
header button { font-size:26px; width:36px; }
.tabs { background:var(--el-fill-color-light); border-radius:24px; }
.tabs>* { flex:1; padding:10px 3px; text-align:center; }
.tabs b,.primary { background:linear-gradient(110deg,#ff7900,#ff9d44); color:white; border-radius:24px; }
.primary { min-height:44px; font-weight:600; }
input:not([type=checkbox]) { width:100%; background:transparent; border:1px solid var(--el-border-color); border-radius:12px; padding:12px; margin-top:5px; }
fieldset { display:grid; gap:10px; accent-color:#ff7900; }
p { color:var(--el-text-color-secondary); font-size:13px; line-height:1.5; }
a { color:#df6700; font-weight:600; overflow-wrap:anywhere; }
[role=alert] { color:var(--el-color-danger); }
button:disabled { opacity:.5; }
</style>
