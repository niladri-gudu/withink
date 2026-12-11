import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { API_URL } from './config';
import { getSessionToken } from './auth-client';

/** Downloads the account export ZIP and hands it to the system share sheet. */
export async function exportAndShare(): Promise<void> {
  const headers: Record<string, string> = {};
  const session = getSessionToken();
  if (session) headers.Authorization = `Bearer ${session}`;

  const response = await fetch(`${API_URL}/api/export`, { headers });
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? 'Sign in again to export your journal.'
        : 'The export could not be prepared. Please try again.',
    );
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const stamp = new Date().toISOString().slice(0, 10);
  const file = new File(Paths.cache, `withink-export-${stamp}.zip`);
  try {
    if (file.exists) file.delete();
    file.create();
  } catch {
    // An existing file may still be writable; write below decides.
  }
  file.write(bytes);

  try {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/zip',
        UTI: 'com.pkware.zip-archive',
        dialogTitle: 'Withink journal export',
      });
    } else {
      throw new Error('Sharing is not available on this device.');
    }
  } finally {
    // Do not leave the archive sitting in the device cache after the share
    // sheet closes. Journal bodies are ciphertext for zero-knowledge accounts,
    // but the archive still contains readable metadata and should not outlive
    // the user's explicit export action.
    try {
      if (file.exists) file.delete();
    } catch {
      // Best-effort cleanup; the file also lives in the OS cache directory.
    }
  }
}
