import { redirect } from '@sveltejs/kit'

const API_ORIGIN = process.env.API_ORIGIN
const api = (path) => (API_ORIGIN ? new URL(`/api${path}`, API_ORIGIN) : `/api${path}`)

/** @type {Promise<any[]> | null} */
let allQariFilesPromise = null
let allQariFilesExpiresAt = 0

const mapWithConcurrency = async (items, limit, fn) => {
	const results = Array.from({ length: items.length })
	let nextIndex = 0
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (nextIndex < items.length) {
			const index = nextIndex++
			results[index] = await fn(items[index])
		}
	})
	await Promise.all(workers)
	return results
}

// The development proxy and older API deployments don't have the surah-files
// endpoint yet. Build the same result from the per-qari endpoint as a fallback.
const loadSurahFilesFallback = async (fetch, qaris, surahId) => {
	if (!allQariFilesPromise || Date.now() >= allQariFilesExpiresAt) {
		allQariFilesExpiresAt = Date.now() + 5 * 60 * 1000
		allQariFilesPromise = mapWithConcurrency(qaris, 8, async (qari) => {
			const response = await fetch(api(`/qaris/${qari.id}/audio_files/mp3`))
			if (!response.ok) throw new Error(`Could not load audio files for qari ${qari.id}`)
			return response.json()
		})
			.then((results) => results.flat())
			.catch((error) => {
				allQariFilesPromise = null
				allQariFilesExpiresAt = 0
				throw error
			})
	}

	const files = await allQariFilesPromise
	return files.filter((file) => file.surah_id === surahId)
}

/** @type {import('./$types').PageServerLoad} */
export async function load({ params, fetch, parent }) {
	const id = Number(params.id)
	if (!id || id < 1 || id > 114) throw redirect(302, '/')

	const { qaris, surahs } = await parent()
	const surah = surahs.find((s) => s.id === id)
	if (!surah) throw redirect(302, '/')

	const response = await fetch(api(`/surahs/${id}/audio_files/mp3`))
	let files
	if (response.status === 404) {
		files = await loadSurahFilesFallback(fetch, qaris, id)
	} else {
		if (!response.ok) throw new Error(`Could not load audio files for surah ${id}`)
		files = await response.json()
	}

	return { id, surah, qaris, files }
}
