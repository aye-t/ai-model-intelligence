# 测试报告

2026-12-01（北京时间）。适用 Python 采集、静态构建和 GitHub Pages 上线。

| 检查 | 结果 |
| --- | --- |
| 真实采集 | 本地 OpenRouter Models、公开榜单、HN、GitHub REST 成功。GitHub Actions 从 Hugging Face 官方 API 得到 143 个公开模型。首次云端运行保存 472 条目录、10 条公开用量、143 条 HF、214 条 HN、115 条 GitHub 记录。 |
| 单元回归 | 7 项通过。验证缺失与真实零值、失败保留、跨关键词去重、精确 Token 字符串、公开仓库确认、私有 HF 条目过滤和同日快照不可覆盖。测试替身仅存在于测试进程。 |
| 发布文件检查 | 当前 JSON、历史 JSON 和配置通过字段、链接主机及引用校验。构建首次成功时发布 39 份 UTC 日快照。 |
| Chromium 桌面 | 访问市场页，厂商与模型可筛选，ECharts 绘图，历史价格可读取。切到模型页筛选、搜索、勾选两模型后对照表包含两个模型。 |
| Chromium 移动端 | 390 × 844。导航五项均在视口内。图表宽 340px，页面未横向溢出。HF 表加载 143 条，清除一个竞争对手后研究表由四行变三行。 |
| 开发者洞察 | DeepSeek 样本从 Algolia 现查标题成功。科大讯飞当前 HN 窗口无匹配，可从专项研究打开 GitHub Issue 证据。 |
| 导出 | 浏览器实际下载 Markdown、CSV、JSON。Markdown 含真实观测、推论、带证据的假设及未知项。两份用量数据导出均解析出 10 条记录，首条展示用量一致。 |
| 错误可见性 | 无 OpenRouter Key 时，数据管理页显示不可用、401 原因和上次成功时间缺失。 |
| 部署 | 首次 GitHub Actions 的 build、deploy 都成功，Pages 返回 200。 |

运行命令

```sh
python3 scripts/validate.py
python3 -m unittest discover -s tests -v
python3 scripts/build.py
```

浏览器使用 ego-browser Chromium 在本地静态构建上测试。浏览器日志出现内置语言检测信息，未发现应用运行异常。测试覆盖桌面和单一窄屏视口。

## 仍待验证

- OpenRouter 逐日 API 的认证成功路径需要有效的 `OPENROUTER_API_KEY`。解析、累计与署名逻辑已通过单元回归。实际折线等待真实官方数据。
- 首次定时触发需要等到下一个 UTC 调度。仓库可手动触发同一工作流。
- 科大讯飞的 OpenRouter 映射尚未核实。首发时 HF 映射为空，后续复核加入星火 HF 发布账号及两个 GitHub 仓库。

[GitHub Actions 首次成功日志](https://github.com/aye-t/ai-model-intelligence/actions/runs/46578272748) · [在线工作台](https://aye-t.github.io/ai-model-intelligence/)
