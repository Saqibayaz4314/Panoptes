import { NextRequest } from "next/server";
import { handleVmAction } from "../_lib/vmAction";

export async function POST(_req: NextRequest, context: { params: { id: string } }) {
  return handleVmAction(context.params.id, "restart");
}
