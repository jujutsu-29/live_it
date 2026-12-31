import NextAuth from "next-auth"
import GoogleProvider from "next-auth/providers/google"
import { PrismaAdapter } from "@auth/prisma-adapter"
import { db } from "@liveit/db"
import type { JWT } from "next-auth/jwt"
import type { User } from "next-auth"

interface ExtendedToken extends JWT {
  accessToken?: string
  accessTokenExpires?: number
  refreshToken?: string
  user?: User
  error?: string
}

async function refreshAccessToken(token: ExtendedToken): Promise<ExtendedToken> {
  if (!token.refreshToken) {
    return token
  }

  try {
    const url =
      "https://oauth2.googleapis.com/token?" +
      new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID ?? "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        grant_type: "refresh_token",
        refresh_token: token.refreshToken,
      })

    const response = await fetch(url, { method: "POST" })
    const refreshed = await response.json()

    if (!response.ok) throw refreshed

    return {
      ...token,
      accessToken: refreshed.access_token,
      accessTokenExpires: Date.now() + Number(refreshed.expires_in ?? 3600) * 1000,
      refreshToken: refreshed.refresh_token ?? token.refreshToken,
      error: undefined,
    }
  } catch (error) {
    console.error("Error refreshing Google access token:", error)
    return {
      ...token,
      error: "RefreshAccessTokenError",
    }
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(db),
  trustHost: true,
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  debug: process.env.NODE_ENV === "development",
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      authorization: {
        params: {
          scope: "openid email profile",
          access_type: "offline",
        },
      },
    }),
  ],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, account, user }) {
      const t = token as ExtendedToken

      // Initial sign-in: preserve existing JWT claims alongside OAuth tokens
      if (account && user) {
        const expiresAt = account.expires_at
          ? account.expires_at * 1000
          : Date.now() + Number(account.expires_in ?? 3600) * 1000

        return {
          ...t,
          accessToken: account.access_token,
          accessTokenExpires: expiresAt,
          refreshToken: account.refresh_token ?? t.refreshToken,
          user: {id:user.id,name:user.name,email:user.email,image:user.image},
          error: undefined,
        }
      }

      // Return current token while valid
      if (!t.accessTokenExpires || Date.now() < t.accessTokenExpires) {
        return t
      }

      // Guard refresh when no refresh token is available
      if (!t.refreshToken) {
        return t
      }

      return refreshAccessToken(t)
    },
    async session({ session, token }) {
      const t = token as ExtendedToken
      const resolvedId = t.user?.id ?? t.sub ?? session.user?.id

      return {
        ...session,
        user: {
          ...session.user,
          name: t.user?.name ?? session.user?.name,
          email: t.user?.email ?? session.user?.email,
          image: t.user?.image ?? session.user?.image,
          ...(resolvedId ? { id: resolvedId } : {}),
        },
        error: t.error,
      }
    },
  },
  pages: {
    signIn: "/signin",
    error: "/signin",
  },
})
