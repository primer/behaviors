let isMac: boolean | undefined = undefined
export function isMacOS(): boolean {
  if (isMac === undefined) {
    try {
      const platform = window.navigator.platform
      isMac = typeof platform === 'string' && /^mac/i.test(platform)
    } catch {
      // navigator may be proxied or restricted, in which case reading `platform` can throw
      isMac = false
    }
  }
  return isMac
}
