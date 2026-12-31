"use server";

import { db } from "@liveit/db";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "crypto";
import { z } from "zod";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { auth } from "@/lib/auth";
import { assertUploadQuota } from "@/lib/quotas";
import { callWorker } from "@/lib/worker-client";

const legacyS3 = new S3Client({ region: process.env.AWS_REGION });
const s3Client = new S3Client({
  region: process.env.LIVEIT_S3_REGION || "ap-southeast-1",
  credentials: async () => {
    if (!process.env.LIVEIT_S3_ACCESS_KEY_ID || !process.env.LIVEIT_S3_SECRET_ACCESS_KEY) {
      throw new Error("Storage not configured");
    }
    return {
      accessKeyId: process.env.LIVEIT_S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.LIVEIT_S3_SECRET_ACCESS_KEY,
    };
  },
});
const BUCKET_NAME = process.env.LIVEIT_S3_BUCKET!;
function objectIsNew(key: string, userId: string) {
  return key.startsWith(`uploads/${userId}/sg-`);
}

export async function fetchVideos(userId: string) {
  const session = await auth();
  const authenticatedUserId = session?.user?.id;
  if (!authenticatedUserId) {
    throw new Error("Not authenticated");
  }
  if (userId && userId !== authenticatedUserId) {
    throw new Error("Forbidden");
  }

  const videos = await db.video.findMany({
    where: { userId: authenticatedUserId },
    orderBy: { addedDate: "desc" },
    select: {
      id: true,
      title: true,
      thumbnail: true,
      duration: true,
      size: true,
      url: true,
      addedDate: true,
      description: true,
      status: true,
      live_startedAt: true,
    },
  });

  return Promise.all(
    videos.map(async (video) => ({
      ...video,
      thumbnail: video.thumbnail?.startsWith(`uploads/${authenticatedUserId}/`)
        ? await getSignedUrl(
            objectIsNew(video.thumbnail, authenticatedUserId) ? (s3Client as any) : (legacyS3 as any),
            new GetObjectCommand({
              Bucket: objectIsNew(video.thumbnail, authenticatedUserId)
                ? BUCKET_NAME
                : process.env.AWS_S3_BUCKET,
              Key: video.thumbnail,
            }) as any,
            { expiresIn: 900 },
          ).catch(() => null)
        : null,
    })),
  );
}

export async function handleDelete(id: string) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    throw new Error("Not authenticated");
  }

  const videoId = id?.trim();
  if (!videoId) {
    throw new Error("Video ID is required");
  }

  const video = await db.video.findUnique({
    where: { id: videoId },
    select: { id: true, userId: true, status: true },
  });

  if (!video) {
    throw new Error("Video not found");
  }

  if (video.userId !== userId) {
    throw new Error("You do not have permission to delete this video");
  }

  if (video.status === "streaming") {
    throw new Error("Stop the active broadcast before deleting this video");
  }

  const result = await callWorker("/delete-video", {
    id: video.id,
    userId,
  });

  if (!result.ok) {
    throw new Error(result.error || "Failed to delete video from storage");
  }

  return { success: true, id: video.id };
}

const generateUploadUrlSchema = z.object({
  fileName: z.string().min(1),
  contentType: z.union([
    z.string().startsWith("video/"),
    z.string().startsWith("image/"),
  ]),
  fileSize: z.coerce.number().int().nonnegative().optional(),
  userId: z.string().cuid(),
});

export async function generatePresignedUploadUrl(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Not authenticated");
  }
  if (!BUCKET_NAME) throw new Error("Storage not configured");

  const rawFileSize = formData.get("fileSize");
  const rawData = {
    fileName: formData.get("fileName"),
    contentType: formData.get("contentType"),
    fileSize:
      rawFileSize !== null && rawFileSize !== "" ? rawFileSize : undefined,
    userId: session.user.id,
  };

  const validation = generateUploadUrlSchema.safeParse(rawData);
  if (!validation.success) {
    throw new Error("Invalid input: " + validation.error.message);
  }
  const { fileName, contentType, fileSize, userId } = validation.data;

  const quota = await assertUploadQuota(userId, fileSize);
  if (!quota.ok) {
    return { success: false, error: quota.error, code: quota.code };
  }

  const uniqueVideoId = randomUUID();
  const safeFileName = fileName.replace(/[^a-zA-Z0-9.\-_]/g, "_");
  const s3Key = `uploads/${userId}/sg-${uniqueVideoId}-${safeFileName}`;

  const command = new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: s3Key,
    ContentType: contentType,
  });

  try {
    const signedUrl = await getSignedUrl(
      s3Client as Parameters<typeof getSignedUrl>[0],
      command as Parameters<typeof getSignedUrl>[1],
      {
        expiresIn: 60 * 15,
      },
    );

    console.log(`Generated pre-signed URL for ${s3Key}`);
    return { success: true, url: signedUrl, key: s3Key };
  } catch (error) {
    console.error("Error generating pre-signed URL:", error);
    return { success: false, error: "Could not generate upload URL." };
  }
}

export async function saveVideoMetadata(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Not authenticated");
  }

  const s3Key = formData.get("s3Key") as string;
  const title = formData.get("title") as string;
  const thumbnailS3Key = formData.get("thumbnailS3Key") as string | null;
  const userId = session.user.id;

  if (!s3Key || !title || !objectIsNew(s3Key, userId) || (thumbnailS3Key && !objectIsNew(thumbnailS3Key, userId))) {
    throw new Error("Missing key or title");
  }

  const quota = await assertUploadQuota(userId);
  if (!quota.ok) {
    return { success: false, error: quota.error, code: quota.code };
  }

  try {
    await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: s3Key }));
    if (thumbnailS3Key) {
      await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: thumbnailS3Key }));
    }
    const video = await db.video.create({
      data: {
        title,
        s3Key,
        userId,
        thumbnail: thumbnailS3Key,
      },
    });
    console.log(`Saved metadata for ${s3Key}`);
    const thumbnail = thumbnailS3Key
      ? await getSignedUrl(
          s3Client as any,
          new GetObjectCommand({ Bucket: BUCKET_NAME, Key: thumbnailS3Key }) as any,
          { expiresIn: 900 },
        )
      : null;
    return { success: true, video: { ...video, thumbnail } };
  } catch (error) {
    console.error("Error saving video metadata:", error);
    return { success: false, error: "Could not save video metadata." };
  }
}
