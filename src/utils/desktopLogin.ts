export const desktopLoginPath = '/bsc/account/login'
export function isDesktopLoginPath(value: unknown) {
  // Older desktop builds restrict their callback to the original path.
  return value === desktopLoginPath || value === '/bsc/desktop-account'
}
