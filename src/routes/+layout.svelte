<svelte:head>
	<title>Quran Mp3 and Audio Downloads in High Quality - QuranicAudio.com</title>
	<meta
		name="description"
		content="Quran Audio is your source for high quality recitations of the Quran. Stream or download all the Quran recitations"
	/>
	<meta
		name="keyword"
		content="quran, quran mp3, quran audio, quranic audio, islam audio, quran play, quran recitation, islam"
	/>
	<meta property="og:site_name" content="Quran Audio" />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://quranicaudio.com{page.url.pathname}" />
	<meta property="og:image" content="https://quranicaudio.com/ogimage.jpg" />
	<meta property="og:image:alt" content="Quran Audio" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:title" content="Quran Mp3 and Audio Downloads in High Quality" />
	<meta
		property="og:description"
		content="Quran Audio is your source for high quality recitations of the Quran. Stream or download all the Quran recitations"
	/>
	<meta property="twitter:card" content="summary_large_image" />
	<meta property="twitter:site" content="@quran" />
	<meta property="twitter:creator" content="@quran" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="theme-color" content="#7c2a00" />
	<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
	<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
</svelte:head>

<div
	class="absolute top-[10px] right-[5vw] left-[5vw] z-[11] flex items-center md:right-[2vw] md:left-[2vw]"
>
	<a
		class="text-white"
		href={resolve('/')}
		title="Select from your favourite reciters"
		aria-label="Home"
		onclick={() => trackNavClick('home', page.url.pathname)}
	>
		{#if page.url.pathname !== '/' && !page.url.pathname.startsWith('/section/')}
			<img src="/favicon.svg" alt="" width="36" height="36" />
		{/if}
	</a>

	<ul
		class="ml-auto flex list-none flex-wrap items-center gap-x-[12px] gap-y-[6px] p-0 text-[14px] leading-[20px] md:gap-x-[20px] md:gap-y-0 md:text-[16px]"
	>
		<li>
			<a
				class="text-white"
				href={resolve('/about')}
				onclick={() => trackNavClick('about', page.url.pathname)}>About</a
			>
		</li>
		<li>
			<a
				class="text-white"
				href="https://quran.zendesk.com/hc/en-us/requests/new"
				onclick={() => trackNavClick('contact_us', page.url.pathname)}>Contact Us</a
			>
		</li>
		<li>
			<a
				class="text-white"
				href="https://quran.com"
				title="Read the holy Quran, on quran.com"
				aria-label="Quran.com"
				onclick={() => trackNavClick('quran_com', page.url.pathname)}
			>
				<Book class="h-[26px] w-[26px] md:h-[30px] md:w-[30px]" aria-hidden="true" />
			</a>
		</li>
		{#if hasBrandHeader}
			<li class="hidden h-[24px] w-px bg-white/25 sm:block" aria-hidden="true"></li>
			<li class="hidden gap-[8px] sm:flex">
				<StoreBadges placement="nav" />
			</li>
		{/if}
	</ul>
</div>

<div class="mt-[-75px] pb-[90px]">
	{@render children()}
</div>

<AudioPlayer streamDefault={data?.config?.audio?.streamDefault ?? 'auto'} />

<script>
import './layout.css'
import { onMount } from 'svelte'
import { afterNavigate } from '$app/navigation'
import { page } from '$app/state'
import { resolve } from '$app/paths'
import { Book } from '@lucide/svelte'
import AudioPlayer from '$lib/AudioPlayer.svelte'
import StoreBadges from '$lib/StoreBadges.svelte'
import { destroyAnalytics, initAnalytics, logPageView } from '$lib/analytics/ga4.js'
import { trackNavClick } from '$lib/analytics/events.js'

let { data, children } = $props()

onMount(() => {
	initAnalytics(data?.config?.analytics)
	return () => {
		destroyAnalytics()
	}
})

afterNavigate((navigation) => {
	initAnalytics(data?.config?.analytics)
	logPageView({
		url: navigation.to?.url ?? page.url,
		fromUrl: navigation.from?.url ?? null,
		title: document.title,
		isError: Boolean(page.error)
	})
})

// Pages rendering <BrandHeader /> get the store badges in the nav; reciter pages don't.
const hasBrandHeader = $derived(
	!!page.error ||
		page.url.pathname === '/' ||
		page.url.pathname === '/about' ||
		page.url.pathname.startsWith('/section/') ||
		page.url.pathname.startsWith('/download/')
)
</script>
