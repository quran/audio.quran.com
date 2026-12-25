<svelte:head>
	<title>Surah {data.surah.name.simple} - QuranicAudio.com</title>
</svelte:head>

<div class="mb-[20px] min-h-[350px] bg-brand pt-[80px] pb-[50px] text-white">
	<div class="mx-auto max-w-[1170px] px-[15px] text-center">
		<h1 class="m-0 text-[32px] font-bold">Surat {data.surah.name.simple}</h1>

		<a
			class="relative top-[10px] mt-[10px] inline-flex min-w-[220px] cursor-pointer items-center justify-center rounded-full border border-[#e7e7e7] bg-transparent px-[42px] py-[8px] text-[14px] text-white no-underline hover:bg-[rgba(255,255,255,0.12)]"
			{...{ href: readHref }}
			target="_blank"
			rel="noreferrer"
			onclick={() =>
	trackSurahReadClick({
		surahId: data.surah.id,
		startPage: 'surah_page'
	})}
		>
			<Book size={18} class="relative top-[1px] pr-[8px]" aria-hidden="true" />
			<span>Read</span>
		</a>
	</div>
</div>

<div class="mt-0">
	<div class="relative m-0 w-full bg-white px-[15px] md:mx-auto md:mb-[50px] md:max-w-[1170px]">
		<ul
			class="m-0 list-none p-0 md:mx-auto md:max-w-[970px] md:rounded-[4px] md:border md:border-[#ddd] md:bg-white"
		>
			{#each queue as t, index (t.key)}
				{@const q = data.qaris[index]}
				<li
					class="group relative cursor-pointer border-b border-b-[#f0f0f0] hover:bg-[#f7f7f7] {isActive(
						t
					)
						? 'bg-[#f7f7f7]'
						: ''}"
				>
					<button
						type="button"
						aria-label="Play {q.name}"
						class="absolute inset-0 z-0"
						onclick={() => play(index)}
					></button>

					<div
						class="pointer-events-none relative z-10 flex items-center gap-[14px] px-[10px] py-[12px]"
					>
						<span
							class="flex min-w-[52px] items-center justify-end gap-[6px] text-right opacity-70 md:min-w-[64px] {isActive(t) ? 'text-brand opacity-100' : ''}"
						>
							<span class="index">{q.id}.</span>
							<CirclePlay size={24} class={isActive(t) ? 'text-brand' : ''} aria-hidden="true" />
						</span>

						<span class="flex-1 text-left text-[#2e2e2e] {isActive(t) ? 'text-brand' : ''}">
							<a
								class="pointer-events-auto inline no-underline"
								href={resolve('/quran/[id]', { id: String(q.id) })}
								onclick={() =>
	trackSurahQariLinkClick({
		surahId: data.surah.id,
		qariId: q.id,
		qariName: q.name
	})}
							>
								{q.name}
							</a>
						</span>

						<a
							class="pointer-events-auto hidden rounded-full border border-[#e7e7e7] px-[12px] py-[6px] whitespace-nowrap text-brand no-underline hover:bg-brand hover:text-white md:invisible md:inline-flex md:group-hover:visible"
							{...{ href: t.downloadHref }}
							target="_blank"
							rel="noreferrer"
							onclick={() =>
	trackAudioDownloadClick({
		qariId: t.qariId,
		qariName: t.qariName,
		surahId: t.surahId,
		surahName: t.surahTitle,
		startPage: 'surah_page'
	})}
						>
							<Download
								size={16}
								class="relative top-[2px] mr-[6px] inline-block"
								aria-hidden="true"
							/>
							Download
						</a>
					</div>
				</li>
			{/each}
		</ul>
	</div>
</div>

<script>
import { Book, CirclePlay, Download } from '@lucide/svelte'
import { resolve } from '$app/paths'
import { player, setQueue } from '../../../stores/audio.js'
import {
	formatSurahName,
	trackAudioDownloadClick,
	trackSurahPlayClick,
	trackSurahQariLinkClick,
	trackSurahReadClick
} from '$lib/analytics/events.js'

let { data } = $props()

const pad3 = (n) => String(n).padStart(3, '0')
const title = $derived(formatSurahName(data.surah) ?? data.surah.name.simple)
const readHref = $derived(`https://quran.com/${data.surah.id}`)

const sectionById = $derived(Object.fromEntries((data.sections ?? []).map((s) => [s.id, s.name])))

const queue = $derived(
	data.qaris.map((q) => {
		const mp3Src = `https://download.quranicaudio.com/quran/${q.relative_path}${pad3(data.surah.id)}.mp3`
		return {
			key: `sura:${data.surah.id}:${q.id}`,
			qariId: q.id,
			qariName: q.name,
			sectionId: q.section_id ?? undefined,
			sectionName: q.section_id != null ? sectionById[q.section_id] : undefined,
			surahId: data.surah.id,
			surahAyahCount: data.surah.ayah ?? undefined,
			src: mp3Src,
			surahTitle: title,
			title: `${q.name} ${title}`,
			downloadHref: mp3Src
		}
	})
)

const isActive = (track) => $player.queue[$player.index]?.key === track.key
const play = (index) => {
	const track = queue[index]
	if (!track) return
	trackSurahPlayClick({
		qariId: track.qariId,
		qariName: track.qariName,
		surahId: track.surahId,
		surahName: track.surahTitle,
		startSource: 'qari_row',
		startPage: 'surah_page'
	})
	setQueue(queue, index, true, 'qari_row', 'surah_page')
}
</script>
