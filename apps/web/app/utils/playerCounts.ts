interface Limits {
  minPlayers?: number
  maxPlayers?: number
}

export function playerLabel({ minPlayers: min, maxPlayers: max }: Limits) {
  if (!min) return max ? `Up to ${max} players` : ''
  if (min === max) return min === 1 ? '1 player' : `${min} players`
  return `${min}${max ? `–${max}` : '+'} players`
}

// A single endpoint is an exact group size. Both endpoints must fit.
export function fitsGroup(game: Limits | undefined, low: number | '', high: number | '') {
  if (low === '' && high === '') return true
  if (!game) return false
  const first = low || high
  const last = high || low
  return (
    !!first &&
    !!last &&
    first >= (game.minPlayers ?? 1) &&
    last <= (game.maxPlayers ?? Number.POSITIVE_INFINITY)
  )
}

export function rangeError(low: number | '', high: number | '') {
  if ([low, high].some((n) => n !== '' && (!Number.isSafeInteger(n) || n < 1))) {
    return 'Enter whole numbers of at least 1.'
  }
  return low && high && low > high ? 'Minimum cannot exceed maximum.' : ''
}

export function lobbyCount(count: number, game?: Limits) {
  const label = `${count} ${count === 1 ? 'player' : 'players'}`
  if (!game) return label
  if (game.maxPlayers && count > game.maxPlayers) return `${label} · Max ${game.maxPlayers}`
  if (!game.minPlayers) return label
  const needed = game.minPlayers - count
  return needed > 0 ? `${label} · ${needed} more needed` : `${label} · Minimum met`
}
