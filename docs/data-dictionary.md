# 数据字典

## 通用结构

`data/{models,usage,ecosystem,community,events}.json` 均使用 `schema_version`、`records` 和 `scopes`。每份文件里的 `id` 唯一。每条记录带 `scopes` 反向索引。一个 Hacker News 记录可同时属于多个查询范围。

| 通用字段 | 含义 |
| --- | --- |
| id、kind | 当前文件内的唯一标识及记录类型 |
| platform、source_url、api_url | 平台名、读者可访问的原始链接及采集来源端点 |
| collected_at | UTC ISO 8601 采集时间 |
| methodology | 数据取样或统计口径 |
| company_id | 经核实的配置厂商 ID。未知时为 null。HN 通过 scopes 关联厂商 |
| scopes | 分类为 `来源:采集范围` 的采集任务标识 |

数值缺失使用 JSON `null`。空数组表示来源提供了空列表或配置未设置查询范围，具体取决于字段。记录数始终表示本地样本或范围保存的条目数。CSV 空单元格对应缺失值，对可能触发电子表格公式解释的字符串加前置单引号。

## 数据文件

| 路径 | 类型与字段 |
| --- | --- |
| `data/models.json` | `model`。模型调用 ID、名称、作者、`permaslug`、`hf_model_id`、上下文与最大输出 Token、输入输出模态、支持参数、输入输出 USD / 百万 Token。价格按十进制字符串存储。OpenRouter 报价哨兵负值按未知处理。 |
| `data/usage.json` | `usage_api` 保存官方 UTC 日、模型 permaslug、精确整数字符串 `total_tokens`、`as_of` 与 `is_other`。用量为 prompt 加 completion，非入榜模型进入 `other`。 `usage_public` 保存原站近 24 小时摘要的名次、模型、作者、展示用量、环比和页面发布日期。公开摘要保留原站缩写与舍入精度。两种来源均含 `attribution`。 |
| `data/ecosystem.json` | `hf_model`。已核实账号的模型仓库 ID、近 30 天 `downloads_30d`、累计 `likes`、`tags`、`pipeline_tag`。每账号按下载取前 40，返回不足 40 时按实记录。仅在 OpenRouter 明示的 HF ID 与已采集 ID 精确一致时横向对齐。 |
| `data/community.json` | `hn_story`。Algolia objectID、发帖时间、积分、评论数、基于标题规则的 topics。每个关键词最多返回相关度排序的首 30 条，采集以过去 365 天及标题完整词匹配为条件。覆盖率受 HN 收录及关键词限定。 |
| `data/events.json` | `repo` 的公开仓库、Star、Fork 和推送时间。 `issue` 的编号、状态、评论加发帖时间，首 20 条以更新时间排序并排除 PR。 `release` 的公开标签、发布时间和预发布标记，首 20 条排除草稿。 |
| `data/sync_status.json` | 按范围保存最近尝试 `attempted_at`、最近成功 `last_success_at`、保存记录数、错误和来源。状态 `ok`、`stale`、`unavailable`。成功的空结果计数为 0，有失败详情的 0 表示无记录可保留。 |
| `data/history/index.json` | 按 UTC 快照日记录可读的历史文件路径和价格快照路径。 |
| `data/history/YYYY-MM-DD/*.json` | 每范围每天首次成功结果。 `local_price_observation` 保存当日观测报价，`usage_api` 保存该次拉取的最近官方统计日。已回溯各日的精确数值持久化在 usage 主文件。其他范围保存当次观测的事实字段。已有同日同范围文件保持原样，晚到的成功范围可追加。 |
| `config/companies.json` | `default_company_id`、`companies`。每厂商含唯一 ID、中英文名、别名、OpenRouter 精确 ID 和作者空间、Hugging Face 账号、GitHub 仓库、搜索词、竞争对手及映射来源。 |

页面以北京时间显示采集时间。日用量和快照日保留 UTC。真实观测是来源事实；主题聚类与增长假设属于研究者判断，报告列明证据链接和待验证指标。Hacker News 标题即时读取，可能因更新、删除或网络状况暂时缺失，页面仍可通过 ID 打开原帖。
