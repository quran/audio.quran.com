<BrandHeader />

<div class="relative top-[10px] mx-[5%] bg-white md:top-0 md:mx-[20%]">
	<h1 class="mt-[20px] mb-[10px] text-[36px] leading-[39.6px] text-[#444]">About</h1>
	<p class="m-0 mb-[10px] text-[14px] leading-[20px] text-[#444]">
		QuranicAudio.com is the largest collection of cd quality Quran recitations on the internet. Mp3s
		on this site may be downloaded and used for personal use free of charge. However, you may not use
		these files for commercial purposes as many of these files have rules and regulations that prevent
		their sale except by the publishing companies.
	</p>
	<p class="m-0 mb-[10px] text-[14px] leading-[20px] text-[#444]">
		Files on QuranicAudio.com come from many different sources. Many of them are hand ripped from cds.
		Others have been downloaded from various other high quality sites on the internet, including
		HidayahOnline, DawahAcademy,
		<a
			class="text-brand"
			href="http://sabbir.com/"
			onclick={() =>
	trackAboutExternalLinkClick({ linkName: 'sabbir', href: 'http://sabbir.com/' })}>Sabbir.com</a
		>, dhikrullah,
		<a
			class="text-brand"
			href="https://mp3quran.net/"
			onclick={() =>
	trackAboutExternalLinkClick({ linkName: 'mp3quran', href: 'https://mp3quran.net/' })}>mp3quran</a
		>,
		<a
			class="text-brand"
			href="https://tvquran.com/"
			onclick={() =>
	trackAboutExternalLinkClick({ linkName: 'tvquran', href: 'https://tvquran.com/' })}>tvquran</a
		>, and others. Many of the files have also been sent to us by some of our users, may Allah reward
		them greatly.
	</p>
</div>

<script>
import BrandHeader from '$lib/BrandHeader.svelte'
import { trackAboutExternalLinkClick } from '$lib/analytics/events.js'
</script>
