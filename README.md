# sv

Everything you need to build a Svelte project, powered by [`sv`](https://github.com/sveltejs/cli).

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```sh
# create a new project in the current directory
npx sv create

# create a new project in my-app
npx sv create my-app
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

Development proxies `/api` requests to `https://quranicaudio.com`, including
SvelteKit server-side fetches, so no local database is required. Production keeps
using its local API and database.

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.

## Audio Format Configuration

Environment variables:

- `AUDIO_STREAM_DEFAULT`: `auto` (default), `opus`, or `mp3`

Defaults:

- Streaming: prefers Opus when supported (`auto`), otherwise MP3
- Downloads: MP3

## Analytics Configuration

GA4 analytics is disabled by default and configured via runtime environment variables:

- `ANALYTICS_ENABLED`: `false` (default) or `true`
- `GA_MEASUREMENT_ID`: GA4 Measurement ID (`G-...`), required when `ANALYTICS_ENABLED=true`
- `ANALYTICS_DEBUG`: `false` (default) or `true` (enables GA4 DebugView)

See [docs/analytics.md](docs/analytics.md) for the non-blocking loading design, full event catalog, and BigQuery export details.
