/**
 * Audio listening duration tracker for QuranicAudio.
 *
 * Mirrors quran.com-fe's `useAudioActivityDayTracking` GA4 analytics behavior
 * (without logged-in Activity Day API sync), enriched with playback position,
 * reciter section/audio type, player mode, background-tab state, and flush reason:
 * - Counts actual listening seconds from `<audio>.currentTime` forward deltas so
 *   buffering, stalls, and pauses never inflate duration
 * - Ignores negative deltas (repeat/loop wraparound)
 * - Splits durations cleanly across playback speed, format, visibility, or track changes
 * - Emits `audio_listening_time` on 60s active checkpoints, pause, track end,
 *   seek (excluding seek jumps), track switch, `visibilitychange` (hidden -> flush
 *   & restart so background listening continues), `pagehide`, and unmount
 * - Rounds positive listening durations with `Math.max(1, Math.floor(seconds))`
 *   and drops zero-second entries
 */

import { trackAudioListeningTime } from './events.js'

export const ACTIVE_CHECKPOINT_INTERVAL_MS = 60_000

/**
 * @typedef {'checkpoint' | 'pause' | 'ended' | 'seek' | 'track_change' | 'visibility_hidden' | 'pagehide' | 'error_fallback' | 'unmount'} FlushReason
 */

/**
 * @typedef {{
 *   qariId?: number,
 *   qariName?: string,
 *   sectionId?: number,
 *   sectionName?: string,
 *   surahId?: number,
 *   surahName?: string,
 *   audioFormat: 'opus' | 'mp3',
 *   streamDefault?: string,
 *   source?: 'qari_page' | 'surah_page',
 *   playbackSpeed: string,
 *   trackDurationSec?: number,
 *   repeat?: boolean,
 *   shuffle?: boolean,
 *   isBackground?: boolean
 * }} AudioListeningMeta
 */

/**
 * @typedef {AudioListeningMeta & { audioTimeSeconds: number }} AudioListeningSnapshot
 */

/**
 * @typedef {AudioListeningMeta & {
 *   durationSeconds: number,
 *   startPositionSec: number,
 *   endPositionSec: number,
 *   flushReason?: FlushReason
 * }} AudioListeningEntry
 */

/**
 * @typedef {{
 *   meta: AudioListeningMeta,
 *   seconds: number,
 *   startPositionSec: number,
 *   endPositionSec: number
 * }} AudioListeningBucket
 */

/**
 * @typedef {{
 *   lastAudioTimeSeconds: number,
 *   activeBucketKey: string,
 *   activeMeta: AudioListeningMeta,
 *   buckets: Map<string, AudioListeningBucket>
 * }} AudioListeningDraft
 */

/**
 * @typedef {{
 *   getDraft: () => AudioListeningDraft | null,
 *   setDraft: (draft: AudioListeningDraft | null) => void
 * }} AudioListeningTracker
 */

/**
 * @param {AudioListeningMeta} meta
 * @returns {string}
 */
const makeBucketKey = (meta) =>
	`${meta.qariId ?? ''}|${meta.surahId ?? ''}|${meta.audioFormat}|${meta.playbackSpeed}|${meta.isBackground ? 'bg' : 'fg'}`

/**
 * @param {AudioListeningSnapshot} snapshot
 * @returns {AudioListeningMeta}
 */
const extractMeta = (snapshot) => ({
	qariId: snapshot.qariId,
	qariName: snapshot.qariName,
	sectionId: snapshot.sectionId,
	sectionName: snapshot.sectionName,
	surahId: snapshot.surahId,
	surahName: snapshot.surahName,
	audioFormat: snapshot.audioFormat,
	streamDefault: snapshot.streamDefault,
	source: snapshot.source,
	playbackSpeed: snapshot.playbackSpeed,
	trackDurationSec: snapshot.trackDurationSec,
	repeat: snapshot.repeat,
	shuffle: snapshot.shuffle,
	isBackground: snapshot.isBackground
})

/**
 * @param {AudioListeningSnapshot} snapshot
 * @returns {AudioListeningDraft}
 */
const createDraft = (snapshot) => {
	const meta = extractMeta(snapshot)
	return {
		lastAudioTimeSeconds: snapshot.audioTimeSeconds,
		activeBucketKey: makeBucketKey(meta),
		activeMeta: meta,
		buckets: new Map()
	}
}

/**
 * @param {AudioListeningDraft} draft
 * @param {number} audioTimeSeconds
 */
const creditElapsedSeconds = (draft, audioTimeSeconds) => {
	const delta = audioTimeSeconds - draft.lastAudioTimeSeconds
	if (delta <= 0) return

	const existing = draft.buckets.get(draft.activeBucketKey)
	if (existing) {
		existing.seconds += delta
		existing.endPositionSec = audioTimeSeconds
		existing.meta = draft.activeMeta
	} else {
		draft.buckets.set(draft.activeBucketKey, {
			meta: draft.activeMeta,
			seconds: delta,
			startPositionSec: draft.lastAudioTimeSeconds,
			endPositionSec: audioTimeSeconds
		})
	}
}

