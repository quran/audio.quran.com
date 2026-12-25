import { logButtonClick, logEvent, logValueChange } from './ga4.js'

/**
 * Single source of truth for QuranicAudio GA4 event names.
 * Every name must remain snake_case and <= 40 characters (GA4 limit).
 */
export const ANALYTICS_EVENTS = Object.freeze({
	NAV_HOME_CLICKED: 'nav_home_clicked',
	NAV_ABOUT_CLICKED: 'nav_about_clicked',
	NAV_CONTACT_US_CLICKED: 'nav_contact_us_clicked',
	NAV_QURAN_COM_CLICKED: 'nav_quran_com_clicked',
	APP_STORE_BADGE_CLICKED: 'app_store_badge_clicked',

	SECTION_TAB_CLICKED: 'section_tab_clicked',
	QARI_SELECTED: 'qari_selected',
	SCROLL_TO_TOP_CLICKED: 'scroll_to_top_clicked',

	SURAH_PLAY_CLICKED: 'surah_play_clicked',
	QARI_SHUFFLE_PLAY_CLICKED: 'qari_shuffle_play_clicked',
	RELATED_RECITATIONS_TOGGLED: 'related_recitations_toggled',
	RELATED_RECITER_CLICKED: 'related_reciter_clicked',
	QARI_DESCRIPTION_LINK_CLICKED: 'qari_description_link_clicked',
	SURAH_OTHER_QARIS_CLICKED: 'surah_other_qaris_clicked',
	SURAH_READ_CLICKED: 'surah_read_clicked',
	SURAH_QARI_LINK_CLICKED: 'surah_qari_link_clicked',
	AUDIO_DOWNLOAD_CLICKED: 'audio_download_clicked',

	AUDIO_PLAYER_PLAY_CLICKED: 'audio_player_play_clicked',
	AUDIO_PLAYER_PAUSE_CLICKED: 'audio_player_pause_clicked',
	AUDIO_PLAYER_PREVIOUS_CLICKED: 'audio_player_previous_clicked',
	AUDIO_PLAYER_NEXT_CLICKED: 'audio_player_next_clicked',
	AUDIO_PLAYER_SEEK: 'audio_player_seek',
	AUDIO_PLAYER_SHUFFLE_CHANGE: 'audio_player_shuffle_change',
	AUDIO_PLAYER_REPEAT_CHANGE: 'audio_player_repeat_change',

	AUDIO_PLAYBACK_STARTED: 'audio_playback_started',
	AUDIO_PLAYBACK_COMPLETED: 'audio_playback_completed',
	AUDIO_PLAYBACK_FAILED: 'audio_playback_failed',
	AUDIO_OPUS_FALLBACK_MP3: 'audio_opus_fallback_mp3',
	AUDIO_LISTENING_TIME: 'audio_listening_time',

	ABOUT_EXTERNAL_LINK_CLICKED: 'about_external_link_clicked',
	ERROR_PAGE_VIEWED: 'error_page_viewed',
	ERROR_GO_HOME_CLICKED: 'error_go_home_clicked'
})

/**
 * Safely extract host from an absolute or relative URL.
 *
 * @param {string} href
 * @returns {string}
 */
export const getDestinationHost = (href) => {
	if (!href) return ''
	try {
		const base = typeof window !== 'undefined' ? window.location.origin : 'https://quranicaudio.com'
		return new URL(href, base).host
	} catch {
		return ''
	}
}

/**
 * @param {'home' | 'about' | 'contact_us' | 'quran_com'} item
 * @param {string} fromPath
 */
export const trackNavClick = (item, fromPath) => {
	const map = {
		home: ANALYTICS_EVENTS.NAV_HOME_CLICKED,
		about: ANALYTICS_EVENTS.NAV_ABOUT_CLICKED,
		contact_us: ANALYTICS_EVENTS.NAV_CONTACT_US_CLICKED,
		quran_com: ANALYTICS_EVENTS.NAV_QURAN_COM_CLICKED
	}
	logButtonClick(map[item], { from_path: fromPath })
}

/**
 * @param {'apple_app_store' | 'google_play'} store
 * @param {string} placement
 */
export const trackAppStoreBadgeClick = (store, placement) => {
	logButtonClick(ANALYTICS_EVENTS.APP_STORE_BADGE_CLICKED, { store, placement })
}

