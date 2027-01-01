import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from '../src/routes/sura/[id]/+page.server.js'

const loadPage = /** @type {any} */ (load)

test('surah pages share a five-minute cache of per-reciter files and retry failed loads', async (t) => {
	t.mock.timers.enable({ apis: ['Date'] })
	const qaris = [{ id: 1 }, { id: 2 }]
	const parent = async () => ({ qaris, surahs: [{ id: 33 }, { id: 46 }] })
	let requests = 0
	let fail = true
	const fetch = async (url) => {
		const reciter = String(url).match(/\/api\/qaris\/(\d+)\/audio_files\/mp3$/)
		assert.ok(reciter, `Unexpected API request: ${url}`)
		const qari_id = Number(reciter[1])
		requests++
		if (qari_id === 2 && fail) return new Response(null, { status: 503 })
		return Response.json([{ qari_id, surah_id: qari_id === 1 ? 33 : 46 }])
	}
	const loadSurah = (id) => loadPage({ params: { id }, parent, fetch })

	await assert.rejects(loadSurah('33'), /qari 2/)
	fail = false
	const [first, second] = await Promise.all([loadSurah('33'), loadSurah('46')])
	assert.deepEqual(first.files, [{ qari_id: 1, surah_id: 33 }])
	assert.deepEqual(second.files, [{ qari_id: 2, surah_id: 46 }])
	assert.equal(requests, 4)

	t.mock.timers.tick(5 * 60 * 1000 - 1)
	await loadSurah('46')
	assert.equal(requests, 4)
	t.mock.timers.tick(1)
	await loadSurah('46')
	assert.equal(requests, 6)
})
