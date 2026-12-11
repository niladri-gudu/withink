"use server";

import { getRequestSession } from "@/lib/request-cache";
import { handleError } from "@/server/errors";

import {
  FlashbackService,
  type FlashbackResponse,
} from "../services/flashback-service";

export async function refreshFlashbackAction(localToday: string): Promise<{
  success: boolean;
  data?: FlashbackResponse | null;
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const data = await FlashbackService.refreshFlashback(
      session.user.id,
      localToday,
    );
    return { success: true, data };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}
