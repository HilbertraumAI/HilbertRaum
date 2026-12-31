// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { appendMessage, createConversation, exportTranscript } from '../../src/main/services/chat'
import { AssistantMarkdown } from '../../src/renderer/chat/AssistantMarkdown'
import type { EndedEarly } from '../../src/shared/types'
import { openFreshDb } from '../helpers/db-fixtures'

// #1138: a reply that was cut or stopped inside a code block has no line that closes the block, so a Markdown viewer
// showed the note about the cut and the turns after it as code. The saved file gets that line. The app's own
// Markdown renderer stands in for the viewer: finished text goes through remark's CommonMark parser as a whole.

afterEach(cleanup)

type Mark = { truncated: true } | { endedEarly: EndedEarly } | Record<string, never>
const CUT: Mark = { truncated: true }
const CUT_NOTE = 'Note: reply cut off (the model ran out of room).'

/** The file of one reply and the question after it, without its first lines (the title and the export time). */
function exported(reply: string, mark: Mark, question = 'q1'): { markdown: string; body: string } {
  const db = openFreshDb('transcript-code')
  const conv = createConversation(db, {})
  appendMessage(db, { conversationId: conv.id, role: 'user', content: question })
  appendMessage(db, { conversationId: conv.id, role: 'assistant', content: reply, ...mark })
  appendMessage(db, { conversationId: conv.id, role: 'user', content: 'q2' })
  const { markdown } = exportTranscript(db, conv.id)
  const body = markdown.slice(markdown.indexOf('## Assistant')).replace(/ \(\d{4}-[^)]*\)/g, '')
  return { markdown, body }
}

/** What a viewer shows as code, and its turn headings. */
function viewed(markdown: string): { code: string; turns: string[] } {
  const { container } = render(<AssistantMarkdown text={markdown} />)
  const texts = (selector: string): string[] => [...container.querySelectorAll(selector)].map((e) => e.textContent ?? '')
  return { code: texts('pre').join('\n'), turns: texts('h2').map((h) => h.split(' ')[0]) }
}

describe('exportTranscript — a reply cut inside a code block (#1138)', () => {
  it.each<[string, string, string]>([
    ['backticks', 'Run this:\n```js\nlast line', '```'],
    ['tildes', '~~~\nlast line', '~~~'],
    ['a longer fence around a shorter one', '````md\n```js\na\n```\nlast line', '````'],
    ['a fence indented by three spaces', 'Text.\n\n   ```js\n   last line', '   ```'],
    ['backticks in the line that opens a tilde block', '~~~ `x`\nlast line', '~~~'],
    ['a list whose own blocks are closed', '1. Install:\n   ```sh\n   npm ci\n   ```\n2. Then:\n\n```js\nlast line', '```'],
    ['a fence at the left edge under a list item', '1. Install:\n```sh\nlast line', '```'],
    ['an indented fence after a list that a paragraph ended', '- a\n\nb\n  ```sh\n  last line', '  ```']
  ])('closes the block that is still open: %s', (_what, reply, closer) => {
    const { markdown, body } = exported(reply, CUT)
    expect(body).toBe(`## Assistant\n\n${reply}\n${closer}\n\n${CUT_NOTE}\n\n## You\n\nq2\n`)
    const { code, turns } = viewed(markdown)
    expect(code).toContain('last line')
    expect(code).not.toContain('Note:')
    expect(turns).toEqual(['You', 'Assistant', 'You'])
  })

  // A closing line in one of these files would open a block and take the note and the next turn into it.
  it.each<[string, string]>([
    ['every block is closed', '```js\na\n```\nlast line'],
    ['every block is closed, with Windows line ends', '```js\r\na\r\n```\r\nlast line'],
    ['a fence in a list item, which ends with the item', '1. Install:\n   ```sh\n   last line'],
    ['a fence in a nested list item', '- a\n  - b\n\n    ```sh\n    last line'],
    ['a list item that ended at an unindented line of its code', '1. Install:\n   ```sh\nlast line'],
    ['a fence in a list item whose text goes on without indentation', '- a\nb\n  ```sh\n  last line'],
    ['a fence in a quote, which ends with the quote', '> ```sh\n> last line'],
    ['backticks after the backticks: inline code', '```a``` and `b`\nlast line'],
    ['a fence indented by four spaces: plain code', 'Text.\n\n    ```js\n    last line'],
    ['a fence inside raw HTML', '<pre>\n```\n</pre>\nlast line'],
    ['a fence right after a tag, which may be raw HTML', '<br>\n```js\nlast line']
  ])('adds nothing where no block is open, or it cannot tell: %s', (_what, reply) => {
    const { markdown, body } = exported(reply, CUT)
    expect(body).toBe(`## Assistant\n\n${reply}\n\n${CUT_NOTE}\n\n## You\n\nq2\n`)
    const { code, turns } = viewed(markdown)
    expect(code).not.toContain('Note:')
    expect(turns).toEqual(['You', 'Assistant', 'You'])
  })

  // The viewer reads the file from the top: the reply's first fence closes the question's block, and the text after
  // it is no code.
  it('counts a block that an earlier message left open', () => {
    const { markdown, body } = exported('```\nlast line', CUT, 'Why?\n```\nx = 1')
    expect(body).toBe(`## Assistant\n\n\`\`\`\nlast line\n\n${CUT_NOTE}\n\n## You\n\nq2\n`)
    expect(viewed(markdown).code).not.toContain('Note:')
  })

  it.each<[string, Mark, string]>([
    ['a reply the user stopped', { endedEarly: 'user' }, 'last line\n```\n\nNote: reply stopped before it was finished (the user stopped it).'],
    ['a reply without a mark, exported as it is', {}, 'last line']
  ])('closes a block only in a reply marked as cut off or stopped: %s', (_what, mark, end) => {
    expect(exported('```js\nlast line', mark).body).toBe(`## Assistant\n\n\`\`\`js\n${end}\n\n## You\n\nq2\n`)
  })
})
