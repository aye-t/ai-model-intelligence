import { download, el, heading, link, list, message, number, panel, table, time } from "./ui.js";

const sources = items => el("div", {}, items.map(([label, url]) => el("div", {}, link(label, url))));
const mdSources = items => items.map(([label, url]) => `[${label}](${url})`).join(" · ");

function notes(focus, tracked, dataStatus) {
  const { title, primary_question, verified_on, models, comparisons, signals, experiment } = focus;
  return [
    `# ${title}`, "", primary_question, "", `公开资料核验日期 ${verified_on}（北京时间）`, "",
    "## 模型与发布入口", "",
    ...models.map(item => `- **${item.name}** · ${item.position}。 ${item.spec}。 ${item.access} ${mdSources(item.links)}`),
    "", "OpenRouter 目录映射状态和第一方发布证据按各自平台记录。价格为来源展示的促销报价，使用前以源站为准。", "",
    "## 公开试用信号", "",
    ...tracked.map(row => `- [${row.id}](${row.source_url}) · Hugging Face 近 30 天下载 ${number(row.downloads_30d)} 次，点赞 ${number(row.likes)}，采集于 ${row.collected_at}。`),
    dataStatus ?? "", "", "## 核心对照对象", "",
    ...comparisons.map(item => `- **${item.name}** · ${item.angle}。 ${item.question} ${mdSources(item.links)}`),
    "", "## 开发者反馈和活动样本", "",
    ...signals.map(item => `- **${item.title}** · ${item.type}。 ${item.observation} ${mdSources(item.links)}`),
    "", "## 待验证的增长实验", "", experiment.title, "", experiment.hypothesis, "", experiment.method, "", experiment.measure, "",
    mdSources(experiment.links), "", "下载与社区讨论属于公开分发信号。渠道归因、真实调用与留存需要获授权的日志。", "",
  ].join("\n");
}

export function releaseCataloguePanel(focus, rows = focus.models, note = null) {
  return panel("模型与发布入口",
    el("p", { class: "small" }, `公开发布资料核验于 ${focus.verified_on}（北京时间）。MaaS 价格为当时展示的促销报价。`),
    rows.length ? table(["模型", "定位", "官方规格", "怎么试用", "原始来源"], rows.map(item =>
      [el("strong", {}, item.name), item.position, item.spec, item.access, sources(item.links)]), "模型与发布入口")
      : message("当前搜索未匹配到已核实的发布模型。"),
    note ? el("p", { class: "small" }, note) : null);
}

export function focusView({ app }) {
  const { focus, status } = app;
  const { title, primary_question, comparisons, signals, tracked_model_ids, experiment } = focus;
  const company = app.companies.find(item => item.id === focus.company_id);
  const tracked = tracked_model_ids.map(id => app.ecosystem.find(row => row.id === id && row.company_id === focus.company_id)).filter(Boolean);
  const hfScopes = Object.values(status.sources).filter(item => item.source === "huggingface" && item.company_id === focus.company_id);
  const failure = hfScopes.find(row => row.status !== "ok");
  const dataStatus = failure
    ? `Hugging Face 同步${failure.status === "stale" ? "失败，展示上次成功数据" : "暂不可用"} · ${failure.error}。`
    : tracked.length < tracked_model_ids.length ? "部分模型仓库尚无可展示的已采集数据。" : null;
  const knownOpenrouter = company.openrouter_author || company.openrouter_model_ids.length;
  return [
    heading(title, primary_question, el("button", { class: "primary", type: "button",
      onclick: () => download(`research-${focus.company_id}.md`, notes(focus, tracked, dataStatus), "text/markdown;charset=utf-8"),
    }, "导出研究简报")),
    releaseCataloguePanel(focus, focus.models, knownOpenrouter ? null : "OpenRouter 模型映射待核实。"),
    panel("开发者关注什么",
      el("p", { class: "small" }, "人工核验的公开样本。Issue 反馈和 Reddit 帖子可用来提出复现问题。"),
      table(["主题", "样本类型", "公开观察", "原帖"], signals.map(item =>
        [el("strong", {}, item.title), item.type, item.observation, sources(item.links)]), "已核验的开发者反馈"),
      tracked.length ? table(["Hugging Face 仓库", "近 30 天下载", "点赞", "采集时间"], tracked.map(row =>
        [link(row.id, row.source_url), number(row.downloads_30d), number(row.likes), time(row.collected_at)]), "公开试用信号") : null,
      dataStatus ? message(dataStatus, Boolean(failure)) : null,
      el("p", { class: "small" }, "Hugging Face 下载量反映该平台的仓库下载事件。实际调用、留存和渠道归因需要获授权的日志。")),
    panel("核心竞品对照",
      table(["对照模型", "为什么选", "要回答的问题", "原始来源"], comparisons.map(item =>
        [el("strong", {}, item.name), item.angle, item.question, sources(item.links)]), "核心竞品对照")),
    panel("一个待验证的增长实验", el("h3", {}, experiment.title), list([experiment.hypothesis, experiment.method, experiment.measure]),
      el("p", { class: "small" }, linksInline(experiment.links))),
  ];
}

function linksInline(items) {
  return items.flatMap(([label, url], i) => i ? [" · ", link(label, url)] : [link(label, url)]);
}
