import assert from 'node:assert/strict'
import test from 'node:test'
import {
	_resetAnalyticsForTest,
	destroyAnalytics,
	getPageType,
	initAnalytics,
	isAnalyticsEnabled,
	logButtonClick,
	logEvent,
	logPageView,
	logValueChange,
	sanitizeParams,
	TRACKING_VERSION
} from './ga4.js'
import {
	ANALYTICS_EVENTS,
	formatSurahName,
	formatSurahRange,
	getDestinationHost,
	getHttpAudioErrorType,
	getMediaErrorType,
	getPlaybackSpeed,
	resolveMediaError,
	trackAudioDownloadClick,
	trackAudioListeningTime,
	trackAudioPlaybackCompleted,
	trackAudioPlaybackFailed,
	trackAudioPlaybackStarted,
	trackAudioPlayerPlayPause,
	trackQariSelected,
	trackSurahPlayClick,
	trackSurahReadClick
} from './events.js'

/**
 * Create a lightweight browser DOM harness for Node tests.
 *
 * @param {{ href?: string, referrer?: string, title?: string, readyState?: string, withIdleCallback?: boolean }} [options]
 */
const setupBrowserHarness = (options = {}) => {
	const href = options.href ?? 'https://quranicaudio.com/quran/7?utm_source=quran_com#top'
	const url = new URL(href)
	/** @type {Map<string, Set<Function>>} */
	const listeners = new Map()
	/** @type {Array<{ tagName: string, src: string, async: boolean, fetchPriority?: string, attrs: Record<string, string> }>} */
	const appendedScripts = []
	/** @type {Array<{ id: number, fn: Function, opts: unknown }>} */
	const idleCallbacks = []
	let nextIdleId = 1

	const mockWindow = {
		location: {
			href: url.href,
			origin: url.origin,
			pathname: url.pathname,
			search: url.search,
			hash: url.hash,
			protocol: url.protocol
		},
		/** @type {unknown[] | undefined} */
		dataLayer: undefined,
		/** @type {Function | undefined} */
		gtag: undefined,
		addEventListener(type, fn) {
			let set = listeners.get(type)
			if (!set) {
				set = new Set()
				listeners.set(type, set)
			}
			set.add(fn)
		},
		removeEventListener(type, fn) {
			listeners.get(type)?.delete(fn)
		},
		dispatch(type) {
			const set = listeners.get(type)
			if (!set) return
			for (const fn of Array.from(set)) {
				set.delete(fn)
				fn()
			}
		}
	}

	if (options.withIdleCallback !== false) {
		mockWindow.requestIdleCallback = (fn, opts) => {
			const id = nextIdleId++
			idleCallbacks.push({ id, fn, opts })
			return id
		}
		mockWindow.cancelIdleCallback = (id) => {
			const idx = idleCallbacks.findIndex((cb) => cb.id === id)
			if (idx !== -1) idleCallbacks.splice(idx, 1)
		}
	}

	const mockDocument = {
		readyState: options.readyState ?? 'loading',
		referrer: options.referrer ?? 'https://quran.com/1?ref=test',
		title: options.title ?? 'Holy Quran Recitation by Mishary - QuranicAudio.com',
		head: {
			appendChild(node) {
				appendedScripts.push(node)
			}
		},
		createElement(tagName) {
			/** @type {Record<string, string>} */
			const attrs = {}
			return {
				tagName,
				src: '',
				async: false,
				fetchPriority: '',
				attrs,
				setAttribute(k, v) {
					attrs[k] = v
				}
			}
		},
		querySelector(selector) {
			if (selector === 'script[data-qaudio-gtag="true"]') {
				return appendedScripts.find((s) => s.attrs['data-qaudio-gtag'] === 'true') ?? null
			}
			return null
		}
	}

	const g = /** @type {any} */ (globalThis)
	const prevWindow = g.window
	const prevDocument = g.document
	g.window = mockWindow
	g.document = mockDocument

	const restore = () => {
		_resetAnalyticsForTest()
		if (prevWindow === undefined) delete g.window
		else g.window = prevWindow
		if (prevDocument === undefined) delete g.document
		else g.document = prevDocument
	}

	return {
		mockWindow,
		mockDocument,
		listeners,
		appendedScripts,
		idleCallbacks,
		restore
	}
}

