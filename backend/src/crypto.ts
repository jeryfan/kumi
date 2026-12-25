// AES-256-GCM symmetric encryption and secret masking helpers for BYOK provider API keys.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const ALGORITHM = 'aes-256-gcm'
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16
const VERSION_PREFIX = 'v1'

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest()
}

export function encryptSecret(plaintext: string, secret: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt empty secret.')
  }
  const key = deriveKey(secret)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES })
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return [
    VERSION_PREFIX,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url')
  ].join('.')
}

export function decryptSecret(encoded: string, secret: string): string {
  const parts = encoded.split('.')
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Invalid encrypted secret envelope.')
  }
  const [, ivPart, tagPart, dataPart] = parts
  if (!ivPart || !tagPart || !dataPart) {
    throw new Error('Incomplete encrypted secret payload.')
  }
  const key = deriveKey(secret)
  const iv = Buffer.from(ivPart, 'base64url')
  const authTag = Buffer.from(tagPart, 'base64url')
  const ciphertext = Buffer.from(dataPart, 'base64url')
  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error('Malformed AES-256-GCM parameters.')
  }
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES })
  decipher.setAuthTag(authTag)
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return plaintext.toString('utf8')
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim()
  if (trimmed.length === 0) {
    return ''
  }
  if (trimmed.length <= 8) {
    const tail = trimmed.slice(-2)
    return `***${tail}`
  }
  const prefixLen = trimmed.startsWith('sk-ant-')
    ? 7
    : trimmed.startsWith('sk-or-')
      ? 6
      : trimmed.startsWith('sk-')
        ? 3
        : 4
  const prefix = trimmed.slice(0, prefixLen)
  const suffix = trimmed.slice(-4)
  return `${prefix}...${suffix}`
}
