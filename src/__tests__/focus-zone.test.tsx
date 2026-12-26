import {
  FocusKeys,
  FocusZoneSettings,
  activeDescendantActivatedDirectly,
  focusZone,
  isActiveDescendantAttribute,
} from '../focus-zone.js'
import {fireEvent, render} from '@testing-library/react'
import React from 'react'
import userEvent from '@testing-library/user-event'

async function nextTick() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

describe('opt-in focus zone integration', () => {
  function renderListbox() {
    const result = render(
      <div>
        <input aria-label="Search" />
        <ul role="listbox" tabIndex={0}>
          <li id="apple" role="option" tabIndex={-1}>
            Apple
          </li>
          <li role="group">
            <ul>
              <li id="banana" role="option" tabIndex={-1}>
                Banana
              </li>
            </ul>
          </li>
        </ul>
        <button>Outside</button>
      </div>,
    )
    const listbox = result.getByRole('listbox')
    const input = result.getByRole('textbox')
    const apple = result.getByRole('option', {name: 'Apple'})
    const banana = result.getByRole('option', {name: 'Banana'})
    const filter = (element: HTMLElement) =>
      element.getAttribute('role') === 'option' &&
      element.getAttribute('aria-disabled') !== 'true' &&
      !element.closest('[hidden], [inert]')
    return {...result, listbox, input, apple, banana, filter}
  }

  it('only handles keyboard events explicitly in manual mode and respects cancellation and abort', () => {
    const {listbox, input, apple, banana, filter} = renderListbox()
    const external = new AbortController()
    const zone = focusZone(listbox, {
      activeDescendantControl: input,
      focusableElementFilter: filter,
      keyboardEventHandling: 'manual',
      abortSignal: external.signal,
    })
    input.focus()
    fireEvent.keyDown(input, {key: 'ArrowDown'})
    expect(input.getAttribute('aria-activedescendant')).toBe(apple.id)

    const cancelled = new KeyboardEvent('keydown', {key: 'ArrowDown', cancelable: true})
    cancelled.preventDefault()
    zone.handleKeyDown(cancelled)
    expect(input.getAttribute('aria-activedescendant')).toBe(apple.id)

    const next = new KeyboardEvent('keydown', {key: 'ArrowDown', cancelable: true})
    zone.handleKeyDown(next)
    expect(input.getAttribute('aria-activedescendant')).toBe(banana.id)
    expect(next.defaultPrevented).toBe(true)

    external.abort()
    const afterAbort = new KeyboardEvent('keydown', {key: 'ArrowUp', cancelable: true})
    zone.handleKeyDown(afterAbort)
    expect(afterAbort.defaultPrevented).toBe(false)
  })

  it('keeps focus on a self-controlled listbox and cleans up when aborted', () => {
    const {listbox, apple, banana, filter} = renderListbox()
    const zone = focusZone(listbox, {
      activeDescendantControl: listbox,
      focusableElementFilter: filter,
      observedAttributes: ['aria-disabled', 'inert'],
      keyboardEventHandling: 'manual',
    })
    listbox.focus()
    expect(listbox.tabIndex).toBe(0)
    expect(listbox.getAttribute('aria-activedescendant')).toBe(apple.id)
    zone.handleKeyDown(new KeyboardEvent('keydown', {key: 'ArrowDown'}))
    expect(listbox.getAttribute('aria-activedescendant')).toBe(banana.id)
    expect(document.activeElement).toBe(listbox)
    expect(apple.tabIndex).toBe(-1)
    expect(banana.tabIndex).toBe(-1)
    zone.abort()
    expect(listbox.hasAttribute('aria-activedescendant')).toBe(false)
    expect(banana.hasAttribute(isActiveDescendantAttribute)).toBe(false)
    const event = new KeyboardEvent('keydown', {key: 'ArrowUp', cancelable: true})
    zone.handleKeyDown(event)
    expect(event.defaultPrevented).toBe(false)
    expect(listbox.tabIndex).toBe(0)
  })

  it('reevaluates disabled options and descendants of hidden or inert groups only when opted in', async () => {
    const {listbox, input, apple, banana, filter, getByRole} = renderListbox()
    const zone = focusZone(listbox, {
      activeDescendantControl: input,
      focusableElementFilter: filter,
      observedAttributes: ['aria-disabled', 'inert'],
    })
    input.focus()
    apple.setAttribute('aria-disabled', 'true')
    await nextTick()
    expect(input.getAttribute('aria-activedescendant')).toBe(banana.id)

    const group = getByRole('group')
    for (const attribute of ['hidden', 'inert']) {
      group.setAttribute(attribute, '')
      await nextTick()
      expect(input.hasAttribute('aria-activedescendant')).toBe(false)
      expect(banana.hasAttribute(isActiveDescendantAttribute)).toBe(false)
      group.removeAttribute(attribute)
      await nextTick()
      expect(input.getAttribute('aria-activedescendant')).toBe(banana.id)
    }

    apple.setAttribute('aria-disabled', 'false')
    await nextTick()
    fireEvent.keyDown(input, {key: 'ArrowUp'})
    expect(input.getAttribute('aria-activedescendant')).toBe(apple.id)
    zone.abort()
  })

  it('retains the default attribute observation when reconciliation is omitted', async () => {
    const {listbox, input, apple, banana, filter} = renderListbox()
    const zone = focusZone(listbox, {activeDescendantControl: input, focusableElementFilter: filter})
    input.focus()
    banana.setAttribute('aria-disabled', 'true')
    await nextTick()
    fireEvent.keyDown(input, {key: 'ArrowDown'})
    expect(input.getAttribute('aria-activedescendant')).toBe(banana.id)
    expect(apple.tabIndex).toBe(-1)
    zone.abort()
  })

  it.each([false, true])('retains originally tabbable elements when focusPrependedElements is %s', async prepend => {
    const {listbox, input, apple, banana, filter} = renderListbox()
    apple.tabIndex = 0
    banana.tabIndex = 0
    const excluded = document.createElement('li')
    excluded.setAttribute('role', 'option')
    excluded.tabIndex = -1
    listbox.append(excluded)
    const zone = focusZone(listbox, {
      activeDescendantControl: input,
      focusableElementFilter: filter,
      observedAttributes: [],
      onlyTabbable: true,
      focusPrependedElements: prepend,
    })
    input.focus()
    expect(input.getAttribute('aria-activedescendant')).toBe(apple.id)
    listbox.append(document.createElement('span'))
    await nextTick()
    fireEvent.keyDown(input, {key: 'ArrowDown'})
    expect(input.getAttribute('aria-activedescendant')).toBe(banana.id)
    fireEvent.keyDown(input, {key: 'ArrowDown'})
    expect(input.getAttribute('aria-activedescendant')).toBe(banana.id)
    zone.abort()
    expect(apple.tabIndex).toBe(0)
    expect(banana.tabIndex).toBe(0)
    expect(excluded.tabIndex).toBe(-1)
  })

  it('tears down opted-in observation when the returned controller is aborted with an external signal', async () => {
    const {listbox, input, apple, banana, filter} = renderListbox()
    const external = new AbortController()
    const zone = focusZone(listbox, {
      activeDescendantControl: input,
      focusableElementFilter: filter,
      observedAttributes: ['aria-disabled'],
      abortSignal: external.signal,
    })
    input.focus()
    zone.abort()
    apple.remove()
    banana.setAttribute('aria-disabled', 'true')
    await nextTick()
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
    expect(external.signal.aborted).toBe(false)
    expect(banana.hasAttribute(isActiveDescendantAttribute)).toBe(false)
  })

  it('preserves initial-focus policy and filters when reconciling prepended elements', async () => {
    const {listbox, apple, banana, filter} = renderListbox()
    const zone = focusZone(listbox, {
      activeDescendantControl: listbox,
      focusableElementFilter: filter,
      observedAttributes: [],
      focusPrependedElements: true,
    })
    listbox.focus()
    expect(listbox.tabIndex).toBe(0)
    expect(listbox.getAttribute('aria-activedescendant')).toBe(apple.id)
    listbox.prepend(banana)
    await nextTick()
    expect(listbox.getAttribute('aria-activedescendant')).toBe(banana.id)
    zone.abort()

    const deferred = focusZone(listbox, {
      activeDescendantControl: listbox,
      focusableElementFilter: filter,
      observedAttributes: [],
      focusInStrategy: 'initial',
    })
    listbox.prepend(apple)
    await nextTick()
    expect(listbox.hasAttribute('aria-activedescendant')).toBe(false)
    fireEvent.keyDown(listbox, {key: 'ArrowDown'})
    expect(listbox.getAttribute('aria-activedescendant')).toBe(apple.id)
    deferred.abort()
  })

  it('reconciles ordering and removals without moving DOM focus, including an empty collection', async () => {
    const {listbox, apple, banana, filter, getByRole} = renderListbox()
    const zone = focusZone(listbox, {
      activeDescendantControl: listbox,
      focusableElementFilter: filter,
      observedAttributes: ['aria-disabled', 'inert'],
    })
    listbox.focus()
    listbox.prepend(banana)
    await nextTick()
    expect(listbox.getAttribute('aria-activedescendant')).toBe(apple.id)
    fireEvent.keyDown(listbox, {key: 'ArrowUp'})
    expect(listbox.getAttribute('aria-activedescendant')).toBe(banana.id)
    banana.remove()
    await nextTick()
    expect(listbox.getAttribute('aria-activedescendant')).toBe(apple.id)
    expect(banana.hasAttribute(isActiveDescendantAttribute)).toBe(false)
    apple.remove()
    await nextTick()
    expect(document.activeElement).toBe(listbox)
    expect(listbox.hasAttribute('aria-activedescendant')).toBe(false)
    getByRole('button').focus()
    listbox.append(apple)
    await nextTick()
    expect(document.activeElement).toBe(getByRole('button'))
    expect(listbox.hasAttribute('aria-activedescendant')).toBe(false)
    listbox.focus()
    expect(listbox.getAttribute('aria-activedescendant')).toBe(apple.id)
    zone.abort()
    listbox.append(banana)
    await nextTick()
    expect(listbox.hasAttribute('aria-activedescendant')).toBe(false)
  })
})