/**
 * @param {{ sectionId: number, sectionName: string, previousSectionId: number }} params
 */
export const trackSectionTabClick = ({ sectionId, sectionName, previousSectionId }) => {
	logButtonClick(ANALYTICS_EVENTS.SECTION_TAB_CLICKED, {
		section_id: sectionId,
		section_name: sectionName,
		previous_section_id: previousSectionId
	})
}

/**
 * @param {{ qariId: number, qariName: string, sectionId: number, group: string }} params
 */
export const trackQariSelected = ({ qariId, qariName, sectionId, group }) => {
	logEvent(ANALYTICS_EVENTS.QARI_SELECTED, {
		qari_id: qariId,
		qari_name: qariName,
		section_id: sectionId,
		group
	})
}

/**
 * @param {number} sectionId
 */
export const trackScrollToTop = (sectionId) => {
	logButtonClick(ANALYTICS_EVENTS.SCROLL_TO_TOP_CLICKED, { section_id: sectionId })
}

/**
 * Format a whole-surah verse range matching Quran.com's `range` format (e.g. '2:1-2:286').
 *
 * @param {number | undefined} surahId
 * @param {number | undefined} ayahCount
 * @returns {string | undefined}
 */
export const formatSurahRange = (surahId, ayahCount) => {
	if (
		typeof surahId !== 'number' ||
		!Number.isInteger(surahId) ||
		surahId < 1 ||
		typeof ayahCount !== 'number' ||
		!Number.isInteger(ayahCount) ||
		ayahCount < 1
	) {
		return undefined
	}
	return `${surahId}:1-${surahId}:${ayahCount}`
}

/**
 * Format a surah display name consistently across all pages and analytics events.
 *
 * @param {{ id?: number, name?: { simple?: string, english?: string } } | null | undefined} surah
 * @returns {string | undefined}
 */
export const formatSurahName = (surah) => {
	const simple = surah?.name?.simple || (surah?.id ? `Surah ${surah.id}` : '')
	if (!simple) return undefined
	const english = surah?.name?.english
	return english ? `${simple} (${english})` : simple
}

/**
 * Button or playback trigger that initiated playback.
 * @typedef {'surah_row' | 'qari_row' | 'shuffle_play' | 'auto_next' | 'next_button' | 'previous_button' | 'repeat'} PlaybackStartSource
 */

/**
 * Page where the user initiated playback or clicked play/read/download.
 * @typedef {'qari_page' | 'surah_page' | 'download_page' | 'stream_page'} StartPage
 */

/**
 * @typedef {'network' | 'decode' | 'src_not_supported' | 'not_found' | 'aborted' | 'autoplay_blocked' | 'unknown'} AudioPlaybackErrorType
 */

const AUDIO_ERROR_PROBE_TIMEOUT_MS = 4000

/**
 * Classify an HTMLMediaElement MediaError (or offline condition) into a stable error_type.
 *
 * @param {{ code?: number } | null | undefined} mediaError
 * @param {boolean} [isOffline]
 * @returns {'network' | 'decode' | 'src_not_supported' | 'aborted' | 'unknown'}
 */
export const getMediaErrorType = (mediaError, isOffline = false) => {
	if (isOffline) return 'network'
	switch (mediaError?.code) {
		case 1:
			return 'aborted'
		case 2:
			return 'network'
		case 3:
			return 'decode'
		case 4:
			return 'src_not_supported'
		default:
			return 'unknown'
	}
}

/**
 * Map an HTTP status from a HEAD probe on a failed audio URL to an error_type.
 *
 * @param {number} status
 * @returns {'not_found' | 'network' | 'src_not_supported'}
 */
export const getHttpAudioErrorType = (status) => {
	if (status === 404 || status === 410) return 'not_found'
	if (status >= 500 || status === 408 || status === 429) return 'network'
	return 'src_not_supported'
}

