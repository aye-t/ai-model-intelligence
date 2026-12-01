# AI Model Intelligence

用公开数据研究大模型市场、模型竞争力和开发者生态。首个研究对象为科大讯飞，内置六家厂商配置。前端使用原生 HTML、CSS、JavaScript 与本地打包的 ECharts，采集使用 Python 标准库与系统 curl。

[在线工作台](https://aye-t.github.io/ai-model-intelligence/) · [同步与部署记录](https://github.com/aye-t/ai-model-intelligence/actions/workflows/pages.yml)

## 科大讯飞出海专项

首页展示星火云端与端侧模型、试用入口、真实公开反馈，以及 Qwen、DeepSeek 和 Mistral 三个对照案例。资料与链接位于 [research-focus.json](config/research-focus.json)，按人工核验日期展示。Hugging Face 下载与 GitHub 公开事件继续每日同步。工作台可导出包含引用与待验证增长实验的 Markdown 简报。

## 定时追踪

GitHub Actions 每日北京时间 08:23 发起采集，也可在 Actions 中选择 **Run workflow**。工作流执行采集、校验、持久化快照、构建和 Pages 发布。GitHub 调度时间可能延迟。首发时使用独立公开仓库，以便使用 GitHub Pages 的公开仓库免费方案。

| 来源 | 默认认证 | 可选配置 |
| --- | --- | --- |
| OpenRouter 模型目录与公开 24 小时榜单 | 无需 Key | 无 |
| OpenRouter 官方逐日 Token 历史 | 普通 OpenRouter API Key | `OPENROUTER_API_KEY`，配置后启用 API 回溯 |
| Hugging Face 官方公开模型列表 | 无需 Key | `HF_TOKEN`，可用于提高限额 |
| Hacker News Algolia | 无需 Key | 无 |
| GitHub 公开仓库、Issue、Release | 无需 Key | `GITHUB_API_TOKEN`，可用于提高限额，建议仅给读取权限 |

普通 OpenRouter API Key 可免费创建。官方日用量接口接受任意有效普通 Key，文档未列单独收费。项目只发起 GET，使用 Markdown 导出研究上下文。零余额账户的日用量鉴权仍待实测。 [OpenRouter API Key](https://openrouter.ai/settings/keys) · [日用量接口](https://openrouter.ai/docs/api/api-reference/datasets/daily-token-totals-for-top-50-models)

在仓库 Settings → Secrets and variables → Actions 保存可选凭据，或在本地通过对应环境变量注入。工作流使用 GitHub 内置 Token 保存公开数据和部署。创建新仓库时，将 Settings → Pages → Source 配置为 GitHub Actions。Actions 按 UTC 调度，亚洲上海时区的显示由前端处理。

## 本地运行

环境需要 macOS 或 Linux、Python 3.10+ 和 curl。现有资料可直接构建，无需联网安装依赖。

```sh
python3 scripts/build.py
python3 -m http.server 8769 --bind 127.0.0.1 --directory dist
```

打开 [本地工作台](http://127.0.0.1:8769/)。同步后重新构建即可查看最新数据。

```sh
python3 scripts/collect.py all
python3 scripts/validate.py
python3 scripts/snapshot.py
python3 scripts/build.py
python3 -m unittest discover -s tests -v
```

采集器可以独立运行。参数为 `models`、`usage_public`、`usage_api`、`huggingface`、`hackernews` 或 `github`。若需要精确 UTC 历史，先设置 `OPENROUTER_API_KEY`，再指定例如 `--start-date 2026-11-01 --end-date 2026-11-30`。每次自定义双端回溯最多 367 天。拉取结果按“日期与模型 permaslug”合并。网络失败保留该采集范围上次成功结果，在数据管理页可看到原始接口、失败原因和最近更新时间。

## 新增厂商

在 [companies.json](config/companies.json) 追加一个记录。名称、别名、竞争对手、关键词及可核实的平台映射均由配置驱动。OpenRouter 可以指定经核实的精确模型 ID 和官方作者命名空间。Hugging Face 使用官方账号。GitHub 使用组织或用户下已核实的公开仓库。未核实的单值填 `null`，列表填 `[]`。保存后重新采集和构建，研究筛选器会自动读取新增厂商。

科大讯飞的范围包括星火模型发布账号 XHToken、Spark SDK、Spark-X2.6 及 Astron Agent 的 GitHub 仓库。OpenRouter 模型映射继续核实。公开渠道覆盖表区分未配置、未同步、采集失败及成功但无匹配。内部调用质量、成本及留存分析依赖服务端事件或获授权的报表。 [科大讯飞开发者大赛](https://challenge.xfyun.cn/topic/info?type=Spark-X25) · [Hugging Face 发布账号](https://huggingface.co/XHToken) · [科大讯飞 GitHub](https://github.com/iflytek)

## 数据口径与发布

- 日 Token 是 OpenRouter 路由流量。API 返回官方 UTC 日 Top 50 以及可能的 `other` 汇总。缺席用户所选模型时保持空值。各提供方 tokenizer 可能不同。
- 公开 Today 榜单为最近 24 个完整小时的显示摘要，按当地采集时间署名。保留原站精度。官方 API 回溯附 OpenRouter 要求的 `as_of` 署名，两种用量口径可独立浏览。 [OpenRouter 排行榜与 CC BY 4.0 许可](https://openrouter.ai/rankings)
- 目录记录只提取模型标识、名称、平台报价及能力元数据。Hugging Face 仅保存公开仓库标识、标签和计数。下载量反映 Hub 的下载事件，不推断商业调用次数。 [OpenRouter 条款](https://openrouter.ai/terms) · [Hugging Face 条款](https://huggingface.co/terms-of-service)
- HN 保存讨论链接、时间、计数和标题规则分类。浏览器从 Algolia 按需读取标题。公开文件不保存帖子、评论文本或用户名。GitHub 保存公开仓库统计、Issue 编号、状态、计数，以及已发行版本标签。 [Algolia HN API](https://hn.algolia.com/api) · [GitHub API 条款](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#h-api-terms)
- 发布构建按路径和字段白名单校验当前及历史 JSON。原始接口响应、凭据、已有本地研究 HTML 和工作区内部文件不进入站点。

[接口可行性报告](docs/feasibility.md) · [数据字典](docs/data-dictionary.md) · [测试报告](docs/test-report.md)
