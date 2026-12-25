import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Нативные правки, которые живут в node_modules и должны применяться после установки зависимостей:
// 1. expo-image показывает быстрый предпросмотр фототеки, не дожидаясь качественного кадра;
// 2. expo-image не ходит в iCloud за кадром, если в адресе стоит `?local`;
// 3. expo-image сообщает об отсутствии локального кадра ошибкой, а не пустым результатом;
// 4. expo-media-library не декодирует всё изображение только ради тегов EXIF;
// 5. expo-media-library отдаёт в списке лайк;
// 6. expo-media-library сообщает в JS о ходе скачивания оригинала из iCloud;
// 7. react-native-gesture-image-viewer отдаёт в renderContainer живую позицию страницы.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_POSITION = '// remember: expose the live page position to renderContainer helpers';
const PAGE_TYPES = '// remember: renderContainer helpers carry the live page position';
const PAGE_HELPERS = '// remember: renderContainer helpers type includes the live page position';
const PREVIEW = '// remember: show the fast photo-library preview while the final image loads';
const LOCAL = '// remember: keep the grid preview local unless the source asks for the network';
const MISSING = '// remember: report a missing local preview as an error instead of an empty result';
const EXIF = '// remember: do not decode the whole image just to read its EXIF tags';
const ASSET = '// remember: list assets carry their favorite flag';
const PROGRESS_EVENTS = '// remember: declare the asset progress event';
const PROGRESS_IMAGE = '// remember: report iCloud photo download progress';
const PROGRESS_VIDEO = '// remember: report iCloud video download progress';

const targets = [
  {
    file: resolve(root, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'),
    mark: PREVIEW,
    from: 'options.deliveryMode = .highQualityFormat',
    to: 'options.deliveryMode = .opportunistic',
  },
  {
    file: resolve(root, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'),
    mark: LOCAL,
    from: '  options.isNetworkAccessAllowed = true',
    to:
      '  let localOnly = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains {\n' +
      '    $0.name == "local"\n' +
      '  } ?? false\n' +
      '  options.isNetworkAccessAllowed = !localOnly',
  },
  {
    file: resolve(root, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'),
    mark: MISSING,
    from: '      let isDegraded: Bool = info?[PHImageResultIsDegradedKey] as? Bool ?? false\n\n      completedBlock?(image, nil, nil, !isDegraded)',
    to:
      '      let isDegraded: Bool = info?[PHImageResultIsDegradedKey] as? Bool ?? false\n' +
      '      if image == nil {\n' +
      '        let inCloud: Bool = info?[PHImageResultIsInCloudKey] as? Bool ?? false\n' +
      '        let reason = inCloud ? "The photo is in iCloud" : "No image for the asset"\n' +
      '        completedBlock?(nil, nil, makeNSError(description: reason), true)\n' +
      '        return\n' +
      '      }\n\n' +
      '      completedBlock?(image, nil, nil, !isDegraded)',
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
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryUtilities.swift'),
    mark: ASSET,
    from: '  assetDict["location"] = exportLocation(location: asset.location)',
    to:
      '  assetDict["isFavorite"] = asset.isFavorite\n' +
      '  assetDict["location"] = exportLocation(location: asset.location)',
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: PROGRESS_EVENTS,
    from: '    Events("mediaLibraryDidChange")',
    to: '    Events("mediaLibraryDidChange", "assetProgress")',
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: PROGRESS_IMAGE,
    from:
      '    let imageOptions = PHContentEditingInputRequestOptions()\n' +
      '    imageOptions.isNetworkAccessAllowed = options.shouldDownloadFromNetwork',
    to:
      '    let imageOptions = PHContentEditingInputRequestOptions()\n' +
      '    imageOptions.isNetworkAccessAllowed = options.shouldDownloadFromNetwork\n' +
      '    imageOptions.progressHandler = { progress, _ in\n' +
      '      self.sendEvent("assetProgress", ["id": asset.localIdentifier, "progress": progress])\n' +
      '    }',
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: PROGRESS_VIDEO,
    from:
      '    let videoOptions = PHVideoRequestOptions()\n' +
      '    videoOptions.isNetworkAccessAllowed = options.shouldDownloadFromNetwork',
    to:
      '    let videoOptions = PHVideoRequestOptions()\n' +
      '    videoOptions.isNetworkAccessAllowed = options.shouldDownloadFromNetwork\n' +
      '    videoOptions.progressHandler = { progress, _, _, _ in\n' +
      '      self.sendEvent("assetProgress", ["id": asset.localIdentifier, "progress": progress])\n' +
      '    }',
  },
  {
    file: resolve(root, 'node_modules/react-native-gesture-image-viewer/src/GestureViewer.tsx'),
    mark: PAGE_POSITION,
    from: '  const control = useMemo(() => ({ dismiss: handleDismiss }), [handleDismiss]);',
    to:
      '  const control = useMemo(\n' +
      '    () => ({ dismiss: handleDismiss, pagePosition: visualPage }),\n' +
      '    [handleDismiss, visualPage],\n' +
      '  );',
  },
  {
    file: resolve(root, 'node_modules/react-native-gesture-image-viewer/lib/module/GestureViewer.js'),
    mark: PAGE_POSITION,
    from:
      '  const control = useMemo(() => ({\n' +
      '    dismiss: handleDismiss\n' +
      '  }), [handleDismiss]);',
    to:
      '  const control = useMemo(() => ({\n' +
      '    dismiss: handleDismiss,\n' +
      '    pagePosition: visualPage\n' +
      '  }), [handleDismiss, visualPage]);',
  },
  {
    file: resolve(root, 'node_modules/react-native-gesture-image-viewer/src/types.ts'),
    mark: PAGE_TYPES,
    from: "import type { WithDecayConfig, WithTimingConfig } from 'react-native-reanimated';",
    to: "import type { SharedValue, WithDecayConfig, WithTimingConfig } from 'react-native-reanimated';",
  },
  {
    file: resolve(root, 'node_modules/react-native-gesture-image-viewer/src/types.ts'),
    mark: PAGE_HELPERS,
    from:
      '  renderContainer?: (\n' +
      '    children: React.ReactElement,\n' +
      '    helpers: { dismiss: () => void },\n' +
      '  ) => React.ReactElement;',
    to:
      '  renderContainer?: (\n' +
      '    children: React.ReactElement,\n' +
      '    helpers: { dismiss: () => void; pagePosition: SharedValue<number> },\n' +
      '  ) => React.ReactElement;',
  },
  {
    file: resolve(root, 'node_modules/react-native-gesture-image-viewer/lib/typescript/src/types.d.ts'),
    mark: PAGE_TYPES,
    from: "import type { WithDecayConfig, WithTimingConfig } from 'react-native-reanimated';",
    to: "import type { SharedValue, WithDecayConfig, WithTimingConfig } from 'react-native-reanimated';",
  },
  {
    file: resolve(root, 'node_modules/react-native-gesture-image-viewer/lib/typescript/src/types.d.ts'),
    mark: PAGE_HELPERS,
    from:
      '    renderContainer?: (children: React.ReactElement, helpers: {\n' +
      '        dismiss: () => void;\n' +
      '    }) => React.ReactElement;',
    to:
      '    renderContainer?: (children: React.ReactElement, helpers: {\n' +
      '        dismiss: () => void;\n' +
      '        pagePosition: SharedValue<number>;\n' +
      '    }) => React.ReactElement;',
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