/**
 * Convert gtag dataLayer Arguments entries into plain arrays for assertions.
 *
 * @param {unknown[] | undefined} dataLayer
 */
const readCalls = (dataLayer) =>
	(dataLayer ?? []).map((entry) => Array.from(/** @type {any} */ (entry)))

test('disabled config attaches zero listeners, injects no scripts, and no-ops all logging', () => {
	const env = setupBrowserHarness()
	try {
		assert.equal(initAnalytics({ enabled: false }), false)
		assert.equal(isAnalyticsEnabled(), false)
		assert.equal(env.listeners.size, 0)
		assert.equal(env.appendedScripts.length, 0)

		logPageView()
		logEvent('qari_selected', { qari_id: 7 })
		assert.equal(env.mockWindow.dataLayer, undefined)
	} finally {
		env.restore()
	}
})

test('deferred loading waits for user interaction or load+idle and flushes queued events in order', () => {
	const env = setupBrowserHarness({ readyState: 'loading' })
	try {
		assert.equal(initAnalytics({ enabled: true, measurementId: 'G-5RR310N97F', debug: true }), true)
		assert.equal(isAnalyticsEnabled(), true)

		// Script is not loaded yet before load/interaction
		assert.equal(env.appendedScripts.length, 0)
		assert.equal(env.mockWindow.dataLayer, undefined)

		// Queue initial page_view and an early event before gtag loads
		logPageView({
			url: new URL('https://quranicaudio.com/quran/7?utm_source=quran_com#top'),
			fromUrl: null,
			title: 'Holy Quran Recitation by Mishary - QuranicAudio.com'
		})
		trackQariSelected({ qariId: 7, qariName: 'Mishary Rashid', sectionId: 1, group: 'M' })

		assert.equal(env.appendedScripts.length, 0)

		// Trigger first user activation
		env.mockWindow.dispatch('pointerdown')

		assert.equal(env.appendedScripts.length, 1)
		assert.equal(
			env.appendedScripts[0].src,
			'https://www.googletagmanager.com/gtag/js?id=G-5RR310N97F'
		)
		assert.equal(env.appendedScripts[0].async, true)
		assert.equal(env.appendedScripts[0].attrs.fetchpriority, 'low')
		assert.equal(env.appendedScripts[0].fetchPriority, 'low')

		const calls = readCalls(env.mockWindow.dataLayer)
		assert.deepEqual(calls[0], [
			'set',
			{ send_page_view: false, tracking_version: TRACKING_VERSION }
		])
		assert.equal(calls[1][0], 'js')
		assert.equal(calls[2][0], 'config')
		assert.equal(calls[2][1], 'G-5RR310N97F')
		assert.equal(calls[2][2].send_page_view, false)
		assert.equal(calls[2][2].debug_mode, true)
		assert.equal(calls[2][2].page_location, 'https://quranicaudio.com/quran/7?utm_source=quran_com')
		assert.equal(calls[2][2].page_referrer, 'https://quran.com/1')

		// Queued page_view sets context and emits page_view
		assert.equal(calls[3][0], 'set')
		assert.equal(calls[3][1].page_path, '/quran/7')
		assert.equal(calls[4][0], 'event')
		assert.equal(calls[4][1], 'page_view')
		assert.equal(calls[4][2].page_type, 'qari')
		assert.equal(calls[4][2].page_referrer, 'https://quran.com/1')
		assert.equal(calls[4][2].tracking_version, TRACKING_VERSION)

		// Queued custom event flushed in order
		assert.equal(calls[5][0], 'event')
		assert.equal(calls[5][1], 'qari_selected')
		assert.deepEqual(calls[5][2], {
			qari_id: 7,
			qari_name: 'Mishary Rashid',
			section_id: 1,
			group: 'M',
			tracking_version: TRACKING_VERSION
		})
	} finally {
		env.restore()
	}
})

test('deferred loading triggers via window load + requestIdleCallback when user does not interact', () => {
	const env = setupBrowserHarness({ readyState: 'loading', withIdleCallback: true })
	try {
		initAnalytics({ enabled: true, measurementId: 'G-5RR310N97F', debug: false })
		assert.equal(env.idleCallbacks.length, 0)

		env.mockWindow.dispatch('load')
		assert.equal(env.idleCallbacks.length, 1)
		assert.equal(env.appendedScripts.length, 0)

		env.idleCallbacks[0].fn()
		assert.equal(env.appendedScripts.length, 1)

		const calls = readCalls(env.mockWindow.dataLayer)
		assert.equal(calls[2][2].debug_mode, undefined)
	} finally {
		env.restore()
	}
})

