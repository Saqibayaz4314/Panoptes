import { NextRequest } from "next/server";
import { handlePodLogs } from "../_lib/podAction";

export async function GET(req: NextRequest, context: { params: { id: string } }) {
  return handlePodLogs(req, context.params.id);
}
