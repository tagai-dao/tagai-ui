// The pinned IDE parses synchronous native formats; Electron 45 exposes
// ClipboardItems. Only materialize native file representations, never ordinary
// text or image data. An empty result lets the IDE invoke native paste.
export async function studioClipboardPaths(
  clipboard,
  parsePaths,
  platform = process.platform,
) {
  const formats = [
    ...(platform === "darwin" ? ["NSFilenamesPboardType"] : []),
    ...(platform === "win32" ? ["CF_HDROP"] : []),
    "public.file-url",
    "text/uri-list",
    "x-special/gnome-copied-files",
  ];
  const paths = new Set();
  for (const item of await clipboard.read()) {
    for (const format of formats) {
      const type = item.types.find(
        (t) =>
          t === format ||
          t === 'electron application/osclipboard;format="' + format + '"',
      );
      if (!type) continue;
      const blob = await item.getType(type);
      const bytes = Buffer.from(await blob.arrayBuffer());
      const parsed = await parsePaths(
        {
          availableFormats: () => [format],
          readBuffer: () => bytes,
        },
        platform,
      );
      for (const path of parsed) paths.add(path);
      if (parsed.length) break;
    }
  }
  return [...paths];
}
