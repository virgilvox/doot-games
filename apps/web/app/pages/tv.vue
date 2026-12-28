<script setup lang="ts">
if (!useRuntimeConfig().public.tvMode) throw createError({ statusCode: 404 })
// The Android TV Cast runtime can still run Chromium 92. Nuxt's router
// needs Object.hasOwn before hydration, so include this in the SSR head.
useHead({
  script: [{
    key: 'tv-has-own',
    innerHTML: `if (!Object.hasOwn) Object.defineProperty(Object, 'hasOwn', {
      value: function hasOwn(object, key) { return Object.prototype.hasOwnProperty.call(object, key) },
      configurable: true, writable: true
    })`,
  }],
})
const castMode = useRoute().query.cast === '1' && !!useRuntimeConfig().public.castAppId
</script>

<template>
  <TvScreen :cast-mode="castMode" />
</template>
