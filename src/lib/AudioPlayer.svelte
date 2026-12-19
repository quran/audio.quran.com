{#if current}
	<div class="fixed inset-x-0 bottom-0 z-[11] bg-white">
		<button
			type="button"
			aria-label="Seek"
			class="h-[14px] w-full cursor-pointer bg-[#f7f7f7]"
			onclick={onTrackClick}
		>
			<div
				class="relative h-full bg-brand pl-[12px] after:absolute after:top-[-4px] after:right-[-5px] after:block after:h-[20px] after:w-[20px] after:rounded-full after:bg-white after:shadow-[0_1px_2px_rgba(0,0,0,0.45)] after:content-['']"
				style="width: {($player.duration
					? ($player.currentTime / $player.duration) * 100
					: 0
				).toFixed(4)}%"
			></div>
		</button>

		<div class="mx-auto max-w-[1170px] px-[15px]">
			<div class="flex flex-wrap items-center gap-x-[20px] gap-y-[10px] py-[10px]">
				<div class="flex items-center gap-[20px]">
					<button
						type="button"
						aria-label="Previous"
						class="cursor-pointer text-[#2e2e2e] disabled:cursor-not-allowed disabled:opacity-50"
						onclick={onPreviousClick}
						disabled={$player.index <= 0}
					>
						<SkipBack size={24} aria-hidden="true" />
					</button>

					<button
						type="button"
						aria-label={$player.playing ? 'Pause' : 'Play'}
						class="cursor-pointer text-brand disabled:cursor-not-allowed disabled:opacity-50"
						onclick={onPlayPauseClick}
					>
						{#if $player.playing}
							<CirclePause size={48} aria-hidden="true" />
						{:else}
							<CirclePlay size={48} aria-hidden="true" />
						{/if}
					</button>

					<button
						type="button"
						aria-label="Next"
						class="cursor-pointer text-[#2e2e2e] disabled:cursor-not-allowed disabled:opacity-50"
						onclick={onNextClick}
						disabled={$player.index >= $player.queue.length - 1 && !$player.random}
					>
						<SkipForward size={24} aria-hidden="true" />
					</button>

					<div class="min-w-0 pl-[5px]">
						<h4 class="m-0 text-[#2e2e2e]">
							<span class="block truncate text-[22px] leading-[1.2] sm:text-[24px]">
								{current.qariName ?? current.title}
							</span>
							{#if current.surahTitle}
								<span class="block truncate text-[18px] leading-[1.2] opacity-70">
									{current.surahTitle}
								</span>
							{/if}
						</h4>
					</div>
				</div>

				<div class="ml-auto flex items-center gap-[12px] text-[14px]">
					{#if $player.duration}
						<span class="text-[#2e2e2e] opacity-70"
							>{formatSeconds($player.currentTime)} / {formatSeconds($player.duration)}</span
						>
					{/if}

					<button
						type="button"
						aria-label="Toggle random"
						class="cursor-pointer {$player.random ? 'text-brand' : 'text-[#2e2e2e]'}"
						onclick={onToggleRandom}
					>
						<Shuffle size={20} aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label="Toggle repeat"
						class="cursor-pointer {$player.repeat ? 'text-brand' : 'text-[#2e2e2e]'}"
						onclick={onToggleRepeat}
					>
						<Repeat size={20} aria-hidden="true" />
					</button>
				</div>
			</div>
		</div>

		<audio
			{@attach attachAudio}
			preload="auto"
			ontimeupdate={onAudioTimeUpdate}
			onloadedmetadata={syncTiming}
			onplay={onAudioPlay}
			onpause={onAudioPause}
			onended={onAudioEnded}
			onseeking={onAudioSeeking}
			onseeked={onAudioSeeked}
			onratechange={onAudioRateChange}
		></audio>
	</div>
{/if}

<script>
import { CirclePause, CirclePlay, Repeat, Shuffle, SkipBack, SkipForward } from '@lucide/svelte'
import {
	next,
	player,
	previous,
	setPlaying,
	setTiming,
	togglePlaying,
	toggleRandom,
	toggleRepeat
} from '../stores/audio.js'
import { canPlayOpus, toOpusUrl } from './audio-url.js'
import { createAudioListeningController } from './analytics/audio-listening-tracker.js'
import {
	getPlaybackSpeed,
	trackAudioOpusFallback,
	trackAudioPlaybackCompleted,
	trackAudioPlaybackStarted,
	trackAudioPlayerPlayPause,
	trackAudioPlayerRepeatChange,
	trackAudioPlayerSeek,
	trackAudioPlayerShuffleChange,
	trackAudioPlayerSkip
} from './analytics/events.js'

let { streamDefault = 'auto' } = $props()

/** @type {HTMLAudioElement | null} */
let audio = null
/** @type {ReturnType<typeof createAudioListeningController> | null} */
let listeningController = null
let sessionOpusDisabled = false
/** @type {'opus' | 'mp3'} */
let activeAudioFormat = 'mp3'
let startedTrackKey = ''

const current = $derived($player.queue[$player.index])

const pad2 = (n) => String(n).padStart(2, '0')
const formatSeconds = (seconds) => {
	const total = Math.floor(Number(seconds) || 0)
	const h = Math.floor(total / 3600)
	const m = Math.floor((total % 3600) / 60)
	const s = total % 60
	return h ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`
}

const syncTiming = () => {
	if (!audio) return
	setTiming(audio.currentTime || 0, audio.duration || 0)
}

const onAudioTimeUpdate = () => {
	syncTiming()
	listeningController?.onTimeUpdate()
}

const onAudioPause = () => {
	setPlaying(false)
	listeningController?.onPause()
}

const onAudioSeeking = () => {
	listeningController?.onSeeking()
}

const onAudioSeeked = () => {
	listeningController?.onSeeked()
}

const onAudioRateChange = () => {
	listeningController?.onRateChange()
}

const onPlayPauseClick = () => {
	trackAudioPlayerPlayPause({
		playing: $player.playing,
		qariId: current?.qariId,
		qariName: current?.qariName,
		surahId: current?.surahId,
		surahName: current?.surahTitle,
		currentTimeSec: $player.currentTime,
		durationSec: $player.duration
	})
	togglePlaying()
}

const onPreviousClick = () => {
	trackAudioPlayerSkip({
		direction: 'previous',
		qariId: current?.qariId,
		surahId: current?.surahId
	})
	previous()
}

const onNextClick = () => {
	trackAudioPlayerSkip({
		direction: 'next',
		qariId: current?.qariId,
		surahId: current?.surahId,
		random: $player.random
	})
	next()
}

const onToggleRandom = () => {
	const currentValue = $player.random
	trackAudioPlayerShuffleChange({
		currentValue,
		newValue: !currentValue,
		qariId: current?.qariId,
		surahId: current?.surahId
	})
	toggleRandom()
}

const onToggleRepeat = () => {
	const currentValue = $player.repeat
	trackAudioPlayerRepeatChange({
		currentValue,
		newValue: !currentValue,
		qariId: current?.qariId,
		surahId: current?.surahId
	})
	toggleRepeat()
}

/** @param {MouseEvent} e */
const onTrackClick = (e) => {
	if (!audio?.duration) return
	const rect = /** @type {HTMLElement} */ (e.currentTarget).getBoundingClientRect()
	const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
	const positionSec = pct * audio.duration
	listeningController?.onBeforeSeek()
	audio.currentTime = positionSec
	syncTiming()
	trackAudioPlayerSeek({
		qariId: current?.qariId,
		surahId: current?.surahId,
		progressPercent: pct * 100,
		positionSec,
		durationSec: audio.duration
	})
}

const onAudioPlay = () => {
	setPlaying(true)
	listeningController?.onPlay()
	if (current && startedTrackKey !== current.key) {
		startedTrackKey = current.key
		trackAudioPlaybackStarted({
			qariId: current.qariId,
			qariName: current.qariName,
			surahId: current.surahId,
			surahName: current.surahTitle,
			audioFormat: activeAudioFormat,
			streamDefault
		})
	}
}

const onAudioEnded = () => {
	listeningController?.onEnded()
	if (current) {
		trackAudioPlaybackCompleted({
			qariId: current.qariId,
			qariName: current.qariName,
			surahId: current.surahId,
			surahName: current.surahTitle,
			durationSec: audio?.duration || $player.duration,
			audioFormat: activeAudioFormat,
			repeat: $player.repeat
		})
	}
	if (!$player.repeat) next()
}

const pickSrc = (mp3Src) => {
	const mode = String(streamDefault || 'auto').toLowerCase()
	if (mode === 'mp3') return mp3Src

	const opusSrc = toOpusUrl(mp3Src)
	if (mode === 'opus') return sessionOpusDisabled ? mp3Src : opusSrc

	if (sessionOpusDisabled) return mp3Src
	return canPlayOpus() ? opusSrc : mp3Src
}

const attachAudio = (node) => {
	audio = node
	let lastKey = ''
	let lastPlaying = false
	let lastRepeat = false
	let lastMp3Src = ''
	let lastUsedOpus = false
	/** @type {import('../stores/audio.js').Track | null} */
	let lastTrack = null

	const getAudioTimeSeconds = () => {
		const t = node.currentTime
		return typeof t === 'number' && Number.isFinite(t) && t >= 0 ? t : null
	}

	const controller = createAudioListeningController({
		isPlaying: () => !node.paused && !node.ended && !node.seeking && Boolean(lastTrack),
		getAudioTimeSeconds,
		getSnapshot: () => {
			const audioTimeSeconds = getAudioTimeSeconds()
			if (!lastTrack || audioTimeSeconds === null) return null
			const trackDurationSec =
				typeof node.duration === 'number' && Number.isFinite(node.duration) && node.duration > 0
					? node.duration
					: lastTrack.duration || undefined
			return {
				qariId: lastTrack.qariId,
				qariName: lastTrack.qariName,
				sectionId: lastTrack.sectionId,
				sectionName: lastTrack.sectionName,
				surahId: lastTrack.surahId,
				surahName: lastTrack.surahTitle,
				audioFormat: activeAudioFormat,
				streamDefault,
				source: lastTrack.source,
				playbackSpeed: getPlaybackSpeed(node.playbackRate),
				trackDurationSec,
				repeat: $player.repeat,
				shuffle: $player.random,
				isBackground: typeof document !== 'undefined' && document.visibilityState === 'hidden',
				audioTimeSeconds
			}
		}
	})
	listeningController = controller

	const safePlay = () => {
		// Avoid unhandled promise rejections in browsers that gate autoplay.
		void node.play().catch(() => {})
	}

	const onError = () => {
		// If Opus fails for any reason (missing file, codec issues, CDN), fall back to MP3.
		if (!lastUsedOpus || !lastMp3Src) return
		controller.onErrorFallback()
		sessionOpusDisabled = true
		lastUsedOpus = false
		activeAudioFormat = 'mp3'
		trackAudioOpusFallback({
			qariId: lastTrack?.qariId,
			surahId: lastTrack?.surahId,
			streamDefault
		})
		node.src = lastMp3Src
		node.currentTime = 0
		if (lastPlaying) safePlay()
	}

	node.addEventListener('error', onError)

	const unsub = player.subscribe((state) => {
		const track = state.queue[state.index]
		if (!track) return

		if (track.key !== lastKey) {
			controller.onBeforeTrackChange()
			lastTrack = track
			lastMp3Src = track.src
			const nextSrc = pickSrc(track.src)
			lastUsedOpus = nextSrc !== track.src
			activeAudioFormat = lastUsedOpus ? 'opus' : 'mp3'
			startedTrackKey = ''
			node.src = nextSrc
			node.currentTime = 0
			lastKey = track.key
			if (state.playing) safePlay()
		}

		if (state.repeat !== lastRepeat) {
			node.loop = state.repeat
			lastRepeat = state.repeat
		}

		if (state.playing !== lastPlaying) {
			if (state.playing) safePlay()
			else node.pause()
			lastPlaying = state.playing
		}
	})
	return () => {
		node.removeEventListener('error', onError)
		unsub()
		controller.destroy()
		if (listeningController === controller) listeningController = null
		if (audio === node) audio = null
	}
}
</script>
