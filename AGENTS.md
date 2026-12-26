# Working on these plugins

- Use ESM TypeScript (`.ts` or `.tsx`) throughout, including scripts and test fixtures. Run scripts directly with Node. Do not add `.mjs` or `.cjs` files.
- No comments in code. Say it with names, files and folders.
- Never cut text silently, for a person or a model. Give it whole; where a limit forces a cut, say at the start how much is missing.
- `npm run check` and `npm test` must pass before a commit. A pre-push hook runs both.

## Updating without breaking a running Pi

- A plugin's version lives in `plugin.json` only. Pi compares every byte of `package.json`: any edit shows "plugins changed" until someone installs and restarts.
- After an edit of a `package.json`: `npm install --ignore-scripts`, apply, then restart Pi. Say so to the person.
- Never change a released contract or stored schema in place. Give it a new version with `evolve` or `evolveTable`. `contract-stability.test.ts` and `store.test.ts` hold the released ones.
- Before asking anyone to apply: on a temporary Pi (`pi-roam start --dir /tmp/...`), start with the released version and an agent in use, update in place, then send a message without a restart. Starting with the new version proves nothing.
- Stop a temporary Pi before deleting its folder: a deleted one keeps running and keeps taking events. Give it its own `PI_CODING_AGENT_DIR` and mgrd, so it never reads the person's.

## Changing a page

- React compares hook dependencies by identity. Never put an array, object or function made during render in them: memoize it, or depend on a plain value such as `loaded`.
- Types and unit tests don't draw anything. After a change to a page, open every screen it touches on a temporary Pi, forms included, and do what a person does there.
