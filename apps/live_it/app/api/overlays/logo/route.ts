import { randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { z } from "zod"
import { auth } from "@/lib/auth"

export const dynamic = "force-dynamic"

const MAX_LOGO_BYTES = 2 * 1024 * 1024 // 2 MB
const ALLOWED_MIME_TYPES = new Map<string, string>([
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/jpeg", "jpg"],
])

const logoUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(160),
  contentType: z
    .string()
    .trim()
    .refine((t) => ALLOWED_MIME_TYPES.has(t), "Upload a PNG, WebP, or JPEG logo image."),
  fileSize: z.coerce
    .number()
    .int()
    .positive("Logo file must not be empty.")
    .max(MAX_LOGO_BYTES, "Logo must be 2 MB or smaller."),
})

const s3Client = new S3Client({
  region: process.env.LIVEIT_S3_REGION || "ap-southeast-1",
  credentials: async () => {
    if (!process.env.LIVEIT_S3_ACCESS_KEY_ID || !process.env.LIVEIT_S3_SECRET_ACCESS_KEY) {
      throw new Error("Storage not configured")
    }
    return {
      accessKeyId: process.env.LIVEIT_S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.LIVEIT_S3_SECRET_ACCESS_KEY,
    }
  },
})

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const bucket = process.env.LIVEIT_S3_BUCKET
  if (!bucket) {
    return NextResponse.json({ error: "Image upload storage is not configured." }, { status: 503 })
  }

  const body = await req.json().catch(() => null)
  const parsed = logoUploadSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid logo upload request." },
      { status: 400 },
    )
  }

  const ext = ALLOWED_MIME_TYPES.get(parsed.data.contentType) ?? "png"
  const s3Key = `uploads/${userId}/sg-overlay-logo-${randomUUID()}.${ext}`

  try {
    const putCommand = new PutObjectCommand({
      Bucket: bucket,
      Key: s3Key,
      ContentType: parsed.data.contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
    const getCommand = new GetObjectCommand({
      Bucket: bucket,
      Key: s3Key,
    })

    const [uploadUrl, previewUrl] = await Promise.all([
      getSignedUrl(
        s3Client as Parameters<typeof getSignedUrl>[0],
        putCommand as Parameters<typeof getSignedUrl>[1],
        { expiresIn: 60 * 5 },
      ),
      getSignedUrl(
        s3Client as Parameters<typeof getSignedUrl>[0],
        getCommand as Parameters<typeof getSignedUrl>[1],
        { expiresIn: 60 * 60 * 24 * 7 }, // 7 days (max SigV4 presigned URL lifetime)
      ),
    ])

    return NextResponse.json({
      uploadUrl,
      previewUrl,
      s3Key,
      maxBytes: MAX_LOGO_BYTES,
    })
  } catch (error) {
    console.error("[overlays/logo] Failed to generate signed URL:", error)
    return NextResponse.json({ error: "Could not prepare logo upload." }, { status: 500 })
  }
}
