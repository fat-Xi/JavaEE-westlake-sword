import type * as Auth from "../../types/auth";
import { BaseService } from "../../utils";

export default class AuthService<T> extends BaseService<T> {
  /** 登录，成功后服务端写入 Session。 */
  Login(req: Auth.LoginRequest, options?: T): Promise<Auth.User> {
    return this.request(
      { url: this.genBaseURL("/login"), method: "POST", data: req },
      options
    );
  }

  /** 退出登录，清除 Session。 */
  Logout(options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/logout"), method: "POST" },
      options
    );
  }

  /** 获取当前登录用户。 */
  Me(options?: T): Promise<Auth.User> {
    return this.request({ url: this.genBaseURL("/me"), method: "GET" }, options);
  }

  /** 注册。 */
  Register(req: Auth.RegisterRequest, options?: T): Promise<Auth.Message> {
    return this.request(
      { url: this.genBaseURL("/register"), method: "POST", data: req },
      options
    );
  }

  /** 查询个人资料。 */
  QueryProfile(options?: T): Promise<Auth.ProfileDetail> {
    return this.request(
      { url: this.genBaseURL("/profile"), method: "GET" },
      options
    );
  }

  /** 更新个人资料。 */
  UpdateProfile(req: Auth.Profile, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/profile"), method: "PUT", data: req },
      options
    );
  }

  /** 修改密码（成功后会话失效，前端跳转登录）。 */
  ChangePassword(req: Auth.ChangePasswordRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/password"), method: "PUT", data: req },
      options
    );
  }
}