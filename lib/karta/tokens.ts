import 'server-only'
import crypto from 'crypto'
import type Database from 'better-sqlite3'
import { getKartaDb } from './db'

export type ActionTokenPurpose = 'CONTACT_APPROVAL' | 'SELF_EDIT'

export interface ActionTokenRecord {
  id: number
  token_hash: string
  purpose: ActionTokenPurpose
  target_id: number
  expires_at: string
  used_at: string | null
  created_at: string
}

export function hashActionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex')
}

/**
 * Generira kriptografski token (32 bajta) i u bazu sprema ISKLJUČIVO SHA-256 hash.
 */
export function generateActionToken(
  purpose: ActionTokenPurpose,
  targetId: number,
  ttlHours: number,
  conn?: Database.Database
): { rawToken: string; expiresAt: string } {
  const db = conn || getKartaDb()
  const rawToken = crypto.randomBytes(32).toString('hex')
  const tokenHash = hashActionToken(rawToken)
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString()

  db.prepare(
    `INSERT INTO map_action_tokens (token_hash, purpose, target_id, expires_at)
     VALUES (?, ?, ?, ?)`
  ).run(tokenHash, purpose, targetId, expiresAt)

  return { rawToken, expiresAt }
}

/**
 * Read-only provjera tokena (NIKAD ne mijenja used_at niti status!).
 */
export function lookupActionToken(
  rawToken: string,
  purpose: ActionTokenPurpose,
  conn?: Database.Database
): {
  ok: true
  record: ActionTokenRecord
} | {
  ok: false
  reason: 'INVALID' | 'EXPIRED' | 'USED'
} {
  if (!rawToken || !/^[a-f0-9]{32,128}$/i.test(rawToken.trim())) {
    return { ok: false, reason: 'INVALID' }
  }
  const db = conn || getKartaDb()
  const tokenHash = hashActionToken(rawToken.trim())
  const record = db
    .prepare(
      `SELECT id, token_hash, purpose, target_id, expires_at, used_at, created_at
       FROM map_action_tokens
       WHERE token_hash = ? AND purpose = ?
       LIMIT 1`
    )
    .get(tokenHash, purpose) as ActionTokenRecord | undefined

  if (!record) {
    return { ok: false, reason: 'INVALID' }
  }
  if (record.used_at) {
    return { ok: false, reason: 'USED' }
  }
  const expMs = Date.parse(record.expires_at)
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    return { ok: false, reason: 'EXPIRED' }
  }
  return { ok: true, record }
}

export function consumeActionToken(tokenId: number, conn?: Database.Database): boolean {
  const db = conn || getKartaDb()
  const info = db
    .prepare(
      `UPDATE map_action_tokens
       SET used_at = datetime('now')
       WHERE id = ? AND used_at IS NULL`
    )
    .run(tokenId)
  return info.changes > 0
}
