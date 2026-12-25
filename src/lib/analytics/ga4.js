/**
 * Non-blocking, single-property GA4 analytics client for QuranicAudio.
 *
 * Mirrors Quran ID's deferred gtag.js architecture:
 * - Zero Firebase JS SDK bundle overhead
 * - Disabled by default unless runtime config enables it
 * - Defers gtag.js until first user interaction or load + requestIdleCallback
 * - Buffers early events (including initial page_view) and flushes in order
 * - Supports SvelteKit SPA navigation via explicit page_view + gtag('set', ...)
 */

/** @typedef {import('$lib/server/analytics-config.js').AnalyticsConfig} AnalyticsConfig */
/** @typedef {Record<string, string | number | boolean | null | undefined>} RawEventParams */
/** @typedef {Record<string, string | number | boolean>} SanitizedEventParams */

const MAX_QUEUED_EVENTS = 50
const MAX_EVENT_NAME_LENGTH = 40
const MAX_PARAM_VALUE_LENGTH = 100
const ANALYTICS_IDLE_TIMEOUT_MS = 1000
const ANALYTICS_FALLBACK_TIMEOUT_MS = 250
const ACTIVATION_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll']
const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
const GTAG_SCRIPT_SELECTOR = 'script[data-qaudio-gtag="true"]'

/**
 * Monotonic tracking schema/implementation version attached to every GA4 event
 * (including `page_view` and automatic GA4 events via `gtag('set', ...)`), so
 * downstream queries can separate new releases from long-lived browser tabs.
 *
 * Bump by 1 whenever event names, parameters, or tracking semantics change:
 * - v1: Dec 26, 2026 — `not_found` missing-file error_type, `start_source`/`start_page`
 *       split, `tracking_version` on all events, and `loop_number` on `audio_listening_time`.
 */
export const TRACKING_VERSION = 1

/** @type {AnalyticsConfig} */
let activeConfig = { enabled: false }
let initialized = false
let gtagTriggered = false
let gtagLoaded = false
let listenersAttached = false
let loadListenerAttached = false
/** @type {number | null} */
let idleCallbackId = null
/** @type {ReturnType<typeof setTimeout> | null} */
let fallbackTimerId = null
/** @type {Array<{ type: 'event', name: string, params: SanitizedEventParams } | { type: 'page_view', pagePath: string, pageLocation: string, pageTitle: string, pageReferrer: string, pageType: string }>} */
const eventQueue = []

/**
 * Redact accidental email addresses and cap string length for GA4 params.
 *
 * @param {string} value
 * @param {number} [maxLength]
 * @returns {string}
 */
export const sanitizeString = (value, maxLength = MAX_PARAM_VALUE_LENGTH) => {
	const cleaned = value.replace(EMAIL_REGEX, '[redacted]').trim()
	return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned
}

/**
 * Sanitize event parameters to primitive GA4-safe values.
 *
 * @param {RawEventParams | undefined} rawParams
 * @returns {SanitizedEventParams}
 */
export const sanitizeParams = (rawParams) => {
	if (!rawParams || typeof rawParams !== 'object') {
		return {}
	}

	/** @type {SanitizedEventParams} */
	const sanitized = {}
	for (const key of Object.keys(rawParams)) {
		const value = rawParams[key]
		if (typeof value === 'string') {
			const cleaned = sanitizeString(value)
			if (cleaned !== '') sanitized[key] = cleaned
		} else if (typeof value === 'number' && Number.isFinite(value)) {
			sanitized[key] = value
		} else if (typeof value === 'boolean') {
			sanitized[key] = value
		}
	}
	return sanitized
}

/**
 * Map a pathname to a stable page_type dimension for GA4/BigQuery reporting.
 *
 * @param {string} pathname
 * @param {boolean} [isError]
 * @returns {string}
 */
export const getPageType = (pathname, isError = false) => {
	if (isError) return 'error'
	if (!pathname || pathname === '/') return 'home'
	if (pathname === '/qaris') return 'qaris'
	if (pathname.startsWith('/section/')) return 'section'
	if (pathname.startsWith('/quran/')) return 'qari'
	if (pathname.startsWith('/sura/')) return 'surah'
	if (pathname.startsWith('/download/')) return 'download'
	if (pathname.startsWith('/stream.m3u/')) return 'stream'
	if (pathname === '/about') return 'about'
	return 'other'
}

/**
 * Build a safe page_location (preserves UTM/search params, strips hash fragments).
 *
 * @param {URL | Location | undefined} url
 * @returns {string}
 */
const buildPageLocation = (url) => {
	if (!url) return ''
	const origin = url.origin && url.origin !== 'null' ? String(url.origin) : ''
	const pathname = url.pathname ? String(url.pathname) : '/'
	const search = url.search ? String(url.search) : ''
	return `${origin}${pathname}${search}`.replace(EMAIL_REGEX, '[redacted]')
}

/**
 * @param {string} rawReferrer
 * @returns {string}
 */
