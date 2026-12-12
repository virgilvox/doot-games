<script setup lang="ts">
/** The host big-screen frame: a wide, padded column with an optional top bar. */
</script>

<template>
  <div class="stage-wrap">
    <header v-if="$slots.bar" class="stage-bar">
      <slot name="bar" />
    </header>
    <main class="stage-body">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.stage-wrap {
  /* 1180px on a laptop, but a TV (1920 wide, usually at 100% zoom) used to leave a
     third of the screen empty around a narrow column, so the results and answer
     cards looked lost in the middle of the room's screen. Grow with the viewport
     up to a cap past which lines get too long to read across a room. */
  max-width: clamp(1180px, 88vw, 1680px);
  margin: 0 auto;
  padding: 18px 26px 26px;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100dvh;
}
.stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.stage-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
