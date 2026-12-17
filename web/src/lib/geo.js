const R = 6_371_000;
const rad = (d) => (d * Math.PI) / 180;

/** ระยะทาง (เมตร) ด้วยสูตร Haversine — ใช้แสดงผลล่วงหน้า เซิร์ฟเวอร์ตรวจซ้ำเสมอ */
export function haversineM(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const GEO_ERRORS = {
  1: "ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง กรุณาเปิดสิทธิ์ตำแหน่งให้เบราว์เซอร์/แอป แล้วลองใหม่",
  2: "ไม่สามารถระบุตำแหน่งได้ กรุณาเปิด GPS แล้วลองใหม่",
  3: "ระบุตำแหน่งไม่ทันเวลา กรุณาออกไปที่โล่งแล้วลองใหม่",
};

export function geoErrorText(e) {
  return GEO_ERRORS[e?.code] ?? "ไม่สามารถใช้ตำแหน่ง GPS ได้";
}

/**
 * ติดตามตำแหน่งแบบแม่นยำสูง เก็บค่าที่แม่นยำที่สุดในช่วง 30 วินาทีล่าสุด
 * คืนฟังก์ชันหยุดติดตาม
 */
export function watchBestPosition(onUpdate, onError) {
  if (!("geolocation" in navigator)) {
    onError?.({ code: 2 });
    return () => {};
  }
  let best = null;
  const id = navigator.geolocation.watchPosition(
    (p) => {
      const cur = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() };
      if (!best || cur.accuracy <= best.accuracy || Date.now() - best.at > 30_000) best = cur;
      onUpdate({ ...best, latest: cur });
    },
    (e) => onError?.(e),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

export function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject({ code: 2 });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  });
}
