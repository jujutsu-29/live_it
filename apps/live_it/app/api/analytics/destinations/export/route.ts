import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import {
  aggregateAudienceComparison,
  normalizeTimezone,
} from "@/lib/analytics/aggregator";
import { exportAudienceReportToCsv } from "@/lib/analytics/csv";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const timezone = normalizeTimezone(url.searchParams.get("timezone"));

  try {
    const rows = await db.streamDestination.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        userId: true,
        platform: true,
        label: true,
        isEnabled: true,
        lastConnectedAt: true,
      },
    });

    const report = aggregateAudienceComparison({
      userId,
      destinations: rows,
      samples: [],
      timezone,
    });

    const csv = exportAudienceReportToCsv(report, {
      requestedByUserId: userId,
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="audience-analytics-destinations.csv"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to export audience analytics" },
      { status: 503 },
    );
  }
}
