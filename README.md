# JUWON OS · AI Native 驾驶舱

一人公司的 AI 驾驶舱：各部门由 AI Agent 按排班干活、向 CEO Agent 汇报；CEO Agent 定时巡视，能处理的自己派活，处理不了的变成「待办」等创始人拍板。知识库每晚自动沉淀。

> 仓库里的店名、账号、数字**全部是虚构的示例数据**，第一次启动时生成，可以在「设置」里改成自己的业务。

## 功能

- 组织树总览：创始人 → CEO Agent → 各部门 Agent，汇报 / 派活实时流动
- 部门页：电商、内容、景区、购物店（专用页面）和通用页面
- 待办与拍板：同意 / 驳回 / 加备注
- 现场上报页 `/staff`：店长、店员用手机上报当天数字
- 账号：邮箱 + 密码登录，创始人 → 店长 → 店员三层权限；可选微信登录、邮件找回密码
- 大模型：Claude 官方接口，或任意 OpenAI 兼容接口（如 DeepSeek）；都不配就是模拟模式，不花钱

## 快速开始

需要 Node.js 22.18 或更高版本（后台直接运行 TypeScript）。

```bash
cd cockpit
npm ci
cp .env.example .env    # 按里面的说明填，不填也能以模拟模式运行
npm start               # 构建网页 + 启动后台 → http://localhost:8787
```

第一次启动会自动建创始人账号 `founder`，随机初始密码只在启动日志里出现一次。

开发模式：

```bash
npm --prefix cockpit run dev      # 网页，5173
npm --prefix cockpit run server   # 后台，8787
npm --prefix cockpit run check    # 类型检查
```

## 配置

所有配置都在 `cockpit/.env`，样例见 [`cockpit/.env.example`](cockpit/.env.example)。`.env` 和运行数据目录 `cockpit/data/` 都不进代码仓库。

## 目录

- `cockpit/src/engine/`：浏览器和后台共用的引擎（排班、各岗位逻辑、示例数据）
- `cockpit/src/`：网页界面（React 18 + TypeScript + Vite，图表手写 SVG）
- `cockpit/server/`：本机后台（HTTP / SSE、账号、上传、邮件、微信登录、大模型调用）
- `cockpit/scripts/`：重设创始人密码、开公网地址、打在线版单文件

## 参与贡献

请先看 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [行为准则](CODE_OF_CONDUCT.md)。发现安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要开公开 Issue。

## 许可证

[MIT](LICENSE)
