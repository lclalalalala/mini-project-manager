const SAFE_ARTIFACT_PROTOCOLS = new Set(["http:", "https:", "file:", "mailto:"]);
const WINDOWS_ABSOLUTE_PATH = /^[a-z]:[\\/]/i;

export function isSafeArtifactUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const url = value.trim();
  if (!url || url.length > 2_000 || /[\u0000-\u001f\u007f]/.test(url)) return false;
  if (WINDOWS_ABSOLUTE_PATH.test(url)) return true;
  const scheme = url.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  if (!scheme) return true;
  return SAFE_ARTIFACT_PROTOCOLS.has(`${scheme}:`);
}

export function artifactHref(value: string): string {
  const url = value.trim();
  if (WINDOWS_ABSOLUTE_PATH.test(url)) {
    return `file:///${url.replaceAll("\\", "/")}`;
  }
  return url;
}
