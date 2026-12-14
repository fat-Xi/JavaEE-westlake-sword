<script setup>
import { onMounted, ref, useId } from "vue";
import LiveIcon from "./LiveIcon.vue";

defineProps({
  title: String,
  message: String,
  cancelLabel: String,
  confirmLabel: { type: String, default: "知道了" },
  destructive: Boolean,
});
const emit = defineEmits(["close", "confirm"]);
const dialog = ref(null);
const titleId = useId();
const messageId = useId();
onMounted(() => dialog.value.showModal());

function confirm() {
  dialog.value.close();
  emit("confirm");
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="live-dialog"
      :aria-labelledby="titleId"
      :aria-describedby="messageId"
      @close="emit('close')"
    >
      <div class="dialog-icon" :class="{ destructive }">
        <LiveIcon :name="destructive ? 'stop' : 'info'" :size="22" />
      </div>
      <h2 :id="titleId">{{ title }}</h2>
      <p :id="messageId">{{ message }}</p>
      <div class="dialog-actions">
        <button
          v-if="cancelLabel"
          type="button"
          autofocus
          @click="dialog.close()"
        >
          {{ cancelLabel }}
        </button>
        <button
          type="button"
          class="dialog-confirm"
          :class="{ destructive }"
          :autofocus="!cancelLabel"
          @click="confirm"
        >
          {{ confirmLabel }}
        </button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.live-dialog {
  width: min(420px, calc(100% - 32px));
  box-sizing: border-box;
  padding: 22px;
  border: 1px solid #e1e4f2;
  border-radius: 20px;
  color: #26364d;
  background: white;
  box-shadow: 0 18px 70px #171f4a35;
}
.live-dialog::backdrop {
  background: #17213a82;
}
.dialog-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  color: #5a43c8;
  background: #f0ebff;
}
.dialog-icon.destructive {
  color: #b51e44;
  background: #fce8ee;
}
.live-dialog h2 {
  margin: 12px 0 5px;
  font-size: 19px;
}
.live-dialog p {
  margin: 0;
  color: #53647b;
}
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
.live-dialog .dialog-confirm {
  border-color: #6549d5;
  background: #6549d5;
  color: white;
}
.live-dialog .dialog-confirm.destructive {
  border-color: #b51e44;
  background: #b51e44;
}
</style>
