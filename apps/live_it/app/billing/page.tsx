"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { BillingSettingsCard } from "@/components/billing-settings-card"

export default function BillingPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Billing & Plans"
        description="Choose your broadcasting plan, manage renewals, and switch between Razorpay (INR) and Stripe (USD)."
      >
        <BillingSettingsCard />
      </AppShell>
    </AuthGuard>
  )
}
