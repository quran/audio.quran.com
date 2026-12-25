# QuranicAudio Analytics (GA4)

`audio.quran.com` uses a **single-property, non-blocking GA4 setup** (modeled after Quran ID in `quran.com-users-backend`) that records both `page_view` and all user interaction events via deferred `gtag.js` without bundling the Firebase Web SDK.

## GA4 Property & BigQuery Pipeline

| Setting                             | Value                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| GA Account                          | `QuranicAudio` (`419322669`)                                                      |
| GA4 Property                        | `QuranAudio website` (`568248359`)                                                |
| Web Data Stream                     | `QuranAudio website` (`https://quranicaudio.com`, Stream ID `16503327853`)        |
| Measurement ID                      | `G-5RR310N97F`                                                                    |
| Enhanced Measurement History Events | Disabled (SPA `page_view`s are sent explicitly on SvelteKit `afterNavigate`)      |
| BigQuery Link                       | `quran-com-next` (`US`, Daily + Streaming → `quran-com-next.analytics_568248359`) |

Because GA4 exports directly to BigQuery (`quran-com-next.analytics_568248359`) using the exact same `events_YYYYMMDD` / `events_intraday_YYYYMMDD` schema as Firebase Web Analytics, all `page_view` and custom interaction events are unified in one dataset for `data-engineering` ingestion without needing a second GA4/Firebase property or the Firebase JS SDK.

## Environment Variables

Configuration is loaded at runtime in [`src/lib/server/analytics-config.js`](../src/lib/server/analytics-config.js) via `safeLoadAnalyticsConfig` and passed through [`src/routes/+layout.server.js`](../src/routes/+layout.server.js) to the client layout. Analytics is **disabled by default** so local development and automated tests never send unexpected telemetry.

| Variable            | Default | Description                                                                                   |
| ------------------- | ------- | --------------------------------------------------------------------------------------------- |
| `ANALYTICS_ENABLED` | `false` | Enables GA4 collection (`true` or `false`).                                                   |
| `GA_MEASUREMENT_ID` | `""`    | Required when `ANALYTICS_ENABLED=true`. Must match `/^G-[A-Z0-9]+$/i` (normalized uppercase). |
| `ANALYTICS_DEBUG`   | `false` | Enables GA4 `debug_mode: true` (`true` or `false`; validated eagerly even when disabled).     |

If any variable is malformed, `safeLoadAnalyticsConfig` logs an error and disables analytics gracefully without breaking SSR or server startup.

## Non-Blocking Loading Architecture

Implemented in [`src/lib/analytics/ga4.js`](../src/lib/analytics/ga4.js) and wired in [`src/routes/+layout.svelte`](../src/routes/+layout.svelte):

1. **Zero overhead when disabled**: When `ANALYTICS_ENABLED` is `false` (or invalid), no listeners, timers, or third-party scripts are attached, and all `log*` helpers are no-ops.
2. **Deferred script loading**: When enabled, `gtag.js` is never render-blocking. It waits until either:
   - First user interaction (`pointerdown`, `keydown`, `touchstart`, `scroll`, passive + once), **or**
   - `window.load` + `requestIdleCallback(..., { timeout: 1000 })` (`setTimeout(..., 250)` fallback).
3. **Low-priority async script injection**: Appends `<script async fetchpriority="low" src="https://www.googletagmanager.com/gtag/js?id=...">` at most once.
4. **Pre-load event buffering**: Up to 50 events (including the initial `page_view`) emitted before `gtag.js` initializes are queued in memory and flushed in chronological order right after `gtag('config', ...)`.
5. **SPA page view tracking**: `gtag('set', { send_page_view: false })` runs **before** `gtag('js', ...)` and `gtag('config', ...)` sets `send_page_view: false`, preventing Google Tag's automatic `__gct` `page_view`. SvelteKit's `afterNavigate` calls `logPageView`, which updates GA4 page context via `gtag('set', { page_path, page_location, page_title })` and emits a single `page_view` event with `page_type` and clean `page_referrer` (preserving UTM query parameters while stripping hash fragments).

## Event Catalog

All event names are centralized in [`src/lib/analytics/events.js`](../src/lib/analytics/events.js), follow `snake_case`, stay at or below GA4's 40-character name limit and 25-parameter-per-event limit (enforced by unit tests), and automatically carry `tracking_version` (`TRACKING_VERSION` in [`src/lib/analytics/ga4.js`](../src/lib/analytics/ga4.js), also set globally via `gtag('set', ...)` so automatic GA4 events inherit it).

