import { NextRequest } from "next/server";
import { handleVmAction } from "../_lib/vmAction";

export async function POST(req: NextRequest, context: { params: { id: string } }) {
  return handleVmAction(req, context.params.id, "restart");
}
