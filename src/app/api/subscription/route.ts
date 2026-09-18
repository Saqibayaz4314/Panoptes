import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/session";
import Subscription from "@/models/Subscription";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();
    const sub = await Subscription.findOne({ organizationId: session.organizationId }).lean();
    return NextResponse.json({
      plan: sub?.plan ?? "free",
      status: sub?.status ?? "active",
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
    });
  } catch (error: any) {
    if (error.status) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ plan: "free", status: "active", currentPeriodEnd: null });
  }
}
