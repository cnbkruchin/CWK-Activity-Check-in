<template><span class="live" title="ปรับตามการเช็กอินจริง"><i></i>สด</span></template>

<style scoped>
.live { display: inline-flex; align-items: center; gap: 5px; padding: 1px 9px; border-radius: 999px; background: var(--bad-bg); color: var(--bad); font-size: 0.8rem; font-weight: 700; white-space: nowrap; }
i { width: 8px; height: 8px; border-radius: 50%; background: currentColor; animation: pulse 1.6s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.25; } }
@media (prefers-reduced-motion: reduce) { i { animation: none; } }
</style>