/**
 * Create an isolated in-memory audio listening tracker.
 *
 * @returns {AudioListeningTracker}
 */
export const createAudioListeningTracker = () => {
	/** @type {AudioListeningDraft | null} */
	let draft = null
	return {
		getDraft: () => draft,
		setDraft: (nextDraft) => {
			draft = nextDraft
		}
	}
}

/**
 * Record an active playback snapshot and credit forward audio time to the active bucket.
 *
 * @param {AudioListeningTracker} tracker
 * @param {AudioListeningSnapshot} snapshot
 */
export const recordAudioListeningSnapshot = (tracker, snapshot) => {
	if (
		!snapshot ||
		typeof snapshot.audioTimeSeconds !== 'number' ||
		!Number.isFinite(snapshot.audioTimeSeconds) ||
		snapshot.audioTimeSeconds < 0
	) {
		return
	}

	const draft = tracker.getDraft()
	if (!draft) {
		tracker.setDraft(createDraft(snapshot))
		return
	}

	creditElapsedSeconds(draft, snapshot.audioTimeSeconds)

	const nextMeta = extractMeta(snapshot)
	draft.lastAudioTimeSeconds = snapshot.audioTimeSeconds
	draft.activeMeta = nextMeta
	draft.activeBucketKey = makeBucketKey(nextMeta)
}

/**
 * Finalize and clear the current draft, returning rounded positive listening entries.
 *
 * @param {AudioListeningTracker} tracker
 * @param {number} [finalAudioTimeSeconds]
 * @param {FlushReason} [flushReason]
 * @returns {AudioListeningEntry[]}
 */
export const finalizeAudioListening = (tracker, finalAudioTimeSeconds, flushReason) => {
	const draft = tracker.getDraft()
	tracker.setDraft(null)

	if (!draft) return []

	if (
		typeof finalAudioTimeSeconds === 'number' &&
		Number.isFinite(finalAudioTimeSeconds) &&
		finalAudioTimeSeconds >= 0
	) {
		creditElapsedSeconds(draft, finalAudioTimeSeconds)
	}

	/** @type {AudioListeningEntry[]} */
	const entries = []
	for (const bucket of draft.buckets.values()) {
		if (bucket.seconds <= 0) continue
		entries.push({
			...bucket.meta,
			durationSeconds: Math.max(1, Math.floor(bucket.seconds)),
			startPositionSec: Math.floor(bucket.startPositionSec),
			endPositionSec: Math.floor(bucket.endPositionSec),
			...(flushReason ? { flushReason } : {})
		})
	}

	return entries
}

/**
 * Attach page lifecycle flush listeners matching quran.com-fe's flushEventListeners:
 * - `visibilitychange` (hidden): flush and restart so background audio keeps counting
 * - `visibilitychange` (visible): reset the page-exit flush guard and switch bucket to foreground
 * - `pageshow`: reset the page-exit flush guard
 * - `pagehide`: flush once without restarting
 *
 * @param {(shouldRestart?: boolean, reason?: FlushReason) => void} flushPageExit
 * @param {() => void} onVisible
 * @param {() => void} resetPageExitFlush
 * @param {{ win?: Pick<Window, 'addEventListener' | 'removeEventListener'>, doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> }} [env]
 * @returns {() => void}
 */
export const addAudioFlushEventListeners = (
	flushPageExit,
	onVisible,
	resetPageExitFlush,
	env = {}
) => {
	const win = env.win ?? (typeof window !== 'undefined' ? window : undefined)
	const doc = env.doc ?? (typeof document !== 'undefined' ? document : undefined)

	const flushBeforePageExit = () => flushPageExit(false, 'pagehide')
	const handleVisibilityChange = () => {
		if (doc?.visibilityState === 'hidden') flushPageExit(true, 'visibility_hidden')
		else onVisible()
	}

	win?.addEventListener('pagehide', flushBeforePageExit)
	win?.addEventListener('pageshow', resetPageExitFlush)
	doc?.addEventListener('visibilitychange', handleVisibilityChange)

	return () => {
		win?.removeEventListener('pagehide', flushBeforePageExit)
		win?.removeEventListener('pageshow', resetPageExitFlush)
		doc?.removeEventListener('visibilitychange', handleVisibilityChange)
	}
}

