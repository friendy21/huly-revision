// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { dashboardData } from './dashboardData'
import { dashboardTotal } from './dashboardTotals'

test('part payments count and currencies stay apart', async () => {
  const orders = [
    { _id: 'full', state: 'done', salesOwner: 'ann', paidOn: 50, createdOn: 10 },
    { _id: 'half', state: 'done', salesOwner: 'ann', paidPercent: 50, createdOn: 10 },
    { _id: 'other', state: 'done', salesOwner: 'ann', paidPercent: 30, createdOn: 10 },
    { _id: 'none', state: 'done', salesOwner: 'ann', createdOn: 10 }
  ]
  const prices = [
    { _id: 'full', paid: '1,000', currency: 'SGD', modifiedOn: 40 },
    { _id: 'half', paid: '200', currency: 'SGD', modifiedOn: 60 },
    { _id: 'other', paid: '300', currency: 'USD', modifiedOn: 60 },
    { _id: 'none', paid: '999', currency: 'SGD', modifiedOn: 60 }
  ]
  const rows = await dashboardData({
    find: async (cls) =>
      cls === 'departments:class:Order' ? orders : cls === 'departments:class:OrderPrice' ? prices : [],
    allowed: new Set(['orderPaid'] as const),
    actor: 'ann',
    people: undefined,
    byEmployee: new Map(),
    now: 100,
    earliest: 0
  })
  const total = dashboardTotal('orderPaid', rows.get('orderPaid') ?? [], 0, 100, new Map())
  expect(total.breakdown).toEqual([
    { name: 'SGD', value: 1200 },
    { name: 'USD', value: 300 }
  ])
})
