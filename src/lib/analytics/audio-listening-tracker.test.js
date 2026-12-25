import assert from 'node:assert/strict'
import test from 'node:test'
import {
	ACTIVE_CHECKPOINT_INTERVAL_MS,
	MAX_EVENT_DURATION_SECONDS,
	createAudioListeningController,
	createAudioListeningTracker,
	finalizeAudioListening,
	recordAudioListeningSnapshot
} from './audio-listening-tracker.js'
import { getAudioType, getPlaybackSpeed } from './events.js'

/**
 * @param {Partial<import('./audio-listening-tracker.js').AudioListeningSnapshot>} [overrides]
 * @returns {import('./audio-listening-tracker.js').AudioListeningSnapshot}
 */
const makeSnapshot = (overrides = {}) => ({
	qariId: 5,
	qariName: 'Mishari Rashid al-`Afasy',
	sectionId: 1,
	sectionName: 'Recitations',
	surahId: 2,
	surahName: 'Al-Baqarah (The Cow)',
	range: '2:1-2:286',
	audioFormat: 'opus',
	streamDefault: 'auto',
	startSource: 'surah_row',
	startPage: 'qari_page',
	playbackSpeed: '1x',
	trackDurationSec: 3600,
	repeat: false,
	shuffle: false,
	loopNumber: 1,
	isBackground: false,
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
		duration: 180,
		playbackRate: 1,
		qariId: 5,
		qariName: 'Mishari Rashid al-`Afasy',
		sectionId: 1,
		sectionName: 'Recitations',
		surahId: 1,
		surahName: 'Al-Fatihah (The Opener)',
		range: '1:1-1:7',
		/** @type {'opus' | 'mp3'} */
		audioFormat: 'opus',
		streamDefault: 'auto',
		/** @type {import('./events.js').PlaybackStartSource} */
		startSource: 'surah_row',
		/** @type {import('./events.js').StartPage} */
		startPage: 'qari_page',
		repeat: false,
		shuffle: false,
		loopNumber: 1,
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
			sectionId: state.sectionId,
			sectionName: state.sectionName,
			surahId: state.surahId,
			surahName: state.surahName,
			range: state.range,
			audioFormat: state.audioFormat,
			streamDefault: state.streamDefault,
			startSource: state.startSource,
			startPage: state.startPage,
			playbackSpeed: getPlaybackSpeed(state.playbackRate),
			trackDurationSec: state.duration,
			repeat: state.repeat,
			shuffle: state.shuffle,
			loopNumber: state.loopNumber,
			isBackground: mockDoc.visibilityState === 'hidden',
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

test('calculates listening duration, range, and start/end positions from audio timestamps', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 10 }))

	assert.deepEqual(finalizeAudioListening(tracker, 40, 'pause'), [
		{
			qariId: 5,
			qariName: 'Mishari Rashid al-`Afasy',
			sectionId: 1,
			sectionName: 'Recitations',
			surahId: 2,
			surahName: 'Al-Baqarah (The Cow)',
			range: '2:1-2:286',
			audioFormat: 'opus',
			streamDefault: 'auto',
			startSource: 'surah_row',
			startPage: 'qari_page',
			playbackSpeed: '1x',
			trackDurationSec: 3600,
			repeat: false,
			shuffle: false,
			loopNumber: 1,
			isBackground: false,
			durationSeconds: 30,
			startPositionSec: 10,
			endPositionSec: 40,
			flushReason: 'pause'
		}
	])
})

test('getAudioType classifies section 4 as translation_audio and others as recitation', () => {
	assert.equal(getAudioType(1), 'recitation')
	assert.equal(getAudioType(2), 'recitation')
	assert.equal(getAudioType(3), 'recitation')
	assert.equal(getAudioType(4), 'translation_audio')
	assert.equal(getAudioType(undefined), 'recitation')
})

