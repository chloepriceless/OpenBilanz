import { check, type Action } from '../core/schema.ts'
export type Role = 'read' | 'draft' | 'approve' | 'owner'
export type Actor = { name: string; tenant: string; role: Role }
export const roles: Role[] = ['read', 'draft', 'approve', 'owner']
export function authorize(actor: Actor, required: Role) {
  check(
    roles.includes(actor.role) && roles.indexOf(actor.role) >= roles.indexOf(required),
    'Keine Berechtigung'
  )
}
export function needed(a: Action): Role {
  switch (a.type) {
    case 'prepareBank':
    case 'booking':
    case 'invoice':
    case 'bank':
    case 'rule':
      return 'draft'
    case 'mailTemplate':
    case 'smallBusiness':
    case 'profile':
    case 'finalizeMonth':
    case 'reopenMonth':
      return 'owner'
    default:
      return 'approve'
  }
}
