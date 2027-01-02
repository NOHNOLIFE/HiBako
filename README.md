<div align="center">

<img src="public/icons/icon.svg" width="96" alt="HiBako">

## One reader for your local manga, images, videos, ASMR and text

**More immersive than any reader you have used before**<br>
Zero setup, nothing to deploy · No download · Free and open source

[![Get started](media/start-en.svg)](https://www.hibako.app/)
[![Discord](https://img.shields.io/badge/Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/kfCtHuX8Bm)
[![X @HiBako_X](https://img.shields.io/badge/Follow-333333?style=for-the-badge&logo=x&logoColor=white)](https://x.com/HiBako_X)

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

[Features](#-features) · [Getting started](#-getting-started) · [Feedback](#-feedback-and-community) · [Privacy](#-privacy-and-security) · [Run locally](#-run-locally) · [License](#-license)

[![HiBako promo image](media/promo-en.png)](https://www.hibako.app/)

**Great for works you bought and downloaded from DLsite, FANBOX, Fantia, BOOTH, Patreon and similar platforms, and for huge AI-generated doujin image packs and videos.**<br>
Drop in manga, CG variation sets, short clips and ASMR, and enjoy them all in one reader. ZIP / CBZ archives open directly; extract RAR / 7z files first.

<sub>HiBako is not affiliated with these platforms, does not download content, and cannot open DRM-protected files.</sub>

</div>

## ✨ Features

<table>
  <tr>
    <td width="33%" valign="top"><b>📚 All your media in one place</b><br><br>Manga, webtoons, image sets, videos, music / ASMR, novels and PDFs share one reading flow. Drop in a folder or archive (ZIP / CBZ) and start; no more switching between apps.</td>
    <td width="33%" valign="top"><b>🔖 One set of bookmarks</b><br><br>Every file uses the same bookmark system: the exact spot in a long strip, the exact second of a video or track. No more hunting for the best moments in your manga, ASMR and videos.</td>
    <td width="33%" valign="top"><b>🤖 Tuned for AI-generated doujin</b><br><br>Preview at top speed and jump straight to what interests you instead of paging through endless images. Short clips play back to back: flick through them like TikTok, or join them in one click and watch them as one long video.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><b>💖 Favorite parts, one book</b><br><br>Pick a few pages, a short video clip or a stretch of ASMR from different works in one click and gather them into your own collection, with no extra disk space used.</td>
    <td width="33%" valign="top"><b>🪟 As many windows as you like</b><br><br>Open several independent windows at once: read manga, listen to ASMR and play a video without one disturbing another.</td>
    <td width="33%" valign="top"><b>⚡ Smooth with huge libraries</b><br><br>Files are read and decoded on demand, so packs of 10,000+ images stay just as smooth on a hard drive.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><b>🎮 Control it your way</b><br><br>Drag and glide with the mouse, or use the left-hand or right-hand key set. Turn on auto-scroll and continuous play to go fully hands-free.</td>
    <td width="33%" valign="top"><b>📱 Touch-friendly, mobile too</b><br><br>Dedicated touch gestures. Pair it with a remote desktop or virtual display app for smooth use on tablets and phones.</td>
    <td width="33%" valign="top"><b>📂 Light organizing, files untouched</b><br><br>Keep track of what you want to read with shelves, manual tags, ratings and play lists. Organizing happens only inside the app; the files on your disk are not changed. If files move, link them again to get your bookmarks and progress back. App data is backed up automatically.</td>
  </tr>
</table>

<p align="center">See the full interactive demo and guide at <a href="https://www.hibako.app/"><b>www.hibako.app</b></a></p>

## 🚀 Getting started

1. **Open the page**: visit **[web.hibako.app](https://web.hibako.app/)** in the latest desktop **Chrome** or **Edge**.
2. **Install it as an app (optional)**: click *Install HiBako* on the first screen, or the install icon at the right end of the address bar, to get a separate window and offline use.
3. **Drop in your files**: click *Add*, or drag folders, archives, images, videos or audio straight into the window.

> [!TIP]
> **There is nothing to download or install from this repository.** It holds the source code, and the live version is built directly from it.

## 💬 Feedback and community

| Channel | Best for |
| :-- | :-- |
| **[Discord](https://discord.gg/kfCtHuX8Bm)** · **[X (@HiBako_X)](https://x.com/HiBako_X)** | General discussion, bug reports and update news |
| **[GitHub Issues](https://github.com/NOHNOLIFE/HiBako/issues)** | Technical issues and feedback on the code (please hide any sensitive covers or file names before uploading screenshots) |

## 🔒 Privacy and security

**Your files, titles and reading history stay on your device and are never uploaded.**

- **Anonymous statistics**: on by default to help improve the app, and sent at most once a day per device. You can turn off *Anonymous statistics* in Settings at any time.
- **What is sent**: app version, language, system / browser version, country, whether it is installed, whether touch is available, the week you started using it, the referring site on your first visit, and your rounded weekly hours of use.
- **Never included**: anything you view, device identifiers or IP addresses.
- **Exceptions**: Cloudflare’s basic visit counts are not affected by that switch. Copies you run locally send no statistics to the outside.

## 🔧 Run locally

For everyday reading, use the online version. To review the code, verify the build or run your own local copy:

```bash
npm install
npm run dev    # local development preview (http://127.0.0.1:4175/)
npm run build  # write the build output to build/
```

> [!NOTE]
> Installing, offline use and local file access need a secure context (HTTPS or localhost), so opening `index.html` by double-clicking it does not work.

## 📄 License

HiBako is open source under the **[GNU AGPL-3.0](LICENSE)**, with a few additional terms in [NOTICE.md](NOTICE.md).

- ✅ **You may**: use, study, modify and share it, including commercially.
- 📖 **If you share a modified version or run one as an online service**: publish its complete source code under the same license.
- 🏷️ **Modified versions**: use your own name and icon, and keep the credit “Based on HiBako by NOHNOLIFE” with a link to this repository.
- 💡 To keep HiBako lightweight and its quality consistent, pull requests are not accepted for now; otherwise it could quickly balloon into a behemoth. Thank you for understanding. Bug reports and suggestions are always welcome.

Third-party notices are in `THIRD-PARTY-NOTICES.txt` in the build output.

---

<details>
<summary>Keywords</summary>

#漫画阅读器 #本子阅读器 #同人志阅读器 #条漫阅读器 #韩漫阅读器 #本地漫画阅读器 #离线漫画阅读器 #看图软件 #PWA漫画阅读器 #漫畫閱讀器 #同人誌閱讀器 #漫画ビューア #同人誌ビューア #漫画リーダー #縦読み漫画 #만화뷰어 #웹툰뷰어 #manga-reader #comic-reader #webtoon-reader #doujinshi-reader #local-manga-reader #DLsite #FANBOX #Fantia #BOOTH

</details>
