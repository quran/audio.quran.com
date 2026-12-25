/**
 * Audio listening duration tracker for QuranicAudio.
 *
 * Mirrors quran.com-fe's `useAudioActivityDayTracking` GA4 analytics behavior
 * (without logged-in Activity Day API sync), enriched with playback position,
 * reciter section/audio type, player mode, background-tab state, and flush reason:
 * - Counts actual listening seconds from `<audio>.currentTime` forward deltas so
 *   buffering, stalls, and pauses never inflate duration
 * - Ignores negative deltas (e.g. unexpected timeline resets)
 * - Splits durations cleanly across playback speed, format, visibility, or track changes
 * - Caps every emitted event at `MAX_EVENT_DURATION_SECONDS` (60s), chunking any
 *   larger delta caused by background-tab timer throttling into sequential <= 60s events
 * - Carries fractional seconds across continuing checkpoints/loops so long sessions
 *   and repeated short surahs report accurate total time with zero rounding-down drift
 * - Emits `audio_listening_time` on 60s active checkpoints, pause, natural end (`ended`),
 *   repeat loop (`loop`), seek (excluding seek jumps), track switch, `visibilitychange`
 *   (hidden -> flush & restart so background listening continues), `pagehide`, and unmount
 */

import { trackAudioListeningTime } from './events.js'

export const ACTIVE_CHECKPOINT_INTERVAL_MS = 60_000
export const MAX_EVENT_DURATION_SECONDS = 60

/**
 * @typedef {import('./events.js').PlaybackStartSource} PlaybackStartSource
 * @typedef {import('./events.js').StartPage} StartPage
 */

/**
 * @typedef {'checkpoint' | 'pause' | 'ended' | 'loop' | 'seek' | 'track_change' | 'visibility_hidden' | 'pagehide' | 'error_fallback' | 'unmount'} FlushReason
 */

/**
 * @typedef {{
 *   qariId?: number,
 *   qariName?: string,
 *   sectionId?: number,
 *   sectionName?: string,
 *   surahId?: number,
 *   surahName?: string,
 *   range?: string,
 *   audioFormat: 'opus' | 'mp3',
 *   streamDefault?: string,
 *   startSource?: PlaybackStartSource,
 *   startPage?: StartPage,
 *   playbackSpeed: string,
 *   trackDurationSec?: number,
 *   repeat?: boolean,
 *   shuffle?: boolean,
 *   loopNumber?: number,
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
 *   setDraft: (draft: AudioListeningDraft | null) => void,
 *   getCarry: () => Map<string, number>,
 *   clearCarry: () => void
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
	range: snapshot.range,
	audioFormat: snapshot.audioFormat,
	streamDefault: snapshot.streamDefault,
	startSource: snapshot.startSource,
	startPage: snapshot.startPage,
	playbackSpeed: snapshot.playbackSpeed,
	trackDurationSec: snapshot.trackDurationSec,
	repeat: snapshot.repeat,
	shuffle: snapshot.shuffle,
	loopNumber: snapshot.loopNumber,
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
 * Compute total accumulated seconds across all buckets in the active draft.
 *
 * @param {AudioListeningDraft | null} draft
 * @returns {number}
 */
const getDraftTotalSeconds = (draft) => {
	if (!draft) return 0
	let total = 0
	for (const bucket of draft.buckets.values()) {
		total += bucket.seconds
	}
	return total
}

/**
 * Emit one or more entries for a bucket, capping every emitted event at MAX_EVENT_DURATION_SECONDS.
 *
 * @param {AudioListeningEntry[]} entries
 * @param {AudioListeningBucket} bucket
 * @param {number} totalWholeSeconds
 * @param {FlushReason | undefined} flushReason
 */
