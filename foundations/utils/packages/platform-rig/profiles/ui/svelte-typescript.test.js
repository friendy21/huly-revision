// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
// Run with: node --test profiles/ui/svelte-typescript.test.js
const test = require('node:test')
const assert = require('node:assert')
const step = require('./svelte-typescript.js')(require('typescript'))

const imports = (names, markup) => {
  const content = `import { ${names} } from './x'`
  return step.script({
    content,
    markup: `<script lang="ts">${content}</script>${markup}`,
    filename: 'Test.svelte',
    attributes: { lang: 'ts' }
  }).code
}

test('a name that the markup only spreads is kept', () => {
  assert.match(imports('actions', '<List items={[...actions, 1]} />'), /import \{ actions \}/)
  assert.match(imports('actions', '<List {...$actions} />'), /import \{ actions \}/)
})

test('a property with the same name is no use of the import', () => {
  assert.doesNotMatch(imports('actions', '<List items={other.actions} />'), /actions/)
})
