<a
	href="https://apps.apple.com/app/quran-audio-by-quran-com/id6759504275"
	class="flex rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-accent"
	onclick={() => trackAppStoreBadgeClick('apple_app_store', placement)}
>
	<img
		src="/branding/banner/app-store.svg"
		alt="Download on the App Store"
		width="96"
		height="32"
		class="block"
	/>
</a>
<a
	href="https://play.google.com/store/apps/details?id=com.quranicaudio.app"
	class="flex rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-accent"
	onclick={() => trackAppStoreBadgeClick('google_play', placement)}
>
	<img
		src="/branding/banner/google-play.svg"
		alt="Get it on Google Play"
		width="108"
		height="32"
		class="block"
	/>
</a>

<script>
import { trackAppStoreBadgeClick } from '$lib/analytics/events.js'

let { placement = 'unknown' } = $props()
</script>
