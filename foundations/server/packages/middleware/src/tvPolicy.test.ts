// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { validTvCard, validTvSettings } from './tvPolicy'

test('only super admins change the link key, and it must be long and random or empty', () => {
  const key = 'a1'.repeat(24)
  expect(validTvSettings({ key }, true)).toBe(true)
  expect(validTvSettings({ key: '' }, true)).toBe(true)
  for (const bad of ['1234', key + '0', undefined, 5]) expect(validTvSettings({ key: bad }, true)).toBe(false)
  expect(validTvSettings({ key }, false)).toBe(false)
  expect(validTvSettings({ welcome: 'Welcome', sideTitle: 'Today', language: 'zh' }, false)).toBe(true)
})

test('pictures are small inline images only', () => {
  expect(validTvSettings({ images: ['data:image/png;base64,AAAA'] }, false)).toBe(true)
  for (const images of [['https://example.test/a.png'], ['data:image/svg+xml;base64,AAAA'], ['data:image/png;base64,AA"onload=x'],
    ['data:image/png;base64,' + 'A'.repeat(150_000)], Array(3).fill('data:image/png;base64,AAAA')]) {
    expect(validTvSettings({ images }, true)).toBe(false)
  }
  expect(validTvSettings({ other: 1 }, true)).toBe(false)
})

test('cards need a known kind and a title', () => {
  expect(validTvCard({ kind: 'notice', title: 'Safety', text: 'Wear a helmet' }, true)).toBe(true)
  expect(validTvCard({ status: 'arrived' }, false)).toBe(true)
  const line = { label: 'In charge', value: 'Ann' }
  expect(validTvCard({ lines: [line, { label: '', value: 'Gate 2' }] }, false)).toBe(true)
  for (const lines of ['x', [null], [{ label: 'x' }], [{ ...line, extra: 1 }], [{ label: 'x'.repeat(21), value: '' }], Array(11).fill(line)]) {
    expect(validTvCard({ lines }, false)).toBe(false)
  }
  expect(validTvCard({ at: null, text: null }, false)).toBe(true)
  for (const bad of [{ title: 'x' }, { kind: 'other', title: 'x' }, { kind: 'notice', title: ' ' }, { kind: 'pickup', title: 'x', at: '10:00' },
    { kind: 'pickup', title: 'x', status: 'gone' }, { kind: 'custom', title: 'x', text: 'y'.repeat(301) }, { kind: 'custom', title: 'x', space: 'y' }]) {
    expect(validTvCard(bad, true)).toBe(false)
  }
})
