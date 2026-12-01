import { download, el, heading, link, list, message, number, panel, price, select, table, tags, time, unknown } from "./ui.js";

const TOPICS = {
  pricing: { label: "价格与计费", action: "用固定输入输出和目标负载构造成本示例", hypothesis: "更透明的成本预估会提高试用启动率", measure: "用同流量 A/B 测量预估完成率和首个成功调用率" },
  integration: { label: "API 与接入", action: "复现相关接入路径，测试一个可运行的最小示例", hypothesis: "降低接入步骤会缩短首次成功调用时间", measure: "记录首次成功率、用时中位数和失败步骤" },
  performance: { label: "性能与质量", action: "用实际讨论的任务设计固定样本和可复现评测", hypothesis: "针对该任务优化会提升留存", measure: "同配置对照记录任务通过率、延迟与复用率" },
  deployment: { label: "部署与本地运行", action: "复现常见本地或云部署路径并发布配置示例", hypothesis: "缩短部署时间会提升自托管试用完成率", measure: "记录部署完成率与首次推理耗时" },
  availability: { label: "稳定性与限额", action: "复现原帖环境中的故障或限制并梳理提示", hypothesis: "清晰的限额及重试说明会减少重复失败", measure: "观察重试成功率和重复支持请求" },
  access: { label: "访问与许可", action: "核实适用许可证、地区支持与隐私说明", hypothesis: "清晰的使用边界能减少评估阶段退出", measure: "跟踪资格核对完成率和后续试用率" },
};

export function communityFor(app, company) {
  return app.community.filter(row => row.scopes.some(scope => scope.startsWith(`hackernews:${company}/`)));
}

function topicGroups(rows) {
  return Object.entries(TOPICS).map(([key, definition]) => ({
    ...definition, key, rows: rows.filter(row => row.topics.includes(key)),
  })).filter(group => group.rows.length).sort((a, b) => b.rows.length - a.rows.length);
}

const missingEvidence = "当前证据无法确认发帖者身份、问题是否可复现、影响范围与付费意愿。";
const internalMetrics = "实际调用量、成本、留存、错误率、延迟与渠道归因需要服务端事件或获授权的平台报表。";

function coverage(app, source, companyId, expectedScopes, count, missingMapping = "未配置采集范围") {
  if (!expectedScopes) return missingMapping;
  const scopes = Object.values(app.status.sources).filter(status => status.source === source && status.company_id === companyId);
  if (!scopes.length) return "待首次同步";
  const complete = scopes.length >= expectedScopes && scopes.every(status => status.status === "ok");
  if (count) return `${number(count)} 条${complete ? "" : " · 部分来源待同步或数据过期"}`;
  if (complete) return "已同步 · 无匹配";
  return scopes.some(status => status.status === "ok") ? "部分来源同步成功 · 暂无匹配" : "当前数据不可用";
}