const sanitizeReferrer = (rawReferrer) => {
	if (!rawReferrer) return ''
	try {
		const parsed = new URL(rawReferrer)
		return `${parsed.origin}${parsed.pathname}`.replace(EMAIL_REGEX, '[redacted]')
	} catch {
		return ''
	}
}

const getInitialReferrer = () => {
	if (typeof document === 'undefined' || !document.referrer) return ''
	return sanitizeReferrer(document.referrer)
}

const cleanupActivationListeners = () => {
	if (!listenersAttached || typeof window === 'undefined') return
	if (typeof window.removeEventListener === 'function') {
		for (const eventName of ACTIVATION_EVENTS) {
			window.removeEventListener(eventName, onUserActivation)
		}
	}
	listenersAttached = false
}

const cleanupLoadListener = () => {
	if (!loadListenerAttached || typeof window === 'undefined') return
	if (typeof window.removeEventListener === 'function') {
		window.removeEventListener('load', onPageLoad)
	}
	loadListenerAttached = false
}

const cleanupTimers = () => {
	if (
		idleCallbackId !== null &&
		typeof window !== 'undefined' &&
		typeof window.cancelIdleCallback === 'function'
	) {
		window.cancelIdleCallback(idleCallbackId)
		idleCallbackId = null
	}
	if (fallbackTimerId !== null) {
		clearTimeout(fallbackTimerId)
		fallbackTimerId = null
	}
}

/**
 * @param {string} measurementId
 */
