// Markdown to HTML for the panel. Work item text is untrusted and the panel can read the
// plugin's secrets, so every character is escaped and only the tags written here come out.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c])

const LIST = /^(\s*)([-*+]|(\d{1,9})[.)])\s+(.*)$/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

// Letters and digits of any language: "Maß_einheit_ändern" is one word, not italics.
function marks(text: string): string {
  return text
    .replace(/\*\*(?!\s)(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![\p{L}\p{N}_*])\*(?![\s*])(.+?)\*(?![\p{L}\p{N}_])/gu, '<em>$1</em>')
    .replace(/(?<![\p{L}\p{N}_])_(?![\s_])(.+?)_(?![\p{L}\p{N}_])/gu, '<em>$1</em>')
    .replace(/~~(?!\s)(.+?)~~/g, '<s>$1</s>')
}

// Pieces of the patterns below. A web address never contains \u0000, so a finished piece (see
// `keep`) can never end up inside an attribute, where its quotes would end the attribute.
const ADDRESS = String.raw`https?:\/\/[^\s\u0000]+?`
const ADDRESS_IN_PARENS = String.raw`https?:\/\/(?:[^\s()\u0000]|\([^\s()\u0000]*\))+`
const LABEL = String.raw`((?:[^\[\]]|\[[^\[\]]*\])+)` // link text, "[Bug] Foo" included
const ALT = String.raw`([^\]\u0000]*)`
const pattern = (source: string) => new RegExp(source, 'g')

function inline(source: string): string {
  // Finished pieces wait here as \u0000<n>\u0000, out of reach of the later patterns.
  const kept: string[] = []
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`
  // Second lock on the rule above: whatever goes into an attribute carries no placeholder.
  const attribute = (value: string) => value.replace(/\u0000/g, '')
  const link = (url: string, text: string) => keep(`<a href="${attribute(url)}">${text}</a>`)
  // The panel has no network: a picture carries its address in data-src and the panel asks the
  // worker for it. Without a web address it stays a note.
  const image = (alt: string, url: string) => keep(`<img data-src="${attribute(url)}" alt="${attribute(alt)}">`)
  const note = (alt: string) => keep(`<em>[image${alt ? `: ${alt}` : ''}]</em>`)
  const text = escapeHtml(source.replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${escapeHtml(code)}</code>`)))
    .replace(pattern(String.raw`!\[${ALT}\]\(&lt;(${ADDRESS})&gt;\)`), (_, alt: string, url: string) => image(alt, url))
    .replace(pattern(String.raw`!\[${ALT}\]\((${ADDRESS_IN_PARENS})\)`), (_, alt: string, url: string) => image(alt, url))
    .replace(pattern(String.raw`!\[${ALT}\]\([^)\u0000]*\)`), (_, alt: string) => note(alt))
    // The worker's note for a picture without a web address, also when text follows it directly.
    .replace(/\*\[image(?:: ([^\]\u0000]*))?\]\*/g, (_, alt: string | undefined) => note(alt ?? ''))
    .replace(pattern(String.raw`\[${LABEL}\]\(&lt;(${ADDRESS})&gt;\)`), (_, label: string, url: string) => link(url, marks(label)))
    .replace(pattern(String.raw`\[${LABEL}\]\((${ADDRESS_IN_PARENS})\)`), (_, label: string, url: string) => link(url, marks(label)))
    .replace(pattern(String.raw`&lt;(${ADDRESS})&gt;`), (_, url: string) => link(url, url))
    .replace(/(^|[\s(])(https?:\/\/[^\s<\u0000]*[^\s<.,;:!?)\u0000])/g, (_, before: string, url: string) => before + link(url, url))
    // "#123" is a work item, as in Azure DevOps; the panel opens it.
    .replace(/(^|[\s(])#(\d{1,9})(?![\w-])/g, (_, before: string, id: string) => before + link(`#${id}`, `#${id}`))
  const restore = (value: string): string => value.replace(/\u0000(\d+)\u0000/g, (_, n: string) => restore(kept[Number(n)]))
  return restore(marks(text))
}

type Item = { indent: number; ordered: boolean; number: number; lines: string[] }

function list(items: Item[], from: number, to: number): string {
  const base = items[from].indent
  // "15. März" keeps its number; a list written the lazy way (every item "1.") counts by itself.
  const lazy = items.slice(from, to).every((item) => item.indent > base || !item.ordered || item.number === 1)
  let html = ''
  let kind: boolean | undefined
  let expected = 1
  for (let i = from; i < to; ) {
    let next = i + 1
    while (next < to && items[next].indent > base) next++
    const { ordered, number, lines } = items[i]
    // "1." after "-" is another list.
    if (ordered !== kind) {
      if (kind !== undefined) html += kind ? '</ol>' : '</ul>'
      html += ordered ? '<ol>' : '<ul>'
      kind = ordered
      expected = 1
    }
    const value = ordered && !lazy && number !== expected ? ` value="${number}"` : ''
    if (ordered) expected = (lazy ? expected : number) + 1
    html += `<li${value}>${lines.map(inline).join('<br>')}${next > i + 1 ? list(items, i + 1, next) : ''}</li>`
    i = next
  }
  return html + (kind ? '</ol>' : '</ul>')
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => inline(cell.trim().replace(/\\\|/g, '|')))

/** Headings, paragraphs, lists, tables, quotes, code, rules, marks, http(s) links, work item
 *  mentions (`href="#123"`) and pictures (`data-src`, never `src`). */
export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`)
    paragraph = []
  }
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]
    const fence = /^\s*(```|~~~)/.exec(line)
    const heading = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !lines[i].trimStart().startsWith(fence[1]); i++) code.push(lines[i])
      i++
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
    } else if (!line.trim()) {
      flush()
      i++
    } else if (heading) {
      flush()
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`)
      i++
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush()
      out.push('<hr>')
      i++
    } else if (/^\s*\|/.test(line) && TABLE_RULE.test(lines[i + 1] ?? '')) {
      flush()
      let html = `<table><thead><tr>${cells(line).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>`
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++)
        html += `<tr>${cells(lines[i]).map((c) => `<td>${c}</td>`).join('')}</tr>`
      out.push(`${html}</tbody></table>`)
    } else if (/^\s*>/.test(line)) {
      flush()
      const quote: string[] = []
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*> ?/, ''))
      out.push(`<blockquote>${markdownToHtml(quote.join('\n'))}</blockquote>`)
    } else if (LIST.test(line)) {
      flush()
      const items: Item[] = []
      for (; i < lines.length; i++) {
        const item = LIST.exec(lines[i])
        if (item) items.push({ indent: item[1].length, ordered: item[3] !== undefined, number: Number(item[3] ?? 0), lines: [item[4].trimEnd()] })
        else if (/^\s+\S/.test(lines[i])) items[items.length - 1].lines.push(lines[i].trim())
        else if (lines[i].trim() || !LIST.test(lines[i + 1] ?? '')) break
      }
      out.push(list(items, 0, items.length))
    } else {
      paragraph.push(line.trimEnd())
      i++
    }
  }
  flush()
  return out.join('')
}
