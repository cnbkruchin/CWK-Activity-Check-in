<template>
  <section class="card rate">
    <h2>ประเมินกิจกรรม</h2>
    <p class="small muted">ไม่บันทึกชื่อผู้ประเมิน ให้กี่ดาวก็ได้คะแนน “ร่วมประเมิน” เท่ากัน</p>
    <form v-for="a in list" :key="a.id" @submit.prevent="send(a)">
      <strong>{{ a.name }}</strong><small class="muted">{{ thaiDateShort(a.start) }} · ประเมินได้ถึง {{ thaiDateTime(a.until) }}</small>
      <fieldset>
        <legend class="sr">ให้คะแนน {{ a.name }}</legend>
        <label v-for="n in 5" :key="n" :class="{ on: stars[a.id] >= n }"><input v-model="stars[a.id]" type="radio" :name="`s-${a.id}`" :value="n" /><span aria-hidden="true">★</span><span class="sr">{{ n }} ดาว {{ STAR_LABEL[n] }}</span></label>
        <span class="small">{{ stars[a.id] ? STAR_LABEL[stars[a.id]] : "แตะดาวเพื่อให้คะแนน" }}</span>
      </fieldset>
      <template v-if="stars[a.id]">
        <input v-model.trim="notes[a.id]" maxlength="300" placeholder="ความเห็นถึงครูผู้จัด (ไม่บังคับ)" aria-label="ความเห็นถึงครูผู้จัด" />
        <button class="btn sm primary" :disabled="busy === a.id">{{ busy === a.id ? "กำลังส่ง…" : "ส่งผลประเมิน" }}</button>
      </template>
    </form>
  </section>
</template>

<script setup>
import { reactive, ref } from "vue";
import { call, errorText } from "../lib/api";
import { STAR_LABEL } from "../lib/merits";
import { thaiDateShort, thaiDateTime } from "../lib/time";
import { toast } from "../lib/toast";

/** list: [{ id, name, start, until }] กิจกรรมที่เช็กเอาต์แล้ว ยังไม่ประเมิน และยังอยู่ในเวลา */
defineProps({ list: { type: Array, required: true } });
const emit = defineEmits(["rated"]);
const stars = reactive({});
const notes = reactive({});
const busy = ref("");
async function send(a) {
  busy.value = a.id;
  try {
    await call("rateActivity", { activityId: a.id, stars: stars[a.id], comment: notes[a.id] ?? "" });
    toast("ส่งผลประเมินแล้ว คะแนน “ร่วมประเมิน” จะเพิ่มในรอบสรุปคืนนี้", "ok");
    emit("rated", a.id);
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = "";
}
</script>

<style scoped>
.rate { border: 2px solid var(--info); }
form { display: grid; gap: 6px; justify-items: start; padding: 10px 0; border-top: 1px solid var(--line); }
form > input { max-width: 520px; }
fieldset { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; border: 0; padding: 0; }
fieldset label { position: relative; display: grid; place-items: center; width: 46px; height: 46px; font-size: 2.1rem; line-height: 1; color: #c9c3d1; cursor: pointer; }
fieldset label.on { color: #d99a00; }
fieldset input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
fieldset label:focus-within { outline: 3px solid color-mix(in srgb, var(--primary) 35%, transparent); border-radius: 10px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
