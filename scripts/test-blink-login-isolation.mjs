import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { resolve } from 'node:path'

// Execute the real React click handlers with an inert SDK; never authenticate.
const built = await build({
  stdin: { contents: `export {default as OAuth} from './src/react_app/LoginWithOAuth.jsx';
    export {default as Email} from './src/react_app/LoginWithEmail.jsx';
    export {default as AuthLoading} from './src/react_app/AuthLoading.jsx';
    export {default as Wallet} from './src/react_app/Wallet.jsx';
    export {isGoogleAccountId, userProfilePath} from './src/utils/userProfile.ts';
    export * from './src/utils/blinkLoginReturn.ts';`, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  plugins: [{ name: 'login-fixtures', setup(build) {
    const fixtures = {
      react: `export const useState = value => [value === 'email' && globalThis.emailStep ? globalThis.emailStep : value, () => {}];
        export const useRef = value => ({current:value});
        export const useCallback = fn => fn; export const useMemo = fn => fn();
        export const useEffect = () => {}; export const useLayoutEffect = () => {};`,
      'react/jsx-runtime': `export const jsx = (type, props) => ({type, props}); export const jsxs = jsx; export const Fragment = 'fragment';`,
      '@privy-io/react-auth': `export const useLoginWithOAuth = callbacks => {
        if (callbacks) globalThis.oauthCallback = callbacks.onComplete;
        return {state:{status:'initial'}, initOAuth: async ({provider}) => {globalThis.calls.push(provider)}};
      };
        export const useLoginWithEmail = () => ({state:{}, sendCode:async()=>{globalThis.calls.push('email-code')},
          loginWithCode:async()=>{globalThis.calls.push('email-login')}});
        export const usePrivy = () => ({logout:async()=>{}, getAccessToken:async()=>globalThis.privyToken,
          ...globalThis.privyWalletFixture});
        export const useWallets = () => ({wallets:[],ready:false});
        export const useCreateWallet = () => ({createWallet:()=>{}});
        export const useOAuthTokens = callbacks => {
          globalThis.tokenGrantCallback = callbacks.onOAuthTokenGrant;
          return {};
        };`,
      '@capacitor/core': `export const Capacitor = {getPlatform:()=> 'web'}; export const registerPlugin = () => ({});`,
      '@capacitor/app': `export const App = {};`,
      '@/utils/native.ts': `export const runNativeBrowserOAuth = start => start();`,
      '@/utils/emitter.ts': `export default {emit:(...args)=>globalThis.calls.push(args)};`,
      '../apis/api.ts': `export const privyEmailLogin = async () => ({});
        export const privyGoogleLogin = async token => {
          globalThis.calls.push(['google-api', token]);
          return {twitterId:'google-account', accountType:5, walletType:1};
        };
        export const privyLogin = async () => {globalThis.calls.push('x-api');};`,
      '@/apis/api.ts': `export const bondEthByPrivyAccToken = async () => {};`,
      '../utils/emitter.ts': `export default {emit:(...args)=>globalThis.calls.push(args)};`,
      '@/stores/web3': `export const useAccountStore = () => ({sessionVersion:0,isSessionCurrent:()=>true});`,
      '@/stores/privy': `export const usePrivyStore = () => ({signOut:async()=>globalThis.calls.push('sign-out')});`,
      'lodash.debounce': `export default fn => fn;`,
    }
    build.onResolve({filter: /^@\/utils\/blinkLoginReturn\.ts$/}, () => ({path:resolve('src/utils/blinkLoginReturn.ts')}))
    build.onResolve({filter: /.*/}, args => Object.hasOwn(fixtures,args.path) ? {path:args.path,namespace:'fixture'} : undefined)
    build.onLoad({filter: /.*/,namespace:'fixture'}, args => ({contents:fixtures[args.path],loader:'js'}))
  }}],
})
const {
  OAuth, Email, AuthLoading, Wallet, isGoogleAccountId, userProfilePath, saveBlinkLoginReturn, takeBlinkLoginReturn,
} = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`)
function storage() {
  const values = new Map()
  return {getItem:k=>values.get(k) ?? null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k)}
}
function reset() {
  globalThis.window = {sessionStorage:storage(),localStorage:storage()}
  globalThis.calls = []
  globalThis.privyToken = undefined
  globalThis.emailStep = 'email'
  saveBlinkLoginReturn('/bsc/commerce/cancelled')
}
function buttons(tree) {
  if (Array.isArray(tree)) return tree.flatMap(buttons)
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === 'button' ? [tree] : []), ...buttons(tree.props?.children)]
}
reset()
await OAuth({}).props.onClick()
assert.deepEqual(calls,['twitter'])
assert.equal(takeBlinkLoginReturn(),null,'ordinary X login must not return to cancelled Blinks')

reset()
await OAuth({returnPath:'/rh/commerce/new-blink'}).props.onClick()
assert.deepEqual(calls,['twitter'])
assert.equal(takeBlinkLoginReturn(),'/rh/commerce/new-blink')

reset()
await OAuth({provider:'google', label:'Log in with Google'}).props.onClick()
assert.deepEqual(calls,['google'])
assert.equal(takeBlinkLoginReturn(),null,'Google login must not return to a cancelled X Blinks flow')

reset()
globalThis.privyToken = 'existing-session'
await OAuth({provider:'google'}).props.onClick()
assert.deepEqual(calls,['sign-out','google'])

reset()
globalThis.privyToken = 'privy-session'
AuthLoading()
await globalThis.oauthCallback({loginMethod:'twitter'})
await globalThis.tokenGrantCallback({oAuthTokens:{provider:'google'}})
assert.deepEqual(calls,[])
await globalThis.oauthCallback({loginMethod:'google'})
assert.deepEqual(calls,[
  ['google-api','privy-session'],
  ['authSuccess',{twitterId:'google-account',accountType:5,walletType:1}],
])

const embedded = address => ({type:'wallet', walletClientType:'privy', chainType:'ethereum', address})
const exports = []
globalThis.privyWalletFixture = {
  ready:true, authenticated:true,
  user:{linkedAccounts:[embedded('0x123'), embedded('0x456')]},
  exportWallet: async options => exports.push(options),
}
assert.equal(Wallet({address:'0x999'}).props.disabled, true)
const exportGoogleWallet = Wallet({address:'0x456'}).props
assert.equal(exportGoogleWallet.disabled, false)
await exportGoogleWallet.onClick()
assert.deepEqual(exports, [{address:'0x456'}])
delete globalThis.privyWalletFixture

const firstGoogleProfile = userProfilePath('Alice Chen', 'google-did:privy:cmalice1')
const secondGoogleProfile = userProfilePath('Alice Chen', 'google-did:privy:cmalice2')
assert.notEqual(firstGoogleProfile, secondGoogleProfile)
assert.equal(firstGoogleProfile, '/user/google-did%3Aprivy%3Acmalice1')
assert.ok(isGoogleAccountId(decodeURIComponent(firstGoogleProfile.slice('/user/'.length))))
assert.equal(userProfilePath('alice', '12345'), '/user/alice')

reset()
OAuth({}) // Mounting after Android OAuth return is NOT a new login attempt.
Email()
assert.equal(takeBlinkLoginReturn(),'/bsc/commerce/cancelled','remount must preserve the active return path')

reset()
const emailButtons = buttons(Email())
await emailButtons[0].props.onClick()
assert.ok(calls.includes('email-code'))
assert.equal(takeBlinkLoginReturn(),null,'email code request clears cancelled Blinks')

reset()
globalThis.emailStep = 'code'
const codeButton = buttons(Email()).find(button => String(button.props.onClick).includes('loginWithCode'))
assert.ok(codeButton,'code submission handler must be present')
await codeButton.props.onClick()
assert.ok(calls.includes('email-login'))
assert.equal(takeBlinkLoginReturn(),null,'using an earlier OTP clears a later cancelled Blinks attempt')
console.log('Blinks login isolation: ordinary X, email code request/submission, replacement and OAuth remount passed')
