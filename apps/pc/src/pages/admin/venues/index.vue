<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import { computed, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer } from "shared";

import { mapService } from "../../../api";
import AmapView from "../../../components/amap-view/index.vue";

import styles from "./index.module.scss";

const queryClient = useQueryClient();
const router = useRouter();

const statusFilter = ref<MapModel.VenueStatus | "">("");

const { data, isLoading, error, refetch } = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.VENUES, statusFilter.value]),
  queryFn: () =>
    mapService.Venues(statusFilter.value ? { status: statusFilter.value } : undefined)
});

const venues = computed<MapModel.Venue[]>(() => data.value ?? []);

const editorVisible = ref(false);
const editing = ref<MapModel.Venue | null>(null);

const form = reactive({
  name: "",
  address: "",
  city: "",
  poiId: "",
  lng: 0,
  lat: 0,
  note: ""
});

const formError = ref("");

/**
 * 打开弹窗时的表单快照：保存按钮只在内容真变了时才可用。
 * 与馆内编辑器的建筑/楼层弹窗同一判据——没改也发请求会白跑一次并提示「场馆已保存」，
 * 用户会以为自己刚改的内容没生效。
 */
const formSnapshot = ref("");

function formSignature() {
  return JSON.stringify({
    name: form.name.trim(),
    address: form.address.trim(),
    city: form.city.trim(),
    poiId: form.poiId.trim(),
    lng: form.lng,
    lat: form.lat,
    note: form.note.trim()
  });
}

/** 新建时无「已保存内容」可比，交给提交校验把关，故恒可保存。 */
const formDirty = computed(() => !editing.value || formSignature() !== formSnapshot.value);

/**
 * 给运营看的是「经纬度」，不是裸的「坐标」。
 * 保留 6 位小数约合 0.1 米，比直接打两串数字更可读；缺值（0）时不出假坐标。
 */
function formatLngLat(lng: number, lat: number) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng === 0 || lat === 0) return "未选点";
  return `经度 ${lng.toFixed(6)}　纬度 ${lat.toFixed(6)}`;
}

/**
 * 表格里的坐标是一个「点」，不是两个独立字段：带中文标签会在窄列里被折行拆开
 * （「纬度」与数值分处两行），故只留数值、顺序由表头约定，单行恒不折行。
 */
function formatPoint(lng: number, lat: number) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng === 0 || lat === 0) return "未选点";
  return `${lng.toFixed(6)}, ${lat.toFixed(6)}`;
}

/**
 * 列表里的「城市 + 地址」：地址常由地图选点回填，本身已含城市名，
 * 直接拼接会渲染成「杭州市杭州市萧山区…」，故地址已含城市时不再前置。
 */
function venuePlace(city: string, address: string) {
  const cityText = (city ?? "").trim();
  const addressText = (address ?? "").trim();
  if (!addressText) return cityText;
  if (!cityText) return addressText;
  return addressText.startsWith(cityText) ? addressText : cityText + addressText;
}

function resetForm() {
  form.name = "";
  form.address = "";
  form.city = "";
  form.poiId = "";
  form.lng = 0;
  form.lat = 0;
  form.note = "";
  formError.value = "";
  formSnapshot.value = formSignature();
}

function openCreate() {
  editing.value = null;
  resetForm();
  editorVisible.value = true;
}

/**
 * 相对打开时快照是否真被改过。
 * 关闭守卫不能复用 formDirty：新建态它恒为 true，刚打开就点取消也会被拦一次确认框。
 */
const formEdited = computed(() => formSignature() !== formSnapshot.value);

/**
 * 关闭弹窗前的草稿守卫：点取消 / 点 X / 按 Esc 会静默丢掉已填的名称、地址与地图选点，
 * 与馆内编辑器建筑/楼层弹窗同一契约——手工选点重做成本高，改用二次确认。
 * 保存成功走直接置 false，不经过这里故不会误报。
 */
async function closeEditor(done?: () => void) {
  if (formEdited.value) {
    try {
      await ElMessageBox.confirm(
        "放弃未保存的场馆信息？已填内容与地图选点都不会保存",
        "放弃修改",
        { confirmButtonText: "放弃", cancelButtonText: "取消", type: "warning" }
      );
    } catch {
      return;
    }
  }
  if (done) done();
  else editorVisible.value = false;
}