### Page & Error Events

| Event Name              | Trigger                                          | Parameters                                                                                   | Source                      |
| ----------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------- | --------------------------- |
| `page_view`             | Initial hydration and every SvelteKit navigation | `page_path`, `page_location`, `page_title`, `page_referrer`, `page_type`, `tracking_version` | `src/routes/+layout.svelte` |
| `error_page_viewed`     | Error page rendered (404 / 5xx)                  | `status`, `page_path`, `tracking_version`                                                    | `src/routes/+error.svelte`  |
| `error_go_home_clicked` | "Go back home" clicked on error page             | `status`, `tracking_version`                                                                 | `src/routes/+error.svelte`  |

### Navigation & App Store Badges

| Event Name                | Trigger                                | Parameters                                                                           | Source                       |
| ------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------- |
| `nav_home_clicked`        | Top-left home logo clicked             | `from_path`                                                                          | `src/routes/+layout.svelte`  |
| `nav_about_clicked`       | Top nav "About" clicked                | `from_path`                                                                          | `src/routes/+layout.svelte`  |
| `nav_contact_us_clicked`  | Top nav "Contact Us" clicked           | `from_path`                                                                          | `src/routes/+layout.svelte`  |
| `nav_quran_com_clicked`   | Top nav Quran.com link clicked         | `from_path`                                                                          | `src/routes/+layout.svelte`  |
| `app_store_badge_clicked` | App Store or Google Play badge clicked | `store` (`apple_app_store` \| `google_play`), `placement` (`nav` \| `header_mobile`) | `src/lib/StoreBadges.svelte` |

### Home & Section Directory

| Event Name              | Trigger                                            | Parameters                                          | Source                    |
| ----------------------- | -------------------------------------------------- | --------------------------------------------------- | ------------------------- |
| `section_tab_clicked`   | Section tab clicked (`Murattal`, `Haramain`, etc.) | `section_id`, `section_name`, `previous_section_id` | `src/routes/_home.svelte` |
| `qari_selected`         | Reciter clicked in directory list                  | `qari_id`, `qari_name`, `section_id`, `group`       | `src/routes/_home.svelte` |
| `scroll_to_top_clicked` | "Go to the top" button clicked                     | `section_id`                                        | `src/routes/_home.svelte` |

### Reciter, Surah & Download Pages

| Event Name                      | Trigger                                     | Parameters                                                                                                                               | Source                                                                    |
| ------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `surah_play_clicked`            | Surah/reciter row clicked to start playback | `qari_id`, `qari_name`, `surah_id`, `surah_name`, `start_source` (`surah_row` \| `qari_row`), `start_page` (`qari_page` \| `surah_page`) | `src/routes/quran/[id]/+page.svelte`, `src/routes/sura/[id]/+page.svelte` |
| `qari_shuffle_play_clicked`     | "Shuffle Play" header button clicked        | `qari_id`, `qari_name`, `enabled`                                                                                                        | `src/routes/quran/[id]/+page.svelte`                                      |
| `related_recitations_toggled`   | "Other Recitations" toggle clicked          | `qari_id`, `open`, `related_count`                                                                                                       | `src/routes/quran/[id]/+page.svelte`                                      |
| `related_reciter_clicked`       | Related reciter link clicked                | `from_qari_id`, `to_qari_id`, `to_qari_name`                                                                                             | `src/routes/quran/[id]/+page.svelte`                                      |
| `qari_description_link_clicked` | Link in reciter bio/description clicked     | `qari_id`, `destination_host`, `is_external`                                                                                             | `src/routes/quran/[id]/+page.svelte`                                      |
| `surah_other_qaris_clicked`     | Row "Other Qaris" pill clicked              | `qari_id`, `surah_id`                                                                                                                    | `src/routes/quran/[id]/+page.svelte`                                      |
| `surah_read_clicked`            | "Read" (Quran.com) button/pill clicked      | `qari_id` (optional), `surah_id`, `start_page` (`qari_page` \| `surah_page`)                                                             | `src/routes/quran/[id]/+page.svelte`, `src/routes/sura/[id]/+page.svelte` |
| `surah_qari_link_clicked`       | Reciter name link clicked on `/sura/[id]`   | `surah_id`, `qari_id`, `qari_name`                                                                                                       | `src/routes/sura/[id]/+page.svelte`                                       |
| `audio_download_clicked`        | MP3 "Download" link clicked                 | `qari_id`, `qari_name`, `surah_id`, `surah_name`, `start_page` (`qari_page` \| `surah_page` \| `download_page` \| `stream_page`)         | `quran/[id]`, `sura/[id]`, `_download.svelte`                             |
| `about_external_link_clicked`   | External source link clicked on `/about`    | `link_name`, `destination_host`                                                                                                          | `src/routes/about/+page.svelte`                                           |

