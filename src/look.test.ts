import { assert, test } from 'orca/testing'
import { ago, ALL, hex, initials, matches, stateColor, typeColor } from './look'
import type { WorkItem } from './protocol'

test('falls back to Azure DevOps default colours, and reads names and dates', () => {
  assert.deepEqual(['Bug', 'user story', 'Ticket'].map(typeColor), ['CC293D', '009CCC', '0078D4'])
  assert.deepEqual(['New', 'Active', 'Resolved', 'Closed'].map(stateColor), ['B2B2B2', '007ACC', 'FF9D00', '339933'])
  assert.deepEqual([hex('00aaFF'), hex('red'), hex('fff;x'), hex(undefined)], ['00aaFF', undefined, undefined, undefined])
  assert.deepEqual(['Dana Lee Smith', 'sam', 'Ana (Contoso) <ana@x.example>', ''].map(initials), ['DS', 'S', 'A', '?'])
  const now = Date.parse('2026-12-11T12:00:00Z')
  assert.equal(ago('2026-12-11T11:55:00Z', 'en-US', now), '5 minutes ago')
  assert.equal(ago('2026-12-10T11:00:00Z', 'en-US', now), 'yesterday')
  assert.equal(ago('2026-10-13T09:00:00Z', 'en-US', now), 'Oct 13, 2026')
  assert.equal(ago('', 'en-US', now), '')
})

test('filters by connection, type, state and text', () => {
  const item = { connectionId: 'c1', id: 42, title: 'Fix Login', type: 'Bug', state: 'Active', project: 'Web', assignedTo: 'Dana' } as WorkItem
  const all = { connection: ALL, type: ALL, state: ALL, search: '' }
  assert.ok(matches(item, all))
  assert.ok(matches(item, { ...all, connection: 'c1', type: 'Bug', state: 'Active', search: ' login ' }))
  assert.ok(matches(item, { ...all, search: '42' }))
  assert.ok(!matches(item, { ...all, state: 'New' }))
  assert.ok(!matches(item, { ...all, connection: 'c2' }))
  assert.ok(!matches(item, { ...all, search: 'logout' }))
})
