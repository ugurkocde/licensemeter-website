import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "~/server/cronAuth";
import { runChatDeliveryJob } from "~/server/chat/delivery";

export const maxDuration = 300;
export const GET = async (req: NextRequest) => {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  return NextResponse.json(await runChatDeliveryJob());
};
