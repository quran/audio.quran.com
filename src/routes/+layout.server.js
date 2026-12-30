import { safeLoadAnalyticsConfig } from '$lib/server/analytics-config.js'
import { buildApiUrl } from '$lib/server/api-url.js'

const api = (path) => buildApiUrl(path)
const analyticsConfig = safeLoadAnalyticsConfig()

const normalize = (value, allowed, fallback) => {
	const v = String(value ?? '')
		.toLowerCase()
		.trim()
	return allowed.includes(v) ? v : fallback
}

/** @type {import('./$types').LayoutServerLoad} */
export async function load({ fetch }) {
	const [sections, qaris, surahs] = await Promise.all([
		fetch(api('/sections')).then((r) => r.json()),
		fetch(api('/qaris')).then((r) => r.json()),
		fetch(api('/surahs')).then((r) => r.json())
	])

	qaris.sort((a, b) => a.id - b.id)
	surahs.sort((a, b) => a.id - b.id)

	const config = {
		audio: {
			streamDefault: normalize(process.env.AUDIO_STREAM_DEFAULT, ['auto', 'opus', 'mp3'], 'auto')
		},
		analytics: analyticsConfig
	}

	return { sections, qaris, surahs, config }
}
