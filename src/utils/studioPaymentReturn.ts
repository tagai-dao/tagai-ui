export function studioPaymentReturn(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 256 || !value.startsWith('/bsc/studio-privy-checkout?')) return null
  const url = new URL(value, 'https://tagai.fun')
  const order = url.searchParams.get('order'), account = url.searchParams.get('studioAccount')
  if (url.pathname !== '/bsc/studio-privy-checkout' || !/^[a-f0-9]{32}$/.test(order || '') ||
      !/^[1-9][0-9]{0,19}$/.test(account || '') || url.hash) return null
  return '/bsc/studio-privy-checkout?order=' + order + '&studioAccount=' + account
}
