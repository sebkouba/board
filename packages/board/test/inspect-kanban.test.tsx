import type { MessageView } from '@vercel/board'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { initialState, type State, type TaskRoot } from '../inspector/store.ts'

// Our fork's Kanban page: which column a task is in, in what order, and what its card says.

const NOW = Date.parse('2026-12-23T10:00:00.000Z')
const ada = 'local:user:ada'

const task = (id: string, state: string, more: Record<string, unknown> = {}, message: Partial<MessageView> = {}) =>
  ({
    id,
    channel: 'work',
    re: null,
    text: `task ${id}`,
    labels: {},
    reactions: {},
    attachments: [],
    by: { actor: ada, principal: ada, profile: null },
    createdAt: '2026-12-23T09:00:00.000Z',
    version: Number(id),
    task: { state, owner: ada, by: ada, for: null, needs: [], claim: null, blocked: null, result: null, reason: null, ...more },
    ...message,
  }) as unknown as TaskRoot

let kanban: typeof import('../inspector/kanban.tsx')
beforeAll(async () => {
  vi.stubGlobal('document', { querySelector: () => null, addEventListener: () => {} })
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', { origin: 'http://localhost:4747', host: 'localhost:4747', pathname: '/kanban', search: '' })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  kanban = await import('../inspector/kanban.tsx')
})

const ids = (roots: TaskRoot[], now = NOW) => kanban.columnsOf(roots, now).map((column) => column.map((root) => root.id))

describe('the Kanban columns', () => {
  it('puts every state in one column, open ones as they came and finished ones by what changed last', () => {
    const claim = { actor: ada, until: '2026-12-23T10:05:00.000Z' }
    const roots = [
      task('1', 'completed', {}, { version: 90 }),
      task('2', 'ready'),
      task('3', 'ready'),
      task('4', 'waiting', { needs: ['3'] }),
      task('5', 'claimed', { claim }),
      task('6', 'blocked', { blocked: { kind: null, reason: 'approve?' } }),
      task('7', 'failed', {}, { version: 95 }),
      task('8', 'canceled'),
    ]
    expect(ids(roots)).toEqual([['4'], ['2', '3'], ['5'], ['6'], ['7', '1', '8']])
    // A claim past its lease is over: its task can be claimed again.
    expect(ids([roots[4]!], Date.parse(claim.until))).toEqual([[], ['5'], [], [], []])
  })
})

describe('a card', () => {
  const state = { ...initialState, actors: { [`${ada}+fable`]: { kind: 'profile', handle: 'ada/fable', name: 'fable', avatar: null, via: null, platform: null } } } as unknown as State
  const card = (root: TaskRoot) => renderToStaticMarkup(<kanban.Card root={root} state={state} open={false} />)

  it('is titled by its first line, without who it opens by mentioning, and others by name', () => {
    const titled = (text: string) => kanban.titleOf(state, task('1', 'ready', {}, { text }))
    expect(titled(`@[${ada}+fable] @[${ada}+neon] **Task: fix the \`lease\`**\n\nmore`)).toBe('Task: fix the lease')
    expect(titled(`@[${ada}+fable]\n\n## Ship it`)).toBe('Ship it')
    expect(titled(`ask @[${ada}+fable] first`)).toBe('ask @fable first')
  })

  it('says why a task needs a person, and how one ended', () => {
    expect(card(task('1', 'blocked', { blocked: { kind: 'awaiting_approval', reason: 'approve the deploy?' } }))).toContain('approve the deploy?')
    expect(card(task('1', 'completed', { result: 'fixed in a1b2c3' }))).toContain('fixed in a1b2c3')
    const failed = card(task('1', 'failed', { reason: 'tests fail' }))
    expect(failed).toContain('Failed')
    expect(failed).toContain('tests fail')
  })
})
