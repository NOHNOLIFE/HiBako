<div align="center">

<img src="public/icons/192.png" width="88" alt="HiBako">

# HiBako

**A local manga & webtoon reader that runs in your browser.**<br>
Handles huge libraries, works offline, and never uploads your files.

**English** · [简体中文](README.zh-CN.md)

#漫画阅读器 #本子阅读器 #同人志阅读器 #条漫阅读器<br>
#漫画ビューア #同人誌ビューア #漫画リーダー #만화뷰어 #웹툰뷰어<br>
#manga-reader #comic-reader #webtoon-reader

### [▶ Open HiBako](https://web.hibako.app/)

</div>

> [!IMPORTANT]
> **There is nothing to download or install from this repository.** HiBako is a web app: open the link above in Chrome or Edge and start reading. If you want it as a desktop app, use the browser's own *Install* button. It then gets its own window, works offline and updates itself. The files here are the source code, needed only if you want to develop HiBako.

## Showcase

<!-- Screenshots, GIFs or demo videos go here. -->

*Screenshots and a demo video are coming soon.*

## Features

- **Open anything local**: pick or drag in folders and loose images. Every folder that directly contains images, videos, audio or documents becomes a book.
- **Reading layouts**: paged reading groups adjacent images that fit, including long images that scroll independently. Continuous reading offers Auto, Fit width and Actual size.
- **Screens and images**: click either half, press Page Up / Page Down or Shift+W/S to turn a full screen. The wheel turns screens in paged mode and scrolls vertically in continuous mode. Drag a long image, click its arrows or use Shift+A/D to move within it. Hold either Shift combination to repeat.
- **Directions and books**: WASD and the arrow keys move within the image when possible. Press again at an edge to leave, or drag past the edge and release. Hold W or pull down at the start for the previous book; hold S or pull up at the end for the next. Holding a direction scrolls at three times the auto-scroll speed. Press and hold the page or picture during playback or auto-scroll to speed up for as long as you hold (3x for scrolling and video, 2x for audio). Holding A/D seeks the focused audio or video, and otherwise turns screens repeatedly. Space and Enter do the same, one for each hand.
- **Navigation**: select a file in Content preview or hover over the reading bar to see where a click will take you, including within long images. The bar estimates reading length rather than counting screens. Each book remembers its own position.
- **Video and audio**: videos and audio the browser can play appear in book order alongside images, with media controls in **⋯** on the bottom bar, background play that carries on while you read or switch books, a player mode with the picture and the play list (hold W/S or drag the picture up or down for the previous or next track), one volume for the whole app, and optional video autoplay. Old audio tracks the browser cannot decode (AC-3, E-AC-3, DTS) in MKV / MP4 / MOV videos are handled automatically: the picture plays as usual while a decoder module, loaded on demand, decodes the sound as a stream and keeps it in sync (the module needs a network connection the first time it is used and works offline afterwards; the pitch follows the playback speed when it is not 1x); videos without an audio track, or whose audio the browser plays natively, never load it.
- **Documents**: PDF, text and Markdown files open in the same window's text reader, with bookmarks, remembered positions, auto-scroll and file lists. Hold W/S to scroll, keep holding at either end or drag past it to switch documents; hold A/D to turn screens repeatedly.
- **Add as one book**: a series stored as several folders (one per volume, say) can be joined into a single book and read straight through.
- **Collections**: gather images, videos, audio and documents, or a time range of a recording, from any of your books into one book; it only refers to them, copies no files, and you arrange its page order by hand. Select scattered files in the right sidebar, press the heart key for a run of pages (once at the start, once at the end), or add just the file you are on.
- **Built for long strips**: each book is one continuous vertical strip with no snapping at image borders, so tall webtoon pages read naturally, and even a book of tens of thousands of pages scrolls all the way to its end.
- **Fast with big libraries**: only visible pages are created and decoded, behind a small read queue. Thousands of images on a spinning hard drive stay responsive. Loading always shows: a page whose image is still being read shows a "Loading" spinner (it appears after about 0.3 s, so fast loads don't flicker), and when opening a book (picking one, switching books, or reopening the last one at start-up) takes more than about 0.3 s to show the first screen, a box over the reading area shows the title and the current step (opening the archive / reading pages); **Cancel** or `Esc` goes back to the previous book (or the shelf if there was none), and the box goes away once the pages show or fail to load. It stays on top even with the shelf or another dialog open.
- **Content preview**: tap the right edge to open the grid, pin it beside the page, or drag it inward for a full-screen preview. Select a tile to go to that file. Long images open at the beginning; use the reading bar to jump to a specific part.
- **Shelf and library**: the library is every book that isn't archived; the shelf is this window's list of what you are reading (a temporary shelf, which you can also save as a named shelf and switch to with one click). Archive books you don't plan to read for now; a book can be in the library and on several shelves at once. Both show covers by default; actions appear when you hover a cover or select it with the arrow keys. Every picture list (shelf covers, bookmark dock and panel, full-screen bookmarks, content preview, full-screen preview) follows one tile layout: type icon at the bottom right, bookmark count / page number / rating at the bottom left, the name along the bottom, action buttons at the top right on hover, the multi-select tick at the top left; hover is a white ring, current (the book you are reading, the reading position, the nearest bookmark) an accent ring, multi-select a blue tint with a tick. Selected books can be put on or taken off the shelf, archived, deleted or added to a play list or file list in one go.
- **Touch and remote control**: touch, pen and mouse share the same gestures. Tap to click; hold to see a tip, menu or item buttons without running anything; hold and move to drag; tap with two fingers to right-click, which also opens the bookmark and collect panel during playback. When controlling the PC from a phone or tablet, choose **touch mode** in the remote app, not mouse mode. If everything looks too small, zoom in from the `⋮` menu of the window (`…` in Edge); the browser remembers it, so set it back when you return to the PC. On a virtual display, you can raise its scale in Windows display settings instead, and other screens are not affected.
- **List display and order**: the library, bookmarks, content preview, play list and file list can each switch between whole image, fill, masonry, mixed list and text list, in a standard or compact size. Right-click selects items, Shift+right-click selects a run, and a group's title selects the whole group. Press and hold an item, then drag, to reorder it (shelf, library, play list, file list and the preview of a collection); on a touch screen, a two-finger tap selects.
- **Search, filters and presets**: filter by title, path, tags, page count, rating, whether a book has bookmarks, reading status (never opened / opened / in progress / finished) or which file types it contains (images / videos / audio), and save the search and filters you use often as search presets.
- **Tags**: add your own tags to any book, with suggestions from the tags you already use. Each tag gets its own colour, and you can filter by clicking a tag or typing `#tag` in the search box.
- **Bookmarks**: press and hold `F` (or `\`) to bookmark the current spot, or `Shift+F` at the start and end of a range to add it to a collection; this works in the player too. Bookmarks are listed as small pictures of the page, because nobody remembers file names, and thumbnails show which pages have them.
- **Ratings**: press `V` to rate the book you are reading, or the one selected in the library. Left and right change it by 1, up and down by 0.5, a digit sets it at once (`0` is 10); it is saved when you stop, and Esc leaves it as it was.
- **Sorting**: by file name or modification time (either direction), or shuffle. Set a default or override it per book.
- **Picks up where you left off** in every book (short items and finished ones start over), and refreshes folders to pick up added or removed files.
- **Pick up where you left off**: HiBako reopens the last shelf, library view, reader, player or document. The player resumes paused.
- **Nothing is lost when files move**: if all sources for a book are missing or need permission, select the book in *Missing* or restore several books at once. Covers, tags, bookmarks and reading positions are kept.
- **Backup**: automatic backups to the storage location (which can be a folder you choose) after changes, and export of all app data to one file to import on another computer. With automatic backups on, choose *Clear without backup* or *Back up and clear*. The latter only clears the library if the backup succeeds.
- **Installable and offline**: install it as an app. After the first load it runs without a network connection.
- **Four languages**: English, 中文, 日本語 and 한국어, chosen automatically from your browser settings.

## Getting started

1. Open **https://web.hibako.app/** in the latest desktop **Chrome** or **Edge**.
2. *(Optional)* Install it: click *Install HiBako* on the first screen (also in Settings later), or the install icon at the right end of the address bar. It opens in its own window, can be pinned to the taskbar and works offline.
3. Click **Add** and pick a folder, or drop images, videos or audio into the window.

New versions arrive automatically. There is nothing to download, unzip or set up.

Open windows keep the version they started with. A new version downloads quietly in the background and applies the next time all HiBako windows are closed and reopened. If a new version is found right as you open HiBako, it shows *Updating…* and switches over by itself, for at most ten seconds; on a slow connection you carry on with the current version and get the new one next time. Only if windows stay open for three days does a *new version is ready* notice appear: *Refresh now* moves all open windows to the new version, and closing the notice puts it off for another three days. You can also refresh at any time from *What's new*. A few urgent fixes reload the windows as soon as they have downloaded, after any running import, export or backup has finished. A short notice at the top shows the new version number after an update. If the download fails or you are offline, the current version keeps running.

### Privacy

Your files, titles and reading history stay on your device. The online version sends anonymous visit data at most once a day per device: app version, language, system and browser version, country, whether it is installed, whether touch is available and the week you started using it, plus the referring site on your first visit and, once a week, your total hours of use rounded to half an hour, never what you viewed. There is no device identifier, and IP addresses are not stored. You can turn this off with *Anonymous statistics* in Settings. Cloudflare also counts page visits, which that switch does not affect. Copies you run locally only report to their own local server.

### Run locally

This is only for working on the code; to read manga, use the online version.

Run `npm install` once, then `npm run dev` (dev server at http://127.0.0.1:4175/). The dev server serves the sources directly and reloads on every edit (half-finished code included). It does not register the service worker, so there is no offline cache while developing, and it removes any service worker an earlier run registered on that address. `127.0.0.1` and `localhost` are separate addresses, each with its own app data.

`npm run build` writes the publishable site to `build/` (minified; the service worker `sw.js` with its offline file list is generated from the output).

Opening `index.html` straight from disk does not work, because installing, offline mode and file access all need a secure context (HTTPS or localhost).

## Keywords

Local manga reader, comic viewer, webtoon / manhwa / manhua long-strip reader and doujinshi viewer for desktop browsers. Reads image folders offline, with no upload.

#漫画阅读器 #本子阅读器 #同人志阅读器 #条漫阅读器 #韩漫阅读器 #本地漫画阅读器 #网页漫画阅读器 #在线漫画阅读器 #离线漫画阅读器 #漫画查看器 #看漫画软件 #看图软件 #图片浏览器 #长条漫画 #竖屏漫画 #PWA漫画阅读器

#漫畫閱讀器 #本子閱讀器 #同人誌閱讀器 #條漫閱讀器 #韓漫閱讀器 #本地漫畫閱讀器 #看圖軟體 #圖片瀏覽器

#漫画ビューア #同人誌ビューア #漫画リーダー #マンガビューア #マンガリーダー #コミックビューア #縦読み漫画 #縦スクロール漫画 #ウェブトゥーンビューア #画像ビューア #ローカル漫画ビューア #オフライン漫画リーダー

#만화뷰어 #만화리더 #웹툰뷰어 #웹툰리더 #동인지뷰어 #코믹뷰어 #로컬만화뷰어 #이미지뷰어 #세로스크롤만화 #오프라인만화뷰어

#manga-reader #manga-viewer #comic-reader #comic-viewer #webtoon-reader #manhwa-reader #manhua-reader #doujinshi-reader #image-viewer #local-manga-reader #offline-manga-reader #pwa