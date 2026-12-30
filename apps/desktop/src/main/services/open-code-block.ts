// The one line that closes the fenced code block a Markdown text leaves open (#1138): a reply cut or stopped
// inside a code block takes everything written after it into the code.
//
// A line scanner with CommonMark's rules for one question: is a fenced block still open at the end, outside every
// list and quote? A block inside a list item or a quote needs no closing line, for it ends with the item or the
// quote, at the next line that starts at the left edge. So the lines of a list item are passed over, whatever they
// hold; a quote's lines start with `>`, never with a fence.
//
// A closing line where nothing is open would OPEN a block. Where the reading of a line depends on more than the
// scanner follows, it gives up at the next fence (null), and the text stays as it is.

/** An opening fence: up to three spaces, then three or more backticks (none after them on the line) or tildes. */
const FENCE_OPEN_RE = /^( {0,3})(?:(`{3,})[^`]*|(~{3,})[^]*)$/
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/
const BLANK_RE = /^[ \t]*$/
/** A list marker with the space between it and the item's text. */
const LIST_MARKER_RE = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+(?=[^ \t])|[ \t]*$)/
/** `* * *`, `- - -`: a rule, not a list. */
const RULE_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
/** Raw HTML, where a fence is no fence: the line it starts with, and the line it ends with. */
const HTML_BLOCKS: readonly (readonly [RegExp, RegExp])[] = [
  [/^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [/^ {0,3}<![a-z]/i, />/],
  [
    new RegExp(
      '^ {0,3}</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|' +
        'dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|' +
        'iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|' +
        'table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \\t]|/?>|$)',
      'i'
    ),
    BLANK_RE
  ]
]
/** Any other tag at the start of a line: raw HTML up to the next blank line, or text. */
const OTHER_TAG_RE = /^ {0,3}<\/?[a-z][a-z\d-]*(?:[ \t/>]|$)/i

/** The column after `text`, from column `from` (a tab goes to the next multiple of four). */
function columnAfter(text: string, from = 0): number {
  let column = from
  for (const c of text) column += c === '\t' ? 4 - (column % 4) : 1
  return column
}

/**
 * The closing line for the code block that is open at the end of `markdown` (its opening fence's indentation and
 * marker), or null: none is open, its list item or quote ends it, or it cannot be told.
 */
export function openCodeBlockCloser(markdown: string): string | null {
  let fence: { indent: string; marker: string } | null = null
  let htmlEnd: RegExp | null = null
  let maybeHtml = false
  /** The outermost list item that is still open: the column its text starts at, and whether it is surely open. */
  let item: { column: number; sure: boolean } | null = null
  let blank = true

  for (const line of markdown.split(/\r\n|\n|\r/)) {
    const afterBlank = blank
    blank = BLANK_RE.test(line)
    if (fence !== null) {
      const close = FENCE_CLOSE_RE.exec(line)?.[1]
      if (close !== undefined && close[0] === fence.marker[0] && close.length >= fence.marker.length) fence = null
      continue
    }
    if (htmlEnd !== null) {
      if (htmlEnd.test(line)) htmlEnd = null
      continue
    }
    if (blank) {
      maybeHtml = false
      continue
    }
    const inItem = item !== null && columnAfter(/^[ \t]*/.exec(line)![0]) >= item.column
    if (inItem && item!.sure) continue

    const open = FENCE_OPEN_RE.exec(line)
    const html = HTML_BLOCKS.find(([start]) => start.test(line))
    if ((open !== null || html !== undefined) && (inItem || maybeHtml)) return null
    if (open !== null) {
      fence = { indent: open[1]!, marker: (open[2] ?? open[3])! }
      item = null
      continue
    }
    if (html !== undefined) {
      if (!html[1].test(line)) htmlEnd = html[1]
      item = null
      continue
    }
    if (OTHER_TAG_RE.test(line)) maybeHtml = true
    if (inItem) continue

    const marker = RULE_RE.test(line) ? null : LIST_MARKER_RE.exec(line)
    if (marker !== null) {
      const bullet = marker[2]!
      const after = columnAfter(marker[1]! + bullet)
      const text = columnAfter(marker[3]!, after)
      const empty = marker[0] === line
      // Within a paragraph only a filled item starts a list, and a numbered one only with 1.
      const starts: boolean = item !== null ? item.sure : afterBlank || /^(?:\D|0*1[.)])$/.test(bullet)
      item = { column: empty || text - after > 4 ? after + 1 : text, sure: starts && !empty && !maybeHtml }
      continue
    }
    // Text left of the item's column ends the item after a blank line; without one it may go on with its paragraph.
    if (item !== null) item = afterBlank ? null : { ...item, sure: false }
  }
  return fence === null ? null : `${fence.indent}${fence.marker}`
}