function openEdit(venue: MapModel.Venue) {
  editing.value = venue;
  form.name = venue.name;
  form.address = venue.address;
  form.city = venue.city;
  form.poiId = venue.poi_id;
  form.lng = Number(venue.lng);
  form.lat = Number(venue.lat);
  form.note = venue.note;
  formError.value = "";
  formSnapshot.value = formSignature();
  editorVisible.value = true;
}

const { mutate: save, isPending: isSaving } = useMutation({
  mutationFn: async () => {
    const payload: MapModel.VenueInput = {
      name: form.name.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      poiId: form.poiId.trim(),
      lng: form.lng,
      lat: form.lat,
      note: form.note.trim()
    };
    const target = editing.value;
    if (target) {
      await mapService.UpdateVenue(target.id, payload);
      return target.id;
    }
    const created = await mapService.CreateVenue(payload);
    return created.id;
  },
  onSuccess: async () => {
    editorVisible.value = false;
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.VENUES] });
    ElMessage.success("场馆已保存");
  },
  onError: (err: Error) => {
    formError.value = err.message;
    ElMessage.error(err.message);
  }
});

const { mutate: changeStatus, isPending: isSwitching } = useMutation({
  mutationFn: (input: { id: number; status: MapModel.VenueStatus }) =>
    mapService.VenueStatus(input.id, { status: input.status }),
  onSuccess: async (_: void, input: { id: number; status: MapModel.VenueStatus }) => {
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.VENUES] });
    ElMessage.success(input.status === "PUBLISHED" ? "场馆已发布" : "场馆已停用");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

const { mutate: remove, isPending: isRemoving } = useMutation({
  mutationFn: (id: number) => mapService.DeleteVenue(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.VENUES] });
    ElMessage.success("场馆已删除");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

const statusText: Record<MapModel.VenueStatus, string> = {
  DRAFT: "草稿",
  PUBLISHED: "已发布",
  DISABLED: "已停用"
};

const statusType: Record<MapModel.VenueStatus, "info" | "success" | "warning"> = {
  DRAFT: "info",
  PUBLISHED: "success",
  DISABLED: "warning"
};

function submit() {
  if (!form.name.trim()) {
    formError.value = "请填写场馆名称";
    return;
  }
  if (!form.lng || !form.lat) {
    formError.value = "请在地图上选点";
    return;
  }
  save();
}

function publish(venue: MapModel.Venue) {
  if (isSwitching.value) return;
  changeStatus({ id: venue.id, status: "PUBLISHED" });
}

function disable(venue: MapModel.Venue) {
  if (isSwitching.value) return;
  changeStatus({ id: venue.id, status: "DISABLED" });
}

/** 删除场馆会连带清空其建筑/楼层/图元，必须二次确认；已被会议绑定时后端还会拒绝。 */
async function confirmRemove(venue: MapModel.Venue) {
  // 请求在途时重复点击会再弹一个确认框，确认后第二发请求只会拿到 404。
  if (isRemoving.value) return;
  try {
    await ElMessageBox.confirm(
      `删除场馆「${venue.name}」及其全部建筑、楼层与图元？`,
      "删除场馆",
      { confirmButtonText: "删除", cancelButtonText: "取消", type: "warning" }
    );
  } catch {
    return;
  }
  remove(venue.id);
}

function onPick(point: { lng: number; lat: number }) {
  form.lng = point.lng;
  form.lat = point.lat;
  formError.value = "";
}

function onAddress(value: { formatted: string; city: string }) {
  if (value.formatted) form.address = value.formatted;
  if (value.city) form.city = value.city;
}

