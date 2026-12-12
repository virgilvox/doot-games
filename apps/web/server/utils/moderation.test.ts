import { describe, expect, it } from 'vitest'
import { capAfterAdminChange, clampVisibility } from './moderation'

// An owner used to undo an admin takedown with a single PATCH back to public.
describe('clampVisibility', () => {
  it('passes any request through when there is no cap', () => {
    expect(clampVisibility('public', null)).toBe('public')
  })
  it('holds an owner at the admin cap', () => {
    expect(clampVisibility('public', 'private')).toBe('private')
    expect(clampVisibility('unlisted', 'private')).toBe('private')
    expect(clampVisibility('public', 'unlisted')).toBe('unlisted')
  })
  it('still lets an owner go lower than the cap', () => {
    expect(clampVisibility('private', 'unlisted')).toBe('private')
  })
})

describe('capAfterAdminChange', () => {
  it('caps a takedown and clears the cap when an admin restores public', () => {
    expect(capAfterAdminChange('private')).toBe('private')
    expect(capAfterAdminChange('unlisted')).toBe('unlisted')
    expect(capAfterAdminChange('public')).toBeNull()
  })
})
