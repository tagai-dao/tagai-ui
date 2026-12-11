export function isGoogleAccountId(value?: string | null): value is string {
  return typeof value === 'string' && /^google-did:privy:[a-z0-9]+$/i.test(value)
}

export function userProfilePath(username?: string | null, twitterId?: string | null) {
  const key = isGoogleAccountId(twitterId) ? twitterId : username
  return key ? `/user/${encodeURIComponent(key)}` : undefined
}