// Since we use strict `isTabbable` checks within focus trap, we need to mock these
// properties that Jest does not populate.
beforeAll(() => {
  try {
    Object.defineProperties(HTMLElement.prototype, {
      offsetHeight: {
        get: () => 42,
      },
      offsetWidth: {
        get: () => 42,
      },
      getClientRects: {
        get: () => () => [42],
      },
      offsetParent: {
        get() {
          // eslint-disable-next-line @typescript-eslint/no-this-alias
          for (let element = this; element; element = element.parentNode) {
            if (element.style?.display?.toLowerCase() === 'none') {
              return null
            }
          }

          const position = this.style?.position?.toLowerCase()
          if (position === 'fixed' || position === 'sticky') {
            return null
          }

          if (this.tagName.toLowerCase() in ['html', 'body']) {
            return null
          }

          return this.parentNode
        },
      },
    })
  } catch {
    // ignore
  }
})

it('Should allow arrow keys to move focus', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0}>Bad Apple</button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  controller.abort()
})

it('Should allow the browser to handle modified horizontal arrow keys', () => {
  const {container} = render(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0}>Banana</button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [, secondButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer, {bindKeys: FocusKeys.ArrowHorizontal})

  secondButton.focus()

  for (const modifier of ['metaKey', 'ctrlKey'] as const) {
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      const event = new KeyboardEvent('keydown', {
        key,
        [modifier]: true,
        bubbles: true,
        cancelable: true,
      })

      secondButton.dispatchEvent(event)

      expect(event.defaultPrevented).toBe(false)
      expect(document.activeElement).toEqual(secondButton)
    }
  }

  controller.abort()
})

