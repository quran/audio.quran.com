import assert from 'node:assert/strict'
import test from 'node:test'
import {
	ACTIVE_CHECKPOINT_INTERVAL_MS,
	createAudioListeningController,
	createAudioListeningTracker,
	finalizeAudioListening,
	recordAudioListeningSnapshot
} from './audio-listening-tracker.js'
import { getPlaybackSpeed } from './events.js'

/**
 * @param {Partial<import('./audio-listening-tracker.js').AudioListeningSnapshot>} [overrides]
 * @returns {import('./audio-listening-tracker.js').AudioListeningSnapshot}
 */
const makeSnapshot = (overrides = {}) => ({
	qariId: 5,
	qariName: 'Mishari Rashid al-`Afasy',
	surahId: 2,
	surahName: 'Al-Baqarah (The Cow)',
	audioFormat: 'opus',
	playbackSpeed: '1x',
	audioTimeSeconds: 0,
	...overrides
})

/**
 * Create a controllable fake DOM + timer harness for controller lifecycle tests.
 */
const createControllerHarness = (initialState = {}) => {
	const state = {
		playing: false,
		seeking: false,
		currentTime: 0,
		playbackRate: 1,
		qariId: 5,
		qariName: 'Mishari Rashid al-`Afasy',
		surahId: 1,
		surahName: 'Al-Fatihah (The Opener)',
		/** @type {'opus' | 'mp3'} */
		audioFormat: 'opus',
		...initialState
	}

	/** @type {import('./audio-listening-tracker.js').AudioListeningEntry[]} */
	const logged = []
	/** @type {Map<string, Set<Function>>} */
	const winListeners = new Map()
	/** @type {Map<string, Set<Function>>} */
	const docListeners = new Map()
	/** @type {Array<{ id: number, fn: Function, ms: number }>} */
	const intervals = []
	let nextIntervalId = 1

	const mockWin = {
		addEventListener(type, fn) {
			let set = winListeners.get(type)
			if (!set) {
				set = new Set()
				winListeners.set(type, set)
			}
			set.add(fn)
		},
		removeEventListener(type, fn) {
			winListeners.get(type)?.delete(fn)
		},
		dispatch(type) {
			for (const fn of Array.from(winListeners.get(type) ?? [])) fn()
		}
	}

	const mockDoc = {
		/** @type {DocumentVisibilityState} */
		visibilityState: 'visible',
		addEventListener(type, fn) {
			let set = docListeners.get(type)
			if (!set) {
				set = new Set()
				docListeners.set(type, set)
			}
			set.add(fn)
		},
		removeEventListener(type, fn) {
			docListeners.get(type)?.delete(fn)
		},
		dispatchVisibility(nextVisibility) {
			mockDoc.visibilityState = nextVisibility
			for (const fn of Array.from(docListeners.get('visibilitychange') ?? [])) fn()
		}
	}

	const controller = createAudioListeningController({
		isPlaying: () => state.playing && !state.seeking,
		getAudioTimeSeconds: () => state.currentTime,
		getSnapshot: () => ({
			qariId: state.qariId,
			qariName: state.qariName,
			surahId: state.surahId,
			surahName: state.surahName,
			audioFormat: state.audioFormat,
			playbackSpeed: getPlaybackSpeed(state.playbackRate),
			audioTimeSeconds: state.currentTime
		}),
		onLogEntry: (entry) => logged.push(entry),
		win: mockWin,
		doc: mockDoc,
		setIntervalFn: /** @type {any} */ (
			(fn, ms) => {
				const id = nextIntervalId++
				intervals.push({ id, fn, ms })
				return id
			}
		),
		clearIntervalFn: /** @type {any} */ (
			(id) => {
				const idx = intervals.findIndex((i) => i.id === id)
				if (idx !== -1) intervals.splice(idx, 1)
			}
		)
	})

	return {
		state,
		logged,
		intervals,
		winListeners,
		docListeners,
		mockWin,
		mockDoc,
		controller,
		tickCheckpoint() {
			for (const item of Array.from(intervals)) item.fn()
		}
	}
}

test('calculates listening duration from audio timestamps', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 10 }))

	assert.deepEqual(finalizeAudioListening(tracker, 40), [
		{
			qariId: 5,
			qariName: 'Mishari Rashid al-`Afasy',
			surahId: 2,
			surahName: 'Al-Baqarah (The Cow)',
			audioFormat: 'opus',
			playbackSpeed: '1x',
			durationSeconds: 30
		}
	])
})

test('rounds down with a minimum of one second for real listening and drops zero-second entries', () => {
	const shortTracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(shortTracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.equal(finalizeAudioListening(shortTracker, 10.4)[0]?.durationSeconds, 1)

	const fractionalTracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(fractionalTracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.equal(finalizeAudioListening(fractionalTracker, 22.9)[0]?.durationSeconds, 12)

	const zeroTracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(zeroTracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.deepEqual(finalizeAudioListening(zeroTracker, 10), [])
})

test('ignores negative audio timestamp deltas such as repeat loop wraparound', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0 }))
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 30 }))
	// Track loops back to 0.2s
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0.2 }))
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 10.2 }))

	const entries = finalizeAudioListening(tracker, 15.2)
	assert.equal(entries.length, 1)
	assert.equal(entries[0].durationSeconds, 45)
})

test('splits listening seconds when playback speed changes', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0, playbackSpeed: '1x' }))
	recordAudioListeningSnapshot(
		tracker,
		makeSnapshot({ audioTimeSeconds: 5, playbackSpeed: '1.25x' })
	)

	assert.deepEqual(
		finalizeAudioListening(tracker, 12).map(({ durationSeconds, playbackSpeed }) => ({
			durationSeconds,
			playbackSpeed
		})),
		[
			{ durationSeconds: 5, playbackSpeed: '1x' },
			{ durationSeconds: 7, playbackSpeed: '1.25x' }
		]
	)
})

