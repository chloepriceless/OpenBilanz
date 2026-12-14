import { schema, type State } from '../core/schema.ts'

// OB3 v1: authenticated magic, salt (16 bytes), IV (12), ciphertext and GCM tag (16).
// The format version fixes all KDF parameters. Never accept a work factor from a file.
const magic = new TextEncoder().encode('OB3-ENC1')
const headerSize = magic.length + 16 + 12

export function isEncryptedBackup(bytes: Uint8Array) {
  return magic.every((byte, i) => bytes[i] === byte)
}

async function derive(header: Uint8Array<ArrayBuffer>, password: string, usage: 'encrypt' | 'decrypt') {
  const input = new TextEncoder().encode(password)
  try {
    const base = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveKey'])
    const salt = header.subarray(magic.length, magic.length + 16)
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage]
    )
    const params = { name: 'AES-GCM', iv: header.subarray(-12), additionalData: header, tagLength: 128 }
    return { key, params }
  } finally {
    input.fill(0)
  }
}

export async function encryptBackup(state: State, password: string) {
  if (password.trim().length < 14) throw new Error('Mindestens 14 Zeichen verwenden.')
  const header = crypto.getRandomValues(new Uint8Array(headerSize))
  header.set(magic)
  const { key, params } = await derive(header, password, 'encrypt')
  const data = new TextEncoder().encode(JSON.stringify(schema.parse(state)))
  try {
    const ciphertext = await crypto.subtle.encrypt(params, key, data)
    const file = new Uint8Array(headerSize + ciphertext.byteLength)
    file.set(header)
    file.set(new Uint8Array(ciphertext), headerSize)
    return file
  } finally {
    data.fill(0)
  }
}

export async function decryptBackup(bytes: Uint8Array, password: string) {
  if (!password || !isEncryptedBackup(bytes) || bytes.length <= headerSize + 16)
    throw new Error('Sicherung oder Passwort prüfen.')
  const header = new Uint8Array(bytes.subarray(0, headerSize))
  const { key, params } = await derive(header, password, 'decrypt')
  const data = new Uint8Array(
    await crypto.subtle.decrypt(params, key, new Uint8Array(bytes.subarray(headerSize)))
  )
  try {
    return schema.parse(JSON.parse(new TextDecoder().decode(data)))
  } finally {
    data.fill(0)
  }
}
