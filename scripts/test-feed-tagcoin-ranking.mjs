import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const exports = {}
new Function('exports', ts.transpileModule(
  readFileSync(new URL('../src/utils/feedTagCoinRanking.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText)(exports)
const { rankFeedTagCoins } = exports
const ace = { tick: 'ACE', token: '0xc27A719105a987b4c34116223cae8bd8f4b5def4', marketCap: 1.314e15 }
const normal = [122693, 91724, 81641, 73780, 72753, 70169].map((marketCap, i) => ({
  tick: ['ADA', 'build', 'MarsCoin', '牛来', 'NEAR', 'UNI'][i],
  token: '0x' + String(i + 1).padStart(40, '0'), marketCap,
}))

test('BSC excludes only the affected address and fills all five desktop / six mobile ranks', () => {
  const source = Object.freeze([normal[5], ace, ...normal.slice(0, 5)])
  const ranked = rankFeedTagCoins(source, 56)
  assert.deepEqual(ranked.slice(0, 5), normal.slice(0, 5))
  assert.deepEqual(ranked.slice(0, 6), normal)
  assert.ok(source.includes(ace), 'shared market-cap cache remains intact')
  assert.equal(source[0], normal[5])
})

test('address exclusion is independent of tick spelling; unrelated ACE and Robinhood remain eligible', () => {
  const namesake = { ...normal[0], tick: 'ACE' }
  assert.deepEqual(rankFeedTagCoins([{ ...ace, tick: 'renamed' }, namesake], 56), [namesake])
  assert.deepEqual(rankFeedTagCoins([namesake, ace], 4663), [ace, namesake])
})

test('Feed sidebar uses the ranking filter before display truncation and retains bStocks filtering', () => {
  const source = readFileSync(new URL('../src/components/home/TopTagCoin.vue', import.meta.url), 'utf8')
  assert.match(source, /return rankFeedTagCoins\([\s\S]*?\.filter\(\(community\) => !isBStockCommunity/)
  assert.match(source, /sortedTagCoins\.value\.slice\(0, PC_DEFAULT_COUNT\)/)
  assert.match(source, /sortedTagCoins\.value\.slice\(0, displayedCount\.value\)/)
})
