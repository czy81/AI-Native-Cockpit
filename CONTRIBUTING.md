# 参与贡献

欢迎提 Issue 和 Pull Request。提交前请看完下面的规则。

## 绝对不要提交

- `cockpit/.env`（API Key、SMTP 授权码、微信 AppSecret 等）
- `cockpit/data/` 下的任何文件（账号、密码哈希、登录票据、运行数据、上传的原文件）
- 真实的客户、员工、店铺数据；示例数据一律用虚构的

这些路径已经写在 `.gitignore` 里，请不要用 `git add -f` 绕过。

## 开发流程

1. Fork 本仓库，从 `main` 新建分支，名字用 `feat/简短说明` 或 `fix/简短说明`
2. 改完在 `cockpit/` 下运行，确认通过：
   ```bash
   npm run check
   npm run build
   ```
3. 提交 Pull Request 到 `main`，说明改了什么、为什么改、怎么验证的

## 代码约定

- `cockpit/src/engine/` 里的文件浏览器和 Node 后台都会直接运行：只用 `import type` 引类型，相对路径要带 `.ts` 后缀
- 图表手写 SVG，不引入图表库
- 新加依赖前先在 Issue 里说明理由

## 需要特别说明的改动

改动以下文件时，请在 PR 里写清楚改了哪条判断、会影响谁：

- 登录和权限：`cockpit/server/accounts.ts`、`wx.ts`、`index.ts`
- 上传和文件读取：`cockpit/server/uploads.ts`

## 提交信息

一行说清楚做了什么，例如 `fix(上报页)：手机上日期选择不再错位`。

## 许可证

提交的代码默认按本仓库的 [MIT 许可证](LICENSE) 发布。
