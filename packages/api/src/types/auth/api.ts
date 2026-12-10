/** 登录请求体（POST /login）。 */
export interface LoginRequest {
  name: string;
  password: string;
}

/** 注册请求体（POST /register）。 */
export interface RegisterRequest {
  name: string;
  password: string;
  role: string;
  nick: string;
  phone: string;
  company: string;
  tags: string;
  realName: string;
  gender: string;
  email: string;
  avatar: string;
}

/** 个人资料（PUT /profile 请求体，亦为 GET /profile 返回的公共字段）。 */
export interface Profile {
  nick: string;
  phone: string;
  company: string;
  tags: string;
  realName: string;
  gender: string;
  email: string;
  avatar: string;
}

/** GET /profile 返回的完整资料（含账号与状态）。 */
export interface ProfileDetail extends Profile {
  name: string;
  role: string;
  status: string;
  reason?: string | null;
}

/** 修改密码请求体（PUT /password）。 */
export interface ChangePasswordRequest {
  oldPassword: string;
  password: string;
}

/** 当前登录用户（GET /me、POST /login 返回）。 */
export interface User {
  id: number;
  name: string;
  role: string;
  status: string;
  reason?: string | null;
  nick: string;
  avatar?: string | null;
  perms: string[];
}

/** 纯提示类成功响应（如注册成功返回 { message }）。 */
export interface Message {
  message: string;
}