/** 馆内地图是独立路由页（`admin-venues-map`）：列表只负责入口，编辑会话由该页自行持有。 */
function openMap(venue: MapModel.Venue) {
  router.push({ name: "admin-venues-map", params: { id: venue.id } });
}
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · VENUES</span>
      <h1>场馆库，平台的共享资源。</h1>
    </div>
    <el-button type="primary" @click="openCreate">新建场馆</el-button>
  </div>

  <section :class="styles.panel">
    <div :class="[styles.toolbar, styles.filterBar]">
      <el-form-item label="状态">
        <el-select v-model="statusFilter" :class="styles.filterSelect" clearable placeholder="全部">
          <el-option value="DRAFT" label="草稿" />
          <el-option value="PUBLISHED" label="已发布" />
          <el-option value="DISABLED" label="已停用" />
        </el-select>
      </el-form-item>
      <p :class="styles.muted">共 {{ venues.length }} 个场馆</p>
    </div>

    <ErrorState :error="error" @btn-click="refetch()">
      <LoadingContainer :loading="isLoading">
        <div :class="styles.tableWrap">
          <el-table v-if="venues.length" :class="styles.table" :data="venues">
            <!-- @vue-generic {MapModel.Venue} -->
            <el-table-column label="场馆" min-width="220">
              <template #default="{ row }">
                <strong>{{ row.name }}</strong>
                <br v-if="row.city || row.address" />
                <small v-if="row.city || row.address">{{ venuePlace(row.city, row.address) }}</small>
              </template>
            </el-table-column>
            <!-- @vue-generic {MapModel.Venue} -->
            <el-table-column label="经纬度（经度, 纬度）" width="200">
              <template #default="{ row }">
                <span :class="styles.point">{{ formatPoint(Number(row.lng), Number(row.lat)) }}</span>
              </template>
            </el-table-column>
            <!-- @vue-generic {MapModel.Venue} -->
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <el-tag :type="statusType[row.status]" round>{{ statusText[row.status] }}</el-tag>
              </template>
            </el-table-column>
            <!-- @vue-generic {MapModel.Venue} -->
            <el-table-column label="操作" width="320">
              <template #default="{ row }">
                <div :class="styles.action">
                  <el-button size="small" @click="openEdit(row)">编辑</el-button>
                  <el-button size="small" @click="openMap(row)">馆内地图</el-button>
                  <el-button
                    v-if="row.status !== 'PUBLISHED'"
                    size="small"
                    type="primary"
                    :disabled="isSwitching"
                    @click="publish(row)"
                  >
                    发布
                  </el-button>
                  <el-button
                    v-if="row.status === 'PUBLISHED'"
                    size="small"
                    type="warning"
                    :disabled="isSwitching"
                    @click="disable(row)"
                  >
                    停用
                  </el-button>
                  <el-button
                    size="small"
                    type="danger"
                    plain
                    :loading="isRemoving"
                    @click="confirmRemove(row)"
                  >
                    删除
                  </el-button>
                </div>
              </template>
            </el-table-column>
          </el-table>
          <EmptyState v-else description="还没有场馆" />
        </div>
      </LoadingContainer>
    </ErrorState>
  </section>

  <el-dialog
    v-model="editorVisible"
    title="场馆信息"
    width="720px"
    destroy-on-close
    :before-close="closeEditor"
  >
    <AmapView
      mode="picker"
      :lng="form.lng"
      :lat="form.lat"
      :city="form.city"
      @pick="onPick"
      @address="onAddress"
    />
    <el-form label-width="80px" :class="styles.form">
      <el-form-item label="名称">
        <el-input v-model="form.name" placeholder="如：杭州国际博览中心" />
      </el-form-item>
      <el-form-item label="地址">
        <el-input v-model="form.address" placeholder="如：杭州市萧山区奔竞大道 353 号" />
      </el-form-item>
      <el-form-item label="城市">
        <el-input v-model="form.city" placeholder="如：杭州市" />
      </el-form-item>
      <el-form-item label="备注">
        <el-input v-model="form.note" type="textarea" :rows="2" placeholder="选填，如入口指引" />
      </el-form-item>
      <el-form-item v-if="form.lng" label="经纬度">
        <span>{{ formatLngLat(form.lng, form.lat) }}</span>
      </el-form-item>
      <p v-if="formError" :class="styles.formError">{{ formError }}</p>
    </el-form>
    <template #footer>
      <el-button @click="closeEditor()">取消</el-button>
      <el-button
        type="primary"
        :disabled="!formDirty"
        :loading="isSaving"
        @click="submit()"
      >保存</el-button>
    </template>
  </el-dialog>
</template>
