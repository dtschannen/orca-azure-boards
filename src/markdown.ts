// Markdown to HTML for the panel. Work item text is untrusted and the panel can read the
// plugin's secrets, so every character is escaped and only the tags written here come out.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c])

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

function marks(text: string): string {
  return text
    .replace(/\*\*(?!\s)(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*(?![\s*])(.+?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|\W)_(?![\s_])(.+?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(?!\s)(.+?)~~/g, '<s>$1</s>')
}

function inline(source: string): string {
  // Finished pieces wait here, out of reach of the later patterns.
  const kept: string[] = []
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`
  const link = (url: string, text: string) => keep(`<a href="${url}">${text}</a>`)
  const text = escapeHtml(source.replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${escapeHtml(code)}</code>`)))
    // The panel has no network: a picture carries its address in data-src and the panel asks the
    // worker for it. Without a web address it stays a note.
    .replace(/!\[([^\]]*)\]\(&lt;(https?:\/\/[^\s]+?)&gt;\)/g, (_, alt: string, url: string) => keep(`<img data-src="${url}" alt="${alt}">`))
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, alt: string, url: string) => keep(`<img data-src="${url}" alt="${alt}">`))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => keep(`<em>[image${alt ? `: ${alt}` : ''}]</em>`))
    // The worker's note for a picture without a web address, also when text follows it directly.
    .replace(/\*(\[image(?:: [^\]]*)?\])\*/g, (_, note: string) => keep(`<em>${note}</em>`))
    .replace(/\[([^\]]+)\]\(&lt;(https?:\/\/[^\s]+?)&gt;\)/g, (_, label: string, url: string) => link(url, marks(label)))
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => link(url, marks(label)))
    .replace(/&lt;(https?:\/\/[^\s]+?)&gt;/g, (_, url: string) => link(url, url))
    .replace(/(^|[\s(])(https?:\/\/[^\s<]*[^\s<.,;:!?)])/g, (_, before: string, url: string) => before + link(url, url))
    // "#123" is a work item, as in Azure DevOps; the panel opens it.
    .replace(/(^|[\s(])#(\d{1,9})(?![\w-])/g, (_, before: string, id: string) => before + link(`#${id}`, `#${id}`))
  const restore = (value: string): string => value.replace(/\u0000(\d+)\u0000/g, (_, n: string) => restore(kept[Number(n)]))
  return restore(marks(text))
}

type Item = { indent: number; ordered: boolean; lines: string[] }

function list(items: Item[], from: number, to: number): string {
  const tag = items[from].ordered ? 'ol' : 'ul'
  let html = `<${tag}>`
  for (let i = from; i < to; ) {
    let next = i + 1
    while (next < to && items[next].indent > items[from].indent) next++
    html += `<li>${items[i].lines.map(inline).join('<br>')}${next > i + 1 ? list(items, i + 1, next) : ''}</li>`
    i = next
  }
  return `${html}</${tag}>`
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
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line)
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
        if (item) items.push({ indent: item[1].length, ordered: /\d/.test(item[2]), lines: [item[3]] })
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
