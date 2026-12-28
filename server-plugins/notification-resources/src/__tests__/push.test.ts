//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
import { isProviderEnabled } from '../utils'

const provider = (defaultEnabled: boolean): any => ({ _id: 'push', defaultEnabled })
const settings = (...rows: Array<[string, boolean]>): any => ({
  byProvider: new Map([['push', rows.map(([createdBy, enabled]) => ({ createdBy, enabled }))]])
})

test('a person who switched pop-ups off gets none, others follow the default', () => {
  expect(isProviderEnabled(['me'] as any, provider(true), settings(['me', false]))).toBe(false)
  expect(isProviderEnabled(['me'] as any, provider(true), settings(['other', false]))).toBe(true)
  expect(isProviderEnabled(['me'] as any, provider(false), settings(['me', true]))).toBe(true)
  expect(isProviderEnabled(['me'] as any, provider(false), settings())).toBe(false)
})
