<script setup lang="ts">
import { ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";
import type { FormInstance, FormRules, InputInstance } from "element-plus";

import { authService } from "../../api";
import ProfileFields, { profileRules } from "../../components/ProfileFields.vue";
import { homeRoute } from "../../composables/use-session";
import { useAuthStore } from "shared";

import styles from "./index.module.scss";

const route = useRoute();
const router = useRouter();

const mode = ref("login");
const form = ref({
  name: "",
  password: "",
  role: "USER",
  nick: "",
  realName: "",
  gender: "未设置",
  email: "",
  phone: "",
  company: "",
  tags: "",
  avatar: "",
});
const formRef = ref<FormInstance>();
const passwordInputRef = ref<InputInstance>();
// 提交失败的错误位：账号密码错误、账号已存在都不是某个字段的格式问题，
// 无字段可挂，必须留在表单内可回看，不能只飘一条会消失的 toast。
const submitError = ref("");
const baseRules: FormRules = {
  name: [{ required: true, message: "请输入账号", trigger: "blur" }],
  password: [
    { required: true, message: "请输入密码", trigger: "blur" },
    { min: 8, max: 50, message: "密码长度 8~50 位", trigger: "blur" },
  ],
};
// 注册态才校验资料字段，登录态不拦「资料为空」。
const formRules = computed<FormRules>(() =>
  mode.value === "register" ? { ...baseRules, ...profileRules } : baseRules,
);

const { mutate: registerUser, isPending: isRegistering } = useMutation({
  mutationFn: () => authService.Register(form.value),
  onSuccess: () => {
    mode.value = "login";
    ElMessage.success("注册成功");
  },
  onError: (e: Error) => {
    submitError.value = e.message;
  },
});
const { mutate: loginUser, isPending: isLoggingIn } = useMutation({
  mutationFn: () => authService.Login(form.value),
  onSuccess: async () => {
    useAuthStore().setUser(await authService.Me());
    form.value.password = "";
    const redirect = route.query.redirect;
    if (typeof redirect === "string" && redirect.startsWith("/")) {
      router.push(redirect);
    } else {
      router.push(homeRoute());
    }
  },
  onError: (e: Error) => {
    submitError.value = e.message;
  },
});
async function login() {
  submitError.value = "";
  form.value.name = form.value.name.trim();
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  if (mode.value === "register") registerUser();
  else loginUser();
}
</script>

<template>
  <div :class="styles.authApp">
    <header :class="styles.authHeader">
      <el-button :class="styles.brand" @click="router.push(homeRoute())">
        <img :class="styles.brandLogo" src="/logo.png" alt="会享 Logo" />会享
        <small>西湖论剑</small>
      </el-button>
      <span :class="styles.muted">连接会议，让协作更简单</span>
    </header>
    <main :class="styles.authMain">
      <section :class="styles.loginLayout">
        <div :class="styles.loginIntro">
          <img src="/logo.png" alt="西湖论剑标志" /><span :class="styles.eyebrow"
            >WESTLAKE · CONNECT</span
          >
          <h1>一场会议，<br />连接每一种可能。</h1>
          <p>参会交流 · 展商协作 · 会议管理 · 现场服务</p>
        </div>
        <div :class="styles.login">
          <span :class="styles.eyebrow">WELCOME TO WESTLAKE</span>
          <h1>{{ mode === "login" ? "欢迎回来" : "注册账号" }}</h1>
          <el-form
            ref="formRef"
            :class="styles.form"
            :model="form"
            :rules="formRules"
            label-position="top"
            @submit.prevent
          >
            <template v-if="mode === 'register'">
              <el-form-item label="注册身份">
                <el-select v-model="form.role">
                  <el-option label="参会者" value="USER" />
                  <el-option label="展商" value="EXHIBITOR" />
                </el-select>
              </el-form-item>
              <ProfileFields :model="form" />
            </template>
            <el-form-item label="账号" prop="name">
              <el-input
                v-model="form.name"
                autocomplete="username"
                maxlength="30"
                @keyup.enter="passwordInputRef?.focus()"
              />
            </el-form-item>
            <el-form-item label="密码" prop="password">
              <el-input
                ref="passwordInputRef"
                v-model="form.password"
                type="password"
                :autocomplete="
                  mode === 'login' ? 'current-password' : 'new-password'
                "
                maxlength="50"
                show-password
                @keyup.enter="login"
              />
            </el-form-item>
            <el-alert
              v-if="submitError"
              type="error"
              :title="submitError"
              show-icon
              closable
              @close="submitError = ''"
            />
            <el-button
              :class="styles.submit"
              type="primary"
              :disabled="isRegistering || isLoggingIn"
              @click="login"
            >
              {{ mode === "login" ? "登录" : "注册" }}
            </el-button>
          </el-form>
          <el-button
            link
            @click="mode = mode === 'login' ? 'register' : 'login'; submitError = ''"
          >
            {{ mode === "login" ? "还没有账号？去注册" : "已有账号，去登录" }}
          </el-button>
        </div>
      </section>
    </main>
  </div>
</template>