# Codex

OpenAI 的终端编码 agent。

## 官方文档

- 配置参考（`model` / `model_provider` / `model_reasoning_effort` /
  `model_providers.<id>`）：
  <https://developers.openai.com/codex/config-reference>
- 仓库内同源说明：<https://github.com/openai/codex/blob/main/docs/config.md>
- 仓库：<https://github.com/openai/codex>

## 来源

`definition.json` 的路径与字段照官方配置参考整理。

## 要点

- 配置是 TOML；`apply.providerEntry` 写 `model_providers.<id>` 表项。
- 不写 `env_key`：本地服务不校验鉴权，而 `env_key` 一旦写了，Codex 会要求这个环境变量
  必须存在，等于凭空给用户加一个必须导出的变量。
- 模型选择器读取 `~/.codex/model-catalog.json`。自动填充会按当前逻辑模型顺序生成启用项，
  写入完整的 Codex 目录字段，并在 `config.toml` 的 `model_catalog_json` 写入展开后的绝对路径。