export function communityView(ctx) {
  const { app, state, companySelect, render, statusNotice, titleState, fetchTitles } = ctx;
  const company = app.companies.find(item => item.id === state.communityCompany);
  const matches = communityFor(app, company.id);
  const sampleStatus = coverage(app, "hackernews", company.id, company.keywords.length, matches.length);
  const groups = topicGroups(matches);
  const rows = matches.filter(row => !state.topic || row.topics.includes(state.topic)).sort(
    (a, b) => state.communitySort === "recent" ? (b.published_at ?? "").localeCompare(a.published_at ?? "") :
      (b.points ?? -1) - (a.points ?? -1) || (b.comments ?? -1) - (a.comments ?? -1));
  const current = rows.slice(0, state.communityLimit);
  const titles = titleState.values;
  const remaining = current.filter(row => !titles.has(row.id));
  if (remaining.length && !titleState.running && titleState.autoload) {
    queueMicrotask(() => fetchTitles(company.id, remaining));
  }
  const summary = groups.length
    ? table(["研究者分类", "命中讨论", "复核入口"],
      groups.map(group => [group.label, number(group.rows.length), group.rows.slice(0, 3).map(row => el("span", {},
        link(`HN #${row.id}`, row.source_url), " "))]), "标题关键词分类")
    : message("采集样本暂无可归类的标题信号。");
  return [
    heading("开发者洞察", "用厂商关键词追踪 Hacker News 讨论，复核公开仓库的 Issue 和 Release。"),
    el("div", { class: "controls" },
      companySelect("研究厂商", "community-company", company.id, value => {
        state.communityCompany = value; state.topic = ""; state.communityLimit = 12; titleState.autoload = true; render();
      }),
      select("反馈分类", "community-topic", [["", "全部讨论"], ...groups.map(group => [group.key, group.label])],
        state.topic, value => { state.topic = value; state.communityLimit = 12; titleState.autoload = true; render(); }),
      select("排序", "community-sort", [["points", "按积分"], ["recent", "按时间"]], state.communitySort,
        value => { state.communitySort = value; titleState.autoload = true; render(); })),
    panel("Hacker News 讨论", el("p", { class: "small" }, `关键词 ${company.keywords.join("、") || "未配置"} · 最近 365 天 · 要求标题完整词匹配。`),
      el("p", { class: "small" }, `Hacker News 采集状态 · ${sampleStatus}。`),
      statusNotice("hackernews", company.id),
      el("p", { class: "small" }, "真实观测包含标题、发帖时间、采集时的积分、评论数及原帖链接。标题由浏览器从 Algolia 现查。"),
      current.length ? table(["标题 / 原帖", "发帖时间", "积分", "评论", "标题分类"], current.map(row => [
        el("div", { class: "narrow-cell" }, link(titles.get(row.id) ?? `HN #${row.id}`, row.source_url),
          el("small", {}, row.platform, " · 采集 ", time(row.collected_at))),
        time(row.published_at), number(row.points), number(row.comments),
        row.topics.length ? tags(row.topics.map(key => TOPICS[key]?.label ?? key)) : "待人工阅读",
      ]), "Hacker News 讨论样本") : message(matches.length ? "当前分类没有匹配讨论。" :
        sampleStatus === "已同步 · 无匹配" ? "查询成功，近 365 天未找到标题符合这些关键词的 Hacker News 讨论。" : sampleStatus),
      remaining.length ? el("div", { class: "actions details" },
        el("button", { type: "button", disabled: titleState.running, onclick: () => fetchTitles(company.id, remaining) },
          titleState.running ? "正在获取标题…" : "获取讨论标题"),
        el("span", { class: "muted small", role: "status" }, titleState.error ?? "")) : null,
      rows.length > current.length ? el("button", { type: "button", class: "details", onclick: () => {
        state.communityLimit += 12; titleState.autoload = true; render();
      } }, "显示更多讨论") : null),
    panel("反馈主题与高频问题", el("p", {}, "研究者推论。按标题规则统计命中篇数，单篇可命中多个主题。"),
      summary, message(`未知信息 · ${missingEvidence}`)),
    eventsPanel(ctx, company.id),
  ];
}

function eventsPanel(ctx, id) {
  const { app, statusNotice } = ctx;
  const events = app.events.filter(row => row.company_id === id);
  const repositories = events.filter(row => row.kind === "repo");
  const activity = events.filter(row => row.kind !== "repo").sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  return panel("GitHub 开发生态",
    el("p", { class: "small" }, "公开配置仓库的近端样本。每仓库请求最多 20 条 Issue 列表与 20 条 Release，排除 PR 和草稿。"),
    statusNotice("github", id),
    repositories.length ? table(["仓库", "Star", "Fork", "最近推送", "采集时间"], repositories.map(row =>
      [link(row.repo, row.source_url), number(row.stars), number(row.forks), time(row.pushed_at), time(row.collected_at)]), "GitHub 仓库统计") : message("暂无仓库统计。"),
    activity.length ? table(["事件 / 来源", "类型", "发布时间", "状态 / 评论"], activity.map(row => [
      link(`${row.repo} ${row.tag ?? "#" + row.number}`, row.source_url),
      row.kind === "issue" ? "Issue" : "Release", time(row.published_at),
      row.kind === "issue" ? `${row.state ?? unknown} · ${number(row.comments)}` : row.prerelease ? "预发布" : "正式版",
    ]), "GitHub Issues 与 Releases") : message("暂无公开 Issue 或 Release 样本。"));
}

