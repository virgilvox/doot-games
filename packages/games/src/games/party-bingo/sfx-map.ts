/**
 * Per-number sound hooks: numbers whose traditional call has an onomatopoeic or
 * iconic association get a matching synthesized cue on reveal (2/22/25/27 ducks
 * -> quack, 9 -> cough cough, 53 -> beep beep, ...). Pure data + lookup, so the
 * mapping is unit-tested; the synthesis itself lives in audio.ts (`nicknameSfx`).
 *
 * A number with no entry here just gets the generic reveal + column tone.
 * (Media is images only now - a clue number's picture rides the manifest, but the
 * verbal call and its synthesized cue come from here for every number.)
 */

/** The synthesized cue a number's call suggests. */
export type NicknameSfxKind =
  | 'quack' // ducks: 2, 22, 25, 27
  | 'cough' // doctor's orders: 9
  | 'knock' // knock at the door / key of the door / man at the door: 4, 21, 54
  | 'beep' // here comes Herbie: 53
  | 'drum' // bang on the drum: 71
  | 'click' // clickety click: 66
  | 'chime' // stairway to heaven / gateway to heaven: 27, 67
  | 'tea' // cup of tea / time for tea: 3, 83
  | 'fanfare-tiny' // it's a bullseye: 50
  | 'buzz' // unlucky for some: 13
  | 'brass' // trombones: 76
  | 'top' // top of the shop / final end: 90

/** number -> suggested cue. Only iconic/onomatopoeic calls are mapped. */
export const NICKNAME_SFX: Record<string, NicknameSfxKind> = {
  '2': 'quack',
  '3': 'tea',
  '4': 'knock',
  '9': 'cough',
  '13': 'buzz',
  '21': 'knock',
  '22': 'quack',
  '25': 'quack',
  '27': 'chime',
  '50': 'fanfare-tiny',
  '53': 'beep',
  '54': 'knock',
  '66': 'click',
  '67': 'chime',
  '71': 'drum',
  '76': 'brass',
  '83': 'tea',
  '90': 'top',
}

/** The cue for a number, or null when the call has no iconic association. */
export function nicknameSfxFor(n: string | number): NicknameSfxKind | null {
  const key = typeof n === 'number' ? String(n) : n
  return NICKNAME_SFX[key] ?? null
}

/** How many numbers carry a dedicated cue (the test pins the coverage). */
export function nicknameSfxCoverage(): number {
  return Object.keys(NICKNAME_SFX).length
}