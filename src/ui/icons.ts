const SOLID = 'fill="currentColor" stroke="none"';
const ARCHIVE = '<rect x="3" y="4" width="18" height="4.5" rx="1.25"/><path d="M4.5 8.5V18q0 2 2 2h11q2 0 2-2V8.5"/>';
const BOOK = '<path d="M5 18.5V6a3 3 0 0 1 3-3h11v13H7.5a2.5 2.5 0 0 0 0 5H19"/>';
const FILE = '<path fill="none" d="M14 3H7q-2 0-2 2v14q0 2 2 2h10q2 0 2-2V8zM14 3v4q0 1 1 1h4"/>';
const FOLDER = '<path d="M3 17.5v-11q0-2 2-2h5L12.5 7H19q2 0 2 2v8.5q0 2-2 2H5q-2 0-2-2Z"/>';
const LOCK = '<rect x="5" y="10" width="14" height="10.5" rx="2"/><path d="M12 14v2.5"/>';
const LOOP = '<path d="M4 11v-1a4 4 0 0 1 4-4h12m-3-3 3 3-3 3M20 13v1a4 4 0 0 1-4 4H4m3 3-3-3 3-3"/>';
const DISC = '<circle cx="12" cy="12" r="8.5"/>';
const FOCAL = '<rect x="9" y="4" width="6" height="16" rx="1.25"/>';
const SCREEN = '<rect x="3" y="5" width="18" height="14" rx="2" fill="none"/>';
const SORT_UP = '<path d="M6.5 19.5v-15L3 8m3.5-3.5L10 8"/>';
const SORT_DOWN = '<path d="M6.5 4.5v15L3 16m3.5 3.5 3.5-3.5"/>';
const ADDED = '<path d="M12 12h9m-4.5-4.5v9"/>';
const AZ = '<path d="M13.5 10.5 17 4l3.5 6.5M15 8h4m-5 6h6l-6 6h6"/>';
const CLOCK = '<circle cx="16.5" cy="12" r="5"/><path d="M16.5 9.75V12l1.5 1"/>';
const SPEAKER = '<path d="M3 9h3.5L11 5v14l-4.5-4H3z"/>';
const WAVE = '<path d="M15 9a4.5 4.5 0 0 1 0 6"/>';
const TRAY = '<path d="M4 14.5V18q0 2 2 2h12q2 0 2-2v-3.5"/>';
const PLAY = `<path ${SOLID} d="M9.75 8v8l6.5-4z"/>`;
const SMALL_HEART = (y: number): string =>
  `<path ${SOLID} d="M12 ${y + 4} 8.3 ${y + 0.3}a2.4 2.4 0 0 1 3.4-3.4l.3.3.3-.3a2.4 2.4 0 0 1 3.4 3.4z"/>`;

