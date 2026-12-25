import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from 'svelte/store'
import { next, player, previous, setQueue, toggleRandom } from './audio.js'

const makeTrack = (surahId) => ({
	key: `qari:1:${surahId}:00${surahId}.mp3`,
	src: `https://download.quranicaudio.com/quran/test/${String(surahId).padStart(3, '0')}.mp3`,
	title: `Reciter Surah ${surahId}`,
	qariId: 1,
	surahId
})

test('next() stops playback at the last track (e.g. An-Nas) when Repeat and Shuffle are off', () => {
	const queue = [makeTrack(113), makeTrack(114)]
	setQueue(queue, 1, true, 'surah_row', 'qari_page')

	const before = get(player)
	assert.equal(before.index, 1)
	assert.equal(before.playing, true)
	assert.equal(before.startPage, 'qari_page')

	next('auto_next')
	const after = get(player)
	assert.equal(after.index, 1)
	assert.equal(after.playing, false)
	assert.equal(after.playSeq, before.playSeq)
})

test('next() and previous() advance tracks, preserve startPage, track startSource, and bump playSeq', () => {
	const queue = [makeTrack(1), makeTrack(2), makeTrack(3)]
	setQueue(queue, 0, true, 'qari_row', 'surah_page')
	const seq0 = get(player).playSeq
	assert.equal(get(player).startSource, 'qari_row')
	assert.equal(get(player).startPage, 'surah_page')

	next('auto_next')
	assert.equal(get(player).index, 1)
	assert.equal(get(player).playing, true)
	assert.equal(get(player).startSource, 'auto_next')
	assert.equal(get(player).startPage, 'surah_page')
	assert.equal(get(player).playSeq, seq0 + 1)

	previous('previous_button')
	assert.equal(get(player).index, 0)
	assert.equal(get(player).startSource, 'previous_button')
	assert.equal(get(player).startPage, 'surah_page')
	assert.equal(get(player).playSeq, seq0 + 2)

	// previous() at index 0 is a no-op
	previous('previous_button')
	assert.equal(get(player).index, 0)
	assert.equal(get(player).playSeq, seq0 + 2)
})

test('next() still picks a track when Shuffle is enabled at the last index', () => {
	const queue = [makeTrack(113), makeTrack(114)]
	setQueue(queue, 1, true, 'shuffle_play', 'qari_page')
	if (!get(player).random) toggleRandom()
	const beforeSeq = get(player).playSeq

	next('auto_next')
	const after = get(player)
	assert.equal(after.playing, true)
	assert.equal(after.startSource, 'auto_next')
	assert.equal(after.startPage, 'qari_page')
	assert.equal(after.playSeq, beforeSeq + 1)

	// Reset random state for test isolation
	toggleRandom()
})
