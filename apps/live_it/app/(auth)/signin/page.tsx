"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { signIn, useSession } from "next-auth/react"
import { AlertCircle, ArrowLeft } from "lucide-react"
import { BrandLogo } from "@/components/brand-logo"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"

const AUTH_ERROR_MESSAGES: Record<string, { title: string; description: string }> = {
  Configuration: {
    title: "Authentication configuration error",
    description:
      "Google sign-in is temporarily unavailable due to a server configuration issue. Please try again in a moment.",
  },
  AccessDenied: {
    title: "Access denied",
    description: "You do not have permission to sign in with this Google account.",
  },
  OAuthSignin: {
    title: "Could not start Google sign-in",
    description: "Unable to initiate the Google OAuth flow. Please try again in a moment.",
  },
  OAuthCallbackError: {
    title: "Google sign-in failed",
    description: "The sign-in callback returned an error. Please try signing in again.",
  },
  OAuthAccountNotLinked: {
    title: "Account already linked",
    description: "This email is already associated with another sign-in method.",
  },
  Verification: {
    title: "Verification link expired",
    description: "Your sign-in link has expired or was already used. Please request a new one.",
  },
  Default: {
    title: "Unable to sign in",
    description: "Something went wrong while signing you in. Please try again.",
  },
}

function getSafeCallbackUrl(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) {
    return raw
  }
  return "/video-library"
}

function SignInContent() {
  const [isLoading, setIsLoading] = useState(false)
  const router = useRouter()
  const { status } = useSession()
  const searchParams = useSearchParams()
  const { toast } = useToast()

  const errorCode = searchParams.get("error")
  const errorDetails = errorCode
    ? AUTH_ERROR_MESSAGES[errorCode] ?? AUTH_ERROR_MESSAGES.Default
    : null
  const callbackUrl = getSafeCallbackUrl(searchParams.get("callbackUrl"))

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(callbackUrl)
    }
  }, [status, router, callbackUrl])

  if (status === "authenticated") {
    return (
      <div className="min-h-screen bg-background studio-glow flex items-center justify-center p-4 text-sm text-muted-foreground">
        Already signed in — opening your PermaRelay studio…
      </div>
    )
  }

  const handleGoogleSignIn = async () => {
    if (isLoading) return
    setIsLoading(true)
    try {
      await signIn("google", { redirectTo: callbackUrl })
    } catch {
      toast({
        title: "Sign in failed",
        description: "Unable to sign in with Google. Please try again.",
        variant: "destructive",
      })
      setIsLoading(false)
    }
  }

  return (
    <div className="relative min-h-screen bg-background studio-glow flex flex-col items-center justify-center p-4">
      <div className="pointer-events-none absolute inset-0 studio-grid opacity-60" />

      <div className="relative w-full max-w-sm animate-scale-in">
        <div className="mb-8 flex flex-col items-center text-center">
          <Link href="/" className="mb-6 transition-opacity hover:opacity-90">
            <BrandLogo showBadge />
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome back
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Sign in to access your PermaRelay broadcast studio.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-xl space-y-5">
          {errorDetails && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-left"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">{errorDetails.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {errorDetails.description}
                </p>
                {errorCode && (
                  <p className="pt-0.5 font-mono text-[10px] text-muted-foreground/80">
                    Code: {errorCode}
                  </p>
                )}
              </div>
            </div>
          )}

          <Button
            onClick={() => void handleGoogleSignIn()}
            disabled={isLoading}
            variant="outline"
            size="lg"
            className="w-full bg-background hover:bg-secondary/70"
          >
            <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="currentColor"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="currentColor"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="currentColor"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            {isLoading ? "Redirecting to Google…" : "Continue with Google"}
          </Button>

          <p className="text-center text-xs text-muted-foreground">
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="font-medium text-primary hover:underline">
              Create one free
            </Link>
          </p>
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to home
          </Link>
        </div>
      </div>
    </div>
  )
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background studio-glow flex items-center justify-center p-4">
          <BrandLogo showBadge />
        </div>
      }
    >
      <SignInContent />
    </Suspense>
  )
}
