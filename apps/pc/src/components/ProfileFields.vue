<script lang="ts">
// 与后端 Api.java 的资料校验同口径，供各页外层 el-form 直接复用。
import type { FormRules } from "element-plus";

export const profileRules: FormRules = {
  nick: [
    { required: true, message: "请输入网名", trigger: "blur" },
    { max: 40, message: "网名最多 40 字", trigger: "blur" },
  ],
  realName: [
    { required: true, message: "请输入真实姓名", trigger: "blur" },
    { max: 40, message: "真实姓名最多 40 字", trigger: "blur" },
  ],
  email: [
    { required: true, message: "请输入邮箱", trigger: "blur" },
    {
      pattern: /[^@\s]+@[^@\s]+\.[^@\s]+/,
      message: "邮箱格式错误",
      trigger: "blur",
    },
  ],
  phone: [
    { required: true, message: "请输入电话", trigger: "blur" },
    {
      pattern: /[0-9+() -]{6,30}/,
      message: "电话格式错误，仅支持数字与 + ( ) - 空格，6~30 位",
      trigger: "blur",
    },
  ],
  company: [{ max: 100, message: "单位最多 100 字", trigger: "blur" }],
  tags: [{ max: 200, message: "兴趣标签最多 200 字", trigger: "blur" }],
};
</script>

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
    if (bitmap.width < 64 || bitmap.height < 64) {
      bitmap.close();
      throw Error("图片尺寸过小，请选择不小于 64×64 的图片");
    }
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
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : "图片无法读取");
  }
}
</script>

<template>
  <div :class="styles.form">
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
      <el-form-item label="网名" prop="nick">
        <el-input v-model="model.nick" required maxlength="40" />
      </el-form-item>
      <el-form-item label="真实姓名" prop="realName">
        <el-input v-model="model.realName" required maxlength="40" />
      </el-form-item>
      <el-form-item label="性别" prop="gender">
        <el-select v-model="model.gender">
          <el-option label="未设置" value="未设置" />
          <el-option label="男" value="男" />
          <el-option label="女" value="女" />
        </el-select>
      </el-form-item>
      <el-form-item label="邮箱" prop="email">
        <el-input v-model="model.email" type="email" required maxlength="120" />
      </el-form-item>
      <el-form-item label="电话" prop="phone">
        <el-input v-model="model.phone" type="tel" required maxlength="30" />
      </el-form-item>
      <el-form-item label="单位" prop="company">
        <el-input v-model="model.company" maxlength="100" />
      </el-form-item>
      <el-form-item v-if="model.role === 'USER'" label="兴趣标签" prop="tags">
        <el-input
          v-model="model.tags"
          maxlength="200"
          placeholder="数据安全,云安全"
        />
      </el-form-item>
    </div>
  </div>
</template>