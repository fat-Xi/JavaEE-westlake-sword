<script setup lang="ts">
// 注册和个人主页共用字段，图片在浏览器缩小后保存为位图。
import type { UploadFile } from "element-plus";
import type { auth as Auth } from "api/types";

import styles from "./ProfileFields.module.scss";

const props = defineProps<{ model: Auth.Profile & { role?: string } }>();

async function onAvatarChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  ) {
    ElMessage.error("请选择5MB以内的PNG、JPEG或WebP头像");
    return;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 160;
    const size = Math.min(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Canvas 2D 不可用");
    ctx.drawImage(
      bitmap,
      (bitmap.width - size) / 2,
      (bitmap.height - size) / 2,
      size,
      size,
      0,
      0,
      160,
      160,
    );
    props.model.avatar = canvas.toDataURL("image/png");
    bitmap.close();
  } catch {
    ElMessage.error("图片无法读取，请更换头像");
  }
}
</script>

<template>
  <el-form :class="styles.form" label-position="top">
    <div :class="styles.photoRow">
      <el-avatar :size="90" :src="model.avatar || '/avatar.svg'" />
      <el-upload
        :auto-upload="false"
        :show-file-list="false"
        accept="image/png,image/jpeg,image/webp"
        :on-change="onAvatarChange"
      >
        <el-button>上传头像</el-button>
      </el-upload>
      <el-button v-if="model.avatar" text @click="model.avatar = ''">
        恢复默认头像
      </el-button>
    </div>
    <div :class="styles.grid">
      <el-form-item label="网名">
        <el-input v-model="model.nick" required maxlength="40" />
      </el-form-item>
      <el-form-item label="真实姓名">
        <el-input v-model="model.realName" required maxlength="40" />
      </el-form-item>
      <el-form-item label="性别">
        <el-select v-model="model.gender">
          <el-option label="未设置" value="未设置" />
          <el-option label="男" value="男" />
          <el-option label="女" value="女" />
        </el-select>
      </el-form-item>
      <el-form-item label="邮箱">
        <el-input v-model="model.email" type="email" required maxlength="120" />
      </el-form-item>
      <el-form-item label="电话">
        <el-input v-model="model.phone" type="tel" required maxlength="30" />
      </el-form-item>
      <el-form-item label="单位">
        <el-input v-model="model.company" maxlength="100" />
      </el-form-item>
      <el-form-item v-if="model.role === 'USER'" label="兴趣标签">
        <el-input
          v-model="model.tags"
          maxlength="200"
          placeholder="数据安全,云安全"
        />
      </el-form-item>
    </div>
  </el-form>
</template>