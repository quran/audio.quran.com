/**
 * @typedef {{ enabled: false } | { enabled: true, measurementId: string, debug: boolean }} AnalyticsConfig
 */

const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/i

/**
 * @param {string | undefined} value
 * @param {string} name
 * @returns {boolean}
 */
const parseBoolean = (value, name) => {
	if (value === undefined || value.trim() === '') {
		return false
	}

	const normalized = value.trim().toLowerCase()
	if (normalized === 'true') return true
	if (normalized === 'false') return false

	throw new Error(`${name} must be true or false`)
}

/**
 * @param {string | undefined} value
 * @returns {string}
 */
const parseMeasurementId = (value) => {
	const trimmed = value?.trim()
	if (!trimmed) {
		throw new Error('GA_MEASUREMENT_ID is required when ANALYTICS_ENABLED is true')
	}

	const normalized = trimmed.toUpperCase()
	if (!MEASUREMENT_ID_PATTERN.test(normalized)) {
		throw new Error('GA_MEASUREMENT_ID must be a valid GA4 measurement ID (G-...)')
	}

	return normalized
}

/**
 * Load and strictly validate runtime GA4 analytics configuration.
 * Analytics is disabled by default unless ANALYTICS_ENABLED=true.
 *
 * @param {Record<string, string | undefined>} [environment]
 * @returns {AnalyticsConfig}
 */
export const loadAnalyticsConfig = (environment = process.env) => {
	const enabled = parseBoolean(environment.ANALYTICS_ENABLED, 'ANALYTICS_ENABLED')
	const debug = parseBoolean(environment.ANALYTICS_DEBUG, 'ANALYTICS_DEBUG')

	if (!enabled) {
		return { enabled: false }
	}

	return {
		enabled: true,
		measurementId: parseMeasurementId(environment.GA_MEASUREMENT_ID),
		debug
	}
}

/**
 * Safely load GA4 analytics config without throwing during SSR/startup.
 * Invalid env values log an error and disable analytics gracefully.
 *
 * @param {Record<string, string | undefined>} [environment]
 * @param {(message: string) => void} [logError]
 * @returns {AnalyticsConfig}
 */
export const safeLoadAnalyticsConfig = (environment = process.env, logError = console.error) => {
	try {
		return loadAnalyticsConfig(environment)
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		logError(`[analytics] Disabling GA4 analytics due to invalid configuration: ${message}`)
		return { enabled: false }
	}
}