function median(values) {
  const ordered = values.filter(x => x != null).map(Number).sort((a, b) => a - b);
  if (!ordered.length) return null;
  const half = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[half] : (ordered[half - 1] + ordered[half]) / 2;
}

function researchData(ctx, company) {
  const { app, state } = ctx;
  const lookup = new Map(app.companies.map(item => [item.id, item]));
  const ids = [company.id, ...[...state.competitors].filter(id => id !== company.id)];
  const latestDay = app.usage.filter(row => row.kind === "usage_api").map(row => row.date).sort().at(-1);
  const summaries = ids.map(id => {
    const item = lookup.get(id);
    const models = app.models.filter(row => row.company_id === id);
    const ecosystem = app.ecosystem.filter(row => row.company_id === id).sort((a, b) => (b.downloads_30d ?? -1) - (a.downloads_30d ?? -1));
    const topUsage = app.usage.filter(row => row.company_id === id && row.kind === "usage_public").sort((a, b) => a.rank - b.rank)[0];
    const daily = app.usage.filter(row => row.date === latestDay && row.company_id === id && row.kind === "usage_api");
    const communities = communityFor(app, id);
    const github = app.events.filter(row => row.company_id === id);
    const mapped = Boolean(item.openrouter_author || item.openrouter_model_ids.length);
    const channelStatus = {
      models: coverage(app, "models", null, Number(mapped), models.length, "模型映射待核实"),
      ecosystem: coverage(app, "huggingface", id, item.huggingface_accounts.length, ecosystem.length, "发布账号映射待核实"),
      community: coverage(app, "hackernews", id, item.keywords.length, communities.length),
      github: coverage(app, "github", id, item.github_repos.length * 3, github.length),
      daily: coverage(app, "usage_api", null, Number(mapped), daily.length, "模型映射待核实"),
    };
    const statuses = Object.values(app.status.sources).filter(item => item.company_id === id && item.status !== "ok");
    return {
      company: item, models, ecosystem, topUsage, daily, communities, github, channelStatus, statuses,
      input: median(models.map(row => row.input_usd_per_million)), output: median(models.map(row => row.output_usd_per_million)),
    };
  });
  const primary = summaries[0];
  const groups = topicGroups(primary.communities);
  const repos = app.events.filter(row => row.company_id === company.id && row.kind === "repo");
  const openIssues = app.events.filter(row => row.company_id === company.id && row.kind === "issue" && row.state === "open");
  const hypotheses = groups.filter(group => group.rows.length >= 2).slice(0, 3)
    .map(group => ({ ...group, evidence: group.rows.slice(0, 3) }));
  if (hypotheses.length < 3 && repos.length && openIssues.length >= 2) {
    hypotheses.push({ label: "GitHub Issue 分诊",
      hypothesis: "为可复现的公开 Issue 提供明确的处理入口会缩短开发者等待时间",
      action: "抽样核实当前开放 Issue，记录可复现性、所属模块和已有解决入口",
      measure: "比较试点期间的首次有效响应时间及重复报告率",
      evidence: [repos[0], ...openIssues.slice(0, 2)] });
  }
  return { latestDay, summaries, groups, repos, openIssues, hypotheses };
}

