/**
 * Pure admin configuration helpers (no DB, no auth, no session imports) so both the
 * auth layer and the admin repo can read them without an import cycle.
 *
 * `DOOT_ADMIN_EMAILS` is an optional env allowlist. It does two things:
 *  - always grants admin to those emails (a can't-be-locked-out override), and
 *  - tells the one-time first-admin bootstrap WHICH existing account to promote
 *    (preferred over "earliest account") so an operator can be precise on prod.
 *
 * Both require the account's email to be VERIFIED. Sign-up does not prove an address,
 * so matching on the bare email let anyone who registered a listed address before its
 * owner did become admin. Completing a password reset verifies it (the link only
 * reaches the real inbox), so an operator verifies with one reset.
 */

/** The lowercased email allowlist from `DOOT_ADMIN_EMAILS`. Empty if unset. */
export function adminEmailAllowlist(): Set<string> {
  return new Set(
    (process.env.DOOT_ADMIN_EMAILS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
}

/** True if this VERIFIED email is in the env allowlist (always-on admin override).
 *  An unverified match is never enough: see the note above. */
export function isAllowlistedAdmin(
  email: string | null | undefined,
  emailVerified: boolean,
): boolean {
  if (!email || !emailVerified) return false
  return adminEmailAllowlist().has(email.trim().toLowerCase())
}
