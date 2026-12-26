describe('isMacOS', () => {
  afterEach(() => {
    jest.resetModules()
    jest.restoreAllMocks()
  })

  function load() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../utils/user-agent') as typeof import('../utils/user-agent')
  }

  it('detects mac platforms', () => {
    jest.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel')
    expect(load().isMacOS()).toBe(true)
  })

  it('returns false when reading navigator.platform throws', () => {
    jest.spyOn(window.navigator, 'platform', 'get').mockImplementation(() => {
      throw new TypeError("'get' on proxy: property 'platform' is a read-only and non-configurable data property")
    })
    expect(load().isMacOS()).toBe(false)
  })

  it('returns false when navigator.platform is not a string', () => {
    jest.spyOn(window.navigator, 'platform', 'get').mockReturnValue(undefined as unknown as string)
    expect(load().isMacOS()).toBe(false)
  })
})