function mdText(value) {
  return String(value).replaceAll("\n", " ").replace(/[\\`*_[\]<>|#]/g, "\\$&");
}

function evidenceLine(row) {
  return `- [${mdText(row.name ?? (row.kind === "hn_story" ? `HN #${row.id}` : row.id))}](${row.source_url}) · ${row.platform} · 采集 ${row.collected_at} · ${mdText(row.methodology)}`;
}

function markdown(ctx, company, report) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" }).format(new Date());
  const lines = [`# ${mdText(company.name_zh)}｜专项增长研究`, "", `导出日期 ${day}（北京时间）`,
    "", "## 真实观测", "", "市场样本来自 OpenRouter。Hugging Face 下载统计衡量 Hub 下载事件。目录计数包含平台模型变体。", ""];
  for (const entry of report.summaries) {
    const { company: item, models, ecosystem, topUsage, daily, communities, channelStatus, statuses, input, output } = entry;
    lines.push(`### ${mdText(item.name_zh)}`, "",
      `- OpenRouter 目录 · ${channelStatus.models}。输入价中位数 ${price(input)}，输出价中位数 ${price(output)}（USD / 百万 Token）。`,
      `- 公开 24 小时榜单最高名次 ${topUsage ? `#${topUsage.rank}，${mdText(topUsage.display_tokens)} Token · ${topUsage.attribution}` : unknown}。`,
      `- 官方日榜 · ${channelStatus.daily}（${report.latestDay ?? "暂无官方日期"} UTC）。`,
      `- Hugging Face 模型样本 · ${channelStatus.ecosystem}。Hacker News 讨论 · ${channelStatus.community}。GitHub 样本 · ${channelStatus.github}。`);
    for (const status of statuses) lines.push(`- ${status.platform} · ${mdText(status.scope)} · ${status.status} · ${mdText(status.error)} · 上次成功 ${status.last_success_at ?? "暂无"}。`);
    for (const source of ["models", "usage_public", "usage_api"]) {
      const status = ctx.app.status.sources[`${source}:all`];
      if (status?.status !== "ok" && status) lines.push(`- ${source} · ${status.status} · ${mdText(status.error)} · 上次成功 ${status.last_success_at ?? "暂无"}。`);
    }
    lines.push("", "证据样本", "");
    lines.push(...[...models.slice(0, 3), ...ecosystem.slice(0, 3), ...[topUsage].filter(Boolean), ...daily.slice(0, 3), ...communities.slice(0, 3)].map(evidenceLine), "");
    if (daily.length) lines.push(daily[0].attribution, "");
  }
  lines.push("## 研究者推论", "");
  if (report.repos.length) lines.push(`配置仓库样本包含 ${report.openIssues.length} 条开放 Issue。需阅读原帖判断具体接入问题。`,
    ...report.repos.map(evidenceLine), "");
  if (!report.groups.length) lines.push("暂无可归类的公开讨论主题。", "");
  for (const group of report.groups) {
    lines.push(`- ${group.label} · ${group.rows.length} 条标题命中。关键词信号需要阅读原帖复核。`,
      ...group.rows.slice(0, 3).map(evidenceLine), "");
  }
  lines.push("## 待验证增长假设", "");
  if (!report.hypotheses.length) lines.push("当前样本不足以形成有引用依据的候选假设。", "");
  for (const group of report.hypotheses) {
    lines.push(`### ${group.label}`, "",
      `- 待验证假设 · ${group.hypothesis}`, `- 行动 · ${group.action}`, `- 验证 · ${group.measure}`,
      ...group.evidence.map(evidenceLine), "");
  }
  lines.push("## 未知信息", "", missingEvidence, "", internalMetrics,
    "", "## 供研究模型继续分析", "",
    "请沿用上述来源链接与采集时间。将观察、推论和缺失项显式标注。对候选假设给出可证伪的验证标准。说清平台覆盖范围和取样限制。", "");
  return lines.join("\n");
}

export function researchView(ctx) {
  const { app, state, companySelect, companyLabel, render, statusNotice } = ctx;
  const company = app.companies.find(item => item.id === state.researchCompany);
  const report = researchData(ctx, company);
  const preferred = [...company.competitors, ...app.companies.map(item => item.id)];
  const competitors = [...new Set(preferred)].filter(id => id !== company.id);
  const controls = el("div", { class: "controls flat" },
    companySelect("研究厂商", "research-company", company.id, value => {
      state.researchCompany = value;
      state.competitors = new Set(app.companies.find(item => item.id === value).competitors);
      render();
    }),
    el("button", { type: "button", class: "primary", onclick: () => download(
      `research-${company.id}.md`, markdown(ctx, company, report), "text/markdown;charset=utf-8") }, "导出 Markdown"));
  const rows = report.summaries.map(({ company: item, ecosystem, topUsage, daily, channelStatus, statuses, input, output }) => [
    item.name_zh, channelStatus.models, price(input), price(output),
    topUsage ? link(`#${topUsage.rank} · ${topUsage.display_tokens}`, topUsage.source_url) : unknown,
    daily.length ? el("div", {}, link(channelStatus.daily, daily[0].source_url), el("small", {}, daily[0].attribution)) : channelStatus.daily,
    ecosystem.length ? link(`${channelStatus.ecosystem} · 最高 ${number(ecosystem[0].downloads_30d)}`, ecosystem[0].source_url) : channelStatus.ecosystem,
    channelStatus.community,
    statuses.length ? el("a", { href: "#data" }, `${statuses.length} 项需关注`) : el("a", { href: "#data" }, "查看同步状态"),
  ]);
  const primary = report.summaries[0];
  const sources = company.mapping_sources;
  const coverageRows = [
    ["OpenRouter 目录", primary.channelStatus.models, sources.openrouter ? link("厂商目录", sources.openrouter) : link("模型目录", "https://openrouter.ai/models")],
    ["Hugging Face 发布", primary.channelStatus.ecosystem, sources.huggingface.map((url, i) =>
      el("div", {}, link(company.huggingface_accounts[i], url)))],
    ["GitHub 仓库、Issue 与 Release", primary.channelStatus.github, sources.github.map((url, i) =>
      el("div", {}, link(company.github_repos[i], url)))],
    ["Hacker News 讨论", primary.channelStatus.community, company.keywords.join("、") || "暂无关键词"],
  ];
  return [
    heading("专项增长研究", `${company.name_zh} · 整合市场、模型与开发者讨论，导出带来源的研究材料。`, controls),
    panel("对照厂商", el("div", { class: "options" }, competitors.map(id => el("label", {},
      el("input", { type: "checkbox", checked: state.competitors.has(id), onchange: event => {
        if (event.target.checked) state.competitors.add(id); else state.competitors.delete(id);
        render();
      } }), companyLabel(id))))),
    panel("平台发布与数据覆盖", el("p", { class: "small" }, link("厂商官方资料", sources.official),
      " · 公开来源用于观察发布、下载和开发者反馈。"),
      table(["渠道", "观测范围", "发布入口 / 查询词"], coverageRows, "公开渠道覆盖"),
      el("p", { class: "small" }, internalMetrics)),
    panel("市场表现与模型竞争力",
      el("p", { class: "small" }, `目录报价中位数为 USD / 百万 Token。HF 为配置账号样本及单仓库最高下载数。逐日入榜覆盖 ${report.latestDay ?? "未知"}（UTC）。`),
      statusNotice("usage_api"),
      table(["厂商", "目录条目", "输入价中位数", "输出价中位数", "24 小时最高排名 / Token", "官方日榜入榜模型", "HF 下载样本", "HN 样本", "同步状态"],
        rows, "厂商市场与竞争力对照"),
      el("p", { class: "small" }, link("OpenRouter 公开榜单与口径", "https://openrouter.ai/rankings"))),
    panel("开发者需求与机会", el("p", {}, "研究者推论。标题命中和开放 Issue 为人工复核提供线索。"),
      report.groups.length ? list(report.groups.map(group => el("div", {}, `${group.label} · ${group.rows.length} 条。`,
        group.rows.slice(0, 3).map(row => el("span", {}, " ", link(`HN #${row.id}`, row.source_url)))))) :
        message("本厂商样本暂无可归类的 HN 讨论主题。"),
      report.repos.length ? el("p", {}, `配置仓库样本有 ${report.openIssues.length} 条开放 Issue。阅读原帖核实具体问题。 `,
        report.repos.map(row => el("span", {}, " ", link(row.repo, row.source_url)))) : null,
      message(`未知信息 · ${missingEvidence}`)),
    panel("增长假设与行动",
      report.hypotheses.length ? list(report.hypotheses.map(group => el("div", {}, el("h3", {}, `待验证 · ${group.hypothesis}`),
        el("p", {}, `${group.action}。`), el("p", {}, `验证方式 · ${group.measure}。`),
        el("p", { class: "small" }, "待复核证据 ", group.evidence.map(row => el("span", {},
          link(row.kind === "hn_story" ? `HN #${row.id}` : row.kind === "issue" ? `Issue #${row.number}` : row.repo, row.source_url), " "))))))
        : message("当前样本不足以形成有引用依据的候选假设。")),
  ];
}
