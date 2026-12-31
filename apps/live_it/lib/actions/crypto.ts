"use server"

import crypto from 'crypto';

const IV_LENGTH = 16;

function getEncryptionConfig(): { algorithm: string; key: Buffer } {
  const algorithm = process.env.ALGORITHM || 'aes-256-gcm';
  const rawKey = process.env.STREAM_KEY_ENCRYPTION_KEY;

  if (!rawKey) {
    throw new Error('STREAM_KEY_ENCRYPTION_KEY environment variable is not set');
  }

  return {
    algorithm,
    key: Buffer.from(rawKey, 'hex'),
  };
}

export async function encrypt(text: string): Promise<string> {
  const { algorithm, key } = getEncryptionConfig();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(algorithm, key, iv) as crypto.CipherGCM;
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();
  return iv.toString('hex') + ':' + authTag.toString('hex') + ':' + encrypted;
}

export async function decrypt(encryptedText: string): Promise<string> {
  try {
    const { algorithm, key } = getEncryptionConfig();
    const parts = encryptedText.split(':');
    if (parts.length !== 3) {
      throw new Error("Invalid encrypted text format: Expected iv:authTag:data");
    }
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedData = parts[2];

    if (iv.length !== IV_LENGTH) {
      throw new Error("Invalid IV length recovered from stored text");
    }

    const decipher = crypto.createDecipheriv(algorithm, key, iv) as crypto.DecipherGCM;

    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (error) {
    console.error("Decryption failed:", error);
    return "";
  }
}
