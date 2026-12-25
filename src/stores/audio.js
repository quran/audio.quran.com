import { get, writable } from 'svelte/store'

/** @typedef {import('$lib/analytics/events.js').PlaybackStartSource} PlaybackStartSource */
/** @typedef {import('$lib/analytics/events.js').StartPage} StartPage */
/** @typedef {{ key: string, src: string, title: string, qariId?: number, surahId?: number, surahAyahCount?: number, qariName?: string, surahTitle?: string, sectionId?: number, sectionName?: string, duration?: number, downloadHref?: string, readHref?: string }} Track */
/** @typedef {{ queue: Track[], index: number, playing: boolean, repeat: boolean, random: boolean, currentTime: number, duration: number, startSource?: PlaybackStartSource, startPage?: StartPage, playSeq: number }} PlayerState */

/** @type {import('svelte/store').Writable<PlayerState>} */
export const player = writable({
	queue: /** @type {Track[]} */ ([]),
	index: -1,
	playing: false,
	repeat: false,
	random: false,
	currentTime: 0,
	duration: 0,
	startSource: undefined,
	startPage: undefined,
	playSeq: 0
})

/**
 * @param {Track[]} queue
 * @param {number} [index]
 * @param {boolean} [autoplay]
 * @param {PlaybackStartSource} [startSource]
 * @param {StartPage} [startPage]
 */
export const setQueue = (
	queue,
	index = 0,
	autoplay = true,
	startSource = undefined,
	startPage = undefined
) => {
	player.update((state) => ({
		...state,
		queue,
		index,
		playing: autoplay,
		currentTime: 0,
		duration: 0,
		startSource,
		startPage,
		playSeq: state.playSeq + 1
	}))
}

export const setPlaying = (playing) => {
	player.update((state) => ({ ...state, playing }))
}

export const togglePlaying = () => {
	player.update((state) => ({ ...state, playing: !state.playing }))
}

export const toggleRepeat = () => {
	player.update((state) => ({ ...state, repeat: !state.repeat }))
}

export const toggleRandom = () => {
	player.update((state) => ({ ...state, random: !state.random }))
}

export const setTiming = (currentTime, duration) => {
	player.update((state) => ({ ...state, currentTime, duration }))
}

/**
 * Advance to the next track in the queue.
 * When Repeat is off and Shuffle is off at the last track (e.g. Surah 114 An-Nas),
 * stops playback instead of replaying the last track indefinitely.
 *
 * @param {PlaybackStartSource} [startSource]
 */
export const next = (startSource = 'next_button') => {
	player.update((state) => {
		if (!state.queue.length) return state
		if (state.random) {
			const nextIndex = Math.floor(Math.random() * state.queue.length)
			return {
				...state,
				index: nextIndex,
				currentTime: 0,
				duration: 0,
				playing: true,
				startSource,
				playSeq: state.playSeq + 1
			}
		}

		if (state.index >= state.queue.length - 1) {
			return { ...state, playing: false }
		}

		const nextIndex = state.index + 1
		return {
			...state,
			index: nextIndex,
			currentTime: 0,
			duration: 0,
			playing: true,
			startSource,
			playSeq: state.playSeq + 1
		}
	})
}

/**
 * @param {PlaybackStartSource} [startSource]
 */
export const previous = (startSource = 'previous_button') => {
	player.update((state) => {
		if (!state.queue.length || state.index <= 0) return state
		const nextIndex = state.index - 1
		return {
			...state,
			index: nextIndex,
			currentTime: 0,
			duration: 0,
			playing: true,
			startSource,
			playSeq: state.playSeq + 1
		}
	})
}

/**
 * @param {Track} track
 * @param {PlaybackStartSource} [startSource]
 * @param {StartPage} [startPage]
 */
export const playTrack = (track, startSource = 'surah_row', startPage = undefined) => {
	const state = get(player)
	const index = state.queue.findIndex((t) => t.key === track.key)
	if (index === -1) return
	player.update((s) => ({
		...s,
		index,
		playing: true,
		currentTime: 0,
		duration: 0,
		startSource,
		startPage: startPage ?? s.startPage,
		playSeq: s.playSeq + 1
	}))
}