/**
 * Resolve a MediaError into an analytics error_type, probing HTTP status via HEAD
 * when the browser reports MEDIA_ERR_SRC_NOT_SUPPORTED (code 4) while online so
 * missing audio files (HTTP 404/410) are classified as `not_found` instead of
 * `src_not_supported`.
 *
 * @param {{
 *   mediaError: { code?: number } | null | undefined,
 *   src?: string,
 *   isOffline?: boolean,
 *   fetchFn?: typeof fetch,
 *   timeoutMs?: number,
 *   signal?: AbortSignal
 * }} options
 * @returns {Promise<{ errorType: 'network' | 'decode' | 'src_not_supported' | 'not_found' | 'aborted' | 'unknown', httpStatus?: number }>}
 */
export const resolveMediaError = async ({
	mediaError,
	src,
	isOffline = false,
	fetchFn = typeof fetch === 'function' ? fetch : undefined,
	timeoutMs = AUDIO_ERROR_PROBE_TIMEOUT_MS,
	signal
}) => {
	const baseType = getMediaErrorType(mediaError, isOffline)
	if (baseType !== 'src_not_supported' || !src || !fetchFn) {
		return { errorType: baseType }
	}

	const controller = typeof AbortController === 'function' ? new AbortController() : null
	const onExternalAbort = () => controller?.abort()
	if (signal) {
		if (signal.aborted) controller?.abort()
		else signal.addEventListener('abort', onExternalAbort, { once: true })
	}

	const timerId =
		controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null

	try {
		const response = await fetchFn(src, {
			method: 'HEAD',
			...(controller ? { signal: controller.signal } : {})
		})
		const status =
			typeof response?.status === 'number' && Number.isFinite(response.status)
				? response.status
				: undefined
		if (status === undefined) return { errorType: baseType }
		return {
			errorType: getHttpAudioErrorType(status),
			httpStatus: status
		}
	} catch {
		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			return { errorType: 'network' }
		}
		return { errorType: baseType }
	} finally {
		if (timerId !== null) clearTimeout(timerId)
		if (signal) signal.removeEventListener('abort', onExternalAbort)
	}
}

/**
 * @param {{ qariId?: number, qariName?: string, surahId?: number, surahName?: string, startSource: 'surah_row' | 'qari_row', startPage: 'qari_page' | 'surah_page' }} params
 */
export const trackSurahPlayClick = ({
	qariId,
	qariName,
	surahId,
	surahName,
	startSource,
	startPage
}) => {
	logButtonClick(ANALYTICS_EVENTS.SURAH_PLAY_CLICKED, {
		qari_id: qariId,
		qari_name: qariName,
		surah_id: surahId,
		surah_name: surahName,
		start_source: startSource,
		start_page: startPage
	})
}

/**
 * @param {{ qariId?: number, qariName?: string, enabled: boolean }} params
 */
export const trackQariShufflePlay = ({ qariId, qariName, enabled }) => {
	logButtonClick(ANALYTICS_EVENTS.QARI_SHUFFLE_PLAY_CLICKED, {
		qari_id: qariId,
		qari_name: qariName,
		enabled
	})
}

/**
 * @param {{ qariId?: number, open: boolean, relatedCount: number }} params
 */
export const trackRelatedRecitationsToggle = ({ qariId, open, relatedCount }) => {
	logEvent(ANALYTICS_EVENTS.RELATED_RECITATIONS_TOGGLED, {
		qari_id: qariId,
		open,
		related_count: relatedCount
	})
}

/**
 * @param {{ fromQariId?: number, toQariId: number, toQariName: string }} params
 */
export const trackRelatedReciterClick = ({ fromQariId, toQariId, toQariName }) => {
	logButtonClick(ANALYTICS_EVENTS.RELATED_RECITER_CLICKED, {
		from_qari_id: fromQariId,
		to_qari_id: toQariId,
		to_qari_name: toQariName
	})
}

/**
 * @param {{ qariId?: number, href: string }} params
 */
export const trackQariDescriptionLinkClick = ({ qariId, href }) => {
	logButtonClick(ANALYTICS_EVENTS.QARI_DESCRIPTION_LINK_CLICKED, {
		qari_id: qariId,
		destination_host: getDestinationHost(href),
		is_external: !href.startsWith('/')
	})
}

/**
 * @param {{ qariId?: number, surahId?: number }} params
 */
export const trackSurahOtherQarisClick = ({ qariId, surahId }) => {
	logButtonClick(ANALYTICS_EVENTS.SURAH_OTHER_QARIS_CLICKED, {
		qari_id: qariId,
		surah_id: surahId
	})
}

