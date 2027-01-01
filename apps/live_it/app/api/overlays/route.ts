import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  createOverlayPresetSchema,
  serializeOverlayPreset,
  type OverlayPresetDelegate,
} from "@/lib/overlays/types"

export const dynamic = "force-dynamic"

function getOverlayPresetDelegate(): OverlayPresetDelegate | null {
  const client = db as unknown as { overlayPreset?: OverlayPresetDelegate }
  return client.overlayPreset ?? null
}

export async function GET() {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const delegate = getOverlayPresetDelegate()
  if (!delegate) {
    return NextResponse.json({ error: "Overlay presets unavailable" }, { status: 503 })
  }

  try {
    const rows = await delegate.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    })
    const presets = rows.map(serializeOverlayPreset)
    return NextResponse.json({ presets })
  } catch {
    return NextResponse.json({ error: "Overlay presets unavailable" }, { status: 503 })
  }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const delegate = getOverlayPresetDelegate()
  if (!delegate) {
    return NextResponse.json({ error: "Overlay presets unavailable" }, { status: 503 })
  }

  const body = await req.json().catch(() => null)
  const parsed = createOverlayPresetSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return NextResponse.json(
      { error: issue?.message ?? "Invalid overlay preset payload" },
      { status: 400 },
    )
  }

  try {
    const { name, isDefault, config } = parsed.data

    if (isDefault) {
      await delegate.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      })
    }

    const created = await delegate.create({
      data: {
        userId,
        name,
        isDefault,
        config,
      },
    })

    return NextResponse.json({ preset: serializeOverlayPreset(created) }, { status: 201 })
  } catch {
    return NextResponse.json({ error: "Unable to create overlay preset" }, { status: 500 })
  }
}
