import { AlertTriangle } from "lucide-react"
import VideoLibraryClientPage from "./VideoLibraryClientPage"

export const dynamic = "force-dynamic"

// This Server Component reads server-only environment variables
export default async function VideoLibraryPageWrapper() {
  const bucketName = process.env.LIVEIT_S3_BUCKET || process.env.AWS_S3_BUCKET
  const region = process.env.LIVEIT_S3_REGION || process.env.AWS_REGION

  if (!bucketName || !region) {
    return (
      <div className="min-h-screen bg-background studio-glow flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-lg">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-500">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-foreground">Storage Not Configured</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Missing <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">AWS_S3_BUCKET</code>{" "}
            or <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">AWS_REGION</code>{" "}
            environment variables on the server.
          </p>
        </div>
      </div>
    )
  }

  return <VideoLibraryClientPage s3BucketName={bucketName} s3Region={region} />
}
