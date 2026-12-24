// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Doc } from '@hcengineering/core'

/** Welcome line, pictures and the secret of the TV link. One per workspace. */
export interface TvSettings extends Doc {
  welcome?: string
  subtitle?: string
  /** Heading above the cards on the right. */
  sideTitle?: string
  /** Small pictures left and right of the welcome line, as data URLs. */
  images?: string[]
  language?: 'zh' | 'en'
  /** Whoever has it may see the screen without signing in. Empty: the link is off. */
  key?: string
}

export interface TvCardLine { label: string, value: string }
export type TvCardKind = 'pickup' | 'delivery' | 'notice' | 'custom'
/** A card on the right of the TV: a truck, a notice or anything else. */
export interface TvCard extends Doc {
  kind: TvCardKind
  title: string
  text?: string
  /** Rows such as "In charge: Ann"; both sides are free text. */
  lines?: TvCardLine[]
  /** Expected time: the card shows on that day only, with a countdown. Without a time it stays until deleted. */
  at?: number
  status?: 'waiting' | 'arrived' | 'left'
}
