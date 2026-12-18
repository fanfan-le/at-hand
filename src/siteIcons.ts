import { api } from "./api";
import type { QuickItem } from "./types";

const cacheKey = "at-hand-site-icons-v2";
const preference = "at-hand-auto-site-icons";
type Icon = { png: string; time: number };
const pending = new Map<string, Promise<boolean>>();
const retryAfter = new Map<string, number>();
const listeners = new Set<() => void>();

// Keep the scheme and port separate for intranet services hosted at a shared address.
export function siteOrigin(value: string) {
  try {
    const url = new URL(value.trim());
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.origin;
  } catch { /* Unrecognised legacy values still use the globe. */ }
  return "";
}

// Separate applications sharing a host. Queries and client-side routes stay in the bookmark only.
export function sitePage(value: string) {
  const origin = siteOrigin(value);
  if (!origin) return "";
  const path = new URL(value.trim()).pathname;
  return path === "/" ? origin : origin + path;
}

// Preserve full links as entered and supply HTTPS for bare domain names or IP addresses.
export function websiteAddress(input: string) {
  const text = input.trim();
  if (!text || /[\s\\]/.test(text)) return "";
  const explicit = /^https?:\/\//i.test(text);
  const address = explicit ? text : "https://" + text;
  const origin = siteOrigin(address);
  if (!origin) return "";
  const host = new URL(origin).hostname;
  if (!explicit && !host.includes(".") && !host.startsWith("[") && host !== "localhost") return "";
  return address;
}

// Only render raster thumbnails generated locally, never URLs from an imported backup.
function readCache(): Map<string, Icon> {
  try {
    const rows: [string, Icon][] = JSON.parse(localStorage.getItem(cacheKey) || "[]");
    return new Map(rows.slice(-128).filter(([page, icon]) =>
      !!page && sitePage(page) === page && Number.isFinite(icon.time) &&
      /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(icon.png)));
  } catch { return new Map(); }
}
const cache = readCache();
export const cachedIcon = (page: string) => cache.get(page)?.png;
export function subscribeIcons(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function autoSiteIcons() {
  try { return localStorage.getItem(preference) !== "off"; } catch { return false; }
}

export function setAutoSiteIcons(enabled: boolean) {
  try { localStorage.setItem(preference, enabled ? "on" : "off"); } catch { /* Storage unavailable. */ }
}

// Decode through an image element, never insert remote markup. Cache a static 2x thumbnail.
async function thumbnail(bytes: ArrayBuffer) {
  const first = new Uint8Array(bytes)[0];
  const type = first === 0 ? "image/x-icon" : first === 137 ? "image/png"
    : first === 255 ? "image/jpeg" : first === 71 ? "image/gif" : first === 82 ? "image/webp" : "image/svg+xml";
  const objectUrl = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 44;
    const ctx = canvas.getContext("2d");
    if (!ctx || !image.naturalWidth || !image.naturalHeight) throw Error("图标不可用");
    const scale = 44 / Math.max(image.naturalWidth, image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.drawImage(image, (44 - w) / 2, (44 - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// Previews are transient. Only a successful save may persist the thumbnail.
export function previewWebsite(value: string, savedId?: string) {
  const page = sitePage(value);
  if (!page) return { page, title: Promise.resolve(""), icon: Promise.resolve("") };
  let settle!: (value: string) => void;
  const title = new Promise<string>((resolve) => { settle = resolve; });
  const icon = api.previewWebsite(page, settle, savedId)
    .then((bytes) => bytes.byteLength ? thumbnail(bytes) : "")
    .catch(() => "")
    .finally(() => settle(""));
  return { page, title, icon };
}

export type WebsitePreview = ReturnType<typeof previewWebsite>;

// Rendering a list stays offline. Reuse the in-flight preview instead of downloading twice.
export function loadSiteIcon(item: Pick<QuickItem, "kind" | "value" | "id">, refresh = false, preview?: WebsitePreview): Promise<boolean> {
  const page = item.kind === "url" && sitePage(item.value);
  if (!page || !item.id || (!refresh && !autoSiteIcons())) return Promise.resolve(false);
  const existing = pending.get(page);
  if (existing) return existing;
  const expires = (cache.get(page)?.time ?? 0) + 7 * 86400000;
  const prepared = preview?.page === page ? preview.icon : undefined;
  if (!prepared && !refresh && (expires > Date.now() || (retryAfter.get(page) ?? 0) > Date.now())) {
    return Promise.resolve(cache.has(page));
  }
  const request = (prepared ?? previewWebsite(page, item.id).icon).then((png) => {
    if (!png) throw Error("图标不可用");
    cache.delete(page);
    cache.set(page, { png, time: Date.now() });
    if (cache.size > 128) cache.delete(cache.keys().next().value!);
    retryAfter.delete(page);
    try { localStorage.setItem(cacheKey, JSON.stringify([...cache])); } catch { /* Keep the session cache. */ }
    listeners.forEach((listener) => listener());
    return true;
  }).catch(() => {
    // Offline or certificate failures must not erase a working icon or block opening a site.
    if (retryAfter.size >= 128) retryAfter.clear();
    retryAfter.set(page, Date.now() + 15 * 60000);
    return false;
  }).finally(() => { pending.delete(page); });
  pending.set(page, request);
  return request;
}

type SavedSite = [id: string, value: string, title: string];

// A label that differs from the address may be a user's alias. Never replace it in the background.
function placeholder([, value, title]: SavedSite) {
  const url = new URL(value);
  return !title.trim() || title.trim() === value.trim() ||
    [url.hostname, url.host].includes(title.trim().toLowerCase());
}

// Refresh older bookmarks in pairs without changing the search, selection, or usage order.
export async function backfillSites(updated: (item: SavedSite, name: string) => void) {
  if (!autoSiteIcons()) return;
  const groups = new Map<string, SavedSite[]>();
  for (const row of await api.savedSites()) {
    const page = sitePage(row[1]);
    if (!page) continue;
    const group = groups.get(page) ?? [];
    group.push(row);
    groups.set(page, group);
  }
  const pages = groups.entries();
  const worker = async () => {
    for (const [page, rows] of pages) {
      if (!autoSiteIcons()) return;
      const missing = rows.filter(placeholder);
      if (pending.has(page) || (retryAfter.get(page) ?? 0) > Date.now()) continue;
      if (!missing.length && (cache.get(page)?.time ?? 0) + 7 * 86400000 > Date.now()) continue;
      const [id, value] = rows[0];
      const result = previewWebsite(page, id);
      const download = loadSiteIcon({ id, value, kind: "url" }, false, result);
      const name = await result.title;
      for (const row of missing) {
        if (!autoSiteIcons()) return;
        if (name && name !== row[2] && await api.fillSiteTitle(...row, name).catch(() => false)) {
          updated(row, name);
        }
      }
      await download;
    }
  };
  await Promise.all([worker(), worker()]);
}
