import assert from 'node:assert/strict'
import test from 'node:test'
import {
	audioFileUrl,
	compareAudioFiles,
	dedupeAudioFiles,
	getPartNumber,
	groupAudioFilesByQari,
	groupAudioFilesBySurah,
	resolveFileName
} from './audio-files.js'

test('audioFileUrl uses the real file name in the qari directory', () => {
	assert.equal(
		audioFileUrl('sodais_and_shuraim/', '033_-_Surat_Al-Ahzab_[part_1_of_5].mp3'),
		'https://download.quranicaudio.com/quran/sodais_and_shuraim/033_-_Surat_Al-Ahzab_[part_1_of_5].mp3'
	)
	assert.equal(
		audioFileUrl('maher_almu3aiqly/year1422-1423/', '002_-_[part_01_of_02].mp3'),
		'https://download.quranicaudio.com/quran/maher_almu3aiqly/year1422-1423/002_-_[part_01_of_02].mp3'
	)
})

test('resolveFileName keeps custom CDN names and falls back to standard names for stale rows', () => {
	const renamed = { surah_id: 46, file_name: '046_-_Surat_Al-Ahqaf.mp3' }
	assert.equal(resolveFileName('sodais_and_shuraim/', renamed), renamed.file_name)

	const multipart = { surah_id: 33, file_name: '033_[part_1_of_2].mp3' }
	assert.equal(resolveFileName('sudais_and_shuraim_with_urdu/', multipart), multipart.file_name)

	const stale = { surah_id: 1, file_name: '001-Al-Fatihah.mp3' }
	assert.equal(resolveFileName('shakir_qasami_with_english/', stale), '001.mp3')
	assert.equal(
		resolveFileName('sadaqat_ali/', { surah_id: 114, file_name: '114_Surat_An-Nas.mp3' }),
		'114.mp3'
	)
})

test('getPartNumber reads bracket and numeric-suffix part names', () => {
	assert.equal(getPartNumber('033_-_Surat_Al-Ahzab_[part_1_of_5].mp3'), 1)
	assert.equal(getPartNumber('002_-_[part_02_of_02].mp3'), 2)
	assert.equal(getPartNumber('002_01.mp3'), 1)
	assert.equal(getPartNumber('002_03.mp3'), 3)
	assert.equal(getPartNumber('002.mp3'), 0)
})

test('audio files sort by part number and deduplicate repeated rows', () => {
	const files = [
		{ qari_id: 74, surah_id: 2, file_name: '002_03.mp3' },
		{ qari_id: 74, surah_id: 2, file_name: '002_01.mp3' },
		{ qari_id: 74, surah_id: 2, file_name: '002_02.mp3' }
	]
	assert.deepEqual(
		[...files].sort(compareAudioFiles).map((f) => f.file_name),
		['002_01.mp3', '002_02.mp3', '002_03.mp3']
	)

	const duplicated = [
		{ qari_id: 11, surah_id: 9, file_name: '009.mp3', filenum: 1 },
		{ qari_id: 11, surah_id: 9, file_name: '009.mp3', filenum: 2 },
		{ qari_id: 11, surah_id: 10, file_name: '010.mp3', filenum: 1 }
	]
	assert.equal(dedupeAudioFiles(duplicated).length, 2)
})

test('groupAudioFilesBySurah groups sorted files, skips non-surah rows and dedupes', () => {
	const groups = groupAudioFilesBySurah([
		{ qari_id: 20, surah_id: 46, file_name: '046_-_Surat_Al-Ahqaf.mp3' },
		{ qari_id: 20, surah_id: null, file_name: 'Dua.mp3' },
		{ qari_id: 20, surah_id: 33, file_name: '033_-_Surat_Al-Ahzab_[part_2_of_5].mp3' },
		{ qari_id: 20, surah_id: 33, file_name: '033_-_Surat_Al-Ahzab_[part_1_of_5].mp3' },
		{ qari_id: 20, surah_id: 33, file_name: '033_-_Surat_Al-Ahzab_[part_1_of_5].mp3' }
	])
	assert.deepEqual(
		groups.map((g) => g.surahId),
		[33, 46]
	)
	assert.deepEqual(
		groups[0].files.map((f) => f.file_name),
		['033_-_Surat_Al-Ahzab_[part_1_of_5].mp3', '033_-_Surat_Al-Ahzab_[part_2_of_5].mp3']
	)
})

test('groupAudioFilesByQari keeps files from different qaris separate and sorted', () => {
	const groups = groupAudioFilesByQari([
		{ qari_id: 52, surah_id: 2, file_name: '002_-_[part_02_of_02].mp3' },
		{ qari_id: 52, surah_id: 2, file_name: '002_-_[part_01_of_02].mp3' },
		{ qari_id: 78, surah_id: 2, file_name: '002_[part_01_of_02].mp3' },
		{ qari_id: 78, surah_id: 2, file_name: '002_[part_01_of_02].mp3' }
	])
	assert.deepEqual([...groups.keys()], [52, 78])
	assert.deepEqual(
		(groups.get(52) ?? []).map((f) => f.file_name),
		['002_-_[part_01_of_02].mp3', '002_-_[part_02_of_02].mp3']
	)
	assert.equal(groups.get(78)?.length, 1)
})
