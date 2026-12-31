import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from '../src/routes/sura/[id]/+page.server.js'

const loadPage = /** @type {any} */ (load)

test('surah files fallback only on missing endpoint and retries failed reciter requests', async () => {
	const qaris = [{ id: 1 }, { id: 2 }]
	const parent = async () => ({ qaris, surahs: [{ id: 33 }] })
	const params = { id: '33' }
	let qariRequests = 0
	const fetch = async (url) => {
		const path = String(url)
		if (path.includes('/surahs/')) return new Response(null, { status: 404 })
		qariRequests += 1
		if (path.includes('/qaris/2/') && qariRequests <= 2) {
			return new Response(null, { status: 503 })
		}
		return Response.json([{ qari_id: Number(path.match(/qaris\/(\d+)/)?.[1]), surah_id: 33 }])
	}

	await assert.rejects(loadPage({ params, parent, fetch }), /qari 2/)
	const result = await loadPage({ params, parent, fetch })
	assert.deepEqual(
		result.files.map((file) => file.qari_id),
		[1, 2]
	)
	assert.equal(qariRequests, 4)
})

test('a failed surah API request does not trigger the fallback', async () => {
	const fetch = async () => new Response(null, { status: 503 })
	await assert.rejects(
		loadPage({
			params: { id: '33' },
			parent: async () => ({ qaris: [{ id: 1 }], surahs: [{ id: 33 }] }),
			fetch
		}),
		/surah 33/
	)
})
