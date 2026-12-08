<Download audioFile={data.audioFile} qaris={data.qaris} surahs={data.surahs} source="stream_page" />

<script>
import Download from '../../_download.svelte'

let { data } = $props()
</script>
