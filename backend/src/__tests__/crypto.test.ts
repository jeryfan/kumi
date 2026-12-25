// Unit tests for AES-256-GCM BYOK encryption, tamper detection, and API key masking.

import { describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret, maskApiKey } from '../crypto.js'

describe('crypto helpers', () => {
  const secret = 'test-master-encryption-secret-2026'

  it('encrypts and decrypts secrets using AES-256-GCM with randomized IVs', () => {
    const rawKey = 'sk-proj-abcdef1234567890XYZ9'
    const cipher1 = encryptSecret(rawKey, secret)
    const cipher2 = encryptSecret(rawKey, secret)

    expect(cipher1).not.toBe(rawKey)
    expect(cipher1).not.toBe(cipher2)
    expect(cipher1.startsWith('v1.')).toBe(true)
    expect(decryptSecret(cipher1, secret)).toBe(rawKey)
    expect(decryptSecret(cipher2, secret)).toBe(rawKey)
  })

  it('rejects wrong decryption keys and tampered envelopes', () => {
    const cipher = encryptSecret('sk-ant-api03-very-secret-key', secret)

    expect(() => decryptSecret(cipher, 'wrong-secret')).toThrow()
    expect(() => decryptSecret(`${cipher}tamper`, secret)).toThrow()
    expect(() => decryptSecret('invalid-envelope', secret)).toThrow()
    expect(() => encryptSecret('', secret)).toThrow()
  })

  it('masks API keys safely without exposing inner secret material', () => {
    expect(maskApiKey('sk-proj-1234567890abcd')).toBe('sk-...abcd')
    expect(maskApiKey('sk-ant-api03-9988776655wxyz')).toBe('sk-ant-...wxyz')
    expect(maskApiKey('sk-or-v1-1122334455667788')).toBe('sk-or-...7788')
    expect(maskApiKey('AIzaSyD1234567890EFGH')).toBe('AIza...EFGH')
    expect(maskApiKey('short9')).toBe('***t9')
    expect(maskApiKey('')).toBe('')
  })
})