export const ICONS = {
  alert:
    '<path d="M10.5 4.5a1.75 1.75 0 0 1 3 0l7.5 13a1.7 1.7 0 0 1-1.5 2.5h-15A1.7 1.7 0 0 1 3 17.5zM12 9v4m0 3.5v.1"/>',
  all: '<rect x="3" y="10.5" width="18" height="10" rx="2"/><path d="M5 7h14M7.5 3.5h9"/>',
  archive: ARCHIVE + '<path d="M9.5 12.5h5"/>',
  'arrow-up': '<path d="M12 20V4.5M6 10.5l6-6 6 6"/>',
  autoplay: '<path d="M20.5 8.5A9.25 9.25 0 1 0 21.25 12M20.75 3.5v5h-5"/>' + PLAY,
  blank: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="2 3.05"/>',
  'bm-section': `<path d="M8 4H3.5v16H8" stroke="var(--range-lit, currentColor)"/><path d="M16 4h4.5v16H16"/>${SMALL_HEART(12)}`,
  'book-check': BOOK + '<path d="m9.25 9.75 2.25 2.25 4-4.5"/>',
  'book-next': BOOK + '<path d="M9 9.5h6.5m-3-3 3 3-3 3"/>',
  'book-open': '<path d="M12 6.5Q9 4 3 4.5V18q6-.5 9 2 3-2.5 9-2V4.5q-6-.5-9 2V20"/>',
  'book-origin': '<path d="M11 3H8a3 3 0 0 0-3 3v12.5M19 21H7.5a2.5 2.5 0 0 1 0-5H19v-4M11 12l9-9m-5.5 0H20v5.5"/>',
  'book-prev': BOOK + '<path d="M15 9.5H8.5m3-3-3 3 3 3"/>',
  bookmark: '<path d="M5.5 20.5V5q0-1.5 1.5-1.5h10q1.5 0 1.5 1.5v15.5L12 16.25z"/>',
  'bookmark-add': '<path d="M5.5 20.5V5q0-1.5 1.5-1.5h10q1.5 0 1.5 1.5v15.5L12 16.25zM12 6.75v6m-3-3h6"/>',
  bookmarks: '<path d="M4 21V8q0-1.5 1.5-1.5h8Q15 6.5 15 8v13l-5.5-4zM8 3.5h10q1.5 0 1.5 1.5v13"/>',
  bulk: '<path d="M4 7.5 6 9.5l4-4M4 16l2 2 4-4M14 8h6m-6 8.5h6"/>',
  check: '<path d="m4.5 12 5 5 10-10.5"/>',
  'chevron-down': '<path d="m6.5 9.5 5.5 5.5 5.5-5.5"/>',
  clone: '<rect x="3" y="8" width="14" height="12" rx="2"/><path d="M3 12h14M7 4h12q2 0 2 2v10"/>',
  close: '<path d="M6.5 6.5l11 11m0-11-11 11"/>',
  copy: '<rect x="8.5" y="7" width="11" height="14" rx="1.75"/><path d="M4.5 16V5q0-2 2-2H15"/>',
  cover:
    '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 16.5 10 12l5 4.5"/><circle cx="14" cy="8" r="1.4"/>',
  deck: `<circle cx="12" cy="12" r="8.75"/>${PLAY}`,
  dice: `<rect x="4" y="4" width="16" height="16" rx="3.5" fill="none"/><path stroke-width="2.6" d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/>`,
  discord:
    '<path d="M7 16.5q5 2 10 0M9.5 6.2 8.7 4.6Q6.4 5 4.6 5.9 2.3 10.5 2.5 16.8 4.6 18.7 7.3 19.4L8.7 16.95M9.5 6.2q2.5-.4 5 0L15.3 4.6q2.3.4 4.1 1.3 2.3 4.6 2.1 10.9-2.1 1.9-4.8 2.6L15.3 16.95"/><circle cx="9" cy="12" r="1.25"/><circle cx="15" cy="12" r="1.25"/>',
  doc: FILE + '<path d="M8.5 12.5h7m-7 4h5"/>',
  download: TRAY + '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/>',
  'edge-b': `<rect ${SOLID} x="3" y="16.5" width="18" height="4" rx="1"/>`,
  'edge-in': '<path d="m9 3 3 3 3-3M9 21l3-3 3 3M3 9l3 3-3 3M21 9l-3 3 3 3"/>',
  'edge-l': `<rect ${SOLID} x="3" y="9" width="4" height="6" rx="1"/>`,
  'edge-out':
    '<path d="m9.75 5 2.25-2.25L14.25 5m-4.5 14L12 21.25 14.25 19M5 9.75 2.75 12 5 14.25m14-4.5L21.25 12 19 14.25"/>',
  'edge-r': `<rect ${SOLID} x="17" y="9" width="4" height="6" rx="1"/>`,
  'edge-t': `<rect ${SOLID} x="3" y="3.5" width="18" height="4" rx="1"/>`,
  edges: `<rect ${SOLID} x="8.75" y="9" width="6.5" height="6" rx="1"/>`,
  exit: '<path d="M10 4H6q-2 0-2 2v12q0 2 2 2h4M10 12h11m-4.5-4.5L21 12l-4.5 4.5"/>',
  export: '<path d="M18 8l-5-5H6q-2 0-2 2v14q0 2 2 2h10q2 0 2-2v-1M13 3v5h5M10 13h11m-3-3 3 3-3 3"/>',
  'eye-off':
    '<path d="M4 4l16 16M6.5 7C4.8 8.2 3.5 10 2.5 12 5 16.5 8 18.5 12 18.5c1.8 0 3.3-.4 4.8-1.2M10 5.7l2-.2c4 0 7 2 9.5 6.5-.6 1.2-1.3 2.2-2.1 3M10 10a2.85 2.85 0 0 0 4 4"/>',
  'fast-forward': `<path ${SOLID} d="M3 5.5v13l9-6.5zm9.5 0v13l9-6.5z"/>`,
  'file-plus': FILE + '<path d="M8.5 14h7M12 10.5v7"/>',
  files: '<path d="M15 3h-4.5q-2 0-2 2v10.5q0 2 2 2H18q2 0 2-2V8zM15 3v3.5Q15 8 16.5 8H20M4.5 7.5V19q0 2 2 2H15"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2" fill="none"/><path d="M7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4"/>',
  filter: '<path d="M4 5h16l-6.25 7.5V19.5l-3.5-2v-5z"/>',
  'filter-kind':
    '<path d="m12 3 4.5 7.5h-9z"/><rect x="3.75" y="14" width="6.75" height="6.75" rx="1.25"/><circle cx="17" cy="17.4" r="3.4"/>',
  'filter-plus': '<path d="M14.5 11.6 20 5H4l6.25 7.5v5l1.75 1M17 14v6.5m-3.25-3.25h6.5"/>',
  'filter-read': '<circle cx="12" cy="12" r="8.5" opacity=".45"/><path d="M12 3.5a8.5 8.5 0 1 1-5 15.375"/>',
  'filter-x': '<path d="M14.5 11.6 20 5H4l6.25 7.5v5l1.75 1m3.5-4.5 5 5m0-5-5 5"/>',
  fit: '<path d="M3 5.5v13M21 5.5v13M6.5 12h11M10 8.5 6.5 12l3.5 3.5m4-7 3.5 3.5-3.5 3.5"/>',
  'fit-actual': '<path d="M4.5 8.5 7.5 6.5v11M16 8.5l3-2v11M12 9.75v.01M12 14.75v.01"/>',
  'fit-auto': '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="8" y="7.5" width="8" height="9" rx="1"/>',
  folder: FOLDER,
  'folder-heart': FOLDER + SMALL_HEART(13.5),
  'folder-plus': FOLDER + '<path d="M9 13.25h6m-3-3v6"/>',
  'full-enter': '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  'full-exit': '<path d="M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4"/>',
  github:
    '<path d="M9 21v-3.5q0-2 1-3c-4.5-.5-6-2.5-6-5.5q0-2 1.5-3.5Q5 4 5.5 2.8q1.5 0 3.5 1.3a13 13 0 0 1 6 0q2-1.3 3.5-1.3.5 1.2 0 2.7Q20 7 20 9c0 3-1.5 5-6 5.5q1 1 1 3V21M9 18.5C4.5 20 5 16 3 16"/>',
  heart: `<path ${SOLID} d="M12 20.5 4.2 12.7a4.9 4.9 0 0 1 6.9-6.9l.9.9.9-.9a4.9 4.9 0 0 1 6.9 6.9z"/>`,
  help: '<circle cx="12" cy="12" r="8.75"/><path d="M9.5 9.75a2.5 2.5 0 1 1 3.75 2.2q-1.25.7-1.25 1.8M12 16.5v.1"/>',
  history: '<path d="M4 9a8.25 8.25 0 1 1 0 6m0-11v5h5M12 7.5V12l3 2.5"/>',
  info: '<circle cx="12" cy="12" r="8.75"/><path d="M12 7.75V8m-1 3.5h1v5h1"/>',
  'install-chrome': '<path d="M12 4H5q-2 0-2 2v9q0 2 2 2h14q2 0 2-2v-2M8 20.5h8M17 3v7m-3-3 3 3 3-3"/>',
  'install-edge': '<path d="M4 5h7v14H4zM4 12h14v7H4M17 3v7m-3.5-3.5h7"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5"/>',
  'lead-loose': '<path d="M10 5h11M10 12h11M10 19h11M5 5.5v13M3 7.5l2-2 2 2M3 16.5l2 2 2-2"/>',
  'lead-normal': '<path d="M10 6.5h11M10 12h11m-11 5.5h11M5 7v10M3 9l2-2 2 2m-4 6 2 2 2-2"/>',
  'lead-tight': '<path d="M10 8h11m-11 4h11m-11 4h11M5 3.5V9M3 7l2 2 2-2m-2 13.5V15m-2 2 2-2 2 2"/>',
  'lens-crop': '<path d="M9 4v16m6-16v16M2 12h4.5m-2-2 2 2-2 2M22 12h-4.5m2-2-2 2 2 2"/>',
  'lens-dim-0': DISC,
  'lens-dim-35': DISC + `<path ${SOLID} d="M12 3.5a8.5 8.5 0 0 1 0 17z"/>`,
  'lens-dim-55': DISC + `<circle ${SOLID} cx="12" cy="12" r="8.5"/>`,
  'lens-l': FOCAL + '<path d="M4.5 10.75v2.5m15-2.5v2.5"/>',
  'lens-m': FOCAL + '<path d="M4.5 8.5v7m15-7v7"/>',
  'lens-s': FOCAL + '<path d="M4.5 6v12m15-12v12"/>',
  'lens-scale': '<path d="M3.5 3.5 9.5 9.5m0-4.5v4.5H5m15.5 11-6-6m0 4.5v-4.5H19"/>',
  library: '<path d="M3.5 20.5h17M5.5 4v12.5M10.5 6.5v10M15 4.5l3.5 12"/>',
  license: '<path d="M12 3.5v17m-4 0h8M4.5 6.5h15M5.5 6.5 2.5 14a3 3 0 0 0 6 0zm13 0-3 7.5a3 3 0 0 0 6 0z"/>',
  link: '<path d="m10 7 2-2a5 5 0 0 1 7 7l-2 2m-3 3-2 2a5 5 0 0 1-7-7l2-2m2 5 6-6"/>',
  'list-search': '<path d="M4 5h15M4 11h5m-5 6h4"/><circle cx="15.5" cy="14" r="4"/><path d="m18.5 17 3 3"/>',
  locate: `<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v3m0 13v3M2.5 12h3m13 0h3"/><circle cx="12" cy="12" r="2" ${SOLID}/>`,
  lock: LOCK + '<path d="M8 10V7.5a4 4 0 0 1 8 0V10"/>',
  'long-x': '<path d="M3.5 12h17M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  'long-y': '<path d="M12 3.5v17M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  'loop-book': LOOP,
  'loop-books':
    '<path d="M5 9q0-3 3-3h11m-3-3 3 3-3 3"/><rect x="4" y="12" width="6" height="9" rx="1"/><rect x="14" y="12" width="6" height="9" rx="1"/>',
  'loop-file': LOOP + '<path d="M10.5 11 13 9.5V15"/>',
  merge: '<path d="M7 14V6q0-2 2-2h4l2 2h4q2 0 2 2v6q0 2-2 2H9q-2 0-2-2ZM3 9v9q0 2 2 2h11"/>',
  'merge-bar': '<path d="M3.5 5.5h3m4 0h3m4 0h3M8.5 10l3.5 3.5 3.5-3.5M3.5 18.5h17"/>',
  'mode-comic': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 11h14m-8 0v10"/>',
  'mode-mixed': `<path d="M11.5 21H7q-2 0-2-2V5q0-2 2-2h10q2 0 2 2v6H5"/><path ${SOLID} d="M14.5 13.5v8l6.5-4z"/>`,
  moon: '<path d="M20.5 14.5A9 9 0 0 1 9.5 3.5a8.75 8.75 0 1 0 11 11Z"/>',
  more: `<circle cx="5.25" cy="12" r="1.75" ${SOLID}/><circle cx="12" cy="12" r="1.75" ${SOLID}/><circle cx="18.75" cy="12" r="1.75" ${SOLID}/>`,
  music:
    '<path d="M8.5 17.5V6L20 3.5V15" fill="none"/><ellipse cx="5.75" cy="17.5" rx="2.75" ry="2.5"/><ellipse cx="17.25" cy="15" rx="2.75" ry="2.5"/>',
  news: '<path d="M12 2.5V4m-8 12.5 1.5-3V10a6.5 6.5 0 0 1 13 0v3.5l1.5 3zM10 20a2.5 2.5 0 0 0 4 0"/>',
  overview:
    '<rect x="4" y="4" width="6" height="6" rx="1.25"/><rect x="14" y="4" width="6" height="6" rx="1.25"/><rect x="4" y="14" width="6" height="6" rx="1.25"/><rect x="14" y="14" width="6" height="6" rx="1.25"/>',
  pack: FILE + '<path d="M9.5 3.5v1m0 2.5v1.5m0 2.5v1.5"/><rect x="8" y="14.5" width="3" height="3.5" rx=".75"/>',
  pause: `<rect x="6" y="5" width="4.25" height="14" rx="1" ${SOLID}/><rect x="13.75" y="5" width="4.25" height="14" rx="1" ${SOLID}/>`,
  pencil: '<path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/>',
  photo: SCREEN + '<circle cx="8" cy="10" r="1.5"/><path d="m8 19 7-7 6 5" fill="none"/>',
  pin: '<path d="M8.5 3.5h7M10 3.5V10l-3.5 3v2h11v-2L14 10V3.5M12 15v6"/>',
  play: `<path ${SOLID} d="M6.5 5.5q0-1.7 1.5-.85l11 6.5q1.45.85 0 1.7l-11 6.5q-1.5.85-1.5-.85z"/>`,
  playlist: `<path d="M4 6h15M4 12h7m-7 6h6"/><path ${SOLID} d="M14.5 11.5v9l7-4.5z"/>`,
  plus: '<path d="M4.5 12h15M12 4.5v15"/>',
  progress: '<rect x="3" y="8.5" width="18" height="7" rx="2"/><path d="M6.5 12h6"/>',
  refresh: '<path d="M20 8a8.5 8.5 0 1 0 .25 7M20 3v5h-5"/>',
  rewind: `<path ${SOLID} d="M21 5.5v13L12 12zm-9.5 0v13l-9-6.5z"/>`,
  rtl: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M16.5 12h-9M11 8.5 7.5 12l3.5 3.5"/>',
  'scroll-down': `<path ${SOLID} d="M5.6 4h12.8q1.5 0 .6 1.2L12.9 12h5.5q1.5 0 .6 1.2l-6 7.2q-1 1.1-2 0l-6-7.2Q4.1 12 5.6 12h5.5L5 5.2Q4.1 4 5.6 4z"/>`,
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m15.5 15.5 5 5"/>',
  'select-all':
    '<rect x="3.5" y="3.5" width="17" height="17" rx="2" stroke-dasharray="3 2.4"/><path d="m7.5 12 3 3 6-6"/>',
  'select-invert': `<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path ${SOLID} d="M4 20 20 4v14q0 2-2 2z"/>`,
  settings:
    '<path d="M10 3h4l.75 2.5 1.75 1 2.5-.6 2 3.5-1.8 1.7v1.8l1.8 1.7-2 3.5-2.5-.6-1.75 1L14 21h-4l-.75-2.5-1.75-1-2.5.6-2-3.5 1.8-1.7v-1.8L3 9.4l2-3.5 2.5.6 1.75-1z"/><circle cx="12" cy="12" r="3.25"/>',
  'shelf-off': '<path d="M4 4v16h16M9 4v16m5-8h7"/>',
  shuffle:
    '<path d="M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3.5-1.5 4.5-3M14.5 9C16 7 17 6 19 6h2m-3-3 3 3-3 3"/>',
  'single-file':
    '<path d="M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4"/><rect x="8" y="6.5" width="8" height="11" rx="1.25"/>',
  'skip-back': `<path d="M5.5 5.5v13"/><path ${SOLID} d="M18.5 5v14L8 12z"/>`,
  'skip-forward': `<path d="M18.5 5.5v13"/><path ${SOLID} d="M5.5 5v14L16 12z"/>`,
  sliders:
    '<path d="M4 7.5h8m5 0h3m-16 9h3m5 0h8"/><circle cx="14.5" cy="7.5" r="2.5"/><circle cx="9.5" cy="16.5" r="2.5"/>',
  sort: '<path d="M7.5 4v16L4 16.5m3.5 3.5 3.5-3.5M16.5 20V4L13 7.5M16.5 4 20 7.5"/>',
  'sort-added-asc': SORT_UP + ADDED,
  'sort-added-desc': SORT_DOWN + ADDED,
  'sort-name-asc': SORT_UP + AZ,
  'sort-name-desc': SORT_DOWN + AZ,
  'sort-pages': '<path d="M4 6l2-1v5M4 15q.5-1 1.5-1 1.5 0 1.5 1.5L4 19h3M12 7.5h8m-8 9h8"/>',
  'sort-time-asc': SORT_UP + CLOCK,
  'sort-time-desc': SORT_DOWN + CLOCK,
  spark: `<path ${SOLID} d="M12 1Q13.5 10.5 23 12 13.5 13.5 12 23 10.5 13.5 1 12 10.5 10.5 12 1z"/>`,
  star: '<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z"/>',
  store: '<path d="M19 4H7a2.5 2.5 0 0 0 0 5h12zm-2 5H6a2.5 2.5 0 0 0 0 5h11zm3 5H8a2.5 2.5 0 0 0 0 5h12z"/>',
  strip:
    '<rect x="6.5" y="3" width="11" height="6.5" rx="1.25"/><rect x="6.5" y="13" width="11" height="8" rx="1.25"/>',
  subtitles: SCREEN + '<path d="M6.5 11h4m3.5 0h3.5m-11 4H13m3.5 0h1"/>',
  sun: '<circle cx="12" cy="12" r="4.25"/><path d="M12 2.5v2m0 15v2m-9.5-9.5h2m15 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  tap: '<circle cx="12" cy="12" r="7"/>',
  tag: `<path d="M4 4h8l8.5 8.5-8 8L4 12z"/><circle cx="8.5" cy="8.5" r="1.5" ${SOLID}/>`,
  'text-select': '<path d="M8 3.5q4 0 4 3.5v10q0 3.5-4 3.5M16 3.5q-4 0-4 3.5m4 13.5q-4 0-4-3.5m-3-5h6"/>',
  titles: '<rect x="4" y="3" width="16" height="11" rx="2"/><path d="M4 17.5h16M4 21h9"/>',
  'to-end': '<path d="M5 20h14M12 4v11m-5-5 5 5 5-5"/>',
  'to-top': '<path d="M5 4h14M12 20V9m-5 5 5-5 5 5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>',
  unarchive: ARCHIVE + '<path d="M12 17v-5.5m-3 3 3-3 3 3"/>',
  unlock: LOCK + '<path d="M8 10V7.5a4 4 0 0 1 7.75-1.25"/>',
  upload: TRAY + '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/>',
  'video-art': SCREEN + `<path d="m3 16 5-5 5 5"/><path ${SOLID} d="M14.5 8.5v6l4-3z"/>`,
  'view-fill': SCREEN + '<path d="M7 12.5v3h3m4-7h3v3M7 15.5l10-7"/>',
  'view-fit': SCREEN + '<path d="M8 5v14m8-14v14"/>',
  'view-masonry':
    '<rect x="3.5" y="3.5" width="7" height="10" rx="1.25"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.25"/><rect x="3.5" y="16.5" width="7" height="4" rx="1.25"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.25"/>',
  'view-mix':
    '<rect x="3.5" y="4" width="6" height="6" rx="1.25"/><rect x="3.5" y="14" width="6" height="6" rx="1.25"/><path d="M13 5.5h7.5M13 8.5h4.5m-4.5 7h7.5M13 18.5h4.5"/>',
  'view-text': '<path d="M4 6h.01M4 12h.01M4 18h.01M8 6h12.5M8 12h12.5M8 18h12.5"/>',
  volume: SPEAKER + WAVE + '<path d="M18 6a8.5 8.5 0 0 1 0 12"/>',
  'volume-low': SPEAKER + WAVE,
  'volume-x': SPEAKER + '<path d="m15 9 6 6m0-6-6 6"/>',
  'win-size':
    '<rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M4.5 7.5h15M12.5 11H15.500v3m0-3-7 6.500m3 0H8.500v-3"/>',
  x: '<path d="M4 4h4.25L20 20h-4.25zM19 4l-6.25 6.75m-2 2.5L4.5 20"/>',
};

export function installIcons(doc: Document = document): void {
  const sprite = doc.querySelector('svg.sprite');
  if (!sprite) return;
  let html = '';
  for (const [name, body] of Object.entries(ICONS))
    if (!doc.getElementById('i-' + name))
      html += '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + body + '</symbol>';
  sprite.insertAdjacentHTML('beforeend', html);
}
