import type { InjectionKey, ShallowRef } from 'vue'

/** Only the local host holds the callback. The controller sees its label and revision. */
export interface HostControl {
  room: string
  progress?: () => string
  label?: string
  requirement?: string
  apply?: () => void
}

export const hostControls: InjectionKey<(control: HostControl) => void> = Symbol('hostControls')

export const nextResult: InjectionKey<ShallowRef<(() => void) | undefined>> = Symbol('nextResult')
