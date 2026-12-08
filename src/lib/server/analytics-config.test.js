import assert from 'node:assert/strict'
import test from 'node:test'
import { loadAnalyticsConfig, safeLoadAnalyticsConfig } from './analytics-config.js'

test('loadAnalyticsConfig: disabled by default when env vars are unset', () => {
	assert.deepEqual(loadAnalyticsConfig({}), { enabled: false })
})

test('loadAnalyticsConfig: disabled when ANALYTICS_ENABLED=false even if measurement ID is missing', () => {
	assert.deepEqual(
		loadAnalyticsConfig({
			ANALYTICS_ENABLED: 'false',
			GA_MEASUREMENT_ID: '',
			ANALYTICS_DEBUG: 'false'
		}),
		{ enabled: false }
	)
})

test('loadAnalyticsConfig: enabled normalizes measurement ID uppercase and parses debug flag', () => {
	assert.deepEqual(
		loadAnalyticsConfig({
			ANALYTICS_ENABLED: 'true',
			GA_MEASUREMENT_ID: ' g-5rr310n97f ',
			ANALYTICS_DEBUG: 'true'
		}),
		{
			enabled: true,
			measurementId: 'G-5RR310N97F',
			debug: true
		}
	)
})

test('loadAnalyticsConfig: validates ANALYTICS_DEBUG eagerly even when disabled', () => {
	assert.throws(
		() =>
			loadAnalyticsConfig({
				ANALYTICS_ENABLED: 'false',
				ANALYTICS_DEBUG: 'yes'
			}),
		/ANALYTICS_DEBUG must be true or false/
	)
})

test('loadAnalyticsConfig: rejects invalid ANALYTICS_ENABLED boolean', () => {
	assert.throws(
		() => loadAnalyticsConfig({ ANALYTICS_ENABLED: '1' }),
		/ANALYTICS_ENABLED must be true or false/
	)
})

test('loadAnalyticsConfig: requires GA_MEASUREMENT_ID when enabled', () => {
	assert.throws(
		() => loadAnalyticsConfig({ ANALYTICS_ENABLED: 'true' }),
		/GA_MEASUREMENT_ID is required/
	)
})

test('loadAnalyticsConfig: rejects malformed GA_MEASUREMENT_ID', () => {
	assert.throws(
		() =>
			loadAnalyticsConfig({
				ANALYTICS_ENABLED: 'true',
				GA_MEASUREMENT_ID: 'UA-123456-1'
			}),
		/valid GA4 measurement ID/
	)
})

test('safeLoadAnalyticsConfig: disables analytics and logs error instead of throwing', () => {
	/** @type {string[]} */
	const errors = []
	const config = safeLoadAnalyticsConfig(
		{
			ANALYTICS_ENABLED: 'true',
			GA_MEASUREMENT_ID: 'invalid'
		},
		(msg) => errors.push(msg)
	)

	assert.deepEqual(config, { enabled: false })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /Disabling GA4 analytics/)
})