/**
 * Create a lifecycle controller that coordinates `<audio>` events, 60s checkpoints,
 * and page visibility/exit flushes for `AudioPlayer.svelte`.
 *
 * @param {{
 *   getSnapshot: () => AudioListeningSnapshot | null,
 *   isPlaying: () => boolean,
 *   getAudioTimeSeconds: () => number | null,
 *   onLogEntry?: (entry: AudioListeningEntry) => void,
 *   checkpointIntervalMs?: number,
 *   win?: Pick<Window, 'addEventListener' | 'removeEventListener'>,
 *   doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>,
 *   setIntervalFn?: typeof setInterval,
 *   clearIntervalFn?: typeof clearInterval
 * }} options
 */
export const createAudioListeningController = (options) => {
	const {
		getSnapshot,
		isPlaying,
		getAudioTimeSeconds,
		onLogEntry = trackAudioListeningTime,
		checkpointIntervalMs = ACTIVE_CHECKPOINT_INTERVAL_MS,
		win,
		doc,
		setIntervalFn = setInterval,
		clearIntervalFn = clearInterval
	} = options

	const tracker = createAudioListeningTracker()
	let pageExitFlushed = false
	/** @type {ReturnType<typeof setInterval> | null} */
	let checkpointId = null

	const recordCurrentSnapshot = () => {
		const snapshot = getSnapshot()
		if (!snapshot) return
		recordAudioListeningSnapshot(tracker, snapshot)
	}

	/**
	 * @param {{ shouldRestart?: boolean, countFinalAudioTime?: boolean, reason?: FlushReason }} [flushOptions]
	 */
	const flush = (flushOptions = {}) => {
		const { shouldRestart = false, countFinalAudioTime = true, reason } = flushOptions
		const finalTime = countFinalAudioTime ? getAudioTimeSeconds() : null
		const entries = finalizeAudioListening(
			tracker,
			typeof finalTime === 'number' ? finalTime : undefined,
			reason
		)
		for (const entry of entries) {
			onLogEntry(entry)
		}
		if (shouldRestart && isPlaying()) {
			recordCurrentSnapshot()
		}
	}

	const stopCheckpoint = () => {
		if (checkpointId !== null) {
			clearIntervalFn(checkpointId)
			checkpointId = null
		}
	}

	const startCheckpoint = () => {
		if (checkpointId !== null) return
		checkpointId = setIntervalFn(() => {
			if (!isPlaying()) {
				stopCheckpoint()
				return
			}
			flush({ shouldRestart: true, countFinalAudioTime: true, reason: 'checkpoint' })
		}, checkpointIntervalMs)
	}

	/**
	 * @param {boolean} [shouldRestart]
	 * @param {FlushReason} [reason]
	 */
	const flushPageExit = (shouldRestart = false, reason = 'pagehide') => {
		if (pageExitFlushed) return
		pageExitFlushed = true
		flush({ shouldRestart, countFinalAudioTime: true, reason })
		pageExitFlushed = !shouldRestart
	}

	const resetPageExitFlush = () => {
		pageExitFlushed = false
	}

	const onVisible = () => {
		resetPageExitFlush()
		if (isPlaying()) {
			// Credit background listening to the hidden bucket and resume in foreground bucket.
			recordCurrentSnapshot()
		}
	}

	const removeFlushListeners = addAudioFlushEventListeners(
		flushPageExit,
		onVisible,
		resetPageExitFlush,
		{
			win,
			doc
		}
	)

	return {
		onPlay() {
			resetPageExitFlush()
			if (isPlaying()) {
				recordCurrentSnapshot()
				startCheckpoint()
			}
		},
		onTimeUpdate() {
			if (!isPlaying()) return
			recordCurrentSnapshot()
			startCheckpoint()
		},
		onRateChange() {
			if (!isPlaying()) return
			recordCurrentSnapshot()
		},
		onPause() {
			stopCheckpoint()
			flush({ shouldRestart: false, countFinalAudioTime: true, reason: 'pause' })
		},
		onEnded() {
			stopCheckpoint()
			flush({ shouldRestart: false, countFinalAudioTime: true, reason: 'ended' })
		},
		onBeforeSeek() {
			flush({ shouldRestart: false, countFinalAudioTime: true, reason: 'seek' })
		},
		onSeeking() {
			// Native/OS seek already moved currentTime; flush without counting the jump.
			flush({ shouldRestart: false, countFinalAudioTime: false, reason: 'seek' })
		},
		onSeeked() {
			if (!isPlaying()) return
			recordCurrentSnapshot()
			startCheckpoint()
		},
		onBeforeTrackChange() {
			stopCheckpoint()
			flush({ shouldRestart: false, countFinalAudioTime: true, reason: 'track_change' })
		},
		onErrorFallback() {
			stopCheckpoint()
			flush({ shouldRestart: false, countFinalAudioTime: false, reason: 'error_fallback' })
		},
		destroy() {
			stopCheckpoint()
			removeFlushListeners()
			if (!pageExitFlushed) {
				flush({ shouldRestart: false, countFinalAudioTime: true, reason: 'unmount' })
			}
		}
	}
}
