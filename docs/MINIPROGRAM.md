# 微信小程序

小程序项目在 `miniprogram/`。默认入口通过微信 `web-view` 直接加载知拾网站，继续使用网页的响应式布局、样式、动效和登录流程。网页在 web-view 里做不到的几件事交给原生页面：

| 网页入口（仅在小程序中显示） | 原生页面 | 作用 |
| --- | --- | --- |
| 登录页「微信快捷登录」 | `pages/login/index?mode=wechat` | 用已绑定的微信登录，再让 web-view 登录同一账号 |
| 账号与安全「绑定微信」 | `pages/wechat/index` | 绑定或解绑当前微信 |
| 备份与导出、导入页「从微信聊天选择文件」 | `pages/data/index` | 导出文件发送到聊天、从聊天选择文件导入或恢复 |
| 分享卡片「发给微信好友」 | `pages/share/index` | 把成果卡片转发到聊天，好友在小程序中打开 `/c/<token>` |

两侧的登录态通过一次性票据交接（`auth_handoffs`，60 秒有效、只能使用一次、只保存哈希）：网页打开原生页面时附带票据，原生页面换取自己的登录凭证；原生微信登录后，web-view 打开 `/api/miniprogram/web-session` 换取网页 Cookie，该地址只接受来自小程序 web-view 的请求。web-view 页面右上角「转发」分享当前正在看的网页。

`miniprogram/config.js` 的 `entry` 默认为 `"web"`。设为 `"native"` 时小程序直接进入原生页面（今日、题库、考试、知识、我的），可用于无法使用 web-view 的情况（例如个人主体小程序）或提交审核时提供原生体验。

1. 按 [开发指南](DEVELOPMENT.md) 安装依赖并运行 `npm run dev`。可以用 `npm run db:seed` 在本地开发库创建演示账号 `demo@zhilecto.app`，密码为 `zhilecto-demo`。
2. 用微信开发者工具导入 `miniprogram/`，填入有开发权限的小程序 AppID，后端服务选择「不使用云服务」。本机接口默认是 `http://127.0.0.1:3000`。如果开发端口不同，修改 `miniprogram/config.js` 的 `developmentOrigin`。仅在本地模拟器调试 HTTP 时，在自己的项目本地设置中关闭请求域名校验。
3. 使用现有知拾邮箱和密码登录。从「今日」开始练习，答完客观题并完成问答自评，再用同一账号打开网页版，在题目详情确认学习记录和下次复习时间。可在「考试」建卷，到交卷后查看解析，并在「我的 → 导入、导出与备份」预览后导入。

真机体验版和正式版在 `miniprogram/config.js` 中用 `apiOrigin` 指定知拾网站的 HTTPS 地址，并在微信公众平台验证该网站的业务域名。原生页面另需配置请求、上传和下载合法域名；web-view 中的网页会从 `https://res.wx.qq.com` 加载微信 JS-SDK 以打开原生页面。如需微信快捷登录，在服务端设置 `WECHAT_MINI_APP_ID` 和 `WECHAT_MINI_APP_SECRET`，执行数据库迁移并重启服务，再用已有知拾账号登录，在「账号与安全」（原生模式下为「我的」）中绑定微信。启用文件功能时，在微信公众平台按所使用的接口配置用户隐私保护指引。