const appendGtagScript = (measurementId) => {
	if (typeof document === 'undefined' || typeof document.createElement !== 'function') return
	if (
		typeof document.querySelector === 'function' &&
		document.querySelector(GTAG_SCRIPT_SELECTOR)
	) {
		return
	}

	const script = document.createElement('script')
	script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`
	script.async = true
	script.setAttribute('data-qaudio-gtag', 'true')
	script.setAttribute('fetchpriority', 'low')
	if ('fetchPriority' in script) {
		;/** @type {{ fetchPriority: string }} */ (/** @type {unknown} */ (script)).fetchPriority =
			'low'
	}

	const target = document.head || document.documentElement
	if (target) {
		target.appendChild(script)
	}
}

/**
 * @param {{ pagePath: string, pageLocation: string, pageTitle: string, pageReferrer: string, pageType: string }} payload
 */
const emitPageView = (payload) => {
	if (typeof window === 'undefined' || typeof window.gtag !== 'function') return

	window.gtag('set', {
		page_path: payload.pagePath,
		page_location: payload.pageLocation,
		page_title: payload.pageTitle
	})
	window.gtag('event', 'page_view', {
		page_path: payload.pagePath,
		page_location: payload.pageLocation,
		page_title: payload.pageTitle,
		...(payload.pageReferrer ? { page_referrer: payload.pageReferrer } : {}),
		page_type: payload.pageType,
		tracking_version: TRACKING_VERSION
	})
}

const loadGtag = () => {
	if (gtagTriggered) return
	gtagTriggered = true
	cleanupActivationListeners()
	cleanupLoadListener()
	cleanupTimers()

	if (!activeConfig.enabled || typeof window === 'undefined') return

	const { measurementId, debug } = activeConfig
	const currentPath = window.location?.pathname || '/'
	const currentLocation = buildPageLocation(window.location)
	const initialReferrer = getInitialReferrer()
	const currentTitle =
		typeof document !== 'undefined' ? sanitizeString(document.title || '', 200) : ''

	window.dataLayer = window.dataLayer || []
	if (typeof window.gtag !== 'function') {
		window.gtag = function () {
			// GA4's gtag.js inspects Arguments entries pushed onto dataLayer.
			window.dataLayer?.push(arguments)
		}
	}

	// Set send_page_view=false globally BEFORE gtag('js', ...) so Google Tag's
	// automatic __gct container config on gtm.js does not emit an extra page_view,
	// and attach tracking_version so automatic GA4 events carry it too.
	window.gtag('set', { send_page_view: false, tracking_version: TRACKING_VERSION })
	window.gtag('js', new Date())
	window.gtag('config', measurementId, {
		send_page_view: false,
		page_path: currentPath,
		page_location: currentLocation,
		...(initialReferrer ? { page_referrer: initialReferrer } : {}),
		...(currentTitle ? { page_title: currentTitle } : {}),
		...(debug ? { debug_mode: true } : {})
	})

	gtagLoaded = true

	while (eventQueue.length > 0) {
		const item = eventQueue.shift()
		if (!item) continue
		if (item.type === 'page_view') {
			emitPageView(item)
		} else {
			window.gtag('event', item.name, item.params)
		}
	}

	appendGtagScript(measurementId)
}

function onUserActivation() {
	loadGtag()
}

function onPageLoad() {
	loadListenerAttached = false
	if (!activeConfig.enabled || gtagTriggered || typeof window === 'undefined') return

	if (typeof window.requestIdleCallback === 'function') {
		idleCallbackId = window.requestIdleCallback(loadGtag, {
			timeout: ANALYTICS_IDLE_TIMEOUT_MS
		})
	} else {
		fallbackTimerId = setTimeout(loadGtag, ANALYTICS_FALLBACK_TIMEOUT_MS)
	}
}

/**
 * Initialize deferred GA4 analytics once on the client.
 * Safe to call repeatedly (idempotent) and safe during SSR.
 *
 * @param {AnalyticsConfig | null | undefined} config
 * @returns {boolean}
 */
export const initAnalytics = (config) => {
	if (typeof window === 'undefined') return false
	if (initialized) return activeConfig.enabled

	if (!config || !config.enabled || !config.measurementId) {
		activeConfig = { enabled: false }
		initialized = true
		return false
	}

	activeConfig = {
		enabled: true,
		measurementId: config.measurementId,
		debug: Boolean(config.debug)
	}
	initialized = true

	if (typeof window.addEventListener === 'function') {
		listenersAttached = true
		for (const eventName of ACTIVATION_EVENTS) {
			window.addEventListener(eventName, onUserActivation, { once: true, passive: true })
		}
	}

	if (typeof document !== 'undefined' && document.readyState === 'complete') {
		onPageLoad()
	} else if (typeof window.addEventListener === 'function') {
		loadListenerAttached = true
		window.addEventListener('load', onPageLoad, { once: true })
	}

	return true
}

/**
 * Tear down pending listeners/timers (e.g. on root layout unmount).
 */
export const destroyAnalytics = () => {
	cleanupActivationListeners()
	cleanupLoadListener()
	cleanupTimers()
}

/**
 * @returns {boolean}
 */
export const isAnalyticsEnabled = () => Boolean(activeConfig.enabled)

/**
 * Log an explicit GA4 page_view (initial load + SvelteKit SPA navigations).
 *
 * @param {{ url?: URL, fromUrl?: URL | null, title?: string, isError?: boolean }} [options]
 */
export const logPageView = (options = {}) => {
	if (!activeConfig.enabled || typeof window === 'undefined') return

	const targetUrl = options.url ?? window.location
	const pagePath = targetUrl?.pathname || '/'
	const pageLocation = buildPageLocation(targetUrl)
	const pageTitle = sanitizeString(
		options.title ?? (typeof document !== 'undefined' ? document.title : ''),
		200
	)
	const pageReferrer = options.fromUrl
		? sanitizeReferrer(options.fromUrl.href)
		: getInitialReferrer()
	const pageType = getPageType(pagePath, Boolean(options.isError))

	const payload = {
		pagePath,
		pageLocation,
		pageTitle,
		pageReferrer,
		pageType
	}

	if (gtagLoaded && typeof window.gtag === 'function') {
		emitPageView(payload)
		return
	}

	if (eventQueue.length < MAX_QUEUED_EVENTS) {
		eventQueue.push({ type: 'page_view', ...payload })
	}
}

/**
 * Log a custom GA4 event. Queues safely if called before gtag.js initializes.
 *
 * @param {string} eventName
 * @param {RawEventParams} [params]
 */
export const logEvent = (eventName, params) => {
	if (!activeConfig.enabled || typeof window === 'undefined') return
	if (!eventName || typeof eventName !== 'string' || eventName.length > MAX_EVENT_NAME_LENGTH) {
		return
	}

	const sanitized = {
		...sanitizeParams(params),
		tracking_version: TRACKING_VERSION
	}

	if (gtagLoaded && typeof window.gtag === 'function') {
		window.gtag('event', eventName, sanitized)
		return
	}

	if (eventQueue.length < MAX_QUEUED_EVENTS) {
		eventQueue.push({ type: 'event', name: eventName, params: sanitized })
	}
}

/**
 * Log a button or link click event (appends `_clicked` if not already present).
 *
 * @param {string} buttonName
 * @param {RawEventParams} [params]
 */
export const logButtonClick = (buttonName, params) => {
	if (!buttonName || typeof buttonName !== 'string') return
	const eventName = buttonName.endsWith('_clicked') ? buttonName : `${buttonName}_clicked`
	logEvent(eventName, params)
}

/**
 * Log a state/setting value change event (appends `_change` if not already present).
 *
 * @param {string} name
 * @param {string | number | boolean} currentValue
 * @param {string | number | boolean} newValue
 * @param {RawEventParams} [params]
 */
export const logValueChange = (name, currentValue, newValue, params = {}) => {
	if (!name || typeof name !== 'string') return
	const eventName = name.endsWith('_change') ? name : `${name}_change`
	logEvent(eventName, {
		current_value: currentValue,
		new_value: newValue,
		...params
	})
}

/**
 * Reset internal module state for unit tests only.
 */
export const _resetAnalyticsForTest = () => {
	destroyAnalytics()
	activeConfig = { enabled: false }
	initialized = false
	gtagTriggered = false
	gtagLoaded = false
	eventQueue.length = 0
}
