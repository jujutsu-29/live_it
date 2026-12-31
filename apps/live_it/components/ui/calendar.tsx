"use client"

import type * as React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { DayPicker } from "react-day-picker"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

export type CalendarProps = React.ComponentProps<typeof DayPicker>

function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-3 w-full", className)}
      classNames={{
        root: "w-full",
        months: "relative flex flex-col gap-4 w-full",
        month: "flex flex-col gap-3 w-full",
        month_caption: "flex h-9 items-center justify-center relative px-9",
        caption_label: "text-sm font-semibold tracking-tight text-foreground",
        nav: "flex items-center justify-between absolute inset-x-0 top-0 h-9 px-0.5 pointer-events-none z-10",
        button_previous: cn(
          buttonVariants({ variant: "outline" }),
          "pointer-events-auto h-7 w-7 rounded-md bg-transparent p-0 text-muted-foreground hover:bg-secondary hover:text-foreground",
        ),
        button_next: cn(
          buttonVariants({ variant: "outline" }),
          "pointer-events-auto h-7 w-7 rounded-md bg-transparent p-0 text-muted-foreground hover:bg-secondary hover:text-foreground",
        ),
        month_grid: "w-full border-collapse",
        weekdays: "grid grid-cols-7 mb-1",
        weekday:
          "h-8 flex items-center justify-center font-mono text-[11px] font-medium uppercase text-muted-foreground select-none",
        weeks: "flex flex-col gap-1",
        week: "grid grid-cols-7",
        day: "h-9 w-full p-0 text-center text-sm relative flex items-center justify-center",
        day_button: cn(
          buttonVariants({ variant: "ghost" }),
          "h-8 w-8 p-0 font-normal tabular-nums rounded-lg transition-colors hover:bg-secondary hover:text-foreground aria-selected:opacity-100",
        ),
        selected:
          "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:font-medium [&>button]:hover:bg-primary/90 [&>button]:hover:text-primary-foreground [&>button]:shadow-sm",
        today:
          "[&>button]:border [&>button]:border-primary/50 [&>button]:bg-primary/10 [&>button]:text-foreground",
        outside:
          "text-muted-foreground/40 [&>button]:text-muted-foreground/40",
        disabled:
          "text-muted-foreground/30 opacity-40 [&>button]:pointer-events-none",
        range_middle:
          "[&>button]:bg-secondary [&>button]:text-foreground [&>button]:rounded-none",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? (
            <ChevronLeft className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          ),
      }}
      {...props}
    />
  )
}
Calendar.displayName = "Calendar"

export { Calendar }
