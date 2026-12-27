# Announcements

`notices.json` is served next to the HiBako web app. The app fetches it (no login, no cookies) at most every few hours and shows what is active, so changing it never needs an app release.

```json
{
  "v": 1,
  "minVersion": "2.3.0",
  "items": [
    {
      "id": "2027-01-welcome",
      "type": "notice",
      "level": "toast",
      "from": "2027-01-01T00:00:00Z",
      "until": "2027-02-01T00:00:00Z",
      "minVersion": "2.3.0",
      "maxVersion": "2.9.9",
      "show": { "at": "start", "max": 1, "every": "1d" },
      "title": { "en": "Title", "zh": "标题", "ja": "…", "ko": "…" },
      "body": { "en": "Markdown **body**", "zh": "Markdown 正文" }
    }
  ]
}
```

- `id`: unique, `[A-Za-z0-9._-]`, up to 64 chars.
- `type`: `notice` (default) or `promo`. `level`: `silent` (dot only, never pops), `toast` (default) or `modal` (centered box).
- `show` decides when, how often and how many times an item pops up. Everything is optional; the app applies no other limit.
  - `at`: `"start"` (after a cold start; default), `"shelf"` (each time the shelf opens; default for `modal`) or `"idle"` (nothing pressed, scrolled or played for a while; it stays until the user is back).
  - `after`: for `"idle"`, how long that while is (default `"10m"`).
  - `max`: total pops per device, `0` = unlimited (default `1`).
  - `every`: minimum gap between two pops (default none). Durations are seconds or `"90s"` `"30m"` `"12h"` `"3d"`.
- `from` / `until`: ISO dates; the item is hidden outside the window. `minVersion` / `maxVersion` (item) limit it to app versions.
- Top-level `minVersion`: forced update. App versions below it reload into the new version without asking as soon as it has downloaded (running imports, exports and backups finish first). Use it only for urgent fixes.
- `title` (max 120 chars) is required in at least one language; `body` (max 4000 chars) is Markdown. Missing languages fall back to `en`, then `zh`.
- Limits: at most 20 items, the file at most 64 KB. HTML, images and non-http(s) links in bodies are not rendered.
