<script setup lang="ts">
import { computed, ref } from "vue";
const props = defineProps<{ src?: string; label: string }>();
const failed = ref("");
const url = computed(() =>
  typeof props.src === "string" && /^https:\/\//i.test(props.src)
    ? props.src
    : "",
);
</script>
<template>
  <span class="avatar" aria-hidden="true">
    <img
      v-if="url && failed !== url"
      :key="url"
      :src="url"
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
      @error="failed = url"
    />
    <template v-else>{{
      Array.from(label || "?")
        .slice(0, 2)
        .join("")
        .toUpperCase()
    }}</template>
  </span>
</template>
<style scoped>
.avatar {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex: none;
  overflow: hidden;
  border-radius: 50%;
  background: var(--panel);
  color: var(--accent);
  font-weight: 750;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