const pushChunkedEntries = (entries, bucket, totalWholeSeconds, flushReason) => {
	if (totalWholeSeconds <= MAX_EVENT_DURATION_SECONDS) {
		entries.push({
			...bucket.meta,
			durationSeconds: totalWholeSeconds,
			startPositionSec: Math.floor(bucket.startPositionSec),
			endPositionSec: Math.floor(bucket.endPositionSec),
			...(flushReason ? { flushReason } : {})
		})
		return
	}

	let remaining = totalWholeSeconds
	let offset = 0
	const span = Math.max(0, bucket.endPositionSec - bucket.startPositionSec)

	while (remaining > 0) {
		const chunk = Math.min(MAX_EVENT_DURATION_SECONDS, remaining)
		const chunkStart = bucket.startPositionSec + (span * offset) / totalWholeSeconds
		const chunkEnd = bucket.startPositionSec + (span * (offset + chunk)) / totalWholeSeconds
		entries.push({
			...bucket.meta,
			durationSeconds: chunk,
			startPositionSec: Math.floor(chunkStart),
			endPositionSec: Math.floor(chunkEnd),
			...(flushReason ? { flushReason } : {})
		})
		offset += chunk
		remaining -= chunk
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
	/** @type {Map<string, number>} */
	const carry = new Map()
	return {
		getDraft: () => draft,
		setDraft: (nextDraft) => {
			draft = nextDraft
		},
		getCarry: () => carry,
		clearCarry: () => {
			carry.clear()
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
 * Finalize and clear the current draft, returning <= 60s listening entries.
 * When `preserveRemainder` is true (checkpoints, loops, visibility hidden), fractional
 * seconds (< 1s) are carried over into the next flush so repeated sends never drift low.
 *
 * @param {AudioListeningTracker} tracker
 * @param {number} [finalAudioTimeSeconds]
 * @param {FlushReason} [flushReason]
 * @param {{ preserveRemainder?: boolean }} [options]
 * @returns {AudioListeningEntry[]}
 */
export const finalizeAudioListening = (
	tracker,
	finalAudioTimeSeconds,
	flushReason,
	options = {}
) => {
	const { preserveRemainder = false } = options
	const draft = tracker.getDraft()
	tracker.setDraft(null)

	const carry = tracker.getCarry()

	if (!draft) {
		if (!preserveRemainder) tracker.clearCarry()
		return []
	}

	if (
		typeof finalAudioTimeSeconds === 'number' &&
		Number.isFinite(finalAudioTimeSeconds) &&
		finalAudioTimeSeconds >= 0
	) {
		creditElapsedSeconds(draft, finalAudioTimeSeconds)
	}

	/** @type {AudioListeningEntry[]} */
	const entries = []

	if (draft.buckets.size === 0 && !preserveRemainder) {
		const activeCarry = carry.get(draft.activeBucketKey) ?? 0
		tracker.clearCarry()
		if (activeCarry >= 0.5) {
			entries.push({
				...draft.activeMeta,
				durationSeconds: 1,
				startPositionSec: Math.floor(draft.lastAudioTimeSeconds),
				endPositionSec: Math.floor(draft.lastAudioTimeSeconds),
				...(flushReason ? { flushReason } : {})
			})
		}
		return entries
	}

	for (const [key, bucket] of draft.buckets.entries()) {
		const rawTotal = (carry.get(key) ?? 0) + bucket.seconds
		if (rawTotal <= 0) continue

		if (preserveRemainder) {
			const totalWhole = Math.floor(rawTotal)
			const remainder = rawTotal - totalWhole
			if (remainder > 1e-9) carry.set(key, remainder)
			else carry.delete(key)

			if (totalWhole <= 0) continue
			pushChunkedEntries(entries, bucket, totalWhole, flushReason)
		} else {
			carry.delete(key)
			const totalWhole = Math.max(1, Math.round(rawTotal))
			pushChunkedEntries(entries, bucket, totalWhole, flushReason)
		}
	}

	if (!preserveRemainder) {
		tracker.clearCarry()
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
	 * @param {{ shouldRestart?: boolean, countFinalAudioTime?: boolean, reason?: FlushReason, preserveRemainder?: boolean }} [flushOptions]
	 */
	const flush = (flushOptions = {}) => {
		const {
			shouldRestart = false,
			countFinalAudioTime = true,
			reason,
			preserveRemainder = false
		} = flushOptions
		const finalTime = countFinalAudioTime ? getAudioTimeSeconds() : null
		const entries = finalizeAudioListening(
			tracker,
			typeof finalTime === 'number' ? finalTime : undefined,
			reason,
			{ preserveRemainder }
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
			flush({
				shouldRestart: true,
				countFinalAudioTime: true,
				reason: 'checkpoint',
				preserveRemainder: true
			})
		}, checkpointIntervalMs)
	}

	/**
	 * @param {boolean} [shouldRestart]
	 * @param {FlushReason} [reason]
	 */
	const flushPageExit = (shouldRestart = false, reason = 'pagehide') => {
		if (pageExitFlushed) return
		pageExitFlushed = true
		flush({
			shouldRestart,
			countFinalAudioTime: true,
			reason,
			preserveRemainder: shouldRestart
		})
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
			// Guard against throttled setInterval in background tabs: flush once draft hits 60s.
			if (getDraftTotalSeconds(tracker.getDraft()) >= MAX_EVENT_DURATION_SECONDS) {
				flush({
					shouldRestart: true,
					countFinalAudioTime: false,
					reason: 'checkpoint',
					preserveRemainder: true
				})
			}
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
		onLoopEnded() {
			stopCheckpoint()
			flush({
				shouldRestart: false,
				countFinalAudioTime: true,
				reason: 'loop',
				preserveRemainder: true
			})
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
		onErrorFailure() {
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
