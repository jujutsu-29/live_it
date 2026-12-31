import { NextResponse } from "next/server"
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = (await auth())?.user
  if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  try {
    const video = await db.video.findFirst({ where: { id, userId: user.id } })
    if (!video || video.userId !== user.id || !video.s3Key) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 })
    }
    const isNew = video.s3Key.startsWith(`uploads/${user.id}/sg-`)
    const s3 = isNew
      ? new S3Client({
          region: process.env.LIVEIT_S3_REGION || "ap-southeast-1",
          credentials: {
            accessKeyId: process.env.LIVEIT_S3_ACCESS_KEY_ID!,
            secretAccessKey: process.env.LIVEIT_S3_SECRET_ACCESS_KEY!,
          },
        })
      : new S3Client({ region: process.env.AWS_REGION })
    const bucket = isNew ? process.env.LIVEIT_S3_BUCKET! : process.env.AWS_S3_BUCKET!
    const previewUrl = await getSignedUrl(s3 as any, new GetObjectCommand({ Bucket: bucket, Key: video.s3Key }) as any, {
      expiresIn: 900,
    })
    return NextResponse.json({ previewUrl, title: video.title, duration: video.duration, size: video.size })
  } catch {
    return NextResponse.json({ error: "Preview unavailable" }, { status: 503 })
  }
}