/**
 * @param {{ qariId?: number, surahId?: number, startPage: 'qari_page' | 'surah_page' }} params
 */
export const trackSurahReadClick = ({ qariId, surahId, startPage }) => {
	logButtonClick(ANALYTICS_EVENTS.SURAH_READ_CLICKED, {
		qari_id: qariId,
		surah_id: surahId,
		start_page: startPage
	})
}

/**
 * @param {{ surahId: number, qariId: number, qariName: string }} params
 */
export const trackSurahQariLinkClick = ({ surahId, qariId, qariName }) => {
	logButtonClick(ANALYTICS_EVENTS.SURAH_QARI_LINK_CLICKED, {
		surah_id: surahId,
		qari_id: qariId,
		qari_name: qariName
	})
}

/**
 * @param {{ qariId?: number, qariName?: string, surahId?: number, surahName?: string, startPage: StartPage }} params
 */
export const trackAudioDownloadClick = ({ qariId, qariName, surahId, surahName, startPage }) => {
	logButtonClick(ANALYTICS_EVENTS.AUDIO_DOWNLOAD_CLICKED, {
		qari_id: qariId,
		qari_name: qariName,
		surah_id: surahId,
		surah_name: surahName,
		start_page: startPage
	})
}

/**
 * @param {{ playing: boolean, qariId?: number, qariName?: string, surahId?: number, surahName?: string, currentTimeSec?: number, durationSec?: number }} params
 */
export const trackAudioPlayerPlayPause = ({
	playing,
	qariId,
	qariName,
	surahId,
	surahName,
	currentTimeSec,
	durationSec
}) => {
	if (playing) {
		logButtonClick(ANALYTICS_EVENTS.AUDIO_PLAYER_PAUSE_CLICKED, {
			qari_id: qariId,
			qari_name: qariName,
			surah_id: surahId,
			surah_name: surahName,
			current_time_sec: currentTimeSec !== undefined ? Math.round(currentTimeSec) : undefined,
			duration_sec: durationSec !== undefined ? Math.round(durationSec) : undefined
		})
	} else {
		logButtonClick(ANALYTICS_EVENTS.AUDIO_PLAYER_PLAY_CLICKED, {
			qari_id: qariId,
			qari_name: qariName,
			surah_id: surahId,
			surah_name: surahName
		})
	}
}

/**
 * @param {{ direction: 'previous' | 'next', qariId?: number, surahId?: number, random?: boolean }} params
 */
export const trackAudioPlayerSkip = ({ direction, qariId, surahId, random }) => {
	const name =
		direction === 'previous'
			? ANALYTICS_EVENTS.AUDIO_PLAYER_PREVIOUS_CLICKED
			: ANALYTICS_EVENTS.AUDIO_PLAYER_NEXT_CLICKED
	logButtonClick(name, {
		qari_id: qariId,
		surah_id: surahId,
		...(direction === 'next' && random !== undefined ? { random } : {})
	})
}

/**
 * @param {{ qariId?: number, surahId?: number, progressPercent: number, positionSec: number, durationSec: number }} params
 */
export const trackAudioPlayerSeek = ({
	qariId,
	surahId,
	progressPercent,
	positionSec,
	durationSec
}) => {
	logEvent(ANALYTICS_EVENTS.AUDIO_PLAYER_SEEK, {
		qari_id: qariId,
		surah_id: surahId,
		progress_percent: Math.round(progressPercent),
		position_sec: Math.round(positionSec),
		duration_sec: Math.round(durationSec)
	})
}

/**
 * @param {{ currentValue: boolean, newValue: boolean, qariId?: number, surahId?: number }} params
 */
export const trackAudioPlayerShuffleChange = ({ currentValue, newValue, qariId, surahId }) => {
	logValueChange(ANALYTICS_EVENTS.AUDIO_PLAYER_SHUFFLE_CHANGE, currentValue, newValue, {
		qari_id: qariId,
		surah_id: surahId
	})
}

/**
 * @param {{ currentValue: boolean, newValue: boolean, qariId?: number, surahId?: number }} params
 */
export const trackAudioPlayerRepeatChange = ({ currentValue, newValue, qariId, surahId }) => {
	logValueChange(ANALYTICS_EVENTS.AUDIO_PLAYER_REPEAT_CHANGE, currentValue, newValue, {
		qari_id: qariId,
		surah_id: surahId
	})
}