it('Should have one tab-stop inside the focus zone when enabled', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0}>Bad Apple</button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
      <button tabIndex={0}>Next Apple</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [one, two, three, four, five] = container.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer)

  one.focus()
  await user.tab()
  await user.tab()
  expect(document.activeElement).toEqual(five)

  controller.abort()
  one.focus()
  await user.tab()
  await user.tab()
  expect(document.activeElement).toEqual(three)

  controller.abort()
})

it('Should prevent moving focus outside the zone', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0}>Bad Apple</button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')!
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowup}')
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  controller.abort()
})

it('Should do focus wrapping correctly', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0}>Bad Apple</button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')!
  const controller = focusZone(focusZoneContainer, {focusOutBehavior: 'wrap'})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowup}')
  expect(document.activeElement).toEqual(thirdButton)

  await user.keyboard('{arrowup}')
  expect(document.activeElement).toEqual(secondButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(firstButton)

  controller.abort()
})

it('Should call custom getNextFocusable callback', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0}>Bad Apple</button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')!
  const getNextFocusableCallback = jest.fn()
  const controller = focusZone(focusZoneContainer, {getNextFocusable: getNextFocusableCallback})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(getNextFocusableCallback).toHaveBeenCalledWith('next', firstButton, expect.anything())

  await user.keyboard('{home}')
  expect(getNextFocusableCallback).toHaveBeenCalledWith('start', secondButton, expect.anything())

  controller.abort()
})

