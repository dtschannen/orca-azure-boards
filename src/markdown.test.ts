import { assert, test } from 'orca/testing'
import { markdownToHtml } from './markdown'

test('renders what the worker writes: blocks, lists, tables, marks, links', () => {
  assert.equal(
    markdownToHtml('Fix & ship  \nnow\n\n**Steps**\n\n1. One\n2. Two\n    - Sub `x<y`\n\n##### More\n\n```\na <b>\n  b\n```'),
    '<p>Fix &amp; ship<br>now</p><p><strong>Steps</strong></p><ol><li>One</li><li>Two<ul><li>Sub <code>x&lt;y</code></li></ul></li></ol>' +
      '<h5>More</h5><pre><code>a &lt;b&gt;\n  b</code></pre>'
  )
  assert.equal(
    markdownToHtml('| A | B |\n| --- | --- |\n| 1 | a\\|b |\n\n> quoted *text*\n\n---'),
    '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>a|b</td></tr></tbody></table>' +
      '<blockquote><p>quoted <em>text</em></p></blockquote><hr>'
  )
  assert.equal(
    markdownToHtml('See [the **docs**](<https://example.com/a_b?x=1&y=(2)>), https://example.com/c_d_e. ~~old~~ ![shot](x.png)'),
    '<p>See <a href="https://example.com/a_b?x=1&amp;y=(2)">the <strong>docs</strong></a>, ' +
      '<a href="https://example.com/c_d_e">https://example.com/c_d_e</a>. <s>old</s> <em>[image: shot]</em></p>'
  )
  // Pictures wait for the worker in data-src; a linked picture keeps its link.
  assert.equal(
    markdownToHtml('[![a "b"](<https://o.example/_apis/wit/attachments/1?fileName=x(1).png>)](<https://o.example/full>)'),
    '<p><a href="https://o.example/full"><img data-src="https://o.example/_apis/wit/attachments/1?fileName=x(1).png" alt="a &quot;b&quot;"></a></p>'
  )
  // Work item mentions, but not colours, anchors in addresses or numbers inside words.
  assert.equal(
    markdownToHtml('Since #6280 (#12) x#3 #fff #12ab https://example.com/#4'),
    '<p>Since <a href="#6280">#6280</a> (<a href="#12">#12</a>) x#3 #fff #12ab <a href="https://example.com/#4">https://example.com/#4</a></p>'
  )
  assert.equal(markdownToHtml('- a\n- b\n\n- c\n  more\ntext'), '<ul><li>a</li><li>b</li><li>c<br>more</li></ul><p>text</p>')
  assert.equal(markdownToHtml('snake_case_name and 2 * 3 * 4'), '<p>snake_case_name and 2 * 3 * 4</p>')
  assert.equal(markdownToHtml('*[image: a]*text *[image]*'), '<p><em>[image: a]</em>text <em>[image]</em></p>')
  // Found in review: numbers, mixed lists, breaks in an item, brackets and parentheses, umlauts.
  assert.equal(markdownToHtml('15. März: Go-live\n\n20. April: Abschluss'), '<ol><li value="15">März: Go-live</li><li value="20">April: Abschluss</li></ol>')
  assert.equal(markdownToHtml('1. a\n1. b\n1. c'), '<ol><li>a</li><li>b</li><li>c</li></ol>')
  assert.equal(markdownToHtml('3. a\n4. b'), '<ol><li value="3">a</li><li>b</li></ol>')
  assert.equal(markdownToHtml('1. One  \n  more\n2. Two\n\n- x'), '<ol><li>One<br>more</li><li>Two</li></ol><ul><li>x</li></ul>')
  assert.equal(markdownToHtml('## Upgrade auf C#\n\n## Closed ##'), '<h2>Upgrade auf C#</h2><h2>Closed</h2>')
  assert.equal(
    markdownToHtml('[[Bug] Foo](<https://a.example/1>) [Foo](https://a.example/Foo_(Begriff)) Maß_einheit_ändern _kursiv_ über*all*es *ja*'),
    '<p><a href="https://a.example/1">[Bug] Foo</a> <a href="https://a.example/Foo_(Begriff)">Foo</a> Maß_einheit_ändern <em>kursiv</em> über*all*es <em>ja</em></p>'
  )
})

test('never lets work item text become markup', () => {
  const html = markdownToHtml(
    [
      '<img src=x onerror=alert(1)> <script>alert(2)</script>',
      '[x](javascript:alert(3)) [y](<https://a.example/"onmouseover="alert(4)>)',
      '`<b onclick=alert(5)>`',
      '\u00000\u0000',
      '| <i>h</i> |\n| --- |\n| <svg onload=alert(6)> |',
      '![x" onerror="alert(7)](<https://a.example/i.png"onload="alert(8)>) ![y](javascript:alert(9))',
      // Found in review: an address must not swallow a finished link, picture or code span.
      'https://a.example/[x](<https://b.example/onmouseover=alert(10)//>)',
      '[y](https://a.example/[x](<https://b.example/onclick=alert(11)//>))',
      '[x](<https://a.example/![b](<https://c.example/onclick=alert(12)//>)>)',
      '![`c` [l](<https://d.example/onerror=alert(13)//>)](https://a.example/i.png) <https://a.example/`onfocus=alert(14)`>'
    ].join('\n\n')
  )
  // Only the tags the renderer writes itself, and no attribute but href, data-src and alt, each
  // closed by its own quote: quotes from the text are escaped.
  const tags = [...html.matchAll(/<\/?([a-z0-9]+)([^>]*)>/g)]
  assert.ok(tags.every(([, tag]) => /^(p|a|code|table|thead|tbody|tr|th|td|br|img|em)$/.test(tag)), html)
  const attributes = tags.map(([, , list]) => list).filter(Boolean)
  assert.deepEqual(attributes.slice(0, 2), [
    ' href="https://a.example/&quot;onmouseover=&quot;alert(4)"',
    ' data-src="https://a.example/i.png&quot;onload=&quot;alert(8)" alt="x&quot; onerror=&quot;alert(7)"'
  ])
  // Every attribute list is exactly href, or data-src and alt, with no quote inside a value.
  for (const list of attributes) assert.match(list, /^(?: href="[^"<>]*"| data-src="[^"<>]*" alt="[^"<>]*")$/, `${list}\n${html}`)
  assert.ok(!html.includes('javascript:alert(3)">'))
})
