import { cookies } from "next/headers";

import {
  getRequestEncryptionSettings,
  getRequestViewerToday,
} from "@/lib/request-cache";

import { LettersService } from "../services/letter-service";
import { LetterArrivalCard } from "./letter-arrival-card";

/**
 * The dashboard arrival note: when a letter to the future self has reached
 * its day and hasn't been opened, this quiet module appears between the hero
 * and the lower grid. Renders nothing when there's no mail.
 */
export async function LetterArrival({ userId }: { userId: string }) {
  const today = await getRequestViewerToday();

  // The on-device `withink-zk` hint skips the Redis settings read for a known
  // ZK browser; the letter query itself is unchanged.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const [letters, encryptionSettings] = await Promise.all([
    LettersService.listArrivedUnread(userId, today),
    zkHint ? Promise.resolve(null) : getRequestEncryptionSettings(userId),
  ]);

  if (letters.length === 0) return null;

  return (
    <LetterArrivalCard
      letters={letters}
      accountEncrypted={zkHint || !!encryptionSettings?.isClientEncrypted}
    />
  );
}
