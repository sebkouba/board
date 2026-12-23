import { useEffect, useMemo, useState, type ReactNode } from 'react'
import * as board from './board.ts'
import { replaceMentions } from './mentions.ts'
import { Ago, here, navigate, useLocation, useNow } from './nav.tsx'
import { nameOf, placesUnder, stateNow, tasks, type State, type TaskRoot, type TaskState } from './store.ts'
import { Lease, Needs, StateMark, useLapse } from './task.tsx'
import { Header, nativeMenu } from './ui.tsx'
import { firstLine, unmarked } from './words.ts'

// Our fork's own page (see deploy-esprimo/README.md): the board's tasks as columns, by the state
// the board keeps. It only shows them: a card opens its thread, and the pane there works the task.

const COLUMNS: readonly { name: string; hint: string; states: readonly TaskState[] }[] = [
  { name: 'Waiting', hint: 'Needs another task first', states: ['waiting'] },
  { name: 'Ready', hint: 'Can be claimed', states: ['ready'] },
  { name: 'In progress', hint: 'An agent holds it', states: ['claimed'] },
  { name: 'Needs you', hint: 'Held for a person', states: ['blocked'] },
  { name: 'Done', hint: 'Newest first', states: ['completed', 'failed', 'canceled'] },
]
const DONE = COLUMNS.length - 1
const DONE_SHOWN = 20

/** Each column's tasks: open ones oldest first, as a queue works them, and Done by what changed last. */
export function columnsOf(roots: readonly TaskRoot[], now: number): TaskRoot[][] {
  const columns = COLUMNS.map(({ states }) => roots.filter((root) => states.includes(stateNow(root.task, now))))
  columns[DONE]!.sort((a, b) => b.version - a.version)
  return columns
}

/** A card's title: the task's first line, without who it opens by mentioning, and other mentions by name. */
export function titleOf(state: State, root: TaskRoot): string {
  const line = firstLine(root.text.replace(/^\s*(?:@\[[^\]\n]+\]\s*)+/, ''))
  const named = replaceMentions(line, (mention) => (mention.kind === 'actor' ? `@${nameOf(state, mention.actor)}` : null))
  return unmarked(named) || (root.attachments ?? []).map((file) => file.name).join(', ') || 'Message removed'
}