test('SPA logPageView updates gtag context and records internal referrer after initial load', () => {
	const env = setupBrowserHarness({
		href: 'https://quranicaudio.com/',
		readyState: 'complete'
	})
	try {
		initAnalytics({ enabled: true, measurementId: 'G-5RR310N97F', debug: false })
		env.mockWindow.dispatch('keydown')

		logPageView({
			url: new URL('https://quranicaudio.com/sura/1'),
			fromUrl: new URL('https://quranicaudio.com/'),
			title: 'Surah Al-Fatihah - QuranicAudio.com'
		})

		const calls = readCalls(env.mockWindow.dataLayer)
		const setCall = calls.find((c) => c[0] === 'set' && c[1]?.page_path)
		const pageViewCall = calls.find((c) => c[0] === 'event' && c[1] === 'page_view')

		assert.deepEqual(setCall?.[1], {
			page_path: '/sura/1',
			page_location: 'https://quranicaudio.com/sura/1',
			page_title: 'Surah Al-Fatihah - QuranicAudio.com'
		})
		assert.deepEqual(pageViewCall?.[2], {
			page_path: '/sura/1',
			page_location: 'https://quranicaudio.com/sura/1',
			page_title: 'Surah Al-Fatihah - QuranicAudio.com',
			page_referrer: 'https://quranicaudio.com/',
			page_type: 'surah',
			tracking_version: TRACKING_VERSION
		})
	} finally {
		env.restore()
	}
})

test('pre-load queue is capped at 50 events and destroyAnalytics cleans up pending callbacks', () => {
	const env = setupBrowserHarness({ readyState: 'complete' })
	try {
		initAnalytics({ enabled: true, measurementId: 'G-5RR310N97F', debug: false })
		for (let i = 0; i < 60; i++) {
			logEvent('qari_selected', { qari_id: i })
		}

		env.mockWindow.dispatch('scroll')
		const eventCalls = readCalls(env.mockWindow.dataLayer).filter((c) => c[0] === 'event')
		assert.equal(eventCalls.length, 50)
		assert.equal(eventCalls[0][2].qari_id, 0)
		assert.equal(eventCalls[49][2].qari_id, 49)

		destroyAnalytics()
	} finally {
		env.restore()
	}
})