it('Should focus-in to the most recently-focused element', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')!
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  outsideButton.focus()
  await user.tab()

  expect(document.activeElement).toEqual(secondButton)

  controller.abort()
})

it('Should focus-in to the first element when focusInStrategy is "first"', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')!
  const controller = focusZone(focusZoneContainer, {focusInStrategy: 'first'})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  outsideButton.focus()
  await user.tab()

  expect(document.activeElement).toEqual(firstButton)

  controller.abort()
})

it('Should focus-in to the closest element when focusInStrategy is "closest"', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outsideBefore">
        Bad Apple
      </button>
      <div id="focusZone">
        <button id="apple" tabIndex={0}>
          Apple
        </button>
        <button id="banana" tabIndex={0}>
          Banana
        </button>
        <button id="cantaloupe" tabIndex={0}>
          Cantaloupe
        </button>
      </div>
      <button tabIndex={0} id="outsideAfter">
        Good Apple
      </button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const outsideBefore = container.querySelector<HTMLElement>('#outsideBefore')!
  const outsideAfter = container.querySelector<HTMLElement>('#outsideAfter')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer, {focusInStrategy: 'closest'})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  outsideBefore.focus()
  await user.tab()

  expect(document.activeElement).toEqual(firstButton)

  outsideAfter.focus()
  await user.tab({shift: true})

  expect(document.activeElement).toEqual(thirdButton)

  controller.abort()
})

it('Should call the custom focusInStrategy callback', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')
  const focusInCallback = jest.fn().mockReturnValue(secondButton)
  const controller = focusZone(focusZoneContainer, {focusInStrategy: focusInCallback})

  expect(firstButton.getAttribute('tabindex')).toEqual('-1')
  expect(secondButton.getAttribute('tabindex')).toEqual('0')

  outsideButton.focus()
  await user.tab()
  expect(focusInCallback).toHaveBeenCalledWith<[HTMLElement]>(outsideButton)
  expect(document.activeElement).toEqual(secondButton)

  controller.abort()
})

it('Should respect inputs by not moving focus if key would have some other effect', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <input type="text" defaultValue="Banana" tabIndex={0} />
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')!
  const input = focusZoneContainer.querySelector<HTMLElement>('input')!
  const controller = focusZone(focusZoneContainer, {bindKeys: FocusKeys.ArrowHorizontal | FocusKeys.HomeAndEnd})

  firstButton.focus()

  await user.keyboard('{arrowright}')
  expect(document.activeElement).toEqual(input)

  await user.keyboard('{arrowleft}')
  expect(document.activeElement).toEqual(input)

  await user.keyboard('{arrowright}')
  expect(document.activeElement).toEqual(input)

  await user.keyboard('{arrowright}')
  expect(document.activeElement).toEqual(secondButton)

  controller.abort()
})

