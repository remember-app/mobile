import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Нативные правки, которые живут в node_modules и должны применяться после установки зависимостей:
// 1. expo-image показывает быстрый предпросмотр фототеки, не дожидаясь качественного кадра;
// 2. expo-image сообщает об отсутствии кадра ошибкой, а не пустым результатом;
// 3. expo-media-library не декодирует всё изображение только ради тегов EXIF;
// 4. expo-media-library отдаёт в списке лайк;
// 5. expo-media-library сообщает в JS о ходе скачивания оригинала из iCloud;
// 6. expo-media-library умеет потоково писать ресурс из iCloud в локальный файл;
// 7. expo-video просит облачное видео в потоковом качестве;
// 8. react-native-gesture-image-viewer отдаёт в renderContainer живую позицию страницы;
// 9. expo-sharing умеет передать в системный лист несколько файлов сразу.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_POSITION = '// remember: expose the live page position to renderContainer helpers';
const PAGE_TYPES = '// remember: renderContainer helpers carry the live page position';
const PAGE_HELPERS = '// remember: renderContainer helpers type includes the live page position';
const PREVIEW = '// remember: show the fast photo-library preview while the final image loads';
const MISSING = '// remember: report a missing local preview as an error instead of an empty result';
const EXIF = '// remember: do not decode the whole image just to read its EXIF tags';
const ASSET = '// remember: list assets carry their favorite flag';
const PROGRESS_EVENTS = '// remember: declare the asset progress event';
const PROGRESS_IMAGE = '// remember: report iCloud photo download progress';
const PROGRESS_VIDEO = '// remember: report iCloud video download progress';
const SHARE_FILES = '// remember: share several local files in one native sheet';
const SHARE_FILES_SWIFT_MODULE = '// remember: expose multi-file share from the module';
const SHARE_FILES_SWIFT_METHOD = '// remember: present several files in one native sheet';
const SHARE_FILES_SWIFT_ERROR = '// remember: share requires at least one file';
const SHARE_FILES_KOTLIN_MODULE = '// remember: expose multi-file share from the module';
const SHARE_FILES_KOTLIN_HELPERS = '// remember: multi-file sharing helpers';
const SHARE_FILES_TYPES = '// remember: share several local files in one native sheet';
const SHARE_FILES_NATIVE_TYPES = '// remember: native share accepts several local files';
const STREAM_EXCEPTIONS = '// remember: asset stream exceptions';
const STREAM_STATE = '// remember: asset stream state';
const STREAM_EVENTS = '// remember: declare the asset stream event';
const STREAM_METHOD = '// remember: stream a photo-library resource into a file';
const VIDEO_STREAM = '// remember: play cloud videos in a streaming-friendly quality';
const VIDEO_ITEM_OPTIONAL = '// remember: photo-library player items carry no VideoAsset';
const VIDEO_ITEM_SUPER = '// remember: keep the wrapped asset when urlAsset is optional';
const VIDEO_ITEM_SUPER_SECOND = '// remember: keep the wrapped asset when urlAsset is optional (async init)';
const VIDEO_ITEM_PHOTO_INIT = '// remember: build a player item from the Photos streaming player item';
const VIDEO_ITEM_TRACKS = '// remember: load tracks from the wrapped asset for photo-library items';
const VIDEO_ITEM_HLS = '// remember: guard modern HLS helpers against a missing VideoAsset';
const VIDEO_ITEM_HLS_LEGACY = '// remember: guard legacy HLS helpers against a missing VideoAsset';
const VIDEO_PLAYER_REQUEST = '// remember: request a streaming player item from Photos';
const VIDEO_SOURCE_PHOTO = '// remember: stream photo-library videos through the Photos player item';
const VIDEO_SOURCE_ERROR = '// remember: optional VideoAsset on photo-library player items';
const VIDEO_KEYS = '// remember: optional VideoAsset in content key request';
const VIDEO_KEYS_ASYNC = '// remember: optional VideoAsset in async content key request';
const VIDEO_OBSERVER_ERROR = '// remember: optional VideoAsset on photo-library player items';