test('rounds terminal flushes accurately with minimum 1s for real listening and drops zero-second entries', () => {
	const shortTracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(shortTracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.equal(finalizeAudioListening(shortTracker, 10.4)[0]?.durationSeconds, 1)

	const fractionalTracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(fractionalTracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.equal(finalizeAudioListening(fractionalTracker, 22.9)[0]?.durationSeconds, 13)

	const zeroTracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(zeroTracker, makeSnapshot({ audioTimeSeconds: 10 }))
	assert.deepEqual(finalizeAudioListening(zeroTracker, 10), [])
})

test('caps single emitted events at 60s by chunking large background-throttled deltas', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0 }))

	const entries = finalizeAudioListening(tracker, 185.4, 'checkpoint', { preserveRemainder: true })
	assert.deepEqual(
		entries.map(({ durationSeconds, startPositionSec, endPositionSec }) => ({
			durationSeconds,
			startPositionSec,
			endPositionSec
		})),
		[
			{ durationSeconds: 60, startPositionSec: 0, endPositionSec: 60 },
			{ durationSeconds: 60, startPositionSec: 60, endPositionSec: 120 },
			{ durationSeconds: 60, startPositionSec: 120, endPositionSec: 180 },
			{ durationSeconds: 5, startPositionSec: 180, endPositionSec: 185 }
		]
	)
	assert.ok(entries.every((e) => e.durationSeconds <= MAX_EVENT_DURATION_SECONDS))
})

test('carries fractional seconds across checkpoints so 5 minutes played equals 300s reported', () => {
	const h = createControllerHarness({ duration: 600 })
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		// Simulate 4 slightly-early 59.8s/59.9s checkpoints + pause at 300.0s
		const marks = [59.8, 119.7, 179.7, 239.8]
		for (const t of marks) {
			h.state.currentTime = t
			h.tickCheckpoint()
		}

		h.state.currentTime = 300.0
		h.state.playing = false
		h.controller.onPause()

		const totalReported = h.logged.reduce((sum, e) => sum + e.durationSeconds, 0)
		assert.equal(totalReported, 300)
		assert.ok(h.logged.every((e) => e.durationSeconds <= MAX_EVENT_DURATION_SECONDS))
	} finally {
		h.controller.destroy()
	}
})

test('carries fractional seconds across Repeat loops and emits flush_reason=loop with loopNumber', () => {
	const h = createControllerHarness({
		surahId: 108,
		surahName: 'Al-Kawthar (The Abundance)',
		range: '108:1-108:3',
		duration: 12.8,
		repeat: true
	})
	try {
		// 5 loops of 12.8s = 64.0s total
		for (let i = 1; i <= 5; i++) {
			h.state.loopNumber = i
			h.state.playing = true
			h.state.currentTime = 0
			h.controller.onPlay()
			h.state.currentTime = 12.8
			h.controller.onLoopEnded()
		}

		assert.equal(h.logged.length, 5)
		assert.ok(h.logged.every((e) => e.flushReason === 'loop'))
		assert.deepEqual(
			h.logged.map((e) => e.loopNumber),
			[1, 2, 3, 4, 5]
		)
		assert.deepEqual(
			h.logged.map((e) => e.durationSeconds),
			[12, 13, 13, 13, 13]
		)
		assert.equal(
			h.logged.reduce((sum, e) => sum + e.durationSeconds, 0),
			64
		)
	} finally {
		h.controller.destroy()
	}
})

test('onTimeUpdate auto-flushes a checkpoint at 60s when setInterval is throttled', () => {
	const h = createControllerHarness({ duration: 300 })
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 60.4
		h.controller.onTimeUpdate()

		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 60)
		assert.equal(h.logged[0].flushReason, 'checkpoint')
	} finally {
		h.controller.destroy()
	}
})

test('ignores negative audio timestamp deltas', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0 }))
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 30 }))
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0.2 }))
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 10.2 }))

	const entries = finalizeAudioListening(tracker, 15.2)
	assert.equal(entries.length, 1)
	assert.equal(entries[0].durationSeconds, 45)
})

