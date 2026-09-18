import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await requireSession();
    await connectDB();
    const result = await SlackIntegration.deleteOne({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (result.deletedCount === 0) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.status) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to delete Slack integration" }, { status: 500 });
  }
}
