import { api } from './http'

export interface AdminUser {
  id: string
  email: string
  is_admin: boolean
  must_change_password: boolean
  mfa_enabled: boolean
  disabled_at: string | null
  created_at: string
  quota_bytes: number | null
}

export type InviteStatus = 'pending' | 'used' | 'revoked' | 'expired'

export interface Invite {
  id: string
  email: string
  created_at: string
  expires_at: string
  status: InviteStatus
  email_sent: boolean
}

export interface CreatedInvite {
  id: string
  email: string
  expires_at: string
  email_sent: boolean
  link: string
}

export const listUsers = () => api<{ items: AdminUser[] }>('GET', '/v1/admin/users')

/** Đặt lại MFA của người khác (không tự đặt lại được của mình): phiên cũ bị thu hồi. */
export const resetMfa = (id: string) => api<void>('POST', `/v1/admin/users/${encodeURIComponent(id)}/mfa-reset`)

export const listInvites = () => api<{ items: Invite[] }>('GET', '/v1/admin/invites')

export const createInvite = (email: string) => api<CreatedInvite>('POST', '/v1/admin/invites', { email })

export const revokeInvite = (id: string) => api<void>('DELETE', `/v1/admin/invites/${encodeURIComponent(id)}`)
