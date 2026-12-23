"use client"

import React from "react"
import { trackAnalyticsEvent } from "@/lib/analytics/client"

interface TreeLabOutboundLinkProps {
  href: string
  placement: string
  className?: string
  children: React.ReactNode
}

export function TreeLabOutboundLink({
  href,
  placement,
  className,
  children,
}: TreeLabOutboundLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={() => {
        trackAnalyticsEvent("treelab", "outbound_click", placement, { url: href })
      }}
    >
      {children}
    </a>
  )
}
