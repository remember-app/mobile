import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Нативные правки, которые живут в node_modules и должны применяться после установки зависимостей:
// 1. expo-image показывает быстрый предпросмотр фототеки, не дожидаясь качественного кадра;
// 2. expo-media-library не декодирует всё изображение только ради тегов EXIF.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW = '// remember: show the fast photo-library preview while the final image loads';
const EXIF = '// remember: do not decode the whole image just to read its EXIF tags';

const targets = [
  {
    file: resolve(root, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'),
    mark: PREVIEW,
    from: 'options.deliveryMode = .highQualityFormat',
    to: 'options.deliveryMode = .opportunistic',
  },
  {
    file: resolve(root, 'node_modules/expo-image/ios/ImageView.swift'),
    mark: PREVIEW,
    from: '    guard finished else {\n      log.debug("Loading the image has been canceled")\n      return\n    }\n',
    to: '',
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: EXIF,
    from: '      if let url = contentInput?.fullSizeImageURL, let ciImage = CIImage(contentsOf: url) {\n        result["exif"] = ciImage.properties\n      }\n\n',
    to: '',
  },
];

let failed = false;
for (const { file, mark, from, to } of targets) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    console.error(`native patch: ${file} is missing`);
    failed = true;
    continue;
  }
  if (text.includes(mark)) continue;
  if (!text.includes(from)) {
    console.error(`native patch: the expected code is gone in ${file}`);
    failed = true;
    continue;
  }
  writeFileSync(file, text.replace(from, to === '' ? `${mark}\n` : `${to}\n${mark}`));
  console.log(`native patch: applied to ${file}`);
}

if (failed) {
  console.error('native patches were not applied; a library changed and the app will fall back to slow paths');
  process.exit(1);
}