### Persistent Audio Player & Playback Lifecycle

| Event Name                      | Trigger                                            | Parameters                                                                                                                                                                                                                                                                                                                                                                                                                                   | Source                                                                       |
| ------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `audio_player_play_clicked`     | Resume play button clicked in bottom player        | `qari_id`, `qari_name`, `surah_id`, `surah_name`                                                                                                                                                                                                                                                                                                                                                                                             | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_player_pause_clicked`    | Pause button clicked after audio has loaded        | `qari_id`, `qari_name`, `surah_id`, `surah_name`, `current_time_sec`, `duration_sec`                                                                                                                                                                                                                                                                                                                                                         | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_player_previous_clicked` | Previous track button clicked                      | `qari_id`, `surah_id`                                                                                                                                                                                                                                                                                                                                                                                                                        | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_player_next_clicked`     | Next track button clicked                          | `qari_id`, `surah_id`, `random`                                                                                                                                                                                                                                                                                                                                                                                                              | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_player_seek`             | Progress bar clicked to seek                       | `qari_id`, `surah_id`, `progress_percent`, `position_sec`, `duration_sec`                                                                                                                                                                                                                                                                                                                                                                    | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_player_shuffle_change`   | Shuffle toggle clicked in bottom player            | `current_value`, `new_value`, `qari_id`, `surah_id`                                                                                                                                                                                                                                                                                                                                                                                          | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_player_repeat_change`    | Repeat toggle clicked in bottom player             | `current_value`, `new_value`, `qari_id`, `surah_id`                                                                                                                                                                                                                                                                                                                                                                                          | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_playback_started`        | First actual `<audio>` play event per track/loop   | `qari_id`, `qari_name`, `surah_id`, `surah_number`, `surah_name`, `range`, `start_source` (`surah_row` \| `qari_row` \| `shuffle_play` \| `auto_next` \| `next_button` \| `previous_button` \| `repeat`), `start_page` (`qari_page` \| `surah_page`), `playback_speed`, `repeat`, `repeat_range_count` (`-1` when Repeat on, `1` when off), `repeat_each_verse_count` (`1`), `loop_number`, `audio_format`, `stream_default`                 | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_playback_completed`      | Track reached natural end (including Repeat loops) | `qari_id`, `qari_name`, `surah_id`, `surah_number`, `surah_name`, `range`, `duration_sec`, `audio_format`, `repeat`, `loop_number`                                                                                                                                                                                                                                                                                                           | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_playback_failed`         | Unrecoverable playback/network error or block      | `error_type` (`not_found` \| `network` \| `decode` \| `src_not_supported` \| `aborted` \| `autoplay_blocked` \| `unknown`), `http_status` (optional, set when HTTP `HEAD` probe runs on `MEDIA_ERR_SRC_NOT_SUPPORTED`), `qari_id`, `qari_name`, `surah_id`, `surah_number`, `surah_name`, `range`, `audio_format`, `stream_default`                                                                                                          | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_opus_fallback_mp3`       | Opus playback errored and fell back to MP3         | `qari_id`, `surah_id`, `stream_default`                                                                                                                                                                                                                                                                                                                                                                                                      | `src/lib/AudioPlayer.svelte`                                                 |
| `audio_listening_time`          | Listening duration heartbeat (<= 60s chunks)       | `duration_seconds`, `playback_speed`, `qari_id`, `qari_name`, `section_id`, `section_name`, `audio_type` (`recitation` \| `translation_audio`), `surah_id`, `surah_number`, `surah_name`, `range`, `audio_format` (`opus` \| `mp3`), `stream_default`, `start_source`, `start_page`, `start_position_sec`, `end_position_sec`, `track_duration_sec`, `progress_percent`, `repeat`, `shuffle`, `loop_number`, `is_background`, `flush_reason` | `src/lib/analytics/audio-listening-tracker.js`, `src/lib/AudioPlayer.svelte` |

