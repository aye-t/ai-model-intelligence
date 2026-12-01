# 数据源可行性报告

2026-12-01（北京时间）。先发起三个核心接口的匿名请求，再验证日用量、公开榜单和 GitHub REST。仅使用 GET，未调用模型推理。

| 数据源 | 首轮实测 | 接入方式 |
| --- | --- | --- |
| OpenRouter Models | 200，472 条模型目录记录。返回价格、上下文、输入输出模态及支持参数 | 匿名。保留事实字段和原始链接 |
| Hugging Face Hub | 本机访问官方域名多次连接超时。第三方镜像测试返回 200 和所需字段，镜像未纳入采集路径 | GitHub Actions 直连官方域名验证。仅提取配置账号的公开模型元数据 |
| Hacker News Algolia | 200，试查 iFlytek 返回标题、时间、积分及评论数。响应允许站点跨域请求 | 匿名。公开快照保存讨论链接、时间、统计和基于标题的分类。浏览器按需从 Algolia 查询标题 |
| OpenRouter Rankings Daily | 无认证返回 401。本机未配置 Key | 只在配置普通 API Key 时请求。保留官方 UTC 日期、精确整数字符串和 as_of |
| OpenRouter 公开排行榜 | 200，可读的 Today 表含按排名、作者、模型、展示用量排列的明细 | 匿名。取滚动 24 小时摘要，保留原始显示精度及抓取时间。页面结构变化时保留上次数据 |
| GitHub REST | 科大讯飞 SDK 仓库详情、Issues、Releases 返回 200。Issues 中确有 PR，需要显式过滤 | 匿名读取公开仓库。可选 Token 提高限额。仅提取链接、时间和事实元数据 |

普通 OpenRouter API Key 可在免费账户创建。日用量接口文档接受任意有效普通 API Key，每 Key 每分钟 30 次、每账户每天 500 次，文档未列独立收费。本次仅验证无 Key 的 401，免费零余额账户的授权读取仍待实测。GitHub 工作流的内置 Token 用于仓库持久化和部署，采集外部 GitHub 公共仓库默认匿名。

## 原始文档

- [OpenRouter Models API](https://openrouter.ai/docs/api/api-reference/models/get-models)
- [OpenRouter Rankings Daily API](https://openrouter.ai/docs/api/api-reference/datasets/daily-token-totals-for-top-50-models)
- [OpenRouter 排行榜及 CC BY 4.0 署名说明](https://openrouter.ai/rankings)
- [Hugging Face Hub API](https://huggingface.co/docs/hub/en/api)
- [Hugging Face 下载统计方法](https://huggingface.co/docs/hub/en/models-download-stats)
- [Algolia HN Search API](https://hn.algolia.com/api)
- [GitHub Repositories](https://docs.github.com/en/rest/repos/repos)
- [GitHub Issues](https://docs.github.com/en/rest/issues/issues#list-repository-issues)
- [GitHub Releases](https://docs.github.com/en/rest/releases/releases#list-releases)

## 云端复验

GitHub Actions 匿名直连 Hugging Face 官方接口，5 个已核实账号均返回成功。DeepSeek 40 条、Qwen 40 条、MiniMax 24 条、OpenAI 39 条、Anthropic 0 条，共 143 条公开模型记录。首轮采集时科大讯飞的 Hugging Face 映射为空。 [首次成功的采集与部署](https://github.com/aye-t/ai-model-intelligence/actions/runs/46578272748)

## 星火公开发布来源复核

科大讯飞 2026 AI 开发者大赛的 Spark-X2.5 赛题给出 Hugging Face 的 XHToken 发布集合。该账号的 Spark-X2.6 集合与模型代码仓库相互链接。iFLYTEK 开源组织公开列出 Astron Agent。以上来源已加入配置。 [讯飞开发者大赛](https://challenge.xfyun.cn/topic/info?type=Spark-X25) · [Spark-X2.6 模型集合](https://huggingface.co/collections/XHToken/spark-x26) · [Spark-X2.6 代码仓库](https://github.com/XHToken/Spark-X2.6) · [iFLYTEK 开源组织](https://github.com/iflytek)