it('Should allow left/right arrow keys to navigate focus with select elements', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <select tabIndex={0}>
          <option value="banana">Banana</option>
          <option value="cherry">Cherry</option>
        </select>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')!
  const select = focusZoneContainer.querySelector<HTMLSelectElement>('select')!
  const controller = focusZone(focusZoneContainer, {bindKeys: FocusKeys.ArrowHorizontal | FocusKeys.HomeAndEnd})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  // Moving right should focus the select element
  await user.keyboard('{arrowright}')
  expect(document.activeElement).toEqual(select)

  // Moving right again should focus the next button
  await user.keyboard('{arrowright}')
  expect(document.activeElement).toEqual(secondButton)

  // Moving left should focus the select element again
  await user.keyboard('{arrowleft}')
  expect(document.activeElement).toEqual(select)

  // Moving left again should focus the first button
  await user.keyboard('{arrowleft}')
  expect(document.activeElement).toEqual(firstButton)

  controller.abort()
})

it('Should focus-in to the first element if the last-focused element is removed', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  outsideButton.focus()
  focusZoneContainer.removeChild(secondButton)

  // The mutation observer fires asynchronously
  await nextTick()

  await user.tab()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  controller.abort()
})

it('Should clear all active descendants when focus moves outside the zone', async () => {
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <input type="text" id="input" tabIndex={0} />
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const control = container.querySelector<HTMLInputElement>('#input')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const controller = focusZone(focusZoneContainer, {activeDescendantControl: control})

  control.focus()
  const allActiveDescendants = focusZoneContainer.querySelectorAll(`[${isActiveDescendantAttribute}]`)
  expect(allActiveDescendants.length).toEqual(1)
  expect(allActiveDescendants[0]).toEqual(firstButton)

  secondButton.setAttribute(isActiveDescendantAttribute, activeDescendantActivatedDirectly)
  expect(focusZoneContainer.querySelectorAll(`[${isActiveDescendantAttribute}]`).length).toEqual(2)

  outsideButton.focus()
  expect(focusZoneContainer.querySelectorAll(`[${isActiveDescendantAttribute}]`).length).toEqual(0)

  controller.abort()
})

it('Should call onActiveDescendantChanged properly', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <input id="control" defaultValue="control input" tabIndex={0} />
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')!
  const control = container.querySelector<HTMLElement>('#control')!
  const activeDescendantChangedCallback = jest.fn()
  const controller = focusZone(focusZoneContainer, {
    activeDescendantControl: control,
    onActiveDescendantChanged: activeDescendantChangedCallback,
  })
  type ActiveDescendantChangedCallbackParameters = Parameters<
    Exclude<FocusZoneSettings['onActiveDescendantChanged'], undefined>
  >

  control.focus()
  expect(activeDescendantChangedCallback).toHaveBeenLastCalledWith<ActiveDescendantChangedCallbackParameters>(
    firstButton,
    undefined,
    false,
  )
  await user.keyboard('{arrowdown}')
  expect(activeDescendantChangedCallback).toHaveBeenLastCalledWith<ActiveDescendantChangedCallbackParameters>(
    secondButton,
    firstButton,
    true,
  )
  await user.keyboard('{arrowup}')
  expect(activeDescendantChangedCallback).toHaveBeenLastCalledWith<ActiveDescendantChangedCallbackParameters>(
    firstButton,
    secondButton,
    true,
  )
  fireEvent.mouseMove(secondButton)
  expect(activeDescendantChangedCallback).toHaveBeenLastCalledWith<ActiveDescendantChangedCallbackParameters>(
    secondButton,
    firstButton,
    false,
  )
  await user.keyboard('{arrowup}')
  expect(activeDescendantChangedCallback).toHaveBeenLastCalledWith<ActiveDescendantChangedCallbackParameters>(
    firstButton,
    secondButton,
    true,
  )
  await user.keyboard('{arrowUp}')
  expect(activeDescendantChangedCallback).toHaveBeenLastCalledWith<ActiveDescendantChangedCallbackParameters>(
    firstButton,
    firstButton,
    true,
  )
  activeDescendantChangedCallback.mockReset()
  fireEvent.mouseMove(firstButton)
  expect(activeDescendantChangedCallback).not.toHaveBeenCalled()

  controller.abort()
})

