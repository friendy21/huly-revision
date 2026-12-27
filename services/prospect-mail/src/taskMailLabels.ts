// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import en from '@hcengineering/departments-assets/lang/en.json'

type Labels = typeof en.string

/** Mail is sent from the server, which does not know the reader's language, so it is written in English. */
export function taskMailLabel (key: keyof Labels): string {
  return en.string[key]
}
