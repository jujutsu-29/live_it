"use client"

import * as React from "react"
import Link, { type LinkProps } from "next/link"
import {
  trackBetaConversionEvent,
  type BetaAnalyticsEventName,
} from "@/lib/beta-analytics"

export interface BetaCtaLinkProps
  extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">,
    Omit<LinkProps, "href"> {
  href: string
  event: BetaAnalyticsEventName
  location: string
  destination?: string
}

export const BetaCtaLink = React.forwardRef<HTMLAnchorElement, BetaCtaLinkProps>(
  function BetaCtaLink(
    { href, event, location, destination, onClick, children, ...props },
    ref,
  ) {
    const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
      trackBetaConversionEvent(event, {
        location,
        destination: destination ?? href,
      })
      onClick?.(e)
    }

    return (
      <Link ref={ref} href={href} onClick={handleClick} {...props}>
        {children}
      </Link>
    )
  },
)
