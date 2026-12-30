import assert from 'node:assert/strict'
import test from 'node:test'

import { buildApiUrl } from './api-url.js'

test('returns relative /api path when neither API_BASE_URL nor API_ORIGIN is set', () => {
	assert.equal(buildApiUrl('/qaris', {}), '/api/qaris')
	assert.equal(buildApiUrl('sections', {}), '/api/sections')
})

test('preserves legacy API_ORIGIN behavior for origin-only URLs', () => {
	assert.equal(
		buildApiUrl('/qaris', { API_ORIGIN: 'https://quranicaudio.com' }).toString(),
		'https://quranicaudio.com/api/qaris'
	)
	assert.equal(
		buildApiUrl('/qaris/7/audio_files/mp3', { API_ORIGIN: 'http://127.0.0.1:8080/' }).toString(),
		'http://127.0.0.1:8080/api/qaris/7/audio_files/mp3'
	)
})

test('preserves path prefix when API_BASE_URL includes a versioned path', () => {
	const env = {
		API_BASE_URL: 'https://api.example.com/api/v1/'
	}

	assert.equal(buildApiUrl('/sections', env).toString(), 'https://api.example.com/api/v1/sections')
	assert.equal(buildApiUrl('/qaris', env).toString(), 'https://api.example.com/api/v1/qaris')
	assert.equal(buildApiUrl('/surahs', env).toString(), 'https://api.example.com/api/v1/surahs')
	assert.equal(
		buildApiUrl('/qaris/related/7', env).toString(),
		'https://api.example.com/api/v1/qaris/related/7'
	)
	assert.equal(
		buildApiUrl('/qaris/7/audio_files/mp3', env).toString(),
		'https://api.example.com/api/v1/qaris/7/audio_files/mp3'
	)
	assert.equal(
		buildApiUrl('/audio_files/download/123', env).toString(),
		'https://api.example.com/api/v1/audio_files/download/123'
	)
})

test('prefers API_BASE_URL over API_ORIGIN when both are set', () => {
	const env = {
		API_BASE_URL: 'http://127.0.0.1:8080/api/v1',
		API_ORIGIN: 'https://quranicaudio.com'
	}

	assert.equal(buildApiUrl('/qaris', env).toString(), 'http://127.0.0.1:8080/api/v1/qaris')
})

test('preserves non-root path prefix if provided directly in API_ORIGIN', () => {
	const env = {
		API_ORIGIN: 'https://api.example.com/api/v1'
	}

	assert.equal(buildApiUrl('/surahs', env).toString(), 'https://api.example.com/api/v1/surahs')
})
