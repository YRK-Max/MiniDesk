import type { Config } from '../config.cts'
export type Services = Pick<Config['services'][number], 'name' | 'quick' | 'port'>[]
export type Payloads = {
  services: { list: Services }
  tabs: { active?: number; list: { id: number; url: string; title: string }[] }
  notice: { text: string }
  copy: { text: string }
  link: { href: string }
  dialog: { kind: string; text: string; value: string }
  choose: { id: number }
  download: { id: number; name: string; size: number }
  chunk: { data: string }
  saved: { name: string }
}
export type BrowserEvent<K extends keyof Payloads = keyof Payloads> = {
  [T in K]: { type: T } & Payloads[T]
}[K]
export type Sender<K extends keyof Payloads> = <T extends K>(type: T, data: Payloads[T]) => void