it('Should set aria-activedescendant correctly', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <input id="control" defaultValue="control input" tabIndex={0} />
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const control = container.querySelector<HTMLElement>('#control')!
  const controller = focusZone(focusZoneContainer, {activeDescendantControl: control})

  control.focus()
  expect(control.getAttribute('aria-activedescendant')).toEqual(firstButton.id)
  await user.keyboard('{arrowdown}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(secondButton.id)
  await user.keyboard('{arrowup}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(firstButton.id)
  expect(document.activeElement).toEqual(control)
  await user.keyboard('{arrowup}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(firstButton.id)
  outsideButton.focus()
  expect(control.hasAttribute('aria-activedescendant')).toBeFalsy()

  controller.abort()
})

it('Should handle elements being reordered', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
        <button tabIndex={0}>Durian</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton, fourthButton] = focusZoneContainer.querySelectorAll('button')

  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  const moveDown = () => user.type(document.activeElement!, '{arrowdown}')
  const moveUp = () => user.type(document.activeElement!, '{arrowup}')

  await moveDown()
  expect(document.activeElement).toEqual(secondButton)

  await moveUp()
  expect(document.activeElement).toEqual(firstButton)

  // move secondButton and thirdButton to the end of the zone, in reverse order
  focusZoneContainer.appendChild(thirdButton)
  focusZoneContainer.appendChild(secondButton)

  // The mutation observer fires asynchronously
  await nextTick()

  expect(document.activeElement).toEqual(firstButton)

  await moveDown()
  expect(document.activeElement).toEqual(fourthButton)

  await moveDown()
  expect(document.activeElement).toEqual(thirdButton)

  await moveDown()
  expect(document.activeElement).toEqual(secondButton)

  controller.abort()
})

it('Should ignore hidden elements if strict', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div id="focusZone">
      <button>Apple</button>
      <button style={{visibility: 'hidden'}}>Banana</button>
      <button style={{display: 'none'}}>Watermelon</button>
      <div style={{visibility: 'hidden'}}>
        <div>
          <button>Cherry</button>
        </div>
      </div>
      <div style={{display: 'none'}}>
        <div>
          <button>Peach</button>
        </div>
      </div>
      <button tabIndex={-1}>Cantaloupe</button>
    </div>,
  )
  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const allButtons = focusZoneContainer.querySelectorAll('button')
  const firstButton = allButtons[0]
  const lastButton = allButtons[allButtons.length - 1]
  const controller = focusZone(focusZoneContainer, {strict: true})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(lastButton)

  controller.abort()
})

it('Should move to tabbable elements if onlyTabbable', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div id="focusZone">
      <button>Apple</button>
      <button tabIndex={-1}>Cherry</button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const allButtons = focusZoneContainer.querySelectorAll('button')
  const firstButton = allButtons[0]
  const lastButton = allButtons[allButtons.length - 1]
  const controller = focusZone(focusZoneContainer, {onlyTabbable: true})

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(lastButton)

  controller.abort()
})

it('Should ignore hidden elements after focus zone is enabled', async () => {
  const user = userEvent.setup()
  const {container, rerender} = render(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0}>Banana</button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, , thirdButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  rerender(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0} hidden>
        Banana
      </button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  controller.abort()
})

