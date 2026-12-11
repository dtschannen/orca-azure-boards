// The Azure DevOps look: its font stack, communication blue and light and dark palettes.
// Orca sets `light` or `dark` on <html>; the colours here follow that class.
export const STYLES = `
:root {
  color-scheme: light;
  --bg: #fff; --bg2: #f8f8f8; --text: rgba(0,0,0,.9); --text2: rgba(0,0,0,.6); --line: #eaeaea;
  --hover: rgba(0,0,0,.04); --blue: #0078d4; --blue2: #005a9e; --link: #005a9e;
  --btn: rgba(0,0,0,.06); --btn2: rgba(0,0,0,.1); --field: rgba(0,0,0,.45); --tag: rgba(0,120,212,.12);
  --bad-bg: #f9ebeb; --bad: #a4262c; --good-bg: #dff6dd; --good: #0b6a0b; --warn-bg: #fbf2ec; --warn: #8a5a2b;
  --code: rgba(0,0,0,.06);
}
html.dark {
  color-scheme: dark;
  --bg: #201f1e; --bg2: #292827; --text: rgba(255,255,255,.9); --text2: rgba(255,255,255,.6); --line: #3b3a39;
  --hover: rgba(255,255,255,.06); --link: #6cb8f6;
  --btn: rgba(255,255,255,.08); --btn2: rgba(255,255,255,.14); --field: rgba(255,255,255,.45); --tag: rgba(0,120,212,.35);
  --bad-bg: #442726; --bad: #f1707b; --good-bg: #393d1b; --good: #92c353; --warn-bg: #433519; --warn: #f0b55e;
  --code: rgba(255,255,255,.1);
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  background: var(--bg); color: var(--text);
  font: 14px/1.43 "Segoe UI VSS (Regular)", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Helvetica, Ubuntu, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
  -webkit-font-smoothing: antialiased;
}
button, input, select, textarea { font: inherit; color: inherit; }
a { color: var(--link); text-decoration: none; cursor: pointer; }
a:hover { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
.muted { color: var(--text2); }
.small { font-size: 12px; }
.icon { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; }

.top { display: flex; align-items: center; gap: 8px; padding: 12px 16px 4px; }
.top h1 { flex: 1; margin: 0; font-size: 18px; font-weight: 600; }
.pivot { display: flex; gap: 20px; padding: 0 16px; border-bottom: 1px solid var(--line); }
.pivot button { padding: 10px 0 8px; border: 0; border-bottom: 2px solid transparent; background: none; cursor: pointer; color: var(--text2); }
.pivot button:hover { color: var(--text); }
.pivot button[aria-selected=true] { color: var(--text); font-weight: 600; border-bottom-color: var(--blue); }
.page { padding: 12px 16px 24px; display: flex; flex-direction: column; gap: 12px; }

.btn { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; min-height: 32px; border: 0; border-radius: 2px; background: var(--btn); font-weight: 600; cursor: pointer; white-space: nowrap; }
.btn:hover { background: var(--btn2); }
.btn.primary { background: var(--blue); color: #fff; }
.btn.primary:hover { background: var(--blue2); }
.btn.subtle { background: none; font-weight: 400; }
.btn.subtle:hover { background: var(--hover); }
.btn.danger { color: var(--bad); }
.btn[aria-disabled="true"] { opacity: .5; cursor: default; }
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.grow { flex: 1; }

.bar { padding: 8px 12px; border-radius: 2px; background: var(--bg2); overflow-wrap: anywhere; }
.bar.bad { background: var(--bad-bg); color: var(--bad); }
.bar.good { background: var(--good-bg); color: var(--good); }
.bar.warn { background: var(--warn-bg); color: var(--warn); }
.empty { padding: 32px 16px; text-align: center; color: var(--text2); display: flex; flex-direction: column; align-items: center; gap: 12px; }
.empty b { color: var(--text); font-size: 16px; font-weight: 600; }
.spinner { width: 28px; height: 28px; margin: 32px auto; border: 2px solid var(--line); border-top-color: var(--blue); border-radius: 50%; animation: spin 1.1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 6s; } }

.filter { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; padding: 4px 8px; border-radius: 4px; background: var(--bg2); }
.filter label { display: flex; align-items: center; gap: 8px; flex: 1 1 150px; color: var(--text2); }
.filter input { flex: 1; min-width: 0; padding: 6px 0; border: 0; background: none; outline: none; color: var(--text); }
.filter select { max-width: 150px; padding: 6px 2px; border: 0; background: none; color: var(--text2); cursor: pointer; }
.filter select:hover { color: var(--text); }

.items { display: flex; flex-direction: column; margin: 0 -16px; }
.item { display: flex; align-items: flex-start; gap: 8px; width: 100%; padding: 9px 16px; border: 0; border-bottom: 1px solid var(--line); background: none; text-align: left; cursor: pointer; }
.item:hover { background: var(--hover); }
.item-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.item-title { overflow-wrap: anywhere; }
.id { color: var(--text2); margin-right: 6px; font-variant-numeric: tabular-nums; }
.meta { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 12px; font-size: 12px; color: var(--text2); }
.wit { width: 16px; height: 16px; flex: none; margin-top: 2px; }
span.wit { width: 12px; height: 12px; margin: 4px 2px 0; border-radius: 2px; }
.state { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.state i { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.chip { padding: 0 8px; border-radius: 10px; background: var(--tag); color: var(--text); font-size: 12px; line-height: 20px; white-space: nowrap; }
.avatar img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.plain { display: inline-flex; align-items: center; gap: 6px; padding: 0; border: 0; background: none; cursor: pointer; }
.plain:hover { color: var(--text); }
.turn { display: inline-flex; }
.turn.on { animation: spin 1.1s linear infinite; }
.avatar { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; flex: none; border-radius: 50%; color: #fff; font-size: 10px; font-weight: 600; }

.commands { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 4px; padding: 6px 8px; background: var(--bg); border-bottom: 1px solid var(--line); }
@media (max-width: 380px) { .roomy { display: none; } }
.form-header { padding: 12px 16px 14px 12px; background: var(--bg2); border-left: 4px solid var(--blue); display: flex; flex-direction: column; gap: 8px; }
.kind { display: flex; align-items: center; gap: 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .02em; color: var(--text2); }
.kind .wit { margin-top: 0; }
.title { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 600; overflow-wrap: anywhere; }
.people { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.people > span { display: inline-flex; align-items: center; gap: 6px; }
.core { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 4px 24px; margin: 4px 0 0; }
.core div { display: flex; gap: 8px; min-width: 0; }
.core dt { flex: 0 0 68px; color: var(--text2); }
.core dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }

.columns { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0 32px; }
@media (min-width: 860px) { .columns { grid-template-columns: minmax(0, 1fr) 300px; align-items: start; } }
.group { border-bottom: 1px solid var(--line); padding: 4px 0 12px; }
.group > summary { display: flex; align-items: center; gap: 6px; padding: 8px 0; font-size: 15px; font-weight: 600; cursor: pointer; list-style: none; }
.group > summary::-webkit-details-marker { display: none; }
.group > summary::before { content: ""; width: 6px; height: 6px; margin: 0 4px 2px 2px; border-right: 1.5px solid var(--text2); border-bottom: 1.5px solid var(--text2); transform: rotate(-45deg); transition: transform .1s; }
.group[open] > summary::before { transform: rotate(45deg); }
.group > summary .muted { font-weight: 400; font-size: 13px; }
.fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px 16px; margin: 0; }
.fields dt { font-size: 12px; color: var(--text2); }
.fields dd { margin: 0; overflow-wrap: anywhere; }
.links { display: flex; flex-direction: column; gap: 6px; }
.link { display: flex; align-items: flex-start; gap: 8px; min-width: 0; padding: 2px 0; border: 0; background: none; text-align: left; overflow-wrap: anywhere; }
button.link { cursor: pointer; }
button.link:hover .link-title { text-decoration: underline; color: var(--link); }
.relation { margin: 8px 0 2px; font-size: 12px; color: var(--text2); }

.rich { overflow-wrap: anywhere; }
.rich > :first-child { margin-top: 0; }
.rich > :last-child { margin-bottom: 0; }
.rich p { margin: 0 0 10px; }
.rich h1, .rich h2, .rich h3 { margin: 16px 0 6px; font-size: 16px; font-weight: 600; }
.rich h4, .rich h5, .rich h6 { margin: 14px 0 4px; font-size: 14px; font-weight: 600; }
.rich ul, .rich ol { margin: 0 0 10px; padding-left: 24px; }
.rich li > ul, .rich li > ol { margin-bottom: 0; }
.rich code { padding: 1px 4px; border-radius: 2px; background: var(--code); font: 12px/1.4 Menlo, Consolas, "Courier New", monospace; }
.rich pre { margin: 0 0 10px; padding: 10px 12px; border-radius: 2px; background: var(--code); overflow-x: auto; }
.rich pre code { padding: 0; background: none; }
.rich blockquote { margin: 0 0 10px; padding-left: 12px; border-left: 3px solid var(--line); color: var(--text2); }
.rich img { max-width: 100%; height: auto; border-radius: 2px; vertical-align: middle; cursor: zoom-in; }
.rich img:not([src]) { display: inline-block; width: 120px; height: 72px; background: var(--code); }
.rich hr { border: 0; border-top: 1px solid var(--line); margin: 12px 0; }
.rich table { display: block; overflow-x: auto; border-collapse: collapse; margin: 0 0 10px; }
.rich th, .rich td { padding: 4px 10px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
.rich th { background: var(--bg2); font-weight: 600; }

.field { display: flex; flex-direction: column; gap: 4px; }
.field > span { font-weight: 600; }
.input { width: 100%; padding: 5px 8px; min-height: 32px; border: 1px solid var(--field); border-radius: 2px; background: var(--bg); }
.input:hover { border-color: var(--text); }
.input:focus { outline: none; border-color: var(--blue); box-shadow: 0 0 0 3px rgba(0,120,212,.23); }
textarea.input { min-height: 72px; resize: vertical; }
.card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border-radius: 4px; background: var(--bg2); box-shadow: 0 1.6px 3.6px rgba(0,0,0,.13), 0 .3px .9px rgba(0,0,0,.1); }
.card h2 { margin: 0; font-size: 15px; font-weight: 600; }
.composer { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.comment { display: flex; gap: 10px; margin-top: 12px; }
.bubble { flex: 1; min-width: 0; padding: 8px 12px; border: 1px solid var(--line); border-radius: 4px; }
.who { margin-bottom: 4px; font-size: 12px; color: var(--text2); }
.who b { color: var(--text); font-size: 14px; font-weight: 600; }
`
