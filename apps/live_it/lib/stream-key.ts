import crypto from "crypto"
import { db } from "@liveit/db"

const IV_LENGTH = 16

function getEncryptionConfig(): { algorithm: string; key: Buffer } {
  const algorithm = process.env.ALGORITHM || "aes-256-gcm"
  const rawKey = process.env.STREAM_KEY_ENCRYPTION_KEY

  if (!rawKey) {
    throw new Error("STREAM_KEY_ENCRYPTION_KEY environment variable is not set")
  }

  return {
    algorithm,
    key: Buffer.from(rawKey, "hex"),
  }
}

export function decryptStreamKey(encryptedText: string): string {
  const { algorithm, key } = getEncryptionConfig()
  const parts = encryptedText.split(":")
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted stream key format")
  }

  const iv = Buffer.from(parts[0], "hex")
  const authTag = Buffer.from(parts[1], "hex")
  const encryptedData = parts[2]

  if (iv.length !== IV_LENGTH) {
    throw new Error("Invalid IV length in encrypted stream key")
  }

  const decipher = crypto.createDecipheriv(
    algorithm,
    key,
    iv,
  ) as crypto.DecipherGCM
  decipher.setAuthTag(authTag)

  let decrypted = decipher.update(encryptedData, "hex", "utf8")
  decrypted += decipher.final("utf8")
  return decrypted.trim()
}

export async function getDecryptedUserStreamKey(
  userId: string,
): Promise<string | null> {
  if (!userId) return null

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { streamKey: true },
  })

  if (!user?.streamKey) {
    return null
  }

  try {
    const decrypted = decryptStreamKey(user.streamKey)
    return decrypted.length > 0 ? decrypted : null
  } catch (error) {
    console.error("Failed to decrypt user stream key:", error)
    return null
  }
}
