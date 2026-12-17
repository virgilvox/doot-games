/**
 * The traditional British bingo calls ("bingo lingo") for 1-90, sourced from
 * Wikipedia's "List of British bingo nicknames" (the classic Cockney rhyming
 * slang + visual calls). The game is 90-ball, so the full 1-90 list is mapped:
 * the iconic 76-90 calls (trombones, two little eights, top of the shop...) are
 * all here.
 *
 * Content policy: calls a UK 20-60 audience will get, nothing contentious. The
 * body-shape calls ("two fat ladies", "fat lady with a walking stick") and other
 * dated/offensive variants are replaced with neutral alternatives (e.g. 88 is
 * "Two little eights", 81 is "Stop and run", 80 is "Eight and a zero").
 *
 * Each entry: the canonical call players chant, plus alternates worth showing.
 * Pure data + lookup, unit-tested.
 */

export interface NicknameEntry {
  /** The canonical call, as chantable text (e.g. "Two little ducks"). */
  call: string
  /** Other recorded calls for the number (alternates, shown smaller). */
  alternates?: string[]
}

/** 1-75 British bingo nicknames. Keyed by number string. */
export const NICKNAMES: Record<string, NicknameEntry> = {
  '1': { call: "Kelly's eye", alternates: ['Little Jimmy', 'Buttered scone'] },
  '2': { call: 'One little duck', alternates: ["Me an' you", 'Doctor Who'] },
  '3': { call: 'Cup of tea', alternates: ['You an\' me', 'Up a tree'] },
  '4': { call: 'Knock at the door', alternates: ['Door to door'] },
  '5': { call: 'Man alive', alternates: ['Jack alive', 'Dead alive'] },
  '6': { call: 'Half a dozen', alternates: ['Tom Mix', "Choppin' sticks"] },
  '7': { call: 'Lucky', alternates: ["Gawd's in 'eaven"] },
  '8': { call: 'Garden gate', alternates: ['Harry Tate'] },
  '9': { call: "Doctor's orders", alternates: ['Cough, cough!'] },
  '10': { call: 'Downing Street', alternates: ['Cocks an\' hen'] },
  '11': { call: 'Legs eleven', alternates: ['Legs Eleven is innocent!'] },
  '12': { call: 'One dozen' },
  '13': { call: 'Unlucky for some' },
  '14': { call: "Valentine's Day" },
  '15': { call: 'Young and keen' },
  '16': { call: 'Never been kissed', alternates: ['Sweet sixteen'] },
  '17': { call: 'Dancing Queen' },
  '18': { call: 'Coming of age' },
  '19': { call: 'Goodbye, teens' },
  '20': { call: 'Score' },
  '21': { call: 'Key of the door', alternates: ['Royal salute'] },
  '22': { call: 'Two little ducks', alternates: ['Ducks on the pond', 'Quack, quack!'] },
  '23': { call: 'Thee and me', alternates: ['The Lord is my shepherd'] },
  '24': { call: 'Two dozen' },
  '25': { call: 'Duck and dive' },
  '26': { call: 'Half a crown', alternates: ['Two and six', 'Pick and mix'] },
  '27': { call: 'Duck and a crutch', alternates: ['Gateway to heaven'] },
  '28': { call: 'In a state', alternates: ['Two and eight'] },
  '29': { call: 'Rise and shine' },
  '30': { call: 'Dirty Gertie', alternates: ['Dirty Gertie from Bizerte'] },
  '31': { call: 'Get up and run' },
  '32': { call: 'Buckle my shoe' },
  '33': { call: 'Dirty knee', alternates: ["Wogan's knees", 'All the threes'] },
  '34': { call: 'Ask for more' },
  '35': { call: 'Jump and jive' },
  '36': { call: 'Three dozen' },
  '37': { call: 'More than eleven' },
  '38': { call: 'Christmas cake' },
  '39': { call: 'All the steps' },
  '40': { call: 'Life begins', alternates: ['Naughty forty'] },
  '41': { call: 'Time for fun' },
  '42': { call: 'Winnie-the-Pooh' },
  '43': { call: 'Down on your knees' },
  '44': { call: 'All the fours', alternates: ['Droopy drawers'] },
  '45': { call: 'Halfway there' },
  '46': { call: 'Up to tricks' },
  '47': { call: 'Four and seven' },
  '48': { call: 'Four dozen' },
  '49': { call: 'PC', alternates: ['Evening, all'] },
  '50': { call: "It's a bullseye!", alternates: ['Half a century'] },
  '51': { call: 'Tweak of the thumb' },
  '52': { call: 'Danny La Rue', alternates: ['Chicken vindaloo', 'Deck of cards'] },
  '53': { call: 'Here comes Herbie!', alternates: ['Beep beep!', 'Stuck in the tree'] },
  '54': { call: 'Man at the door', alternates: ['Clean the floor'] },
  '55': { call: 'Snakes alive', alternates: ['All the fives'] },
  '56': { call: 'Shotts bus', alternates: ['Was she worth it?'] },
  '57': { call: 'Heinz varieties', alternates: ['Heinz 57'] },
  '58': { call: 'Make them wait' },
  '59': { call: 'Brighton line', alternates: ['Five and nine'] },
  '60': { call: "Grandma's getting frisky" },
  '61': { call: "Baker's bun" },
  '62': { call: 'Tickety-boo', alternates: ['Turn the screw'] },
  '63': { call: 'Tickle me' },
  '64': { call: 'Almost retired', alternates: ['Red raw'] },
  '65': { call: 'Retirement age', alternates: ['Old age pension'] },
  '66': { call: 'Clickety click' },
  '67': { call: 'Stairway to heaven', alternates: ['Made in heaven'] },
  '68': { call: 'Pick a mate', alternates: ['Saving grace'] },
  '69': { call: 'Any way up', alternates: ['A favourite of mine'] },
  '70': { call: 'Three score and ten' },
  '71': { call: 'Bang on the drum' },
  '72': { call: 'Six dozen', alternates: ['Danny La Rue'] },
  '73': { call: 'Queen bee', alternates: ['Under the tree'] },
  '74': { call: 'Hit the floor', alternates: ['Candy store'] },
  '75': { call: 'Strive and strive' },
  '76': { call: 'Trombones', alternates: ['Seventy-six trombones', 'Wah-wah!'] },
  '77': { call: 'Two little crutches', alternates: ['Sunset Strip'] },
  '78': { call: '39 more steps', alternates: ["Heaven's gate"] },
  '79': { call: 'One more time', alternates: ['One away from 80'] },
  '80': { call: 'Eight and a zero', alternates: ['Eight dozen'] },
  '81': { call: 'Stop and run', alternates: ['81st minute'] },
  '82': { call: 'Straight on through', alternates: ['82nd Airborne'] },
  '83': { call: 'Time for tea', alternates: ['Cup of tea'] },
  '84': { call: 'Give me more', alternates: ['84 Charing Cross Road'] },
  '85': { call: 'Staying alive', alternates: ["Stayin' Alive"] },
  '86': { call: 'Between the sticks', alternates: ['86th minute'] },
  '87': { call: 'Torquay in Devon', alternates: ['Seaside pier'] },
  '88': { call: 'Two little eights', alternates: ['Double eight'] },
  '89': { call: 'Nearly there', alternates: ['Almost there'] },
  '90': { call: 'Top of the shop', alternates: ['Final end', 'King of the castle'] },
}

/** The canonical call for a number ('' when out of range / unknown). */
export function nicknameFor(n: string | number): string {
  const key = typeof n === 'number' ? String(n) : n
  return NICKNAMES[key]?.call ?? ''
}

/** Alternate calls for a number (empty when none recorded). */
export function nicknameAlternates(n: string | number): string[] {
  const key = typeof n === 'number' ? String(n) : n
  return NICKNAMES[key]?.alternates ?? []
}

/** Every number 1-90 has a call (the test enforces this). */
export function nicknameCoverage(): { missing: string[]; total: number } {
  const missing: string[] = []
  for (let i = 1; i <= 90; i++) if (!NICKNAMES[String(i)]?.call) missing.push(String(i))
  return { missing, total: 90 }
}