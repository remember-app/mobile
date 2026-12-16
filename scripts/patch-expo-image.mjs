import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Показываем быстрый предпросмотр из фототеки, пока готовится качественный кадр.
// Правка живёт в node_modules и применяется после каждой установки зависимостей.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MARK = '// remember: show the fast photo-library preview while the final image loads';

const targets = [
  {
    file: resolve(root, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'),
    from: 'options.deliveryMode = .highQualityFormat',
    to: 'options.deliveryMode = .opportunistic',
  },
  {
    file: resolve(root, 'node_modules/expo-image/ios/ImageView.swift'),
    from: '    guard finished else {\n      log.debug("Loading the image has been canceled")\n      return\n    }\n',
    to: '',
  },
];

let failed = false;
for (const { file, from, to } of targets) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    console.error(`expo-image patch: ${file} is missing`);
    failed = true;
    continue;
  }
  if (text.includes(MARK)) continue;
  if (!text.includes(from)) {
    console.error(`expo-image patch: the expected code is gone in ${file}`);
    failed = true;
    continue;
  }
  writeFileSync(file, text.replace(from, to === '' ? `${MARK}\n` : `${to}\n${MARK}`));
  console.log(`expo-image patch: applied to ${file}`);
}

if (failed) {
  console.error('expo-image patch was not applied; the library changed and the preview will wait again');
  process.exit(1);
}
