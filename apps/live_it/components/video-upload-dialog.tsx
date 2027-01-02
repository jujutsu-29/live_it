"use client"

import type React from "react"
import { useRef, useState } from "react"
import { CheckCircle2, Film, Upload, X } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { generatePresignedUploadUrl, saveVideoMetadata } from "@/lib/actions/videos"
import { cn } from "@/lib/utils"

interface VideoUploadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onUploadSuccess: (video: any) => void
  userId: string
}

const ALLOWED_FORMATS = ["video/mp4", "video/webm", "video/quicktime"]
const MAX_FILE_SIZE = 2 * 1024 * 1024 * 1024 // 2GB
const ALLOWED_EXTENSIONS = [".mp4", ".webm", ".mov"]

function formatBytes(bytes: number) {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
  return `${mb.toFixed(1)} MB`
}

function stripExtension(name: string) {
  return name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim()
}

export function VideoUploadDialog({ open, onOpenChange, onUploadSuccess }: VideoUploadDialogProps) {
  const { toast } = useToast()
  const [isDragging, setIsDragging] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [videoTitle, setVideoTitle] = useState("")
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const validateFile = (file: File): { valid: boolean; error?: string } => {
    if (!ALLOWED_FORMATS.includes(file.type)) {
      return {
        valid: false,
        error: `Invalid file format. Allowed formats: ${ALLOWED_EXTENSIONS.join(", ")}`,
      }
    }
    if (file.size > MAX_FILE_SIZE) {
      return {
        valid: false,
        error: `File size exceeds 2GB limit. Your file is ${(file.size / (1024 * 1024 * 1024)).toFixed(2)}GB`,
      }
    }
    return { valid: true }
  }

  const acceptFile = (file: File) => {
    const validation = validateFile(file)
    if (!validation.valid) {
      toast({
        title: "Invalid File",
        description: validation.error,
        variant: "destructive",
      })
      return
    }
    setSelectedFile(file)
    setVideoTitle((prev) => (prev.trim().length > 0 ? prev : stripExtension(file.name)))
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    if (!isUploading) setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (isUploading) return

    const files = e.dataTransfer.files
    if (files.length > 0) {
      acceptFile(files[0])
    }
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.currentTarget.files
    if (files && files.length > 0) {
      acceptFile(files[0])
    }
  }

  const resetForm = () => {
    setSelectedFile(null)
    setVideoTitle("")
    setUploadProgress(0)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  async function generateThumbnail(file: File, timeInSeconds = 1): Promise<Blob | null> {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video")
      const canvas = document.createElement("canvas")
      const ctx = canvas.getContext("2d")
      const url = URL.createObjectURL(file)

      if (!ctx) {
        URL.revokeObjectURL(url)
        return reject(new Error("Could not get canvas context"))
      }

      video.preload = "metadata"
      video.src = url
      video.currentTime = timeInSeconds

      video.onloadedmetadata = () => {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
      }

      video.onseeked = () => {
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(url)
              if (blob) resolve(blob)
              else reject(new Error("Canvas to Blob conversion failed"))
            },
            "image/jpeg",
            0.8,
          )
        } catch (error) {
          URL.revokeObjectURL(url)
          reject(error)
        }
      }

      video.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error("Video loading error"))
      }

      video.onloadeddata = () => {
        if (timeInSeconds === 0) {
          video.dispatchEvent(new Event("seeked"))
        }
      }
    })
  }

  const handleUpload = async () => {
    if (!selectedFile || !videoTitle.trim()) {
      toast({
        title: "Missing Information",
        description: "Please select a video file and enter a title.",
        variant: "destructive",
      })
      return
    }

    const titleForToast = videoTitle.trim()
    setIsUploading(true)
    setUploadProgress(0)

    let generatedThumbnail: Blob | null = null
    let thumbnailS3Key: string | null = null

    try {
      generatedThumbnail = await generateThumbnail(selectedFile, 1)
    } catch {
      toast({
        title: "Thumbnail Skipped",
        description: "Could not generate a preview frame automatically; continuing upload.",
      })
    }

    try {
      if (generatedThumbnail) {
        const thumbFormDataUrl = new FormData()
        const thumbFileName = selectedFile.name.replace(/\.[^/.]+$/, "") + ".jpg"
        thumbFormDataUrl.append("fileName", thumbFileName)
        thumbFormDataUrl.append("contentType", "image/jpeg")

        const thumbUrlResponse = await generatePresignedUploadUrl(thumbFormDataUrl)
        if (!thumbUrlResponse.success || !thumbUrlResponse.url || !thumbUrlResponse.key) {
          throw new Error(thumbUrlResponse.error || "Failed to get thumbnail upload URL.")
        }

        const thumbResponse = await fetch(thumbUrlResponse.url, {
          method: "PUT",
          headers: { "Content-Type": "image/jpeg" },
          body: generatedThumbnail,
        })
        if (!thumbResponse.ok) throw new Error("Thumbnail upload failed");
        thumbnailS3Key = thumbUrlResponse.key
      }

      const formDataUrl = new FormData()
      formDataUrl.append("fileName", titleForToast)
      formDataUrl.append("contentType", selectedFile.type)
      formDataUrl.append("fileSize", String(selectedFile.size))

      const urlResponse = await generatePresignedUploadUrl(formDataUrl)
      if (!urlResponse.success || !urlResponse.url || !urlResponse.key) {
        throw new Error(urlResponse.error || "Failed to get upload URL.")
      }

      const { url: signedUrl, key: s3Key } = urlResponse

      const xhr = new XMLHttpRequest()
      xhr.open("PUT", signedUrl, true)
      xhr.setRequestHeader("Content-Type", selectedFile.type)

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          setUploadProgress(Math.round((event.loaded / event.total) * 100))
        }
      }

      await new Promise<void>((resolve, reject) => {
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve()
          } else {
            reject(new Error(`Upload failed: ${xhr.statusText}`))
          }
        }
        xhr.onerror = () => reject(new Error("Network error during upload."))
        xhr.send(selectedFile)
      })

      const formDataMeta = new FormData()
      formDataMeta.append("s3Key", s3Key)
      formDataMeta.append("title", titleForToast)
      if (thumbnailS3Key) {
        formDataMeta.append("thumbnailS3Key", thumbnailS3Key)
      }

      const metaResponse = await saveVideoMetadata(formDataMeta)
      if (!metaResponse.success) {
        throw new Error(metaResponse.error || "Failed to save video metadata.")
      }

      toast({
        title: "Upload Complete",
        description: `"${titleForToast}" is now in your library.`,
      })

      onUploadSuccess(metaResponse.video)
      resetForm()
      onOpenChange(false)
    } catch (error) {
      toast({
        title: "Upload Failed",
        description: error instanceof Error ? error.message : "An unexpected error occurred.",
        variant: "destructive",
      })
    } finally {
      setIsUploading(false)
      setUploadProgress(0)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isUploading) {
          if (!nextOpen) resetForm()
          onOpenChange(nextOpen)
        }
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] overflow-hidden border-border bg-card sm:max-w-lg">
        <DialogHeader className="min-w-0">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
              <Upload className="h-3.5 w-3.5" />
            </span>
            Upload Video Asset
          </DialogTitle>
          <DialogDescription className="text-xs">
            Direct encrypted upload to cloud storage for 24/7 multi-platform broadcasting.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 max-w-full space-y-5 pt-1">
          {/* Dropzone or Selected File Chip */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => !isUploading && !selectedFile && fileInputRef.current?.click()}
            className={cn(
              "relative min-w-0 max-w-full overflow-hidden rounded-xl border-2 border-dashed p-4 transition-colors sm:p-6",
              isDragging
                ? "border-primary bg-primary/10"
                : selectedFile
                  ? "border-emerald-500/40 bg-emerald-500/5"
                  : "cursor-pointer border-border bg-background/50 hover:border-primary/40 hover:bg-secondary/40",
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_EXTENSIONS.join(",")}
              onChange={handleFileSelect}
              className="hidden"
            />

            {selectedFile ? (
              <div className="flex min-w-0 max-w-full items-center justify-between gap-3 overflow-hidden">
                <div className="flex min-w-0 max-w-full flex-1 items-center gap-3 overflow-hidden">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <p
                      className="truncate text-sm font-medium text-foreground"
                      title={selectedFile.name}
                    >
                      {selectedFile.name}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {formatBytes(selectedFile.size)} · {selectedFile.type}
                    </p>
                  </div>
                </div>
                {!isUploading && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedFile(null)
                      if (fileInputRef.current) fileInputRef.current.value = ""
                    }}
                    aria-label="Remove selected file"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center text-center py-3">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-secondary text-muted-foreground">
                  <Film className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  Drop your video here, or{" "}
                  <span className="text-primary underline underline-offset-4">browse</span>
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                  {["MP4", "WEBM", "MOV", "Max 2 GB"].map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-border bg-secondary/70 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Video Title */}
          <div className="min-w-0 space-y-2">
            <Label htmlFor="upload-video-title" className="text-xs font-medium">
              Asset Title
            </Label>
            <Input
              id="upload-video-title"
              placeholder="e.g. Lo-Fi Rain Study Stream (4h Loop)"
              value={videoTitle}
              onChange={(e) => setVideoTitle(e.target.value)}
              disabled={isUploading}
              className="w-full min-w-0 bg-background"
            />
          </div>

          {/* Upload Progress */}
          {isUploading && (
            <div className="min-w-0 space-y-2 rounded-lg border border-border bg-background/60 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Uploading to cloud storage…</span>
                <span className="font-mono font-medium tabular-nums text-foreground">
                  {Math.round(uploadProgress)}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex min-w-0 max-w-full flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetForm()
                onOpenChange(false)
              }}
              disabled={isUploading}
              className="w-full bg-transparent sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleUpload()}
              disabled={!selectedFile || !videoTitle.trim() || isUploading}
              className="w-full sm:w-auto"
            >
              {isUploading ? `Uploading ${Math.round(uploadProgress)}%…` : "Upload to Library"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
