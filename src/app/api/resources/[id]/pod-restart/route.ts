import { NextRequest } from "next/server";
import { handlePodRestart } from "../_lib/podAction";

export async function POST(req: NextRequest, context: { params: { id: string } }) {
  return handlePodRestart(req, context.params.id);
}
