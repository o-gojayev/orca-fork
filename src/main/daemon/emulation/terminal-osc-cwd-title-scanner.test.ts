import { describe, expect, it } from 'vitest'
import { TerminalOscCwdTitleScanner } from './terminal-osc-cwd-title-scanner'

const ESC = '\x1b'
const BEL = '\x07'
const ST = `${ESC}\\`
const PROMPT = '\r\nme@mac proj % '

function scanChunks(chunks: string[]): { cwd: string | null; title: string | null } {
  const scanner = new TerminalOscCwdTitleScanner({ pathFlavor: 'posix' })
  for (const chunk of chunks) {
    scanner.scan(chunk)
  }
  return { cwd: scanner.cwd, title: scanner.lastTitle }
}

describe('TerminalOscCwdTitleScanner across PTY chunks', () => {
  const reports = [
    {
      name: 'OSC 7 with BEL',
      stream: `$ cd proj\r\n${ESC}]7;file://localhost/Users/me/proj${BEL}${PROMPT}`,
      expected: { cwd: '/Users/me/proj', title: null }
    },
    {
      name: 'OSC 7 with ST',
      stream: `$ cd proj\r\n${ESC}]7;file://localhost/Users/me/proj${ST}${PROMPT}`,
      expected: { cwd: '/Users/me/proj', title: null }
    },
    {
      name: 'OSC 2 title with BEL',
      stream: `$ vim notes.md\r\n${ESC}]2;vim notes.md${BEL}${PROMPT}`,
      expected: { cwd: null, title: 'vim notes.md' }
    },
    {
      name: 'OSC 2 title with ST',
      stream: `$ vim notes.md\r\n${ESC}]2;vim notes.md${ST}${PROMPT}`,
      expected: { cwd: null, title: 'vim notes.md' }
    }
  ]

  it.each(reports)(
    'reads $name when a chunk boundary falls at any position',
    ({ stream, expected }) => {
      expect(scanChunks([stream])).toEqual(expected)

      const wrongSplits: string[] = []
      for (let at = 1; at < stream.length; at += 1) {
        const got = scanChunks([stream.slice(0, at), stream.slice(at)])
        if (got.cwd !== expected.cwd || got.title !== expected.title) {
          wrongSplits.push(JSON.stringify([stream.slice(0, at).slice(-4), stream.slice(at)[0]]))
        }
      }
      expect(wrongSplits).toEqual([])
    }
  )

  it('reads an ST report that arrives one byte at a time', () => {
    const stream = `${ESC}]7;file://localhost/Users/me/proj${ST}${PROMPT}`

    expect(scanChunks([...stream]).cwd).toBe('/Users/me/proj')
  })

  const reportsNothing = [
    { name: 'a lone ESC that starts a color code', chunks: [`ready${ESC}`, `[31mred${ESC}[0m`] },
    { name: 'an OSC 7 report that never ends', chunks: [`${ESC}]7;file://localhost/x`, 'more'] },
    {
      name: 'an ESC inside an open OSC that is not an ST',
      chunks: [`${ESC}]7;file://a${ESC}`, '[0m']
    }
  ]

  it.each(reportsNothing)('reads no cwd or title from $name', ({ chunks }) => {
    expect(scanChunks(chunks)).toEqual({ cwd: null, title: null })
  })
})