/**
 * @param {{
 *   qariId?: number,
 *   qariName?: string,
 *   surahId?: number,
 *   surahName?: string,
 *   range?: string,
 *   startSource?: PlaybackStartSource,
 *   startPage?: StartPage,
 *   playbackSpeed?: string,
 *   repeat?: boolean,
 *   loopNumber?: number,
 *   audioFormat: 'opus' | 'mp3',
 *   streamDefault: string
 * }} params
 */
export const trackAudioPlaybackStarted = ({
	qariId,
	qariName,
	surahId,
	surahName,
	range,
	startSource,
	startPage,
	playbackSpeed = '1x',
	repeat = false,
	loopNumber = 1,
	audioFormat,
	streamDefault
}) => {
	logEvent(ANALYTICS_EVENTS.AUDIO_PLAYBACK_STARTED, {
		qari_id: qariId,
		qari_name: qariName,
		surah_id: surahId,
		surah_number: surahId,
		surah_name: surahName,
		range,
		start_source: startSource,
		start_page: startPage,
		playback_speed: playbackSpeed || '1x',
		repeat,
		repeat_range_count: repeat ? -1 : 1,
		repeat_each_verse_count: 1,
		loop_number: loopNumber,
		audio_format: audioFormat,
		stream_default: streamDefault
	})
}

/**
 * @param {{
 *   qariId?: number,
 *   qariName?: string,
 *   surahId?: number,
 *   surahName?: string,
 *   range?: string,
 *   durationSec?: number,
 *   audioFormat: 'opus' | 'mp3',
 *   repeat: boolean,
 *   loopNumber?: number
 * }} params
 */
export const trackAudioPlaybackCompleted = ({
	qariId,
	qariName,
	surahId,
	surahName,
	range,
	durationSec,
	audioFormat,
	repeat,
	loopNumber = 1
}) => {
	logEvent(ANALYTICS_EVENTS.AUDIO_PLAYBACK_COMPLETED, {
		qari_id: qariId,
		qari_name: qariName,
		surah_id: surahId,
		surah_number: surahId,
		surah_name: surahName,
		range,
		duration_sec: durationSec !== undefined ? Math.round(durationSec) : undefined,
		audio_format: audioFormat,
		repeat,
		loop_number: loopNumber
	})
}

/**
 * @param {{
 *   errorType: AudioPlaybackErrorType,
 *   httpStatus?: number,
 *   qariId?: number,
 *   qariName?: string,
 *   surahId?: number,
 *   surahName?: string,
 *   range?: string,
 *   audioFormat: 'opus' | 'mp3',
 *   streamDefault: string
 * }} params
 */
export const trackAudioPlaybackFailed = ({
	errorType,
	httpStatus,
	qariId,
	qariName,
	surahId,
	surahName,
	range,
	audioFormat,
	streamDefault
}) => {
	logEvent(ANALYTICS_EVENTS.AUDIO_PLAYBACK_FAILED, {
		error_type: errorType,
		http_status: httpStatus,
		qari_id: qariId,
		qari_name: qariName,
		surah_id: surahId,
		surah_number: surahId,
		surah_name: surahName,
		range,
		audio_format: audioFormat,
		stream_default: streamDefault
	})
}

/**
 * @param {{ qariId?: number, surahId?: number, streamDefault: string }} params
 */
export const trackAudioOpusFallback = ({ qariId, surahId, streamDefault }) => {
	logEvent(ANALYTICS_EVENTS.AUDIO_OPUS_FALLBACK_MP3, {
		qari_id: qariId,
		surah_id: surahId,
		stream_default: streamDefault
	})
}

/**
 * Format HTMLMediaElement playbackRate identically to quran.com-fe (e.g. '1x', '1.25x').
 *
 * @param {number | undefined} playbackRate
 * @returns {string}
 */
export const getPlaybackSpeed = (playbackRate) => {
	const rate =
		typeof playbackRate === 'number' && Number.isFinite(playbackRate) && playbackRate > 0
			? playbackRate
			: 1
	return `${rate}x`
}