const targets = [
  {
    file: resolve(root, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'),
    mark: PREVIEW,
    from: 'options.deliveryMode = .highQualityFormat',
    to: 'options.deliveryMode = .opportunistic',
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
  {
    file: resolve(root, 'node_modules/expo-sharing/ios/SharingModule.swift'),
    mark: SHARE_FILES_SWIFT_MODULE,
    from:
      '    AsyncFunction("shareAsync") { (url: URL, options: SharingOptions, promise: Promise) in\n' +
      '      cleanupCompletedStagedItems()\n' +
      '\n' +
      '      guard FileSystemUtilities.isReadableFile(appContext, url) else {\n' +
      '        throw FilePermissionException()\n' +
      '      }\n' +
      '\n' +
      '      let shareURL = try prepareShareUrl(url: url, options: options)\n' +
      '      let stagedDirectory = shareURL == url ? nil : shareURL.deletingLastPathComponent()\n' +
      '      let activityController = UIActivityViewController(activityItems: [shareURL], applicationActivities: nil)\n' +
      '      activityController.title = options.dialogTitle\n' +
      '\n' +
      '      // weak self = self to avoid warnings\n' +
      '      activityController.completionWithItemsHandler = { [weak self = self] _, _, _, _ in\n' +
      '        if let stagedDirectory {\n' +
      '          self?.completedStagedDirectories.append(stagedDirectory)\n' +
      '        }\n' +
      '\n' +
      '        // Resolve unconditionally. UIActivityViewController invokes this once\n' +
      '        // on dismissal for every (activityType, completed) permutation. The\n' +
      '        // previous implementation only resolved two of four cases, leaking\n' +
      '        // the promise when the user picked an activity and then cancelled\n' +
      '        // its follow-up dialog (e.g. tapped Print, then cancelled the print\n' +
      '        // dialog: activityType != nil, completed == false).\n' +
      '        promise.resolve(nil)\n' +
      '      }\n' +
      '\n' +
      '      guard let currentViewcontroller = appContext?.utilities?.currentViewController() else {\n' +
      '        removeStagedItems([stagedDirectory].compactMap { $0 })\n' +
      '        throw MissingCurrentViewControllerException()\n' +
      '      }\n' +
      '\n' +
      '      configurePopoverIfNeeded(activityController, from: currentViewcontroller, anchor: options.anchor)\n' +
      '      currentViewcontroller.present(activityController, animated: true)\n' +
      '    }\n' +
      '    .runOnQueue(.main)',
    to:
      '    AsyncFunction("shareAsync") { (url: URL, options: SharingOptions, promise: Promise) in\n' +
      '      try share(urls: [url], options: options, promise: promise)\n' +
      '    }\n' +
      '    .runOnQueue(.main)\n' +
      '\n' +
      '    AsyncFunction("shareFilesAsync") { (urls: [URL], options: SharingOptions, promise: Promise) in\n' +
      '      try share(urls: urls, options: options, promise: promise)\n' +
      '    }\n' +
      '    .runOnQueue(.main)',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/ios/SharingModule.swift'),
    mark: SHARE_FILES_SWIFT_METHOD,
    from:
      '  private func removeStagedItems(_ directories: [URL]) {\n' +
      '    cleanupQueue.async {\n' +
      '      directories.forEach { try? FileManager.default.removeItem(at: $0) }\n' +
      '    }\n' +
      '  }\n' +
      '}',
    to:
      '  private func removeStagedItems(_ directories: [URL]) {\n' +
      '    cleanupQueue.async {\n' +
      '      directories.forEach { try? FileManager.default.removeItem(at: $0) }\n' +
      '    }\n' +
      '  }\n' +
      '\n' +
      '  private func share(urls: [URL], options: SharingOptions, promise: Promise) throws {\n' +
      '    cleanupCompletedStagedItems()\n' +
      '\n' +
      '    guard !urls.isEmpty else {\n' +
      '      throw EmptyShareItemsException()\n' +
      '    }\n' +
      '\n' +
      '    for url in urls {\n' +
      '      guard FileSystemUtilities.isReadableFile(appContext, url) else {\n' +
      '        throw FilePermissionException()\n' +
      '      }\n' +
      '    }\n' +
      '\n' +
      '    var shareURLs: [URL] = []\n' +
      '    var stagedDirectories: [URL] = []\n' +
      '    do {\n' +
      '      for url in urls {\n' +
      '        let shareURL = try prepareShareUrl(url: url, options: options)\n' +
      '        if shareURL != url {\n' +
      '          stagedDirectories.append(shareURL.deletingLastPathComponent())\n' +
      '        }\n' +
      '        shareURLs.append(shareURL)\n' +
      '      }\n' +
      '    } catch {\n' +
      '      removeStagedItems(stagedDirectories)\n' +
      '      throw error\n' +
      '    }\n' +
      '\n' +
      '    let activityController = UIActivityViewController(activityItems: shareURLs, applicationActivities: nil)\n' +
      '    activityController.title = options.dialogTitle\n' +
      '\n' +
      '    let staged = stagedDirectories\n' +
      '    activityController.completionWithItemsHandler = { [weak self = self] _, _, _, _ in\n' +
      '      if !staged.isEmpty {\n' +
      '        self?.completedStagedDirectories.append(contentsOf: staged)\n' +
      '      }\n' +
      '      promise.resolve(nil)\n' +
      '    }\n' +
      '\n' +
      '    guard let currentViewcontroller = appContext?.utilities?.currentViewController() else {\n' +
      '      removeStagedItems(staged)\n' +
      '      throw MissingCurrentViewControllerException()\n' +
      '    }\n' +
      '\n' +
      '    configurePopoverIfNeeded(activityController, from: currentViewcontroller, anchor: options.anchor)\n' +
      '    currentViewcontroller.present(activityController, animated: true)\n' +
      '  }\n' +
      '}',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/ios/SharingExceptions.swift'),
    mark: SHARE_FILES_SWIFT_ERROR,
    from:
      'internal final class FailedToResolveAppGroupIdException: Exception, @unchecked Sendable {\n' +
      '  override var reason: String {\n' +
      '    "Expo-sharing has failed to fetch the app group id"\n' +
      '  }\n' +
      '}',
    to:
      'internal final class FailedToResolveAppGroupIdException: Exception, @unchecked Sendable {\n' +
      '  override var reason: String {\n' +
      '    "Expo-sharing has failed to fetch the app group id"\n' +
      '  }\n' +
      '}\n' +
      '\n' +
      'internal final class EmptyShareItemsException: Exception, @unchecked Sendable {\n' +
      '  override var reason: String {\n' +
      '    "Expo-sharing needs at least one file to share"\n' +
      '  }\n' +
      '}',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/android/src/main/java/expo/modules/sharing/SharingModule.kt'),
    mark: SHARE_FILES_KOTLIN_MODULE,
    from:
      '    AsyncFunction("shareAsync") { url: String?, params: SharingOptions, promise: Promise ->\n' +
      '      if (pendingPromise != null) {\n' +
      '        throw SharingInProgressException()\n' +
      '      }\n' +
      '      try {\n' +
      '        val fileToShare = getLocalFileFoUrl(url)\n' +
      '        val contentUri = FileProvider.getUriForFile(\n' +
      '          context,\n' +
      '          context.applicationInfo.packageName + ".SharingFileProvider",\n' +
      '          fileToShare\n' +
      '        )\n' +
      '        val mimeType = params.mimeType\n' +
      '          ?: URLConnection.guessContentTypeFromName(fileToShare.name)\n' +
      '          ?: "*/*"\n' +
      '        val intent = Intent.createChooser(\n' +
      '          createSharingIntent(contentUri, mimeType),\n' +
      '          params.dialogTitle\n' +
      '        )\n' +
      '        val resInfoList = context.packageManager.queryIntentActivities(\n' +
      '          intent,\n' +
      '          PackageManager.MATCH_DEFAULT_ONLY\n' +
      '        )\n' +
      '        resInfoList.forEach {\n' +
      '          val packageName = it.activityInfo.packageName\n' +
      '          context.grantUriPermission(packageName, contentUri, Intent.FLAG_GRANT_READ_URI_PERMISSION)\n' +
      '        }\n' +
      '        pendingPromise = promise\n' +
      '        appContext.throwingActivity.startActivityForResult(intent, REQUEST_CODE)\n' +
      '      } catch (e: InvalidArgumentException) {\n' +
      '        throw SharingInvalidArgsException(e.message, e)\n' +
      '      } catch (e: Exception) {\n' +
      '        throw SharingFailedException("Failed to share the file: ${e.message}", e)\n' +
      '      }\n' +
      '    }',
    to:
      '    AsyncFunction("shareAsync") { url: String?, params: SharingOptions, promise: Promise ->\n' +
      '      shareFiles(listOf(url), params, promise)\n' +
      '    }\n' +
      '\n' +
      '    AsyncFunction("shareFilesAsync") { urls: List<String>?, params: SharingOptions, promise: Promise ->\n' +
      '      shareFiles(urls, params, promise)\n' +
      '    }',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/android/src/main/java/expo/modules/sharing/SharingModule.kt'),
    mark: SHARE_FILES_KOTLIN_HELPERS,
    from:
      '  private fun createSharingIntent(uri: Uri, mimeType: String?) =\n' +
      '    Intent(Intent.ACTION_SEND).apply {\n' +
      '      putExtra(Intent.EXTRA_STREAM, uri)\n' +
      '      setTypeAndNormalize(mimeType)\n' +
      '      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)\n' +
      '    }\n' +
      '\n' +
      '  companion object {',
    to:
      '  private fun shareFiles(urls: List<String?>?, params: SharingOptions, promise: Promise) {\n' +
      '    if (pendingPromise != null) {\n' +
      '      throw SharingInProgressException()\n' +
      '    }\n' +
      '    try {\n' +
      '      val rawUrls = urls ?: emptyList()\n' +
      '      if (rawUrls.isEmpty()) {\n' +
      '        throw InvalidArgumentException("At least one file is required to share.")\n' +
      '      }\n' +
      '      val files = rawUrls.map { getLocalFileFoUrl(it) }\n' +
      '      val contentUris = files.map { file ->\n' +
      '        FileProvider.getUriForFile(\n' +
      '          context,\n' +
      '          context.applicationInfo.packageName + ".SharingFileProvider",\n' +
      '          file\n' +
      '        )\n' +
      '      }\n' +
      '      val mimeType = resolveMimeType(files, params.mimeType)\n' +
      '      val sharingIntent = if (contentUris.size == 1) {\n' +
      '        createSharingIntent(contentUris.single(), mimeType)\n' +
      '      } else {\n' +
      '        createMultiSharingIntent(contentUris, mimeType)\n' +
      '      }\n' +
      '      val resInfoList = context.packageManager.queryIntentActivities(\n' +
      '        sharingIntent,\n' +
      '        PackageManager.MATCH_DEFAULT_ONLY\n' +
      '      )\n' +
      '      resInfoList.forEach { resolveInfo ->\n' +
      '        val packageName = resolveInfo.activityInfo.packageName\n' +
      '        contentUris.forEach { uri ->\n' +
      '          context.grantUriPermission(packageName, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)\n' +
      '        }\n' +
      '      }\n' +
      '      val intent = Intent.createChooser(sharingIntent, params.dialogTitle)\n' +
      '      pendingPromise = promise\n' +
      '      appContext.throwingActivity.startActivityForResult(intent, REQUEST_CODE)\n' +
      '    } catch (e: InvalidArgumentException) {\n' +
      '      throw SharingInvalidArgsException(e.message, e)\n' +
      '    } catch (e: Exception) {\n' +
      '      throw SharingFailedException("Failed to share the file: ${e.message}", e)\n' +
      '    }\n' +
      '  }\n' +
      '\n' +
      '  private fun resolveMimeType(files: List<File>, declared: String?): String {\n' +
      '    if (declared != null) return declared\n' +
      '    val types = files\n' +
      '      .map { URLConnection.guessContentTypeFromName(it.name) }\n' +
      '      .filterNotNull()\n' +
      '      .distinct()\n' +
      '    return if (types.size == 1) types.single() else "*/*"\n' +
      '  }\n' +
      '\n' +
      '  private fun createMultiSharingIntent(uris: List<Uri>, mimeType: String?) =\n' +
      '    Intent(Intent.ACTION_SEND_MULTIPLE).apply {\n' +
      '      putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList<Uri>(uris))\n' +
      '      setTypeAndNormalize(mimeType)\n' +
      '      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)\n' +
      '    }\n' +
      '\n' +
      '  private fun createSharingIntent(uri: Uri, mimeType: String?) =\n' +
      '    Intent(Intent.ACTION_SEND).apply {\n' +
      '      putExtra(Intent.EXTRA_STREAM, uri)\n' +
      '      setTypeAndNormalize(mimeType)\n' +
      '      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)\n' +
      '    }\n' +
      '\n' +
      '  companion object {',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/src/Sharing.ts'),
    mark: SHARE_FILES,
    from:
      'export async function shareAsync(url: string, options: SharingOptions = {}): Promise<void> {\n' +
      '  if (!SharingNativeModule || !SharingNativeModule.shareAsync) {\n' +
      "    throw new UnavailabilityError('Sharing', 'shareAsync');\n" +
      '  }\n' +
      '  return await SharingNativeModule.shareAsync(url, options);\n' +
      '}',
    to:
      'export async function shareAsync(url: string, options: SharingOptions = {}): Promise<void> {\n' +
      '  if (!SharingNativeModule || !SharingNativeModule.shareAsync) {\n' +
      "    throw new UnavailabilityError('Sharing', 'shareAsync');\n" +
      '  }\n' +
      '  return await SharingNativeModule.shareAsync(url, options);\n' +
      '}\n' +
      '\n' +
      '/**\n' +
      ' * Opens action sheet to share several files at once.\n' +
      ' * @param urls Local file URLs to share.\n' +
      ' * @param options A map of share options.\n' +
      ' */\n' +
      'export async function shareFilesAsync(\n' +
      '  urls: string[],\n' +
      '  options: SharingOptions = {},\n' +
      '): Promise<void> {\n' +
      '  if (!SharingNativeModule || !SharingNativeModule.shareFilesAsync) {\n' +
      "    throw new UnavailabilityError('Sharing', 'shareFilesAsync');\n" +
      '  }\n' +
      '  return await SharingNativeModule.shareFilesAsync(urls, options);\n' +
      '}',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/src/SharingNativeModule.ts'),
    mark: SHARE_FILES_NATIVE_TYPES,
    from: '  shareAsync(url: string, options: SharingOptions): Promise<void>;',
    to:
      '  shareAsync(url: string, options: SharingOptions): Promise<void>;\n' +
      '  shareFilesAsync(urls: string[], options: SharingOptions): Promise<void>;',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/build/Sharing.js'),
    mark: SHARE_FILES,
    from:
      'export async function shareAsync(url, options = {}) {\n' +
      '    if (!SharingNativeModule || !SharingNativeModule.shareAsync) {\n' +
      "        throw new UnavailabilityError('Sharing', 'shareAsync');\n" +
      '    }\n' +
      '    return await SharingNativeModule.shareAsync(url, options);\n' +
      '}',
    to:
      'export async function shareAsync(url, options = {}) {\n' +
      '    if (!SharingNativeModule || !SharingNativeModule.shareAsync) {\n' +
      "        throw new UnavailabilityError('Sharing', 'shareAsync');\n" +
      '    }\n' +
      '    return await SharingNativeModule.shareAsync(url, options);\n' +
      '}\n' +
      'export async function shareFilesAsync(urls, options = {}) {\n' +
      '    if (!SharingNativeModule || !SharingNativeModule.shareFilesAsync) {\n' +
      "        throw new UnavailabilityError('Sharing', 'shareFilesAsync');\n" +
      '    }\n' +
      '    return await SharingNativeModule.shareFilesAsync(urls, options);\n' +
      '}',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/build/Sharing.d.ts'),
    mark: SHARE_FILES_TYPES,
    from: 'export declare function shareAsync(url: string, options?: SharingOptions): Promise<void>;',
    to:
      'export declare function shareAsync(url: string, options?: SharingOptions): Promise<void>;\n' +
      '/**\n' +
      ' * Opens action sheet to share several files at once.\n' +
      ' * @param urls Local file URLs to share.\n' +
      ' * @param options A map of share options.\n' +
      ' */\n' +
      'export declare function shareFilesAsync(urls: string[], options?: SharingOptions): Promise<void>;',
  },
  {
    file: resolve(root, 'node_modules/expo-sharing/build/SharingNativeModule.d.ts'),
    mark: SHARE_FILES_NATIVE_TYPES,
    from: '    shareAsync(url: string, options: SharingOptions): Promise<void>;',
    to:
      '    shareAsync(url: string, options: SharingOptions): Promise<void>;\n' +
      '    shareFilesAsync(urls: string[], options: SharingOptions): Promise<void>;',
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryExceptions.swift'),
    mark: STREAM_EXCEPTIONS,
    from: 'internal class SetAssetFavoriteFailedException: GenericException<Error?> {',
    to: `internal final class AssetStreamNotFoundException: GenericException<String> {
  override var reason: String {
    "Asset " + param + " was not found"
  }
}

internal final class AssetStreamFileException: GenericException<String> {
  override var reason: String {
    "Could not create stream file at " + param
  }
}

internal class SetAssetFavoriteFailedException: GenericException<Error?> {`,
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: STREAM_STATE,
    from: '  private var changeDelegate: PhotoLibraryObserver?',
    to: `  private var changeDelegate: PhotoLibraryObserver?
  private let streamLock = NSLock()
  private var streamHandles: [String: FileHandle] = [:]
  private var streamRequests: [String: PHAssetResourceDataRequestID] = [:]
  private var streamReceived: [String: Int] = [:]
  private var streamWriteFailed = Set<String>()`,
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: STREAM_EVENTS,
    from: '    Events("mediaLibraryDidChange", "assetProgress")',
    to: '    Events("mediaLibraryDidChange", "assetProgress", "assetStream")',
  },
  {
    file: resolve(root, 'node_modules/expo-media-library/ios/MediaLibraryModule.swift'),
    mark: STREAM_METHOD,
    from: '    AsyncFunction("getAssetInfoAsync") { (assetId: String?, options: AssetInfoOptions, promise: Promise) in',
    to: `    AsyncFunction("startAssetStreamAsync") { (assetId: String, fileName: String, promise: Promise) in
      if !checkPermissions(promise: promise) {
        return
      }
      guard let asset = getAssetBy(id: assetId) else {
        promise.reject(AssetStreamNotFoundException(assetId))
        return
      }
      let resources = PHAssetResource.assetResources(for: asset)
      let isVideo = asset.mediaType == .video
      let editedType: PHAssetResourceType = isVideo ? .fullSizeVideo : .fullSizePhoto
      let originalType: PHAssetResourceType = isVideo ? .video : .photo
      guard let resource = resources.first(where: { $0.type == editedType })
        ?? resources.first(where: { $0.type == originalType })
        ?? resources.first else {
        promise.reject(AssetStreamNotFoundException(assetId))
        return
      }
      guard let cacheDirectory = self.appContext?.config.cacheDirectory else {
        promise.reject(AssetStreamFileException("no cache directory"))
        return
      }
      let directory = cacheDirectory.appendingPathComponent("asset-streams", isDirectory: true)
      do {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      } catch {
        promise.reject(AssetStreamFileException(directory.path))
        return
      }
      let streamId = UUID().uuidString
      let ext = (fileName as NSString).pathExtension
      let name = ext.isEmpty ? streamId : streamId + "." + ext
      let url = directory.appendingPathComponent(name)
      guard FileManager.default.createFile(atPath: url.path, contents: nil),
        let handle = try? FileHandle(forWritingTo: url) else {
        promise.reject(AssetStreamFileException(url.path))
        return
      }
      let options = PHAssetResourceRequestOptions()
      options.isNetworkAccessAllowed = true
      options.progressHandler = { progress in
        self.sendEvent("assetProgress", ["id": asset.localIdentifier, "progress": progress])
      }
      self.streamLock.lock()
      self.streamHandles[streamId] = handle
      self.streamReceived[streamId] = 0
      self.streamLock.unlock()
      let requestId = PHAssetResourceManager.default().requestData(
        for: resource,
        options: options,
        dataReceivedHandler: { data in
          do {
            try handle.write(contentsOf: data)
          } catch {
            self.streamLock.lock()
            self.streamWriteFailed.insert(streamId)
            self.streamLock.unlock()
            return
          }
          self.streamLock.lock()
          let received = (self.streamReceived[streamId] ?? 0) + data.count
          self.streamReceived[streamId] = received
          self.streamLock.unlock()
          self.sendEvent("assetStream", [
            "id": streamId,
            "receivedBytes": received,
            "done": false,
            "error": ""
          ])
        },
        completionHandler: { error in
          try? handle.close()
          self.streamLock.lock()
          self.streamHandles.removeValue(forKey: streamId)
          self.streamRequests.removeValue(forKey: streamId)
          let received = self.streamReceived[streamId] ?? 0
          let writeFailed = self.streamWriteFailed.remove(streamId) != nil
          self.streamLock.unlock()
          let message = writeFailed
            ? "could not write the asset stream to disk"
            : (error?.localizedDescription ?? "")
          self.sendEvent("assetStream", [
            "id": streamId,
            "receivedBytes": received,
            "done": true,
            "error": message
          ])
        }
      )
      self.streamLock.lock()
      self.streamRequests[streamId] = requestId
      self.streamLock.unlock()
      promise.resolve(["id": streamId, "uri": url.absoluteString])
    }

    Function("cancelAssetStream") { (streamId: String) in
      self.streamLock.lock()
      let requestId = self.streamRequests.removeValue(forKey: streamId)
      let handle = self.streamHandles.removeValue(forKey: streamId)
      self.streamReceived.removeValue(forKey: streamId)
      self.streamLock.unlock()
      if let requestId {
        PHAssetResourceManager.default().cancelDataRequest(requestId)
      }
      try? handle?.close()
    }

    AsyncFunction("getAssetInfoAsync") { (assetId: String?, options: AssetInfoOptions, promise: Promise) in`,
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/Utils/URL+MediaLibraryAssets.swift'),
    mark: VIDEO_STREAM,
    from:
      '    let options = PHVideoRequestOptions()\n' +
      '    options.isNetworkAccessAllowed = true // Allow downloading from iCloud if needed',
    to:
      '    let options = PHVideoRequestOptions()\n' +
      '    options.isNetworkAccessAllowed = true // Allow downloading from iCloud if needed\n' +
      '    options.deliveryMode = .mediumQualityFormat',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_OPTIONAL,
    from: 'class VideoPlayerItem: AVPlayerItem {\n  let urlAsset: VideoAsset',
    to: 'class VideoPlayerItem: AVPlayerItem {\n  let urlAsset: VideoAsset?',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_SUPER,
    from: '    super.init(asset: urlAsset, automaticallyLoadedAssetKeys: nil)',
    to: '    super.init(asset: asset, automaticallyLoadedAssetKeys: nil)',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_SUPER_SECOND,
    from: '    super.init(asset: urlAsset, automaticallyLoadedAssetKeys: nil)',
    to: '    super.init(asset: asset, automaticallyLoadedAssetKeys: nil)',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_PHOTO_INIT,
    from: '  deinit {\n    tracksLoadingTask?.cancel()\n  }',
    to: `  @VideoLoadingActor
  init?(videoSource: VideoSource, photoLibraryPlayerItem: AVPlayerItem) async throws {
    self.videoSource = videoSource
    self.urlAsset = nil
    self.isHls = false
    super.init(asset: photoLibraryPlayerItem.asset, automaticallyLoadedAssetKeys: nil)
    try Task.checkCancellation()
    self.createTracksLoadingTask()
  }

  deinit {
    tracksLoadingTask?.cancel()
  }`,
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_TRACKS,
    from: `      let mainUrl = urlAsset.effectivePlaybackURL

      var tracks: [VideoTrack] = []
      if let assetTracks = try? await urlAsset.loadTracks(withMediaType: .video) {
        for avAssetTrack in assetTracks {
          tracks.append(await VideoTrack.from(assetTrack: avAssetTrack))
        }
      }

      guard isHls else {
        return tracks
      }

      let hlsTracks = await loadHlsTracks(mainUrl: mainUrl)`,
    to: `      let asset: AVAsset = urlAsset ?? self.asset

      var tracks: [VideoTrack] = []
      if let assetTracks = try? await asset.loadTracks(withMediaType: .video) {
        for avAssetTrack in assetTracks {
          tracks.append(await VideoTrack.from(assetTrack: avAssetTrack))
        }
      }

      guard isHls, let urlAsset else {
        return tracks
      }

      let hlsTracks = await loadHlsTracks(mainUrl: urlAsset.effectivePlaybackURL)`,
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_HLS,
    from: '  private func loadModernHlsTracks(mainUrl: URL) async -> [VideoTrack] {\n    guard let variants = try? await urlAsset.load(.variants) else {',
    to: '  private func loadModernHlsTracks(mainUrl: URL) async -> [VideoTrack] {\n    guard let urlAsset, let variants = try? await urlAsset.load(.variants) else {',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerItem.swift'),
    mark: VIDEO_ITEM_HLS_LEGACY,
    from: '  private func fetchHlsVideoTracks() async throws -> [VideoTrack] {\n    let uri = urlAsset.effectivePlaybackURL',
    to:
      '  private func fetchHlsVideoTracks() async throws -> [VideoTrack] {\n' +
      '    guard let urlAsset else {\n' +
      '      return []\n' +
      '    }\n' +
      '    let uri = urlAsset.effectivePlaybackURL',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/Utils/URL+MediaLibraryAssets.swift'),
    mark: VIDEO_PLAYER_REQUEST,
    from: 'internal extension URL {',
    to: `extension URL {
  func requestPhotoLibraryPlayerItem() async throws -> AVPlayerItem {
    let localIdentifier = absoluteString.replacingOccurrences(of: "ph://", with: "")
    let fetchResult = PHAsset.fetchAssets(withLocalIdentifiers: [localIdentifier], options: nil)
    guard let phAsset = fetchResult.firstObject else {
      throw PlayerItemLoadException("The provided URL: " + self.absoluteString + ", is not a valid PHAsset URL")
    }
    let options = PHVideoRequestOptions()
    options.isNetworkAccessAllowed = true
    options.deliveryMode = .mediumQualityFormat
    return try await withCheckedThrowingContinuation { continuation in
      PHImageManager.default().requestPlayerItem(forVideo: phAsset, options: options) { item, info in
        if let item {
          continuation.resume(returning: item)
          return
        }
        let message = (info?[PHImageErrorKey] as? Error)?.localizedDescription ?? "no player item"
        continuation.resume(throwing: PlayerItemLoadException("Failed to request a player item for " + self.absoluteString + ": " + message))
      }
    }
  }
}

internal extension URL {`,
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoSourceLoader.swift'),
    mark: VIDEO_SOURCE_PHOTO,
    from: '      var safeUrl: URL?\n      var resolutionError: Error?',
    to: `      if url.isPHAssetUrl {
        let playerItem = try await url.requestPhotoLibraryPlayerItem()
        try Task.checkCancellation()
        let wrapper = try await VideoPlayerItem(videoSource: videoSource, photoLibraryPlayerItem: playerItem)
        try Task.checkCancellation()
        return LoadingResult(value: wrapper, isCancelled: false)
      }

      var safeUrl: URL?
      var resolutionError: Error?`,
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoSourceLoader.swift'),
    mark: VIDEO_SOURCE_ERROR,
    from: '        playerItem?.urlAsset.transportError = resolutionError',
    to: '        playerItem?.urlAsset?.transportError = resolutionError',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayer.swift'),
    mark: VIDEO_KEYS,
    from:
      '    if let drm = videoSource.drm {\n' +
      '      try drm.type.assertIsSupported()\n' +
      '      contentKeyManager.addContentKeyRequest(videoSource: videoSource, asset: playerItem.urlAsset)\n' +
      '    }',
    to:
      '    if let drm = videoSource.drm, let urlAsset = playerItem.urlAsset {\n' +
      '      try drm.type.assertIsSupported()\n' +
      '      contentKeyManager.addContentKeyRequest(videoSource: videoSource, asset: urlAsset)\n' +
      '    }',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayer.swift'),
    mark: VIDEO_KEYS_ASYNC,
    from:
      '    if let drm = videoSource.drm {\n' +
      '      try drm.type.assertIsSupported()\n' +
      '      self.contentKeyManager.addContentKeyRequest(videoSource: videoSource, asset: playerItem.urlAsset)\n' +
      '    }',
    to:
      '    if let drm = videoSource.drm, let urlAsset = playerItem.urlAsset {\n' +
      '      try drm.type.assertIsSupported()\n' +
      '      self.contentKeyManager.addContentKeyRequest(videoSource: videoSource, asset: urlAsset)\n' +
      '    }',
  },
  {
    file: resolve(root, 'node_modules/expo-video/ios/VideoPlayerObserver.swift'),
    mark: VIDEO_OBSERVER_ERROR,
    from: 'let playerItemError = (playerItem as? VideoPlayerItem)?.urlAsset.transportError ?? playerItem.error ?? error',
    to: 'let playerItemError = (playerItem as? VideoPlayerItem)?.urlAsset?.transportError ?? playerItem.error ?? error',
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
