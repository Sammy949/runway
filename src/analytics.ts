// Optional page analytics (Umami). Both values come from the build environment and are set only on the
// production site, so local dev, previews and forks load nothing.
export function loadAnalytics(): void {
  const src = import.meta.env.VITE_UMAMI_SCRIPT_URL as string | undefined;
  const id = import.meta.env.VITE_UMAMI_WEBSITE_ID as string | undefined;
  if (!src || !id) return;
  const s = document.createElement("script");
  s.defer = true;
  s.src = src;
  s.dataset.websiteId = id;
  document.head.appendChild(s);
}