test('splits listening seconds and positions when playback speed changes', () => {
	const tracker = createAudioListeningTracker()
	recordAudioListeningSnapshot(tracker, makeSnapshot({ audioTimeSeconds: 0, playbackSpeed: '1x' }))
	recordAudioListeningSnapshot(
		tracker,
		makeSnapshot({ audioTimeSeconds: 5, playbackSpeed: '1.25x' })
	)

	assert.deepEqual(
		finalizeAudioListening(tracker, 12).map(
			({ durationSeconds, playbackSpeed, startPositionSec, endPositionSec }) => ({
				durationSeconds,
				playbackSpeed,
				startPositionSec,
				endPositionSec
			})
		),
		[
			{ durationSeconds: 5, playbackSpeed: '1x', startPositionSec: 0, endPositionSec: 5 },
			{ durationSeconds: 7, playbackSpeed: '1.25x', startPositionSec: 5, endPositionSec: 12 }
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
		assert.equal(h.logged[0].startPositionSec, 0)
		assert.equal(h.logged[0].endPositionSec, 60)
		assert.equal(h.logged[0].flushReason, 'checkpoint')

		h.state.currentTime = 85
		h.state.playing = false
		h.controller.onPause()

		assert.equal(h.intervals.length, 0)
		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 25)
		assert.equal(h.logged[1].startPositionSec, 60)
		assert.equal(h.logged[1].endPositionSec, 85)
		assert.equal(h.logged[1].flushReason, 'pause')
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

		h.state.currentTime = 15.6
		h.controller.onBeforeSeek()
		h.state.seeking = true
		h.state.currentTime = 120
		h.controller.onSeeking()
		h.controller.onTimeUpdate()
		h.state.seeking = false
		h.controller.onSeeked()

		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 16)
		assert.equal(h.logged[0].startPositionSec, 0)
		assert.equal(h.logged[0].endPositionSec, 15)
		assert.equal(h.logged[0].flushReason, 'seek')

		h.state.currentTime = 130
		h.state.playing = false
		h.controller.onPause()

		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 10)
		assert.equal(h.logged[1].startPositionSec, 120)
		assert.equal(h.logged[1].endPositionSec, 130)
		assert.equal(h.logged[1].flushReason, 'pause')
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

		h.state.seeking = true
		h.state.currentTime = 200
		h.controller.onSeeking()
		h.state.seeking = false
		h.controller.onSeeked()

		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 12)
		assert.equal(h.logged[0].flushReason, 'seek')

		h.state.currentTime = 208
		h.controller.onEnded()

		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 8)
		assert.equal(h.logged[1].flushReason, 'ended')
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
		assert.equal(h.logged[0].flushReason, 'track_change')
		assert.equal(h.logged[1].surahId, 2)
		assert.equal(h.logged[1].durationSeconds, 18)
		assert.equal(h.logged[1].flushReason, 'pause')
	} finally {
		h.controller.destroy()
	}
})

test('visibilitychange accurately attributes foreground vs background listening and pagehide flushes once', () => {
	const h = createControllerHarness()
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 20
		h.mockDoc.dispatchVisibility('hidden')
		assert.equal(h.logged.length, 1)
		assert.equal(h.logged[0].durationSeconds, 20)
		assert.equal(h.logged[0].isBackground, false)
		assert.equal(h.logged[0].flushReason, 'visibility_hidden')

		h.state.currentTime = 80
		h.tickCheckpoint()
		assert.equal(h.logged.length, 2)
		assert.equal(h.logged[1].durationSeconds, 60)
		assert.equal(h.logged[1].isBackground, true)
		assert.equal(h.logged[1].flushReason, 'checkpoint')

		h.state.currentTime = 95
		h.mockWin.dispatch('pagehide')
		assert.equal(h.logged.length, 3)
		assert.equal(h.logged[2].durationSeconds, 15)
		assert.equal(h.logged[2].isBackground, true)
		assert.equal(h.logged[2].flushReason, 'pagehide')

		h.state.currentTime = 100
		h.mockWin.dispatch('pagehide')
		h.controller.destroy()
		assert.equal(h.logged.length, 3)
	} finally {
		h.controller.destroy()
	}
})

test('returning from hidden to visible splits background and resumed foreground listening cleanly', () => {
	const h = createControllerHarness()
	try {
		h.state.playing = true
		h.state.currentTime = 0
		h.controller.onPlay()

		h.state.currentTime = 10
		h.mockDoc.dispatchVisibility('hidden')

		h.state.currentTime = 22
		h.mockDoc.dispatchVisibility('visible')
		h.state.currentTime = 30
		h.state.playing = false
		h.controller.onPause()

		assert.deepEqual(
			h.logged.map(({ durationSeconds, isBackground, flushReason }) => ({
				durationSeconds,
				isBackground,
				flushReason
			})),
			[
				{ durationSeconds: 10, isBackground: false, flushReason: 'visibility_hidden' },
				{ durationSeconds: 12, isBackground: true, flushReason: 'pause' },
				{ durationSeconds: 8, isBackground: false, flushReason: 'pause' }
			]
		)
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
	assert.equal(h.logged[0].flushReason, 'pagehide')

	h.mockWin.dispatch('pageshow')
	h.mockDoc.dispatchVisibility('visible')
	h.state.currentTime = 10
	h.controller.onPlay()
	h.state.currentTime = 17
	h.controller.destroy()

	assert.equal(h.logged.length, 2)
	assert.equal(h.logged[1].durationSeconds, 7)
	assert.equal(h.logged[1].flushReason, 'unmount')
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
