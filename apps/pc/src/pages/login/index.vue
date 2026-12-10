<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";

import { authService } from "../../api";
import ProfileFields from "../../components/ProfileFields.vue";
import { homeRoute } from "../../composables/use-session";
import { useAuthStore } from "shared";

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

const { mutate: registerUser, isPending: isRegistering } = useMutation({
  mutationFn: () => authService.Register(form.value),
  onSuccess: () => {
    mode.value = "login";
    ElMessage.success("注册成功，请登录个人主页等待管理员审核身份。");
  },
  onError: (e: Error) => ElMessage.error(e.message),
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
  onError: (e: Error) => ElMessage.error(e.message),
});
function login() {
  if (mode.value === "register") registerUser();
  else loginUser();
}
</script>

<template>
  <div class="auth-app">
    <header>
      <button class="brand" @click="router.push(homeRoute())">
        <img class="brand-logo" src="/logo.png" alt="会享 Logo" />会享
        <small>西湖论剑</small>
      </button>
      <span class="muted">连接会议，让协作更简单</span>
    </header>
    <main>
      <section class="login-layout">
        <div class="login-intro">
          <img src="/logo.png" alt="西湖论剑标志" /><span class="eyebrow"
            >WESTLAKE · CONNECT</span
          >
          <h1>一场会议，<br />连接每一种可能。</h1>
          <p>参会交流 · 展商协作 · 会议管理 · 现场服务</p>
          <p class="muted">登录后进入与你的角色对应的工作空间。</p>
        </div>
        <div class="login">
          <span class="eyebrow">WELCOME TO WESTLAKE</span>
          <h1>{{ mode === "login" ? "欢迎回来" : "注册账号" }}</h1>
          <form @submit.prevent="login">
            <template v-if="mode === 'register'">
              <label>
                注册身份<select v-model="form.role">
                  <option value="USER">参会者</option>
                  <option value="EXHIBITOR">展商</option>
                </select>
              </label>
              <ProfileFields :model="form" />
            </template>
            <label>
              账号<input
                v-model="form.name"
                autocomplete="username"
                required
                maxlength="30"
              />
            </label>
            <label>
              密码<input
                v-model="form.password"
                type="password"
                :autocomplete="
                  mode === 'login' ? 'current-password' : 'new-password'
                "
                required
                minlength="8"
                maxlength="50"
              />
            </label>
            <button class="primary" :disabled="isRegistering || isLoggingIn">
              {{ mode === "login" ? "登录" : "注册" }}
            </button>
          </form>
          <button
            class="link"
            @click="mode = mode === 'login' ? 'register' : 'login'"
          >
            {{ mode === "login" ? "还没有账号？去注册" : "已有账号，去登录" }}
          </button>
          <p class="muted">
            展商和参会者可自行注册；身份由管理员审核，工作人员由管理员分配。
          </p>
        </div>
      </section>
    </main>
    <footer>
      会享 · 西湖论剑活动平台<br />课程设计演示站，演示活动及媒体不代表真实大会安排
    </footer>
  </div>
</template>