it('Should respect unhidden elements after focus zone is enabled', async () => {
  const user = userEvent.setup()
  const {container, rerender} = render(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0} hidden>
        Banana
      </button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  rerender(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0}>Banana</button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  await user.keyboard('{arrowup}')
  expect(document.activeElement).toEqual(secondButton)

  controller.abort()
})

it('Should ignore disabled elements after focus zone is enabled', async () => {
  const user = userEvent.setup()
  const {container, rerender} = render(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0}>Banana</button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, , thirdButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  rerender(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0} disabled>
        Banana
      </button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  controller.abort()
})

it('Should handle elements being removed if strict', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Outside Apple
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const controller = focusZone(focusZoneContainer, {strict: true})

  firstButton.focus()
  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  outsideButton.focus()
  focusZoneContainer.removeChild(secondButton)

  // The mutation observer fires asynchronously
  await nextTick()

  await user.tab()
  expect(document.activeElement).toEqual(firstButton)

  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(thirdButton)

  controller.abort()
})

it('Should not set initial focus via active descendant when focusInStrategy is "initial"', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Bad Apple
      </button>
      <input id="control" defaultValue="control input" tabIndex={0} />
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton, thirdButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const control = container.querySelector<HTMLElement>('#control')!
  const controller = focusZone(focusZoneContainer, {
    activeDescendantControl: control,
    focusInStrategy: 'initial',
    focusOutBehavior: 'wrap',
  })

  control.focus()
  expect(control.getAttribute('aria-activedescendant')).toEqual(null)
  await user.keyboard('{arrowdown}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(firstButton.id)
  await user.keyboard('{arrowup}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(thirdButton.id)
  expect(document.activeElement).toEqual(control)
  await user.keyboard('{arrowup}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(secondButton.id)
  outsideButton.focus()
  expect(control.hasAttribute('aria-activedescendant')).toBeFalsy()

  controller.abort()
})

it('Should not respond to DOM changes after abort is called', async () => {
  const {container, rerender} = render(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0}>Banana</button>
      <button tabIndex={0}>Cantaloupe</button>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton] = focusZoneContainer.querySelectorAll('button')
  const controller = focusZone(focusZoneContainer)

  firstButton.focus()
  expect(document.activeElement).toEqual(firstButton)

  // Abort the focus zone
  controller.abort()

  // Add a new button - should not cause issues since observer is disconnected
  rerender(
    <div id="focusZone">
      <button tabIndex={0}>Apple</button>
      <button tabIndex={0}>Banana</button>
      <button tabIndex={0}>Cantaloupe</button>
      <button tabIndex={0}>Dragonfruit</button>
    </div>,
  )

  await nextTick()

  // Focus zone should no longer be managing focus, so all buttons should have their original tabindex
  const buttons = focusZoneContainer.querySelectorAll('button')
  for (const button of buttons) {
    expect(button.getAttribute('tabindex')).toEqual('0')
  }
})

it('Should update focus to prepended element when focusPrependedElements is enabled and current focus was not directly activated', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Outside
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  const controller = focusZone(focusZoneContainer, {focusPrependedElements: true})

  // Focus the first button, then move to second using keyboard (directly activated)
  firstButton.focus()
  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  // Move focus outside and remove the second button
  // This simulates the "bouncing" behavior where focus falls back to an arbitrary survivor
  outsideButton.focus()
  focusZoneContainer.removeChild(secondButton)

  // The mutation observer fires asynchronously
  await nextTick()

  // At this point, currentFocusedElement is firstButton, but it was NOT directly activated
  // (it was set automatically when secondButton was removed)

  // Now prepend a new element to the focus zone
  const newButton = document.createElement('button')
  newButton.tabIndex = 0
  newButton.textContent = 'Dragonfruit'
  focusZoneContainer.insertBefore(newButton, firstButton)

  // The mutation observer fires asynchronously
  await nextTick()

  // Tab into the focus zone - should focus the new first element (Dragonfruit)
  // because the previous focus (Apple) was not directly activated by the user
  await user.tab()
  expect(document.activeElement).toEqual(newButton)

  controller.abort()
})