export function Kanban({ lead }: { lead: ReactNode }) {
  const state = board.useBoard()
  const where = useLocation()
  const now = useNow()
  const channel = where.params.get('channel') ?? ''
  const [loading, setLoading] = useState(true)
  const [refused, setRefused] = useState<string | null>(null)
  const [allDone, setAllDone] = useState(false)

  // Every task, a page at a time: the board lists oldest first, so the newest are on the last page.
  // What changes after that comes in with the page's live feed.
  useEffect(() => {
    let current = true
    setLoading(true)
    setRefused(null)
    void (async () => {
      let after: string | undefined
      while (current) {
        const page = await board.loadTasks({ state: 'all', label: [], ...(channel ? { channel } : {}) }, after)
        if (!current) return
        if ('refused' in page) setRefused(page.refused)
        if ('refused' in page || !page.more) break
        after = page.cursor
      }
      if (current) setLoading(false)
    })()
    return () => {
      current = false
    }
  }, [channel])

  const columns = useMemo(
    () => columnsOf(tasks(state, { state: 'all', label: [], ...(channel ? { channel } : {}) }, now), now),
    [state.messages, state.ops, state.actors, channel, now],
  )
  const channels = Object.keys(state.channels).sort()
  const places = [...new Set([...placesUnder(channels).map(({ place }) => place), ...channels, ...(channel ? [channel] : [])])].sort()

  return (
    <>
      <style>{STYLE}</style>
      <Header title="Kanban" live={state.live} lead={lead}>
        <select className="kanban-place" aria-label="Channel" value={channel} onChange={(event) => navigate(here({ params: { channel: event.target.value || null } }), true)}>
          <option value="">All channels</option>
          {places.map((place) => (
            <option key={place} value={place}>
              #{place}
            </option>
          ))}
        </select>
      </Header>
      {refused !== null && <p className="empty error">{refused}</p>}
      <div className="kanban">
        {COLUMNS.map((column, at) => {
          const roots = columns[at]!
          const cut = at === DONE && !allDone ? DONE_SHOWN : roots.length
          return (
            <section key={column.name} className="kanban-column" aria-label={column.name}>
              <h2 title={column.hint}>
                {column.name} <span className="count">{roots.length}</span>
              </h2>
              <div className="kanban-cards">
                {roots.slice(0, cut).map((root) => (
                  <Card key={root.id} root={root} state={state} open={where.thread === root.id} />
                ))}
                {roots.length === 0 && <p className="kanban-none">{loading ? 'Loading…' : 'None'}</p>}
                {roots.length > cut && (
                  <button className="clear more" onClick={() => setAllDone(true)}>
                    Show all {roots.length}
                  </button>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}

export function Card({ root, state, open }: { root: TaskRoot; state: State; open: boolean }) {
  const { task } = root
  const current = stateNow(task, useLapse(task.claim?.until))
  const title = titleOf(state, root)
  const show = () => navigate(here({ thread: root.id }))
  return (
    <div
      className="kanban-card"
      role="link"
      tabIndex={0}
      aria-current={open ? 'true' : undefined}
      onClick={(event) => {
        // A link inside the card (what it needs) goes where it says.
        if (!(event.target as HTMLElement).closest('a')) show()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target === event.currentTarget) show()
      }}
    >
      <div className="kanban-title" title={title} {...nativeMenu}>
        {title}
      </div>
      <div className="kanban-now">
        {current === 'claimed' && task.claim && (
          <>
            {nameOf(state, task.claim.actor)} · <Lease until={task.claim.until} />
          </>
        )}
        {current === 'ready' && (task.state === 'claimed' ? 'Lease ran out' : task.for ? `For ${nameOf(state, task.for)}` : 'For anyone')}
        {current === 'waiting' && (
          <>
            Needs <Needs ids={task.needs} state={state} />
          </>
        )}
        {current === 'blocked' && (task.blocked?.reason || task.blocked?.kind)}
        {current === 'completed' && task.result}
        {(current === 'failed' || current === 'canceled') && (
          <>
            <StateMark state={current} /> {task.reason}
          </>
        )}
      </div>
      <div className="kanban-foot">
        <span className="kanban-where">
          #{root.id} · #{root.channel}
        </span>
        <Ago iso={root.createdAt} />
      </div>
    </div>
  )
}

// Kept here and not in style.css, so taking upstream's stylesheet never conflicts.
const STYLE = `
.kanban { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(${COLUMNS.length}, minmax(210px, 1fr)); overflow-x: auto; }
.kanban-column { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.kanban-column + .kanban-column { border-left: 1px solid var(--hairline); }
.kanban-column h2 { flex-shrink: 0; margin: 0; padding: 10px 12px 6px; font-size: 12px; font-weight: 600; color: var(--dim); }
.kanban-column h2 .count { margin-left: 4px; color: var(--faint); font-weight: 400; }
.kanban-cards { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 4px 12px 16px; }
.kanban-card { flex-shrink: 0; display: grid; gap: 5px; padding: 8px 10px; border: 1px solid var(--hairline); border-radius: 6px; outline: none; cursor: default; }
.kanban-card:hover, .kanban-card[aria-current] { background: var(--shade); }
.kanban-card:focus-visible { outline: 2px dashed var(--accent); outline-offset: -2px; }
.kanban-title, .kanban-now { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; overflow-wrap: anywhere; }
.kanban-title { color: var(--bright); }
.kanban-now { -webkit-line-clamp: 2; color: var(--muted); font-size: 12px; }
.kanban-now:empty { display: none; }
.kanban-now .task-state { vertical-align: bottom; }
.kanban-foot { display: flex; justify-content: space-between; gap: 8px; color: var(--faint); font-size: 11px; }
.kanban-where { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kanban-none { margin: 0; color: var(--faint); font-size: 12px; }
.kanban-place { max-width: 220px; padding: 3px 6px; border: 1px solid var(--hairline); border-radius: 6px; background: var(--bg); color: var(--dim); font: inherit; }
`
