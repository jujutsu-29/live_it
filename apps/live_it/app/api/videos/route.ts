import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import { getSignedUrl } from "@aws-sdk/cloudfront-signer";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const videos = await db.video.findMany({
      where: { userId: session.user.id },
      include: { jobs: true },
      orderBy: { addedDate: "desc" },
    });

    const cfDomain = process.env.CF_DOMAIN;
    const cfKeyPairId = process.env.CF_KEY_PAIR_ID;
    const cfPrivateKey = process.env.CF_PRIVATE_KEY;

    const videosWithUrls = videos.map((video) => {
      if (!video.s3Key || !cfDomain || !cfKeyPairId || !cfPrivateKey) {
        return video;
      }

      const signedUrl = getSignedUrl({
        url: `https://${cfDomain}/${video.s3Key}`,
        keyPairId: cfKeyPairId,
        privateKey: cfPrivateKey,
        dateLessThan: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });

      return {
        ...video,
        previewUrl: signedUrl,
      };
    });

    return NextResponse.json({ videos: videosWithUrls });
  } catch (error) {
    console.error("Failed to fetch user videos:", error);
    return NextResponse.json(
      { error: "Failed to fetch videos" },
      { status: 500 },
    );
  }
}
