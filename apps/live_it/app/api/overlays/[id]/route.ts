import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  serializeOverlayPreset,
  updateOverlayPresetSchema,
  type OverlayPresetDelegate,
} from "@/lib/overlays/types"

export const dynamic = "force-dynamic"

type Ctx = { params: { id: string } | Promise<{ id: string }> }

function getOverlayPresetDelegate(): OverlayPresetDelegate | null {
  const client = db as unknown as { overlayPreset?: OverlayPresetDelegate }
  return client.overlayPreset ?? null
}

export async function GET(_req: Request, ctx: Ctx) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const delegate = getOverlayPresetDelegate()
  if (!delegate) {
    return NextResponse.json({ error: "Overlay presets unavailable" }, { status: 503 })
  }

  const { id } = await ctx.params
  try {
    const record = await delegate.findFirst({
      where: { id, userId },
    })
    if (!record) {
      return NextResponse.json({ error: "Overlay preset not found" }, { status: 404 })
    }
    return NextResponse.json({ preset: serializeOverlayPreset(record) })
  } catch {
    return NextResponse.json({ error: "Unable to load overlay preset" }, { status: 500 })
  }
}

export async function PATCH(req: Request, ctx: Ctx) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const delegate = getOverlayPresetDelegate()
  if (!delegate) {
    return NextResponse.json({ error: "Overlay presets unavailable" }, { status: 503 })
  }

  const { id } = await ctx.params
  const existing = await delegate.findFirst({
    where: { id, userId },
  })
  if (!existing) {
    return NextResponse.json({ error: "Overlay preset not found" }, { status: 404 })
  }

  const body = await req.json().catch(() => null)
  const parsed = updateOverlayPresetSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return NextResponse.json(
      { error: issue?.message ?? "Invalid update payload" },
      { status: 400 },
    )
  }

  try {
    const { name, isDefault, config } = parsed.data

    if (isDefault === true) {
      await delegate.updateMany({
        where: { userId, isDefault: true, id: { not: existing.id } },
        data: { isDefault: false },
      })
    }

    const updated = await delegate.update({
      where: { id: existing.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(isDefault !== undefined ? { isDefault } : {}),
        ...(config !== undefined ? { config } : {}),
      },
    })

    return NextResponse.json({ preset: serializeOverlayPreset(updated) })
  } catch {
    return NextResponse.json({ error: "Unable to update overlay preset" }, { status: 500 })
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const delegate = getOverlayPresetDelegate()
  if (!delegate) {
    return NextResponse.json({ error: "Overlay presets unavailable" }, { status: 503 })
  }

  const { id } = await ctx.params
  try {
    const deleted = await delegate.deleteMany({
      where: { id, userId },
    })
    if (deleted.count === 0) {
      return NextResponse.json({ error: "Overlay preset not found" }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: "Unable to delete overlay preset" }, { status: 500 })
  }
}
