import { buildApiUrl } from '$lib/server/api-url.js'

const api = (path) => buildApiUrl(path)

/** @type {import('./$types').PageServerLoad} */
export async function load({ params, fetch, parent }) {
	const main_id = Number(params.id)
	const audioFile = await fetch(api(`/audio_files/download/${main_id}`)).then((r) => r.json())
	const { qaris, surahs } = await parent()

	return { audioFile, qaris, surahs }
}
