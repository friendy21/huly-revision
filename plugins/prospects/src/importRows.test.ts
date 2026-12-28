// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Prospect, ProspectFieldDef } from './index'
import { introCandidates } from './automation'
import { matchHeaders, planImport, type ImportColumn } from './importRows'

const builtin = (key: string, label: string): ImportColumn => ({
  key,
  label,
  field: { key, builtin: true, label: '', type: 'text', hidden: false, order: 0 }
})
const fair: ProspectFieldDef = {
  key: 'c_fair',
  builtin: false,
  label: 'Trade fair',
  type: 'select',
  options: ['Canton Fair', 'Singapore Expo'],
  hidden: false,
  order: 20
}
const columns: ImportColumn[] = [
  builtin('name', 'Name'),
  builtin('company', 'Company'),
  builtin('mobile', 'Mobile'),
  builtin('phone', 'Phone'),
  builtin('email', 'Email address'),
  { key: 'c_fair', label: 'Trade fair', field: fair }
]
const old = {
  _id: 'old',
  name: 'Old Person',
  company: 'Old Co',
  mobile: '+65 9111 2222',
  phone: '',
  email: 'old@fake.test',
  normalizedEmail: 'old@fake.test'
} as unknown as Prospect

test('headers match display names, keys and the owner column', () => {
  expect(matchHeaders(['Name', 'Email', 'Company *', 'Owner email', 'No such column'], columns)).toEqual([
    'name',
    'email',
    'company',
    'owner',
    undefined
  ])
  // Chinese owner headers from older sheets are still recognised.
  expect(matchHeaders(['负责人邮箱'], columns)).toEqual(['owner'])
})

test('rows are added, skipped or sent to review', () => {
  const plan = planImport(
    [
      ['Name', 'Company', 'Mobile', 'Email address', 'Trade fair', '负责人', 'Odd column'],
      ['New Person', 'New Co', '', 'new@fake.test', 'Canton Fair', 'Boss@Fake.test', ''],
      ['', '', '', 'x@fake.test', '', '', ''],
      ['Duplicate', 'Some Co', '', 'OLD@fake.test', '', '', ''],
      ['Duplicate in file', 'Some Co', '', 'new@fake.test', '', '', ''],
      ['Same Mobile', 'Other Co', '91112222', '', 'Not an option', '', ''],
      ['Bad Email', 'Company', '', 'not-an-email', '', '', ''],
      ['', '', '', '', '', '', '']
    ],
    columns,
    [old]
  )
  expect(plan.unknownHeaders).toEqual(['Odd column'])
  expect(plan.add.map((it) => it.values.name)).toEqual(['New Person', 'Same Mobile'])
  expect(plan.add[0]).toMatchObject({
    row: 2,
    ownerEmail: 'boss@fake.test',
    custom: { c_fair: 'Canton Fair' },
    review: []
  })
  expect(plan.add[1]).toMatchObject({ custom: {}, review: ['dup:old'] })
  expect(plan.skipped).toEqual([
    { row: 3, reason: 'empty' },
    { row: 4, reason: 'existing-email' },
    { row: 5, reason: 'file-email' },
    { row: 7, reason: 'bad-email' }
  ])
})

test('imported old customers get no introduction mail', () => {
  const card = { _id: 'a', email: 'a@fake.test', status: 'new', emailCount: 0, createdOn: 10 } as unknown as Prospect
  expect(introCandidates([card], 0, new Set(), new Set())).toHaveLength(1)
  expect(introCandidates([{ ...card, imported: true }], 0, new Set(), new Set())).toHaveLength(0)
})
