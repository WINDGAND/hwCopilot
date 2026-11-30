# hwCopilot

Windows 桌面 AI 学习助手：全局热键框选题目，结合本地 PDF 资料库作答，答案自动写入剪贴板。

## 功能

- `Alt+Q` 框选截图，补充文字后回车提问
- 每库最多 50 个 PDF，可建多个库，新聊天挂载一个或多个库
- 扫描版 PDF 自动走视觉 OCR
- 回答按「答案 / 解析 / 引用」三段输出，答案段完成即写入剪贴板
- 透明浮层，字色随背景明暗自适应，鼠标默认穿透
- 本地历史与关键词搜索
- 接口走 OpenAI 兼容协议，chat / vision / embedding 分别可配

## 开发

```bash
npm install
npm run dev
```

## 测试

```bash
npm test      # 单元与集成测试（在 Electron 的 Node ABI 下运行）
npm run e2e   # 端到端测试（会先构建）
```

## 打包

```bash
npm run dist
```

产物在 `dist/`。未签名，Windows 可能提示 SmartScreen。

## 数据与隐私

所有资料、索引、历史、截图保存在 `%APPDATA%/searchengine/`（沿用旧目录以兼容已有数据）。提问时会把截图、题目文本与检索片段发送到你配置的模型接口；除此之外无任何上传或遥测。

## 不做什么

本应用不包含反监测、反截屏、伪装或任何规避性功能。
