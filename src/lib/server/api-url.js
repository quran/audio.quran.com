const trimTrailingSlashes = (value) => value.replace(/\/+$/, '')

/**
 * Build an upstream API URL for SvelteKit server loaders.
 *
 * Resolution order:
 * 1. `API_BASE_URL` — full base URL including any path prefix, e.g.
 *    `https://api.example.com/api/v1`.
 * 2. `API_ORIGIN` — legacy origin-only URL (e.g. `https://quranicaudio.com` -> `/api${path}`),
 *    or a URL with a non-root path prefix (preserved verbatim).
 * 3. Neither set — relative SvelteKit route `/api${path}` (local Postgres fallback).
 *
 * @param {string} path
 * @param {Record<string, string | undefined>} [env]
 * @returns {string | URL}
 */
export function buildApiUrl(path, env = process.env) {
	const normalizedPath = path.startsWith('/') ? path : `/${path}`

	const baseUrl = env.API_BASE_URL?.trim()
	if (baseUrl) {
		return new URL(`${trimTrailingSlashes(baseUrl)}${normalizedPath}`)
	}

	const origin = env.API_ORIGIN?.trim()
	if (origin) {
		const parsed = new URL(origin)
		if (parsed.pathname && parsed.pathname !== '/') {
			return new URL(`${trimTrailingSlashes(origin)}${normalizedPath}`)
		}
		return new URL(`/api${normalizedPath}`, origin)
	}

	return `/api${normalizedPath}`
}