/**
 * Classify QuranicAudio section into QF heartbeat `audio_type` vocabulary.
 * Section 4 is "Recitations with Translations"; sections 1–3 are Arabic recitations.
 *
 * @param {number | undefined} sectionId
 * @returns {'recitation' | 'translation_audio'}
 */
export const getAudioType = (sectionId) => (sectionId === 4 ? 'translation_audio' : 'recitation')

/**
 * Log an audio_listening_time heartbeat event matching quran.com-fe's audio listening schema,
 * enriched with QuranicAudio playback, position, and session context.
 *
 * @param {{
 *   durationSeconds: number,
 *   playbackSpeed: string,
 *   qariId?: number,
 *   qariName?: string,
 *   sectionId?: number,
 *   sectionName?: string,
 *   surahId?: number,
 *   surahName?: string,
 *   range?: string,
 *   audioFormat?: 'opus' | 'mp3',
 *   streamDefault?: string,
 *   startSource?: PlaybackStartSource,
 *   startPage?: StartPage,
 *   startPositionSec?: number,
 *   endPositionSec?: number,
 *   trackDurationSec?: number,
 *   repeat?: boolean,
 *   shuffle?: boolean,
 *   loopNumber?: number,
 *   isBackground?: boolean,
 *   flushReason?: string
 * }} params
 */
export const trackAudioListeningTime = ({
	durationSeconds,
	playbackSpeed,
	qariId,
	qariName,
	sectionId,
	sectionName,
	surahId,
	surahName,
	range,
	audioFormat,
	streamDefault,
	startSource,
	startPage,
	startPositionSec,
	endPositionSec,
	trackDurationSec,
	repeat,
	shuffle,
	loopNumber,
	isBackground,
	flushReason
}) => {
	if (
		typeof durationSeconds !== 'number' ||
		!Number.isFinite(durationSeconds) ||
		durationSeconds <= 0
	) {
		return
	}
	const wholeSeconds = Math.max(1, Math.floor(durationSeconds))
	const hasDuration =
		typeof trackDurationSec === 'number' &&
		Number.isFinite(trackDurationSec) &&
		trackDurationSec > 0
	const hasEndPosition =
		typeof endPositionSec === 'number' && Number.isFinite(endPositionSec) && endPositionSec >= 0
	const progressPercent =
		hasDuration && hasEndPosition
			? Math.min(100, Math.max(0, Math.round((endPositionSec / trackDurationSec) * 100)))
			: undefined

	logEvent(ANALYTICS_EVENTS.AUDIO_LISTENING_TIME, {
		duration_seconds: wholeSeconds,
		playback_speed: playbackSpeed || '1x',
		qari_id: qariId,
		qari_name: qariName,
		section_id: sectionId,
		section_name: sectionName,
		audio_type: getAudioType(sectionId),
		surah_id: surahId,
		surah_number: surahId,
		surah_name: surahName,
		range,
		audio_format: audioFormat,
		stream_default: streamDefault,
		start_source: startSource,
		start_page: startPage,
		start_position_sec:
			typeof startPositionSec === 'number' &&
			Number.isFinite(startPositionSec) &&
			startPositionSec >= 0
				? Math.floor(startPositionSec)
				: undefined,
		end_position_sec: hasEndPosition ? Math.floor(endPositionSec) : undefined,
		track_duration_sec: hasDuration ? Math.round(trackDurationSec) : undefined,
		progress_percent: progressPercent,
		repeat,
		shuffle,
		loop_number: loopNumber,
		is_background: isBackground,
		flush_reason: flushReason
	})
}

/**
 * @param {{ linkName: string, href: string }} params
 */
export const trackAboutExternalLinkClick = ({ linkName, href }) => {
	logButtonClick(ANALYTICS_EVENTS.ABOUT_EXTERNAL_LINK_CLICKED, {
		link_name: linkName,
		destination_host: getDestinationHost(href)
	})
}

/**
 * @param {{ status: number, pagePath: string }} params
 */
export const trackErrorPageViewed = ({ status, pagePath }) => {
	logEvent(ANALYTICS_EVENTS.ERROR_PAGE_VIEWED, {
		status,
		page_path: pagePath
	})
}

/**
 * @param {number} status
 */
export const trackErrorGoHomeClick = (status) => {
	logButtonClick(ANALYTICS_EVENTS.ERROR_GO_HOME_CLICKED, { status })
}
