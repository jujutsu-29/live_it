import "server-only"
import { db, encrypt, decrypt } from "@liveit/db"

export { encrypt, decrypt }

export async function getDecryptedUserStreamKey(userId: string): Promise<string | null> {
  if (!userId) return null
  const user = await db.user.findUnique({ where: { id: userId }, select: { streamKey: true } })
  return user?.streamKey ? (await decrypt(user.streamKey)).trim() || null : null
}
