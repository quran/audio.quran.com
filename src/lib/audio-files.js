export const AUDIO_BASE_URL = 'https://download.quranicaudio.com/quran'

// These legacy recitations have audio_files rows whose stored `file_name` is an
// old display name, while the CDN serves the files under the standard `NNN.mp3`
// name. Resolve them to the file that actually exists on the CDN.
const STANDARD_FILE_NAME_PATHS = new Set(['shakir_qasami_with_english/', 'sadaqat_ali/'])

export const pad3 = (number) => String(number).padStart(3, '0')

export const standardFileName = (surahId) => `${pad3(surahId)}.mp3`

export const resolveFileName = (relativePath, file) => {
	if (STANDARD_FILE_NAME_PATHS.has(relativePath) && file?.surah_id) {
		return standardFileName(file.surah_id)
	}
	return file?.file_name
}

export const audioFileUrl = (relativePath, fileName) =>
	`${AUDIO_BASE_URL}/${relativePath}${fileName}`

const bracketPartNumber = (fileName) => {
	const match = String(fileName ?? '').match(/\[part[_-]?(\d+)(?:[_-]of[_-]\d+)?\]/i)
	return match ? Number(match[1]) : 0
}

const suffixPartNumber = (fileName) => {
	const match = String(fileName ?? '').match(/_(\d{1,2})\.(?:mp3|opus)$/i)
	return match ? Number(match[1]) : 0
}

export const getPartNumber = (fileName) => bracketPartNumber(fileName) || suffixPartNumber(fileName)

export const compareAudioFiles = (a, b) =>
	getPartNumber(a?.file_name) - getPartNumber(b?.file_name) ||
	String(a?.file_name ?? '').localeCompare(String(b?.file_name ?? ''))

export const dedupeAudioFiles = (files) => {
	const seen = new Set()
	const unique = []
	for (const file of files ?? []) {
		if (!file?.file_name) continue
		const key = `${file.qari_id ?? ''}:${file.surah_id ?? ''}:${file.file_name}`
		if (seen.has(key)) continue
		seen.add(key)
		unique.push(file)
	}
	return unique
}

export const groupAudioFilesBySurah = (files) => {
	const bySurah = new Map()
	for (const file of dedupeAudioFiles(files)) {
		if (!file.surah_id) continue
		const group = bySurah.get(file.surah_id)
		if (group) group.push(file)
		else bySurah.set(file.surah_id, [file])
	}
	return [...bySurah.entries()]
		.sort(([a], [b]) => a - b)
		.map(([surahId, group]) => ({
			surahId,
			files: [...group].sort(compareAudioFiles)
		}))
}

export const groupAudioFilesByQari = (files) => {
	const byQari = new Map()
	for (const file of dedupeAudioFiles(files)) {
		if (!file.qari_id) continue
		const group = byQari.get(file.qari_id)
		if (group) group.push(file)
		else byQari.set(file.qari_id, [file])
	}
	return new Map(
		[...byQari.entries()]
			.sort(([a], [b]) => a - b)
			.map(([qariId, group]) => [qariId, [...group].sort(compareAudioFiles)])
	)
}
