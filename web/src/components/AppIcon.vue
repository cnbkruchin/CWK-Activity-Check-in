<template>
  <svg class="icon" viewBox="0 0 24 24" :width="size" :height="size" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-for="(d, i) in ICONS[name] ?? ICONS.dot" :key="i" :d="d" />
  </svg>
</template>

<script setup>
defineProps({ name: { type: String, required: true }, size: { type: [Number, String], default: 20 } });
</script>

<script>
// ไอคอนลายเส้นของแอป (ช่อง 24×24 ใช้สีตามข้อความ) วาดเองจึงไม่ต้องโหลดชุดไอคอนภายนอก
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const box = (x, y, w, h, r = 2) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

export const ICONS = {
  dot: [circle(12, 12, 2)],
  home: ["M4 11l8-7 8 7", "M6 9.5V20h12V9.5", "M10 20v-6h4v6"],
  student: ["M2.5 9.5L12 5l9.5 4.5L12 14z", "M6.5 11.8V16c0 1.4 2.5 2.7 5.5 2.7s5.5-1.3 5.5-2.7v-4.2", "M21.5 9.5V15"],
  users: [circle(9, 8, 3.3), "M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5", "M15.5 5.1a3.3 3.3 0 0 1 0 5.8", "M17.5 14.4c2.1.7 3.5 2.6 3.5 5.1"],
  user: [circle(12, 8, 3.7), "M4.8 20c0-3.7 3.2-6 7.2-6s7.2 2.3 7.2 6"],
  teacher: [box(8, 4, 13, 10), circle(5.2, 11, 2.2), "M2 20v-1.5c0-1.9 1.4-3 3.2-3s3.2 1.1 3.2 3V20", "M12 8.5h5", "M12 11h3"],
  shield: ["M12 3l7.5 2.8v5.4c0 4.6-3.1 8-7.5 9.8-4.4-1.8-7.5-5.2-7.5-9.8V5.8z", "M8.8 11.8l2.3 2.3 4.2-4.4"],
  chart: ["M4 4v16h16", "M8.5 16v-4", "M12.5 16V8", "M16.5 16v-6"],
  inbox: ["M4 13l2.6-8h10.8L20 13v6H4z", "M4 13h4.5l1.3 2.6h4.4l1.3-2.6H20"],
  calendar: [box(4, 5.5, 16, 15), "M4 10h16", "M8.5 3v4", "M15.5 3v4", "M9 15l2 2 4-4"],
  report: [box(5, 4, 14, 17), "M9 4V2.8h6V4", "M9 17v-3", "M12 17v-6", "M15 17v-4"],
  file: ["M6 3h8l4.5 4.5V21H6z", "M14 3v4.5h4.5", "M9 12.5h6", "M9 16h6"],
  letter: [box(3, 5, 18, 14), "M3.8 6.5L12 13l8.2-6.5"],
  award: [circle(12, 9, 5.5), "M8.5 13.5L7 21l5-2.6L17 21l-1.5-7.5"],
  trophy: ["M8 4h8v5a4 4 0 0 1-8 0z", "M8 5.5H4.5v1.5a3.5 3.5 0 0 0 3.7 3.5", "M16 5.5h3.5v1.5a3.5 3.5 0 0 1-3.7 3.5", "M12 13v4", "M8.5 20h7M9.5 20c0-1.8 1-3 2.5-3s2.5 1.2 2.5 3"],
  export: ["M12 15V4", "M8 8l4-4 4 4", "M5 14v6h14v-6"],
  tag: ["M4 4h7.5L20 12.5 12.5 20 4 11.5z", circle(8.2, 8.2, 1.1)],
  check: [circle(12, 12, 8.5), "M8.3 12.3l2.6 2.6 4.9-5.2"],
  device: [box(7, 2.5, 10, 19, 2.2), "M11 18.5h2"],
  tablet: [box(4.5, 3, 15, 18, 2.2), "M11 18h2"],
  screen: [box(3, 4.5, 18, 12), "M9 20.5h6", "M12 16.5v4"],
  sliders: ["M4 7h9", "M17 7h3", circle(15, 7, 2), "M4 17h3", "M11 17h9", circle(9, 17, 2)],
  settings: [circle(12, 12, 3), "M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M5.6 18.4l1.9-1.9M16.5 7.5l1.9-1.9"],
  history: ["M4 12a8 8 0 1 0 2.6-5.9L4 8.5", "M4 4v4.5h4.5", "M12 7.8V12l3 2"],
  grid: [box(4, 4, 6.5, 6.5), box(13.5, 4, 6.5, 6.5), box(4, 13.5, 6.5, 6.5), "M16.75 13.8v6M13.8 16.75h6"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  logout: ["M14 4H5v16h9", "M10 12h10", "M16.5 8.5L20 12l-3.5 3.5"],
  swap: ["M4 8.5h14", "M14.5 5L18 8.5 14.5 12", "M20 15.5H6", "M9.5 12L6 15.5 9.5 19"],
  right: ["M9 5l7 7-7 7"],
  plus: ["M12 5v14", "M5 12h14"],
  alert: ["M12 4L2.8 20h18.4z", "M12 10v4.5", "M12 17.3v.2"],
  offline: ["M3 3l18 18", "M5 12.5a10 10 0 0 1 4-2.4", "M13 9.7c2.2.2 4.3 1.2 6 2.8", "M8.5 16a5 5 0 0 1 6.5-.4", "M12 19.5v.1"],
  face: ["M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4", circle(12, 12, 4.5), "M10.4 11v.1M13.6 11v.1", "M10.3 13.6c.9.8 2.5.8 3.4 0"],
};
</script>
