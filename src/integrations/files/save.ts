import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';

export async function saveToPhone(uri: string): Promise<boolean> {
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) return false;
  await MediaLibrary.createAssetAsync(uri);
  return true;
}

export async function shareFiles(uris: string[]): Promise<void> {
  if (uris.length === 0) return;
  if (!(await Sharing.isAvailableAsync()))
    throw new Error('sharing is not available on this device');
  const [first] = uris;
  if (uris.length === 1 && first) await Sharing.shareAsync(first);
  else await Sharing.shareFilesAsync(uris);
}
