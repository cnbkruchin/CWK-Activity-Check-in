<template>
  <div class="map-picker">
    <div ref="el" class="map"></div>
    <div class="row small">
      <button class="btn sm" type="button" @click="useMyLocation">📍 ใช้ตำแหน่งปัจจุบัน</button>
      <span class="muted">แตะบนแผนที่เพื่อปักหมุดจุดกิจกรรม · วงกลม = รัศมี {{ radius }} ม.</span>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import "leaflet/dist/leaflet.css";
import { currentPosition, geoErrorText } from "../lib/geo";
import { toast } from "../lib/toast";

const props = defineProps({
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  radius: { type: Number, default: 30 },
  readonly: { type: Boolean, default: false },
});
const emit = defineEmits(["update"]);
const el = ref(null);
let L;
let map;
let marker;
let circle;

// มุมมองเริ่มต้น: อำเภอจุน จังหวัดพะเยา (โดยประมาณ) — ครูปักหมุดจุดกิจกรรมจริงเอง
const DEFAULT = { lat: 19.3393, lng: 100.1357 };

function place(lat, lng) {
  if (!marker) {
    marker = L.circleMarker([lat, lng], { radius: 8, color: "#5b2a86", fillOpacity: 1 }).addTo(map);
    circle = L.circle([lat, lng], { radius: props.radius, color: "#5b2a86", fillOpacity: 0.15 }).addTo(map);
  } else {
    marker.setLatLng([lat, lng]);
    circle.setLatLng([lat, lng]);
  }
}

onMounted(async () => {
  L = (await import("leaflet")).default;
  const start = props.lat != null && props.lng != null ? { lat: props.lat, lng: props.lng } : DEFAULT;
  map = L.map(el.value, { zoomControl: true }).setView([start.lat, start.lng], 18);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 20,
    maxNativeZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);
  if (props.lat != null) place(props.lat, props.lng);
  if (!props.readonly) {
    map.on("click", (e) => {
      place(e.latlng.lat, e.latlng.lng);
      emit("update", { lat: Math.round(e.latlng.lat * 1e7) / 1e7, lng: Math.round(e.latlng.lng * 1e7) / 1e7 });
    });
  }
});

watch(
  () => props.radius,
  (r) => circle?.setRadius(r),
);
watch(
  () => [props.lat, props.lng],
  ([lat, lng]) => {
    if (map && lat != null && lng != null) place(lat, lng);
  },
);

async function useMyLocation() {
  try {
    const p = await currentPosition();
    map.setView([p.lat, p.lng], 19);
    place(p.lat, p.lng);
    emit("update", { lat: Math.round(p.lat * 1e7) / 1e7, lng: Math.round(p.lng * 1e7) / 1e7 });
    toast(`ปักหมุดแล้ว (ความแม่นยำ ±${Math.round(p.accuracy)} ม.)`, "ok");
  } catch (e) {
    toast(geoErrorText(e), "bad");
  }
}

onBeforeUnmount(() => map?.remove());
</script>

<style scoped>
.map { height: 300px; border-radius: 12px; overflow: hidden; border: 1px solid var(--line); z-index: 0; }
.map-picker { display: grid; gap: 8px; }
</style>
