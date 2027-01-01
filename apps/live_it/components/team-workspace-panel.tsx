"use client"

import { useCallback, useEffect, useState } from "react"
import {
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserMinus,
  Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type {
  WorkspaceAuditLogDTO,
  WorkspaceDTO,
  WorkspaceInviteDTO,
  WorkspaceRole,
} from "@/lib/teams/types"

const ROLE_SUMMARIES: Record<WorkspaceRole, string> = {
  OWNER: "Full control over jobs, media, recordings, destinations, members & audit logs",
  PRODUCER: "Operate live jobs, media, recordings & run destinations (no secrets/member admin)",
  VIEWER: "Read-only visibility across workspace resources and member roster",
}

const ROLE_BADGE_CLASS: Record<WorkspaceRole, string> = {
  OWNER: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  PRODUCER: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  VIEWER: "bg-slate-500/15 text-slate-300 border-slate-500/30",
}

export function TeamWorkspacePanel() {
  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([])
  const [selectedId, setSelectedId] = useState<string>("")
  const [storageReady, setStorageReady] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [newName, setNewName] = useState("")
  const [creating, setCreating] = useState(false)

  const [invites, setInvites] = useState<WorkspaceInviteDTO[]>([])
  const [auditLogs, setAuditLogs] = useState<WorkspaceAuditLogDTO[]>([])
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("PRODUCER")
  const [inviteTtl, setInviteTtl] = useState("48")
  const [issuedToken, setIssuedToken] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState(false)
  const [submittingInvite, setSubmittingInvite] = useState(false)

  const selected = workspaces.find((w) => w.id === selectedId) ?? workspaces[0] ?? null
  const isOwner = selected?.role === "OWNER"

  const loadWorkspaces = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/teams", { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error ?? "Unable to load workspaces.")
        return
      }
      setStorageReady(Boolean(data.storageReady))
      const list = (data.workspaces ?? []) as WorkspaceDTO[]
      setWorkspaces(list)
      if (list.length > 0) {
        setSelectedId((prev) => (list.some((w) => w.id === prev) ? prev : list[0].id))
      }
    } catch {
      setError("Network error while loading workspaces.")
    } finally {
      setLoading(false)
    }
  }, [])

  const loadWorkspaceDetails = useCallback(
    async (workspaceId: string, role: WorkspaceRole) => {
      if (role !== "OWNER") {
        setInvites([])
        setAuditLogs([])
        return
      }
      try {
        const [invRes, auditRes] = await Promise.all([
          fetch(`/api/teams/${workspaceId}/invites`, { cache: "no-store" }),
          fetch(`/api/teams/${workspaceId}/audit?limit=40`, { cache: "no-store" }),
        ])
        if (invRes.ok) {
          const invData = await invRes.json()
          setInvites((invData.invites ?? []) as WorkspaceInviteDTO[])
        }
        if (auditRes.ok) {
          const auditData = await auditRes.json()
          setAuditLogs((auditData.logs ?? []) as WorkspaceAuditLogDTO[])
        }
      } catch {
        // Non-fatal: keep roster visible
      }
    },
    [],
  )

  useEffect(() => {
    void loadWorkspaces()
  }, [loadWorkspaces])

  useEffect(() => {
    if (selected) {
      void loadWorkspaceDetails(selected.id, selected.role)
    }
  }, [selected, loadWorkspaceDetails])

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error ?? "Unable to create workspace.")
        return
      }
      const created = data.workspace as WorkspaceDTO
      setWorkspaces((prev) => [...prev, created])
      setSelectedId(created.id)
      setNewName("")
      setNotice(`Workspace "${created.name}" created.`)
    } catch {
      setError("Network error while creating workspace.")
    } finally {
      setCreating(false)
    }
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault()
    if (!selected || !inviteEmail.trim()) return
    setSubmittingInvite(true)
    setError(null)
    setNotice(null)
    setIssuedToken(null)
    setCopiedToken(false)
    try {
      const res = await fetch(`/api/teams/${selected.id}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: inviteRole,
          ttlHours: Number(inviteTtl) || 48,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error ?? "Unable to issue invite.")
        return
      }
      setIssuedToken(data.inviteToken as string)
      setInviteEmail("")
      await loadWorkspaceDetails(selected.id, selected.role)
      setNotice("Expiring invite issued. Copy the token now — only its SHA-256 hash is stored.")
    } catch {
      setError("Network error while creating invite.")
    } finally {
      setSubmittingInvite(false)
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!selected) return
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/teams/${selected.id}/invites`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteId }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error ?? "Unable to revoke invite.")
        return
      }
      setNotice("Invite revoked.")
      await loadWorkspaceDetails(selected.id, selected.role)
    } catch {
      setError("Network error while revoking invite.")
    }
  }

  async function handleRevokeMember(targetUserId: string) {
    if (!selected) return
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/teams", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke",
          workspaceId: selected.id,
          targetUserId,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error ?? "Unable to revoke member.")
        return
      }
      setNotice("Member revoked immediately.")
      await loadWorkspaces()
    } catch {
      setError("Network error while revoking member.")
    }
  }

  async function handleChangeRole(targetUserId: string, role: WorkspaceRole) {
    if (!selected) return
    setError(null)
    setNotice(null)
    try {
      const res = await fetch("/api/teams", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_role",
          workspaceId: selected.id,
          targetUserId,
          role,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error ?? "Unable to change member role.")
        return
      }
      setNotice(`Role updated to ${role}.`)
      await loadWorkspaces()
    } catch {
      setError("Network error while updating role.")
    }
  }

  async function handleCopyToken() {
    if (!issuedToken) return
    await navigator.clipboard.writeText(issuedToken).catch(() => null)
    setCopiedToken(true)
    setTimeout(() => setCopiedToken(false), 2000)
  }

  return (
    <div className="space-y-6">
      {!storageReady && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Team workspace database tables are pending migration in this environment. UI and API
          contracts are ready once Prisma migration runs.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="border-border bg-card lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Users className="h-5 w-5 text-emerald-400" />
                Workspaces
              </CardTitle>
              <CardDescription>
                Strict isolation across jobs, media, recordings, and stream destinations.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadWorkspaces()}
              disabled={loading}
            >
              <RefreshCw className="mr-2 h-3.5 w-3.5" />
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {workspaces.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {loading
                  ? "Loading workspaces..."
                  : "No team workspaces yet. Create your first workspace to invite producers."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => setSelectedId(ws.id)}
                    className={`rounded-lg border p-3 text-left transition ${
                      selected?.id === ws.id
                        ? "border-emerald-500/60 bg-emerald-500/10"
                        : "border-border bg-background/40 hover:border-border/80"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{ws.name}</span>
                      <Badge variant="outline" className={ROLE_BADGE_CLASS[ws.role]}>
                        {ws.role}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      /{ws.slug} · {ws.memberCount} active member{ws.memberCount === 1 ? "" : "s"}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Plus className="h-5 w-5 text-emerald-400" />
              Create Workspace
            </CardTitle>
            <CardDescription>You become the initial active OWNER.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateWorkspace} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="workspace-name">Workspace name</Label>
                <Input
                  id="workspace-name"
                  placeholder="Creator Studio Live"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  disabled={creating || !storageReady}
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={creating || !newName.trim() || !storageReady}
              >
                {creating ? "Creating..." : "Create workspace"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {selected && (
        <>
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck className="h-5 w-5 text-amber-400" />
                Members — {selected.name}
              </CardTitle>
              <CardDescription>
                Revoked members lose access immediately. The final active OWNER cannot be removed
                or demoted.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2 text-xs text-muted-foreground md:grid-cols-3">
                {(["OWNER", "PRODUCER", "VIEWER"] as const).map((role) => (
                  <div
                    key={role}
                    className="rounded-md border border-border bg-background/40 p-2.5"
                  >
                    <Badge variant="outline" className={ROLE_BADGE_CLASS[role]}>
                      {role}
                    </Badge>
                    <p className="mt-1.5">{ROLE_SUMMARIES[role]}</p>
                  </div>
                ))}
              </div>

              <div className="divide-y divide-border rounded-lg border border-border">
                {(selected.members ?? []).map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {member.user?.name ?? member.user?.email ?? member.userId}
                        </span>
                        <Badge variant="outline" className={ROLE_BADGE_CLASS[member.role]}>
                          {member.role}
                        </Badge>
                        {member.status === "REVOKED" && (
                          <Badge
                            variant="outline"
                            className="border-red-500/30 bg-red-500/15 text-red-300"
                          >
                            REVOKED
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {member.user?.email ?? member.userId}
                      </p>
                    </div>

                    {isOwner && member.status === "ACTIVE" && (
                      <div className="flex items-center gap-2">
                        <Select
                          value={member.role}
                          onValueChange={(value) =>
                            void handleChangeRole(member.userId, value as WorkspaceRole)
                          }
                        >
                          <SelectTrigger className="h-8 w-[124px] text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="OWNER">OWNER</SelectItem>
                            <SelectItem value="PRODUCER">PRODUCER</SelectItem>
                            <SelectItem value="VIEWER">VIEWER</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 border-red-500/30 text-red-300 hover:bg-red-500/10"
                          onClick={() => void handleRevokeMember(member.userId)}
                        >
                          <UserMinus className="mr-1.5 h-3.5 w-3.5" />
                          Revoke
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {isOwner && (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <KeyRound className="h-5 w-5 text-emerald-400" />
                    Expiring Invites
                  </CardTitle>
                  <CardDescription>
                    Single-use tokens hashed with SHA-256 at rest and revocable at any time.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form onSubmit={handleCreateInvite} className="grid gap-3 sm:grid-cols-4">
                    <Input
                      className="sm:col-span-2"
                      type="email"
                      placeholder="producer@example.com"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      disabled={submittingInvite}
                    />
                    <Select
                      value={inviteRole}
                      onValueChange={(v) => setInviteRole(v as WorkspaceRole)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PRODUCER">PRODUCER</SelectItem>
                        <SelectItem value="VIEWER">VIEWER</SelectItem>
                        <SelectItem value="OWNER">OWNER</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min={1}
                      max={168}
                      value={inviteTtl}
                      onChange={(e) => setInviteTtl(e.target.value)}
                      title="TTL in hours"
                    />
                    <Button
                      type="submit"
                      className="sm:col-span-4"
                      disabled={submittingInvite || !inviteEmail.trim()}
                    >
                      {submittingInvite ? "Issuing..." : "Issue expiring invite"}
                    </Button>
                  </form>

                  {issuedToken && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                      <p className="text-xs font-medium text-emerald-200">
                        One-time invite token (not stored in plaintext):
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <code className="flex-1 truncate rounded bg-background/70 px-2 py-1 text-xs">
                          {issuedToken}
                        </code>
                        <Button size="sm" variant="outline" onClick={() => void handleCopyToken()}>
                          {copiedToken ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {invites.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No invites issued yet.</p>
                    ) : (
                      invites.map((invite) => (
                        <div
                          key={invite.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/40 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-medium text-foreground">{invite.email}</span>{" "}
                            <Badge variant="outline" className={ROLE_BADGE_CLASS[invite.role]}>
                              {invite.role}
                            </Badge>
                            <p className="text-muted-foreground">
                              Status: {invite.status} · Expires{" "}
                              {new Date(invite.expiresAt).toLocaleString()}
                            </p>
                          </div>
                          {invite.status === "pending" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-red-300 hover:bg-red-500/10"
                              onClick={() => void handleRevokeInvite(invite.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-lg">Redacted Audit Log</CardTitle>
                  <CardDescription>
                    Stream keys, tokens, secrets, cookies, auth headers, and RTMP URLs are
                    automatically stripped before storage and display.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No audit events recorded yet.</p>
                  ) : (
                    <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                      {auditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-md border border-border bg-background/40 p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-medium text-emerald-300">
                              {log.action}
                            </span>
                            <span className="text-muted-foreground">
                              {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            Actor: {log.actorUserId} · Target: {log.targetType}
                            {log.targetId ? `:${log.targetId}` : ""}
                          </p>
                          {Object.keys(log.metadata).length > 0 && (
                            <pre className="mt-1.5 overflow-x-auto rounded bg-background/70 p-2 font-mono text-[11px] text-muted-foreground">
                              {JSON.stringify(log.metadata, null, 2)}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  )
}
