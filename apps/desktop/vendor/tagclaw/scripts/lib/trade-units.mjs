import { call } from './snapshot.mjs'
import { ERC20_BALANCE_ABI } from './erc20-abi.mjs'

// Use the pricing snapshot, not token-search results or a separate latest block.
export async function tradeUnits(snapshot, input, legacy) {
  if (!['buy', 'sell'].includes(input.side)) throw Error('交易方向必须为 buy 或 sell')
  const [precision, symbol] = legacy
    ? [legacy.decimals, legacy.symbol]
    : await snapshot.read([call(input.token, ERC20_BALANCE_ABI, 'decimals'), { ...call(input.token, ERC20_BALANCE_ABI, 'symbol'), optional: true }])
  if (precision == null || !Number.isInteger(Number(precision)) || Number(precision) < 0 || Number(precision) > 255)
    throw Error('链上 decimals 无效，未准备交易')
  const asset = { address: input.token, decimals: Number(precision), symbol: typeof symbol === 'string' && /^[A-Za-z0-9._-]{1,24}$/.test(symbol) ? symbol : null }
  if (!Object.hasOwn(input, 'amountDecimal')) return { input, asset }
  if (input.amount != null) throw Error('amountDecimal 与原始整数 amount 只能提供一个')
  const val = input.amountDecimal
  if (typeof val !== 'string' || val.length > 340 || !/^\d+(?:\.\d+)?$/.test(val))
    throw Error('交易数量必须为普通十进制字符串')
  const digits = input.side === 'buy' ? 18 : asset.decimals
  const [whole, fraction = ''] = val.split('.')
  if (fraction.replace(/0+$/, '').length > digits) throw Error('数量精度超出 ' + digits + ' 位小数')
  const raw = BigInt(whole + fraction.slice(0, digits).padEnd(digits, '0'))
  if (raw <= 0n || raw >= (1n << 256n)) throw Error('交易数量超出范围')
  const { amountDecimal, ...rest } = input
  return { input: { ...rest, amount: raw.toString() }, asset }
}
