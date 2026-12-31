"use client"

import { useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { useTheme } from "next-themes"
import {
  Bell,
  CreditCard,
  KeyRound,
  Monitor,
  Moon,
  Palette,
  Settings,
  Shield,
  Sun,
  User,
  Youtube,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { features } from "@/lib/features"

export default function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const { data: session } = useSession()
  const user = session?.user

  const [notifications, setNotifications] = useState({
    email: true,
    push: false,
    sms: false,
    marketing: true,
  })

  return (
    <AuthGuard>
      <AppShell
        title="Settings"
        description={
          features.notifications
            ? "Customize your PermaRelay workspace appearance, notifications, and account preferences."
            : "Customize your PermaRelay workspace appearance and account preferences."
        }
      >
        <Tabs defaultValue="general" className="space-y-6">
          <TabsList className="flex w-full flex-wrap justify-start gap-1 h-auto bg-card border border-border p-1">
            <TabsTrigger value="general" className="gap-1.5 text-xs sm:text-sm">
              <Settings className="h-3.5 w-3.5" />
              General
            </TabsTrigger>
            <TabsTrigger value="profile" className="gap-1.5 text-xs sm:text-sm">
              <User className="h-3.5 w-3.5" />
              Account
            </TabsTrigger>
            {features.notifications && (
              <TabsTrigger value="notifications" className="gap-1.5 text-xs sm:text-sm">
                <Bell className="h-3.5 w-3.5" />
                Notifications
              </TabsTrigger>
            )}
            <TabsTrigger value="integrations" className="gap-1.5 text-xs sm:text-sm">
              <Youtube className="h-3.5 w-3.5" />
              Integrations
            </TabsTrigger>
            {features.paidPlans && (
              <TabsTrigger value="billing" className="gap-1.5 text-xs sm:text-sm">
                <CreditCard className="h-3.5 w-3.5" />
                Billing
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="general" className="space-y-6">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Palette className="h-4 w-4 text-primary" />
                  Appearance
                </CardTitle>
                <CardDescription>Customize how PermaRelay looks and feels.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-3">
                  <Label className="text-xs font-medium">Theme</Label>
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      variant={theme === "dark" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setTheme("dark")}
                      className={theme === "dark" ? "" : "bg-transparent"}
                    >
                      <Moon className="mr-1.5 h-3.5 w-3.5" />
                      Dark Studio
                    </Button>
                    <Button
                      variant={theme === "light" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setTheme("light")}
                      className={theme === "light" ? "" : "bg-transparent"}
                    >
                      <Sun className="mr-1.5 h-3.5 w-3.5" />
                      Light
                    </Button>
                    <Button
                      variant={theme === "system" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setTheme("system")}
                      className={theme === "system" ? "" : "bg-transparent"}
                    >
                      <Monitor className="mr-1.5 h-3.5 w-3.5" />
                      System
                    </Button>
                  </div>
                </div>

                {features.reducedMotion && (
                  <>
                    <Separator />

                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm">Reduced Motion</Label>
                        <p className="text-xs text-muted-foreground">
                          Minimize transitions and broadcast status pulse animations.
                        </p>
                      </div>
                      <Switch />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  Privacy & Security
                </CardTitle>
                <CardDescription>Control session security and encrypted credentials.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <Label className="text-sm">Authentication Provider</Label>
                    <p className="text-xs text-muted-foreground">
                      Protected via Google OAuth 2.0 session management.
                    </p>
                  </div>
                  <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                    Active
                  </Badge>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <Label className="text-sm">Stream Key Encryption</Label>
                    <p className="text-xs text-muted-foreground">
                      Manage or rotate your encrypted YouTube RTMP stream key.
                    </p>
                  </div>
                  <Button asChild variant="outline" size="sm" className="bg-transparent">
                    <Link href="/profile">
                      <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                      Manage Key
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="profile" className="space-y-6">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-base">Account Details</CardTitle>
                <CardDescription>Identity details synced from your connected Google account.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-background/60 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Full Name
                  </p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {user?.name || "Not available"}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background/60 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Email
                  </p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {user?.email || "Not available"}
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {features.notifications && (
            <TabsContent value="notifications" className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-base">Notification Preferences</CardTitle>
                  <CardDescription>Choose how you want to be alerted about stream status.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {[
                    {
                      key: "email" as const,
                      title: "Email Notifications",
                      description: "Receive broadcast summaries and disconnect alerts via email.",
                    },
                    {
                      key: "push" as const,
                      title: "Browser Push Notifications",
                      description: "Instant alerts when a cloud stream starts, stops, or fails.",
                    },
                    {
                      key: "sms" as const,
                      title: "SMS Alerts",
                      description: "Urgent downtime notifications for 24/7 channels.",
                    },
                    {
                      key: "marketing" as const,
                      title: "Product Updates",
                      description: "Release notes for new PermaRelay features and studio upgrades.",
                    },
                  ].map((item) => (
                    <div key={item.key} className="flex items-center justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm">{item.title}</Label>
                        <p className="text-xs text-muted-foreground">{item.description}</p>
                      </div>
                      <Switch
                        checked={notifications[item.key]}
                        onCheckedChange={(checked) =>
                          setNotifications((prev) => ({ ...prev, [item.key]: checked }))
                        }
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>
            </TabsContent>
          )}

          <TabsContent value="integrations" className="space-y-6">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Youtube className="h-4 w-4 text-primary" />
                  YouTube RTMP Destination
                </CardTitle>
                <CardDescription>
                  Configure your encrypted YouTube stream key and channel handle.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">Default YouTube Live Ingest</p>
                  <p className="text-xs text-muted-foreground">
                    Manage your encrypted stream key in Destinations & Profile.
                  </p>
                </div>
                <Button asChild size="sm" variant="outline" className="bg-transparent shrink-0">
                  <Link href="/profile">Open Destinations</Link>
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          {features.paidPlans && (
            <TabsContent value="billing" className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-base">Plan & Billing</CardTitle>
                  <CardDescription>Current workspace subscription status.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">Free Beta</span>
                      <Badge variant="outline" className="border-primary/40 bg-primary/10 text-primary text-[10px] font-mono uppercase">
                        Beta
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Paid cloud tiers and Stripe billing are coming soon.
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline" className="bg-transparent shrink-0">
                    <Link href="/pricing">View Plans</Link>
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          )}
        </Tabs>
      </AppShell>
    </AuthGuard>
  )
}
