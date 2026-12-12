/**
 * Admin takedowns that stick. A takedown lowers a game's or deck's visibility AND
 * records it as a CAP; an owner's later write may lower visibility further but never
 * raise it past the cap. Before this, an owner undid a takedown with one PATCH (or MCP
 * `set_game_meta`) back to `public`. Only an admin raising visibility clears the cap.
 * Pure (no DB), so the rule is unit-tested.
 */
import type { Visibility } from './db'

const RANK: Record<Visibility, number> = { private: 0, unlisted: 1, public: 2 }

/** The visibility an owner actually gets: `requested`, held at or below `cap`. */
export function clampVisibility(requested: Visibility, cap: Visibility | null | undefined): Visibility {
  if (!cap || !(cap in RANK)) return requested
  return RANK[requested] <= RANK[cap] ? requested : cap
}

/** The cap an admin's visibility change leaves behind: none once an admin makes it
 *  public again, else the admin-chosen level. */
export function capAfterAdminChange(visibility: Visibility): Visibility | null {
  return visibility === 'public' ? null : visibility
}