### Audio Listening Time Tracking (`audio_listening_time`)

Implemented in [`src/lib/analytics/audio-listening-tracker.js`](../src/lib/analytics/audio-listening-tracker.js) and wired into [`src/lib/AudioPlayer.svelte`](../src/lib/AudioPlayer.svelte) to mirror `quran.com-fe`'s `useAudioActivityDayTracking` GA4 behavior (without logged-in Activity Day sync), enriched with playback, position, reciter category, and foreground/background session context:

- **Media-time deltas, not wall clock**: Duration is summed strictly from forward `<audio>.currentTime` deltas while playing (`!paused && !ended && !seeking`), so buffering, stalls, pauses, and seek jumps never inflate listening time. Negative deltas are ignored cleanly.
- **60-second event cap & fractional carry-over**: Every emitted event is capped at `60` seconds (`MAX_EVENT_DURATION_SECONDS = 60`). If a background-throttled timer accumulates more than 60s, it is chunked into sequential `<= 60s` events (and `ontimeupdate` auto-checkpoints at 60s). Fractional seconds (`< 1s`) carry over across continuing flushes (`checkpoint`, `visibility_hidden`, `loop`) so long sessions and repeated short surahs report accurate totals without downward drift.
- **Foreground vs. background attribution**: Tracks `is_background` per bucket so `visibilitychange` (`hidden`) flushes the pre-hide foreground time (`is_background: false`), restarts in a background bucket (`is_background: true`), and returning to `visible` cleanly splits background vs. resumed foreground listening.
- **Flush boundaries (`flush_reason`)**:
  - `checkpoint`: Every **60 seconds** while actively playing (flushes and restarts cleanly).
  - `pause`: User/media pause (guarded by `if (audio?.ended) return` so natural ends are never mislabelled as `pause`).
  - `ended`: Natural track end when Repeat is off.
  - `loop`: Natural track end when Repeat is on (handled explicitly in `onAudioEnded` instead of native `<audio loop>`, emitting `audio_playback_completed` with `repeat: true` and `loop_number` before restarting cleanly without a false `seek`).
  - `track_change` (flushed before loading the next track) and `error_fallback` (Opus-to-MP3 fallback or playback failure).
  - `seek`: Progress-bar clicks flush pre-seek listening before moving `currentTime`; native/OS `seeking` flushes without counting the jumped `currentTime`, and `seeked` restarts cleanly.
  - `visibility_hidden`: Flushes accumulated listening time and restarts immediately so background audio continues counting.
  - `pagehide` / `unmount`: Flushes once with a duplicate-exit guard (reset on `pageshow` / becoming visible again).
- **Schema alignment notes**: Never emits GA4's reserved `source` parameter (uses `start_source` strictly for the button/trigger and `start_page` for the originating page). Every event carries `tracking_version` (`1` as of Dec 26, 2026). Uses QuranicAudio's `qari_id` (`public.qaris.id`), `section_id`/`section_name` plus derived `audio_type` (`translation_audio` for section `4`, `recitation` otherwise), `loop_number`, and whole-surah `range` (`<surah_id>:1-<surah_id>:<ayah_count>`) alongside `surah_id`/`surah_number` and `start_position_sec`/`end_position_sec`/`track_duration_sec`/`progress_percent`.

## Local Verification (GA4 DebugView)

Run locally with debug mode enabled:

```sh
ANALYTICS_ENABLED=true GA_MEASUREMENT_ID=G-5RR310N97F ANALYTICS_DEBUG=true pnpm dev
```

Then open **Google Analytics → Admin → DebugView** on the `QuranAudio website` property (`568248359`) and verify `page_view` and interaction events appear in real time.

## Data Engineering Onboarding Note

Once BigQuery begins populating `quran-com-next.analytics_568248359`, add an entry in `data-engineering/config/ga4_sources.json`:

```json
{
	"property_id": "568248359",
	"project_id": "quran-com-next",
	"dataset_id": "analytics_568248359",
	"source_environment": "production",
	"mappings": [
		{
			"match": { "default": true },
			"source_app": "quranicaudio.com",
			"analytics_channel": "ga4",
			"measurement_id": "G-5RR310N97F"
		}
	]
}
```
