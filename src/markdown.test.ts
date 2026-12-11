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
  assert.equal(markdownToHtml('- a\n- b\n\n- c\n  more\ntext'), '<ul><li>a</li><li>b</li><li>c<br>more</li></ul><p>text</p>')
  assert.equal(markdownToHtml('snake_case_name and 2 * 3 * 4'), '<p>snake_case_name and 2 * 3 * 4</p>')
})

test('never lets work item text become markup', () => {
  const html = markdownToHtml(
    [
      '<img src=x onerror=alert(1)> <script>alert(2)</script>',
      '[x](javascript:alert(3)) [y](<https://a.example/"onmouseover="alert(4)>)',
      '`<b onclick=alert(5)>`',
      '\u00000\u0000',
      '| <i>h</i> |\n| --- |\n| <svg onload=alert(6)> |'
    ].join('\n\n')
  )
  // Only the tags the renderer writes itself, and no attribute but an http(s) href.
  const tags = [...html.matchAll(/<\/?([a-z0-9]+)([^>]*)>/g)]
  assert.ok(tags.every(([, tag]) => /^(p|a|code|table|thead|tbody|tr|th|td|br)$/.test(tag)), html)
  assert.deepEqual(tags.map(([, , attributes]) => attributes).filter(Boolean), [' href="https://a.example/&quot;onmouseover=&quot;alert(4)"'])
  assert.ok(!html.includes('javascript:alert(3)">'))
})
