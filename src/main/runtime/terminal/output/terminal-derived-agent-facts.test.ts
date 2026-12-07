import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'

// Its fixture registers terminals before any layout binds them, which only the window-owned path allows.
vi.mock('../../../../shared/workspace-layout/layout-owner-switch', () => ({
  ORCA_LAYOUT_OWNER_IS_MAIN: false
}))

const ESC = '\x1b'
const BEL = '\x07'
const OLD_CWD = '/Users/me/old'
const NEW_CWD = '/Users/me/proj'
const PROMPT = '\r\nme@mac proj % '

function oscSeven(cwd: string, terminator: string): string {
  return `${ESC}]7;file://localhost${cwd}${terminator}`
}

class CwdProbeRuntime extends OrcaRuntimeService {
  trackedCwd(ptyId: string): string | null {
    return this.terminalCwdByPtyId.get(ptyId) ?? null
  }
}

function createRuntime(): CwdProbeRuntime {
  const runtime = new CwdProbeRuntime(null)
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null,
    getSize: () => ({ cols: 80, rows: 24 })
  })
  return runtime
}

let nextPty = 0

function trackedCwdAfter(runtime: CwdProbeRuntime, chunks: string[]): string | null {
  nextPty += 1
  const ptyId = `pty-${nextPty}`
  runtime.registerPty(ptyId, 'repo::/wt', null, {
    tabId: `tab_${nextPty}`,
    leafId: `00000000-0000-4000-8000-${String(nextPty).padStart(12, '0')}`,
    incarnationId: `inc-${nextPty}`
  })
  runtime.onPtyData(ptyId, `$ cd old${oscSeven(OLD_CWD, BEL)}${PROMPT}`, 1)
  chunks.forEach((chunk, index) => runtime.onPtyData(ptyId, chunk, index + 2))
  return runtime.trackedCwd(ptyId)
}

describe('runtime OSC 7 cwd tracking across PTY chunks', () => {
  const reports = [
    { name: 'BEL terminator (the form Orca shells print)', terminator: BEL },
    { name: 'ST terminator', terminator: `${ESC}\\` }
  ]

  it.each(reports)(
    'tracks the cwd when a chunk boundary falls anywhere in an OSC 7 report with $name',
    ({ terminator }) => {
      const runtime = createRuntime()
      const stream = `$ cd proj\r\n${oscSeven(NEW_CWD, terminator)}${PROMPT}`

      expect(trackedCwdAfter(runtime, [stream])).toBe(NEW_CWD)

      const wrongSplits: string[] = []
      for (let at = 1; at < stream.length; at += 1) {
        const cwd = trackedCwdAfter(runtime, [stream.slice(0, at), stream.slice(at)])
        if (cwd !== NEW_CWD) {
          wrongSplits.push(JSON.stringify([stream.slice(0, at).slice(-4), stream.slice(at)[0]]))
        }
      }
      expect(wrongSplits).toEqual([])
    }
  )

  it('tracks the cwd when the report arrives one byte at a time', () => {
    const runtime = createRuntime()
    const stream = `$ cd proj\r\n${oscSeven(NEW_CWD, BEL)}${PROMPT}`

    expect(trackedCwdAfter(runtime, [...stream])).toBe(NEW_CWD)
  })

  const keepsOldCwd = [
    {
      name: 'a lone ESC that starts a color code',
      chunks: [`ready${ESC}`, `[31mred${ESC}[0m${PROMPT}`]
    },
    {
      name: 'an OSC 2 title split inside its start',
      chunks: [`${ESC}]`, `2;vim notes.md${BEL}${PROMPT}`]
    },
    {
      name: 'an OSC 7 report that never ends',
      chunks: [`${ESC}]7;file://localhost${NEW_CWD}`, `${PROMPT}more output`]
    },
    {
      name: 'a lone ESC whose next chunk has no report, then a bare ]7; body',
      chunks: [`ready${ESC}`, '[0m ok', `]7;file://localhost${NEW_CWD}${BEL}${PROMPT}`]
    },
    {
      name: 'an ESC ] 7 start without the semicolon',
      chunks: [`${ESC}]7`, `x;file://localhost${NEW_CWD}${BEL}${PROMPT}`]
    }
  ]

  it.each(keepsOldCwd)('keeps the old cwd for $name', ({ chunks }) => {
    expect(trackedCwdAfter(createRuntime(), chunks)).toBe(OLD_CWD)
  })
})