test('resets after finalize so double-finalize is idempotent', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.equal(finalizeAudioListening(tracker, 20).length, 1)
	assert.deepEqual(finalizeAudioListening(tracker, 30), [])
})

test('controller flushes at 60s active checkpoints and restarts cleanly while playing', () => {
	const h = createControllerHarness()
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		assert.equal(h.intervals.length, 1)
		assert.equal(h.intervals[0].ms, ACTIVE_CHECKPOINT_INTERVAL_MS)

		h.state.currentTime = 30
		h.controller.onTimeUpdate()
		h.state.currentTime = 60
		h.tickCheckpoint()

		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 60)

		// Continues tracking seamlessly after checkpoint restart
		h.state.currentTime = 85
		h.state.playing = false
		h.controller.onPause()

		assert.equal(h.intervals.length, 0)
		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 25)
	} finally {
		h.controller.destroy()
	}
})

test('controller flushes before progress-bar seek without counting the seek jump', () => {
	const h = createControllerHarness()
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 15
		h.controller.onTimeUpdate()

		// Progress bar click: flush pre-seek, move currentTime, seeking -> seeked
		h.state.currentTime = 15.6
		h.controller.onBeforeSeek()
		h.state.seeking = true
		h.state.currentTime = 120
		h.controller.onSeeking()
		h.controller.onTimeUpdate() // ignored while seeking
		h.state.seeking = false
		h.controller.onSeeked()

		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 15)

		// Play 10s from new position (120 -> 130)
		h.state.currentTime = 130
		h.state.playing = false
		h.controller.onPause()

		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 10)
	} finally {
		h.controller.destroy()
	}
})

test('controller native/OS seeking flushes accumulated time without counting the jump', () => {
	const h = createControllerHarness()
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 12
		h.controller.onTimeUpdate()

		// OS/browser seek jumps currentTime directly to 200 before firing seeking
		h.state.seeking = true
		h.state.currentTime = 200
		h.controller.onSeeking()
		h.state.seeking = false
		h.controller.onSeeked()

		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 12)

		h.state.currentTime = 208
		h.controller.onEnded()

		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 8)
	} finally {
		h.controller.destroy()
	}
})

test('controller flushes previous track before switching to a new track', () => {
	const h = createControllerHarness({ surahId: 1, surahName: 'Al-Fatihah' })
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 22
		h.controller.onTimeUpdate()
		h.state.currentTime = 25

		// Track switch flushes Surah 1 before src/currentTime reset to Surah 2 at 0
		h.controller.onBeforeTrackChange()
		h.state.surahId = 2
		h.state.surahName = 'Al-Baqarah'
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 18
		h.state.playing = false
		h.controller.onPause()

		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[0].surahId, 1)
		assert.equal(h.logged[0].durationSeconds, 25)
		assert.equal(h.logged[1].surahId, 2)
		assert.equal(h.logged[1].durationSeconds, 18)
	} finally {
		h.controller.destroy()
	}
})

test('visibilitychange hidden flushes and keeps tracking background audio; pagehide flushes once', () => {
	const h = createControllerHarness()
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		// Tab hidden after 20s -> flushes 20s and restarts
		h.state.currentTime = 20
		h.mockDoc.dispatchVisibility('hidden')
		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 20)

		// Audio keeps playing in background tab for 60s -> checkpoint flushes 60s
		h.state.currentTime = 80
		h.tickCheckpoint()
		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 60)

		// User closes tab while still hidden at 95s -> pagehide flushes remaining 15s
		h.state.currentTime = 95
		h.mockWin.dispatch('pagehide')
		assert.equal(h.logged.length, 3)
		assert.equal(h.logged[2].durationSeconds, 15)

		// Subsequent pagehide or destroy does not double-flush
		h.state.currentTime = 100
		h.mockWin.dispatch('pagehide')
		h.controller.destroy()
		assert.equal(h.logged.length, 3)
	} finally {
		h.controller.destroy()
	}
})

test('returning to visible after pagehide resets exit guard and cleans up listeners on destroy', () => {
	const h = createControllerHarness()
	h.state.playing = true
	h.state.currentTime = 0
	h.controller.onPlay()

	h.state.currentTime = 10
	h.mockWin.dispatch('pagehide')
	assert.equal(h.logged.length, 1)

	// Simulated bfcache return
	h.mockWin.dispatch('pageshow')
	h.mockDoc.dispatchVisibility('visible')
	h.state.currentTime = 10
	h.controller.onPlay()
	h.state.currentTime = 17
	h.controller.destroy()

	assert.equal(h.logged.length, 2)
	assert.equal(h.logged[1].durationSeconds, 7)
	assert.equal(h.winListeners.get('pagehide')?.size ?? 0, 0)
	assert.equal(h.winListeners.get('pageshow')?.size ?? 0, 0)
	assert.equal(h.docListeners.get('visibilitychange')?.size ?? 0, 0)
})

test('ratechange attributes prior listening time to previous playback speed', () => {
	const h = createControllerHarness({ playbackRate: 1 })
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 10
		h.state.playbackRate = 1.5
		h.controller.onRateChange()

		h.state.currentTime = 24
		h.state.playing = false
		h.controller.onPause()

		assert.deepEqual(
			h.logged.map(({ durationSeconds, playbackSpeed }) => ({ durationSeconds, playbackSpeed })),
			[
				{ durationSeconds: 10, playbackSpeed: '1x' },
				{ durationSeconds: 14, playbackSpeed: '1.5x' }
			]
		)
	} finally {
		h.controller.destroy()
	}
})
