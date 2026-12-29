// The files the page is made of, in one list. The server answers for these and no other, and tells from them whether
// Zordon's folder is still whole (server.mjs); the tests take the list from here. It starts nothing, so that
// anyone can import it. A file added to the page is added here: until then its address answers 404.
const TYPES = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', mjs: 'text/javascript; charset=utf-8', woff2: 'font/woff2',
};
// Each file with the address it answers at and its type. `file` is a path from Zordon's folder.
const listed = (names) => names.map((name) => ({ address: `/${name}`, file: `public/${name}`, type: TYPES[name.split('.').at(-1)] }));

export const PAGE = [
  { address: '/', file: 'public/index.html', type: TYPES.html },
  ...listed(['window.css', 'shared.mjs', 'dom.mjs', 'words.mjs', 'data.mjs', 'requests.mjs', 'drafts.mjs', 'draw.mjs', 'load.mjs',
    'limits.mjs', 'saves.mjs', 'actions.mjs', 'registers.mjs', 'notifications.mjs', 'bars.mjs', 'side.mjs', 'panel.mjs', 'fields.mjs', 'task.mjs', 'prose.mjs', 'entry.mjs', 'project.mjs', 'goals.mjs', 'today.mjs', 'power.mjs', 'settings.mjs', 'guide.mjs', 'screens.mjs', 'window.mjs']),
];
// Zordon's own, so that every person sees the same page. Apart, since the page opens without them too.
export const FONTS = listed(['geologica-latin', 'geologica-latin-ext'].map((name) => `fonts/${name}.woff2`));