it('Should NOT update focus to prepended element when focusPrependedElements is disabled (default)', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <button tabIndex={0} id="outside">
        Outside
      </button>
      <div id="focusZone">
        <button tabIndex={0}>Apple</button>
        <button tabIndex={0}>Banana</button>
        <button tabIndex={0}>Cantaloupe</button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const [firstButton, secondButton] = focusZoneContainer.querySelectorAll('button')
  const outsideButton = container.querySelector<HTMLElement>('#outside')!
  // Note: focusPrependedElements is NOT set (defaults to false)
  const controller = focusZone(focusZoneContainer)

  // Focus the first button, then move to second using keyboard (directly activated)
  firstButton.focus()
  await user.keyboard('{arrowdown}')
  expect(document.activeElement).toEqual(secondButton)

  // Move focus outside and remove the second button
  // This simulates the "bouncing" behavior where focus falls back to an arbitrary survivor
  outsideButton.focus()
  focusZoneContainer.removeChild(secondButton)

  // The mutation observer fires asynchronously
  await nextTick()

  // At this point, currentFocusedElement is firstButton, but it was NOT directly activated
  // (it was set automatically when secondButton was removed)

  // Now prepend a new element to the focus zone
  const newButton = document.createElement('button')
  newButton.tabIndex = 0
  newButton.textContent = 'Dragonfruit'
  focusZoneContainer.insertBefore(newButton, firstButton)

  // The mutation observer fires asynchronously
  await nextTick()

  await user.tab()
  expect(document.activeElement).toEqual(firstButton)

  controller.abort()
})

it('Should update focus to prepended element when current focus was directly activated via keyboard (activeDescendant mode)', async () => {
  const user = userEvent.setup()
  const {container} = render(
    <div>
      <input id="control" />
      <div id="focusZone">
        <button tabIndex={0} id="apple">
          Apple
        </button>
        <button tabIndex={0} id="banana">
          Banana
        </button>
        <button tabIndex={0} id="cantaloupe">
          Cantaloupe
        </button>
      </div>
    </div>,
  )

  const focusZoneContainer = container.querySelector<HTMLElement>('#focusZone')!
  const control = container.querySelector<HTMLElement>('#control')!
  const bananaButton = container.querySelector<HTMLElement>('#banana')!
  const cantaloupeButton = container.querySelector<HTMLElement>('#cantaloupe')!
  // Note: focusPrependedElements is enabled, using activeDescendantControl mode
  const controller = focusZone(focusZoneContainer, {
    focusPrependedElements: true,
    activeDescendantControl: control,
  })

  // Focus the control (activates apple by default), then navigate via arrow keys
  control.focus()
  // First arrow moves from apple to banana
  await user.keyboard('{arrowdown}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(bananaButton.id)

  // Second arrow moves from banana to cantaloupe (directly activated)
  await user.keyboard('{arrowdown}')
  expect(control.getAttribute('aria-activedescendant')).toEqual(cantaloupeButton.id)

  // Now prepend a new element to the focus zone
  const newButton = document.createElement('button')
  newButton.tabIndex = 0
  newButton.id = 'dragonfruit'
  newButton.textContent = 'Dragonfruit'
  focusZoneContainer.insertBefore(newButton, focusZoneContainer.firstChild)

  // The mutation observer fires asynchronously
  await nextTick()

  // Active descendant should remain on cantaloupeButton because it was directly activated
  // by the user via keyboard navigation, even though focusPrependedElements is enabled
  expect(control.getAttribute('aria-activedescendant')).toEqual(newButton.id)

  controller.abort()
})

describe('focus zone with very many focusable elements', () => {
  it('does not overflow the call stack during setup', () => {
    const container = document.createElement('div')
    const fragment = document.createDocumentFragment()
    for (let i = 0; i < 200_000; i++) fragment.appendChild(document.createElement('button'))
    container.appendChild(fragment)
    document.body.appendChild(container)
    expect(() => focusZone(container)).not.toThrow()
    container.remove()
  })
})
