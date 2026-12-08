// @vitest-environment happy-dom
import { useRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import TabGroupSplitLayout from '../../tab-group/TabGroupSplitLayout'
import { isFocusKeepingPress } from '@/lib/overlay-interaction/focus-keeping-press'
import { useRegularTerminalInputFocus } from '../../terminal-pane/input/focus/use-regular-terminal-input-focus'
import { SplitPaneLanding } from '../../tab-group/landing/SplitPaneLanding'
import { EditorFileTabCloseButton } from '../editor-tabs/EditorFileTabCloseButton'
import { SortableTabCloseButton } from '../terminal-tabs/SortableTabCloseButton'

beforeEach(() => {
  Object.defineProperty(window, 'api', { configurable: true, value: { ui: {} } })
})
afterEach(cleanup)

// The terminal the user is typing in, in another pane.
function FocusedTerminal() {
  const containerRef = useRef<HTMLDivElement>(null)
  useRegularTerminalInputFocus({ containerRef })
  return (
    <div ref={containerRef}>
      <textarea className="xterm-helper-textarea" data-testid="terminal-input" />
    </div>
  )
}

// Mirrors TabGroupPanel, which focuses its pane on a press that doesn't keep focus and on focus entering it.
function Pane({ onFocusPane, children }: { onFocusPane: () => void; children: React.ReactNode }) {
  return (
    <div
      onPointerDown={(event) => {
        if (!isFocusKeepingPress(event)) {
          onFocusPane()
        }
      }}
      onFocusCapture={onFocusPane}
    >
      {children}
    </div>
  )
}

function renderBesideFocusedTerminal(pane: React.ReactNode): HTMLElement {
  render(
    <>
      <FocusedTerminal />
      {pane}
    </>
  )
  const terminalInput = screen.getByTestId('terminal-input')
  terminalInput.focus()
  return terminalInput
}

it.each([
  {
    name: 'terminal tab',
    renderButton: (onClose: () => void) => (
      <SortableTabCloseButton tabTitle="t" isActive={false} onClose={onClose} />
    )
  },
  {
    name: 'editor tab',
    renderButton: (onClose: () => void) => (
      <EditorFileTabCloseButton
        fileIsDirty={false}
        showsSelectionChrome={false}
        onClose={onClose}
      />
    )
  },
  {
    name: 'empty pane',
    renderButton: (onClose: () => void) => (
      <TooltipProvider>
        <SplitPaneLanding worktreeId="wt" groupId="g" autoFocus={false} onClosePane={onClose} />
      </TooltipProvider>
    )
  }
])('clicking the $name close button keeps focus in the other pane', ({ renderButton }) => {
  const onFocusPane = vi.fn()
  const onClose = vi.fn()
  const terminalInput = renderBesideFocusedTerminal(
    <Pane onFocusPane={onFocusPane}>{renderButton(onClose)}</Pane>
  )
  const button = screen.getByRole('button', { name: /^Close (tab|pane)/ })

  fireEvent.pointerDown(button, { button: 0 })
  // Why: a prevented mousedown is what keeps the browser from focusing the button.
  expect(fireEvent.mouseDown(button, { button: 0 })).toBe(false)
  fireEvent.click(button)

  expect(onClose).toHaveBeenCalledOnce()
  expect(onFocusPane).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(terminalInput)
})

function seedTwoPanes() {
  const worktreeId = `${TEST_REPO.id}::/sample`
  const makePane = (groupId: string, terminalId: string, tabId: string, sortOrder: number) => ({
    group: { id: groupId, worktreeId, activeTabId: tabId, tabOrder: [tabId] },
    terminal: {
      id: terminalId,
      worktreeId,
      ptyId: null,
      title: groupId,
      customTitle: null,
      color: null,
      sortOrder,
      createdAt: 1
    },
    tab: {
      id: tabId,
      entityId: terminalId,
      contentType: 'terminal' as const,
      worktreeId,
      groupId,
      label: groupId,
      customLabel: null,
      color: null,
      sortOrder,
      createdAt: 1
    }
  })
  const left = makePane('left', 'term-left', 'tab-left', 0)
  const right = makePane('right', 'term-right', 'tab-right', 1)
  useAppStore.setState({
    repos: [TEST_REPO],
    worktreesByRepo: { [TEST_REPO.id]: [makeWorktree({ id: worktreeId, repoId: TEST_REPO.id })] },
    settings: { ...getDefaultSettings('/synthetic'), nativeChatProviders: {} },
    activeWorktreeId: worktreeId,
    activeGroupIdByWorktree: { [worktreeId]: 'left' },
    groupsByWorktree: { [worktreeId]: [left.group, right.group] },
    tabsByWorktree: { [worktreeId]: [left.terminal, right.terminal] },
    unifiedTabsByWorktree: { [worktreeId]: [left.tab, right.tab] }
  })
  return worktreeId
}

const confirmAll = async (): Promise<boolean> => true

function renderTwoPanes(worktreeId: string): void {
  render(
    <ConfirmationDialogContext.Provider value={confirmAll}>
      <TooltipProvider>
        <TabGroupSplitLayout
          layout={{
            type: 'split',
            direction: 'horizontal',
            first: { type: 'leaf', groupId: 'left' },
            second: { type: 'leaf', groupId: 'right' }
          }}
          worktreeId={worktreeId}
          focusedGroupId="left"
          isWorktreeActive
        />
      </TooltipProvider>
    </ConfirmationDialogContext.Provider>
  )
}

function getRightTab(): HTMLElement {
  const tab = screen
    .getAllByTestId('sortable-tab')
    .find((candidate) => candidate.getAttribute('data-tab-id') === 'term-right')
  if (!tab) {
    throw new Error('right pane tab is not rendered')
  }
  return tab
}

function pressTab(tab: HTMLElement, button: number): void {
  fireEvent.pointerDown(tab, { button })
  fireEvent.mouseDown(tab, { button })
  fireEvent.mouseUp(tab, { button })
  if (button === 1) {
    fireEvent(tab, new MouseEvent('auxclick', { button, bubbles: true, cancelable: true }))
  } else {
    fireEvent.click(tab, { button })
  }
}

describe('pressing a tab in the unfocused split pane', () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true)
  })
  afterEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  it('a middle-click closes the tab and leaves the other pane active', () => {
    const worktreeId = seedTwoPanes()
    renderTwoPanes(worktreeId)

    pressTab(getRightTab(), 1)

    expect(useAppStore.getState().unifiedTabsByWorktree[worktreeId].map((tab) => tab.id)).toEqual([
      'tab-left'
    ])
    expect(useAppStore.getState().activeGroupIdByWorktree[worktreeId]).toBe('left')
  })

  it('a left click activates that pane', () => {
    const worktreeId = seedTwoPanes()
    renderTwoPanes(worktreeId)

    pressTab(getRightTab(), 0)

    expect(useAppStore.getState().activeGroupIdByWorktree[worktreeId]).toBe('right')
  })
})
