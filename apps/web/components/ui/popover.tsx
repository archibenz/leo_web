"use client"

import * as React from "react"
import * as PopoverPrimitive from "@radix-ui/react-popover"

import { cn } from "@/lib/utils"

const Popover = PopoverPrimitive.Root

const PopoverTrigger = PopoverPrimitive.Trigger

const PopoverAnchor = PopoverPrimitive.Anchor

const fullscreenListeners = new Set<() => void>()
const notifyFullscreen = () => fullscreenListeners.forEach((listener) => listener())
const subscribeFullscreen = (listener: () => void) => {
  if (typeof document === "undefined") return () => {}
  fullscreenListeners.add(listener)
  if (fullscreenListeners.size === 1) {
    document.addEventListener("fullscreenchange", notifyFullscreen)
  }
  return () => {
    fullscreenListeners.delete(listener)
    if (fullscreenListeners.size === 0) {
      document.removeEventListener("fullscreenchange", notifyFullscreen)
    }
  }
}
const fullscreenSnapshot = () =>
  typeof document !== "undefined" && document.fullscreenElement instanceof HTMLElement
    ? document.fullscreenElement
    : null
const serverSnapshot = () => null

type PopoverContentProps = React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & {
  portalContainer?: HTMLElement | null
}

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  PopoverContentProps
>(
  (
    {
      className,
      align = "center",
      sideOffset = 4,
      collisionPadding = 8,
      portalContainer,
      ...props
    },
    ref
  ) => {
    const fullscreenContainer = React.useSyncExternalStore(
      subscribeFullscreen,
      fullscreenSnapshot,
      serverSnapshot
    )
    const container = portalContainer ?? fullscreenContainer ?? undefined

    return (
      <PopoverPrimitive.Portal container={container}>
        <PopoverPrimitive.Content
          ref={ref}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={collisionPadding}
          className={cn(
            "z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border/80 bg-popover p-4 text-popover-foreground shadow-lg outline-none duration-150 ease-out motion-reduce:animate-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[--radix-popover-content-transform-origin]",
            className
          )}
          {...props}
        />
      </PopoverPrimitive.Portal>
    )
  }
)
PopoverContent.displayName = PopoverPrimitive.Content.displayName

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
export type { PopoverContentProps }
