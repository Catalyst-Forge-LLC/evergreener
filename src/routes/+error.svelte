<script lang="ts">
  import { page } from "$app/state";
</script>

<section>
  <h2>{page.status}</h2>
  <p class="lede">{page.error?.message || "This page is not available."}</p>
  <p><a href="/">Back to the overview</a></p>
</section>