test('logButtonClick, logValueChange, and domain helpers emit expected event shapes', () => {
	const env = setupBrowserHarness({ readyState: 'complete' })
	try {
		initAnalytics({ enabled: true, measurementId: 'G-5RR310N97F', debug: false })
		env.mockWindow.dispatch('touchstart')

		logButtonClick('sample_action', { count: 2 })
		logButtonClick('already_clicked', { ok: true })
		logValueChange('playback_mode', false, true, { qari_id: 7 })
		trackAudioPlayerPlayPause({
			playing: true,
			qariId: 7,
			qariName: 'Mishary',
			surahId: 1,
			surahName: 'Al-Fatihah',
			currentTimeSec: 12.6,
			durationSec: 45.2
		})
		trackAudioPlaybackStarted({
			qariId: 7,
			qariName: 'Mishary',
			surahId: 1,
			surahName: 'Al-Fatihah (The Opener)',
			range: formatSurahRange(1, 7),
			startSource: 'surah_row',
			startPage: 'qari_page',
			playbackSpeed: '1x',
			repeat: true,
			loopNumber: 2,
			audioFormat: 'opus',
			streamDefault: 'auto'
		})
		trackAudioDownloadClick({
			qariId: 7,
			qariName: 'Mishary',
			surahId: 1,
			surahName: 'Al-Fatihah (The Opener)',
			startPage: 'qari_page'
		})
		trackAudioListeningTime({
			durationSeconds: 30,
			playbackSpeed: getPlaybackSpeed(1.25),
			qariId: 5,
			qariName: 'Mishary',
			sectionId: 4,
			sectionName: 'Recitations with Translations',
			surahId: 2,
			surahName: 'Al-Baqarah (The Cow)',
			range: formatSurahRange(2, 286),
			audioFormat: 'opus',
			streamDefault: 'auto',
			startSource: 'surah_row',
			startPage: 'qari_page',
			startPositionSec: 15.2,
			endPositionSec: 45.8,
			trackDurationSec: 100.4,
			repeat: false,
			shuffle: true,
			loopNumber: 2,
			isBackground: true,
			flushReason: 'checkpoint'
		})
		trackAudioListeningTime({
			durationSeconds: 0,
			playbackSpeed: '1x',
			qariId: 5,
			surahId: 2,
			audioFormat: 'mp3'
		})
		trackAudioPlaybackCompleted({
			qariId: 5,
			qariName: 'Mishary',
			surahId: 108,
			surahName: 'Al-Kawthar (The Abundance)',
			range: formatSurahRange(108, 3),
			durationSec: 12.8,
			audioFormat: 'opus',
			repeat: true,
			loopNumber: 3
		})
		trackAudioPlaybackFailed({
			errorType: 'not_found',
			httpStatus: 404,
			qariId: 5,
			qariName: 'Mishary',
			surahId: 2,
			surahName: 'Al-Baqarah (The Cow)',
			range: formatSurahRange(2, 286),
			audioFormat: 'mp3',
			streamDefault: 'auto'
		})
		trackSurahPlayClick({
			qariId: 5,
			qariName: 'Mishary',
			surahId: 1,
			surahName: 'Al-Fatihah (The Opener)',
			startSource: 'surah_row',
			startPage: 'qari_page'
		})
		trackSurahReadClick({
			qariId: 5,
			surahId: 1,
			startPage: 'qari_page'
		})

		const events = readCalls(env.mockWindow.dataLayer)
			.filter((c) => c[0] === 'event')
			.map((c) => ({ name: c[1], params: c[2] }))

		// Enforce GA4 contracts on every emitted event
		for (const ev of events) {
			assert.equal('source' in ev.params, false, `Event ${ev.name} must not send reserved "source"`)
			assert.equal(
				ev.params.tracking_version,
				TRACKING_VERSION,
				`Event ${ev.name} must carry tracking_version`
			)
			assert.ok(
				Object.keys(ev.params).length <= 25,
				`Event ${ev.name} exceeds GA4 25-param limit (${Object.keys(ev.params).length})`
			)
		}

		assert.deepEqual(events[0], {
			name: 'sample_action_clicked',
			params: { count: 2, tracking_version: TRACKING_VERSION }
		})
		assert.deepEqual(events[1], {
			name: 'already_clicked',
			params: { ok: true, tracking_version: TRACKING_VERSION }
		})
		assert.deepEqual(events[2], {
			name: 'playback_mode_change',
			params: {
				current_value: false,
				new_value: true,
				qari_id: 7,
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[3], {
			name: 'audio_player_pause_clicked',
			params: {
				qari_id: 7,
				qari_name: 'Mishary',
				surah_id: 1,
				surah_name: 'Al-Fatihah',
				current_time_sec: 13,
				duration_sec: 45,
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[4], {
			name: 'audio_playback_started',
			params: {
				qari_id: 7,
				qari_name: 'Mishary',
				surah_id: 1,
				surah_number: 1,
				surah_name: 'Al-Fatihah (The Opener)',
				range: '1:1-1:7',
				start_source: 'surah_row',
				start_page: 'qari_page',
				playback_speed: '1x',
				repeat: true,
				repeat_range_count: -1,
				repeat_each_verse_count: 1,
				loop_number: 2,
				audio_format: 'opus',
				stream_default: 'auto',
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[5], {
			name: 'audio_download_clicked',
			params: {
				qari_id: 7,
				qari_name: 'Mishary',
				surah_id: 1,
				surah_name: 'Al-Fatihah (The Opener)',
				start_page: 'qari_page',
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[6], {
			name: 'audio_listening_time',
			params: {
				duration_seconds: 30,
				playback_speed: '1.25x',
				qari_id: 5,
				qari_name: 'Mishary',
				section_id: 4,
				section_name: 'Recitations with Translations',
				audio_type: 'translation_audio',
				surah_id: 2,
				surah_number: 2,
				surah_name: 'Al-Baqarah (The Cow)',
				range: '2:1-2:286',
				audio_format: 'opus',
				stream_default: 'auto',
				start_source: 'surah_row',
				start_page: 'qari_page',
				start_position_sec: 15,
				end_position_sec: 45,
				track_duration_sec: 100,
				progress_percent: 46,
				repeat: false,
				shuffle: true,
				loop_number: 2,
				is_background: true,
				flush_reason: 'checkpoint',
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[7], {
			name: 'audio_playback_completed',
			params: {
				qari_id: 5,
				qari_name: 'Mishary',
				surah_id: 108,
				surah_number: 108,
				surah_name: 'Al-Kawthar (The Abundance)',
				range: '108:1-108:3',
				duration_sec: 13,
				audio_format: 'opus',
				repeat: true,
				loop_number: 3,
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[8], {
			name: 'audio_playback_failed',
			params: {
				error_type: 'not_found',
				http_status: 404,
				qari_id: 5,
				qari_name: 'Mishary',
				surah_id: 2,
				surah_number: 2,
				surah_name: 'Al-Baqarah (The Cow)',
				range: '2:1-2:286',
				audio_format: 'mp3',
				stream_default: 'auto',
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[9], {
			name: 'surah_play_clicked',
			params: {
				qari_id: 5,
				qari_name: 'Mishary',
				surah_id: 1,
				surah_name: 'Al-Fatihah (The Opener)',
				start_source: 'surah_row',
				start_page: 'qari_page',
				tracking_version: TRACKING_VERSION
			}
		})
		assert.deepEqual(events[10], {
			name: 'surah_read_clicked',
			params: {
				qari_id: 5,
				surah_id: 1,
				start_page: 'qari_page',
				tracking_version: TRACKING_VERSION
			}
		})
		assert.equal(events.length, 11)
	} finally {
		env.restore()
	}
})

test('sanitizeParams drops non-finite/null/empty values, redacts emails, and caps string length', () => {
	const longString = 'a'.repeat(150)
	const result = sanitizeParams({
		validStr: '  hello  ',
		emptyStr: '   ',
		emailStr: 'contact user@example.com now',
		longStr: longString,
		finiteNum: 42,
		nanNum: Number.NaN,
		infNum: Number.POSITIVE_INFINITY,
		boolVal: false,
		nullVal: null,
		undefVal: undefined
	})

	assert.deepEqual(result, {
		validStr: 'hello',
		emailStr: 'contact [redacted] now',
		longStr: 'a'.repeat(100),
		finiteNum: 42,
		boolVal: false
	})
})

test('getPageType maps all QuranicAudio routes accurately', () => {
	assert.equal(getPageType('/'), 'home')
	assert.equal(getPageType('/qaris'), 'qaris')
	assert.equal(getPageType('/section/2'), 'section')
	assert.equal(getPageType('/quran/7'), 'qari')
	assert.equal(getPageType('/sura/1'), 'surah')
	assert.equal(getPageType('/download/123'), 'download')
	assert.equal(getPageType('/stream.m3u/123'), 'stream')
	assert.equal(getPageType('/about'), 'about')
	assert.equal(getPageType('/unknown', true), 'error')
	assert.equal(getPageType('/unknown', false), 'other')
})

test('getDestinationHost resolves absolute and relative URLs safely', () => {
	assert.equal(getDestinationHost('https://quran.com/1'), 'quran.com')
	assert.equal(getDestinationHost('/quran/7'), 'quranicaudio.com')
	assert.equal(getDestinationHost(''), '')
})

test('formatSurahRange, formatSurahName, and getMediaErrorType handle valid and edge inputs', () => {
	assert.equal(formatSurahRange(2, 286), '2:1-2:286')
	assert.equal(formatSurahRange(0, 7), undefined)
	assert.equal(formatSurahRange(1, undefined), undefined)

	assert.equal(
		formatSurahName({ id: 2, name: { simple: 'Al-Baqarah', english: 'The Cow' } }),
		'Al-Baqarah (The Cow)'
	)
	assert.equal(formatSurahName({ id: 2, name: { simple: 'Al-Baqarah' } }), 'Al-Baqarah')
	assert.equal(formatSurahName(null), undefined)

	assert.equal(getMediaErrorType({ code: 4 }, true), 'network')
	assert.equal(getMediaErrorType({ code: 1 }, false), 'aborted')
	assert.equal(getMediaErrorType({ code: 2 }, false), 'network')
	assert.equal(getMediaErrorType({ code: 3 }, false), 'decode')
	assert.equal(getMediaErrorType({ code: 4 }, false), 'src_not_supported')
	assert.equal(getMediaErrorType(null, false), 'unknown')

	assert.equal(getHttpAudioErrorType(404), 'not_found')
	assert.equal(getHttpAudioErrorType(410), 'not_found')
	assert.equal(getHttpAudioErrorType(500), 'network')
	assert.equal(getHttpAudioErrorType(503), 'network')
	assert.equal(getHttpAudioErrorType(408), 'network')
	assert.equal(getHttpAudioErrorType(429), 'network')
	assert.equal(getHttpAudioErrorType(200), 'src_not_supported')
	assert.equal(getHttpAudioErrorType(403), 'src_not_supported')
})

test('resolveMediaError distinguishes missing 404/410 audio files from unsupported formats via HEAD', async () => {
	/** @type {Array<{ url: unknown, init: RequestInit | undefined }>} */
	const calls = []
	const makeFetch = (status) => /** @type {typeof fetch} */ async (url, init) => {
		calls.push({ url, init })
		return /** @type {Response} */ ({ status })
	}

	const missing = await resolveMediaError({
		mediaError: { code: 4 },
		src: 'https://download.quranicaudio.com/quran/test/999.mp3',
		isOffline: false,
		fetchFn: makeFetch(404)
	})
	assert.deepEqual(missing, { errorType: 'not_found', httpStatus: 404 })
	assert.equal(calls.length, 1)
	assert.equal(calls[0].url, 'https://download.quranicaudio.com/quran/test/999.mp3')
	assert.equal(calls[0].init?.method, 'HEAD')

	const gone = await resolveMediaError({
		mediaError: { code: 4 },
		src: 'https://download.quranicaudio.com/quran/test/998.mp3',
		isOffline: false,
		fetchFn: makeFetch(410)
	})
	assert.deepEqual(gone, { errorType: 'not_found', httpStatus: 410 })

	const unsupported = await resolveMediaError({
		mediaError: { code: 4 },
		src: 'https://download.quranicaudio.com/quran/test/001.mp3',
		isOffline: false,
		fetchFn: makeFetch(200)
	})
	assert.deepEqual(unsupported, { errorType: 'src_not_supported', httpStatus: 200 })

	const serverErr = await resolveMediaError({
		mediaError: { code: 4 },
		src: 'https://download.quranicaudio.com/quran/test/001.mp3',
		isOffline: false,
		fetchFn: makeFetch(503)
	})
	assert.deepEqual(serverErr, { errorType: 'network', httpStatus: 503 })

	const rejected = await resolveMediaError({
		mediaError: { code: 4 },
		src: 'https://download.quranicaudio.com/quran/test/001.mp3',
		isOffline: false,
		fetchFn: /** @type {typeof fetch} */ (
			async () => {
				throw new TypeError('Failed to fetch')
			}
		)
	})
	assert.deepEqual(rejected, { errorType: 'src_not_supported' })

	// Non-code-4 and offline errors must not trigger a HEAD probe
	const callsBefore = calls.length
	const decodeErr = await resolveMediaError({
		mediaError: { code: 3 },
		src: 'https://download.quranicaudio.com/quran/test/001.mp3',
		isOffline: false,
		fetchFn: makeFetch(404)
	})
	assert.deepEqual(decodeErr, { errorType: 'decode' })

	const offlineErr = await resolveMediaError({
		mediaError: { code: 4 },
		src: 'https://download.quranicaudio.com/quran/test/999.mp3',
		isOffline: true,
		fetchFn: makeFetch(404)
	})
	assert.deepEqual(offlineErr, { errorType: 'network' })
	assert.equal(calls.length, callsBefore)
})

test('contract: every event name in ANALYTICS_EVENTS is valid GA4 snake_case and <= 40 chars', () => {
	const values = Object.values(ANALYTICS_EVENTS)
	assert.equal(values.length, new Set(values).size, 'Duplicate event names found')

	for (const name of values) {
		assert.ok(
			name.length <= 40,
			`Event name "${name}" exceeds GA4 40-character limit (${name.length})`
		)
		assert.match(name, /^[a-z][a-z0-9_]*$/, `Event name "${name}" must be snake_case`)
	}
})
