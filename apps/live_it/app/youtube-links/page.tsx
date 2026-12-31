"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import axios from "axios"
import { CheckCircle, Copy, ExternalLink, Link2, Plus, Trash2 } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { fetchVideos, handleDelete } from "@/lib/actions/videos"

interface YouTubeLink {
  id: string
  url: string | null
  title: string
  addedDate: string
  status: "active" | "archived" | "failed"
}

export default function YouTubeLinksPage() {
  const { toast } = useToast()
  const { data: session } = useSession()
  const userId = session?.user?.id

  const [links, setLinks] = useState<YouTubeLink[]>([])
  const [isAdding, setIsAdding] = useState(false)
  const [newLink, setNewLink] = useState({
    url: "",
    title: "",
  })

  useEffect(() => {
    if (!userId) return
    async function fetchData(id: string) {
      try {
        const result = await fetchVideos(id)
        const mapped: YouTubeLink[] = result.map((video) => ({
          id: video.id,
          url: video.url,
          title: video.title || "Untitled",
          addedDate: new Date(video.addedDate).toISOString().split("T")[0],
          status: video.status === "failed" ? "failed" : "active",
        }))
        setLinks(mapped)
      } catch {
        toast({
          title: "Unable to load links",
          description: "Please refresh the page to try again.",
          variant: "destructive",
        })
      }
    }
    void fetchData(userId)
  }, [userId, toast])

  const handleAddLink = async () => {
    if (!newLink.url || !userId) {
      toast({
        title: "Missing Information",
        description: "Please provide a valid YouTube URL.",
        variant: "destructive",
      })
      return
    }

    try {
      await axios.post(`${process.env.NEXT_PUBLIC_API_URL}/process-job`, {
        videoUrl: newLink.url,
        userId,
      })

      const link: YouTubeLink = {
        id: Date.now().toString(),
        url: newLink.url,
        title: newLink.title || "Untitled Link",
        addedDate: new Date().toISOString().split("T")[0],
        status: "active",
      }

      setLinks((prev) => [link, ...prev])
      setNewLink({ url: "", title: "" })
      setIsAdding(false)

      toast({
        title: "Link Added",
        description: "Your YouTube link has been queued for processing.",
      })
    } catch {
      toast({
        title: "Failed to add link",
        description: "Please check the URL and try again.",
        variant: "destructive",
      })
    }
  }

  const handleCopyLink = async (url: string) => {
    await navigator.clipboard.writeText(url)
    toast({
      title: "Copied",
      description: "Link copied to clipboard.",
    })
  }

  const handleDeleteLink = async (id: string) => {
    try {
      await handleDelete(id)
      setLinks((prev) => prev.filter((l) => l.id !== id))
      toast({
        title: "Link Removed",
        description: "The YouTube link has been deleted.",
      })
    } catch {
      toast({
        title: "Delete Failed",
        description: "Could not delete this link right now.",
        variant: "destructive",
      })
    }
  }

  return (
    <AuthGuard>
      <AppShell
        title="YouTube Links"
        description="Manage imported YouTube video links in your workspace."
        headerActions={
          !isAdding && (
            <Button size="sm" onClick={() => setIsAdding(true)} className="h-8 gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              Add Link
            </Button>
          )
        }
      >
        <div className="space-y-6">
          {isAdding && (
            <Card className="border-primary/40 bg-card animate-scale-in">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Link2 className="h-4 w-4 text-primary" />
                  Add YouTube Link
                </CardTitle>
                <CardDescription>Paste a YouTube video URL to import.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="yt-url" className="text-xs font-medium">
                    YouTube URL *
                  </Label>
                  <Input
                    id="yt-url"
                    placeholder="https://youtube.com/watch?v=..."
                    value={newLink.url}
                    onChange={(e) => setNewLink((prev) => ({ ...prev, url: e.target.value }))}
                    className="bg-background"
                  />
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void handleAddLink()}>
                    <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                    Save Link
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setIsAdding(false)
                      setNewLink({ url: "", title: "" })
                    }}
                    className="bg-transparent"
                  >
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Saved Links ({links.length})</CardTitle>
              <CardDescription>All YouTube URLs linked to your PermaRelay library.</CardDescription>
            </CardHeader>
            <CardContent>
              {links.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-14 text-center">
                  <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-secondary text-muted-foreground">
                    <Link2 className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">No links yet</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Add your first YouTube URL to track or import it.
                  </p>
                  <Button size="sm" className="mt-5" onClick={() => setIsAdding(true)}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Add Your First Link
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {links.map((link) => (
                    <div
                      key={link.id}
                      className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link2 className="h-3.5 w-3.5 text-primary shrink-0" />
                          <h3 className="truncate text-sm font-medium text-foreground">
                            {link.title}
                          </h3>
                          <Badge
                            variant="outline"
                            className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400 font-mono text-[10px] uppercase"
                          >
                            {link.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Added {new Date(link.addedDate).toLocaleDateString()}
                        </p>
                        {link.url && (
                          <code className="block truncate rounded bg-secondary/70 px-2 py-1 font-mono text-[11px] text-muted-foreground">
                            {link.url}
                          </code>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {link.url && (
                          <>
                            <Button
                              variant="outline"
                              size="icon"
                              onClick={() => void handleCopyLink(link.url!)}
                              className="h-8 w-8 bg-transparent"
                              aria-label="Copy link"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              asChild
                              className="h-8 w-8 bg-transparent"
                              aria-label="Open link"
                            >
                              <a href={link.url} target="_blank" rel="noopener noreferrer">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </Button>
                          </>
                        )}
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => void handleDeleteLink(link.id)}
                          className="h-8 w-8 bg-transparent hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                          aria-label="Delete link"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </AppShell>
    </AuthGuard>
  )
}
