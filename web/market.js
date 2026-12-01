import { chart, el, exactInteger, heading, link, message, number, panel, price, select, table, time, unknown } from "./ui.js";
import { releaseCataloguePanel } from "./focus.js?v=2";

const logBands = [0.01, 0.1, 1, 5, 20];
const bandLabels = ["0", "(0, 0.01]", "(0.01, 0.1]", "(0.1, 1]", "(1, 5]", "(5, 20]", ">20"];

const countBands = values => {
  const counts = Array(7).fill(0);
  for (const value of values) {
    const n = Number(value);
    const band = logBands.findIndex(ceiling => n <= ceiling);
    counts[n === 0 ? 0 : band === -1 ? 6 : band + 1]++;
  }
  return counts;
};

function distribution(models) {
  const input = models.map(model => model.input_usd_per_million).filter(value => value != null);
  const output = models.map(model => model.output_usd_per_million).filter(value => value != null);
  const inputCounts = countBands(input);
  const outputCounts = countBands(output);
  const rows = bandLabels.map((label, i) => [label, number(inputCounts[i]), number(outputCounts[i])]);
  return panel("模型价格分布",
    el("p", { class: "small" }, `USD / 百万 Token。输入报价覆盖 ${input.length}/${models.length}，输出报价覆盖 ${output.length}/${models.length}。区间右端含边界。`),
    input.length || output.length ? [
      chart("输入与输出报价区间的模型数量", {
        grid: { left: 45, right: 12, top: 48, bottom: 44 },
        legend: { top: 9 },
        xAxis: { type: "category", data: bandLabels, axisLabel: { interval: 0, rotate: 24, fontSize: 10 } },
        yAxis: { type: "value", minInterval: 1 },
        series: [
          { name: "输入", type: "bar", data: inputCounts },
          { name: "输出", type: "bar", data: outputCounts },
        ],
      }, true),
      el("details", { class: "details" }, el("summary", {}, "查看分布表"), table(["价格区间", "输入模型数", "输出模型数"], rows, "价格分布表")),
    ] : message("当前筛选范围没有可用报价。"));
}

function rankPanel(records, mode, apiDate, companyLabel, statusNotice) {
  const official = mode === "api";
  return panel("模型用量排行榜",
    el("p", { class: "small" }, official
      ? `${apiDate}（UTC）· 官方逐日回溯。显示原始平台名次。`
      : "公开 Today 摘要 · 最近 24 个完整小时 · 用量和环比保留原站展示精度。"),
    records[0] ? el("p", { class: "small" }, link(records[0].attribution, records[0].source_url),
      " 抓取于 ", time(records[0].collected_at)) : null,
    statusNotice,
    records.length ? table(["平台排名", "模型 / 厂商", "Token", ...(official ? [] : ["24 小时环比"])],
      records.map(item => [number(item.rank), el("div", { class: "narrow-cell" },
        link(item.name ?? item.model_id, item.model_url ?? item.source_url),
        el("small", {}, companyLabel(item.company_id) ?? item.author ?? "未映射厂商")),
      official ? exactInteger(item.total_tokens) : item.display_tokens, ...(official ? [] : [item.display_change])]), "OpenRouter 用量排行榜")
      : message(official ? "当前日期及筛选条件下无匹配的入榜记录。" : "当前筛选下无匹配的公开榜单记录。"));
}

function chartLine(label, dates, series, unit) {
  return chart(label, {
    grid: { left: 70, right: 19, top: 53, bottom: 40 },
    legend: { type: "scroll", top: 8 },
    xAxis: { type: "category", data: dates, boundaryGap: false },
    yAxis: { type: "value", axisLabel: { formatter: v => Intl.NumberFormat("en", { notation: "compact" }).format(v) } },
    tooltip: { trigger: "axis", renderMode: "richText", confine: true, valueFormatter: v => v == null ? unknown : `${number(v)} ${unit}` },
    series,
  });
}

export function marketView(ctx) {
  const { app, state, companySelect, companyLabel, statusNotice, render } = ctx;
  const filteredModels = app.models.filter(x =>
    (!state.marketCompany || x.company_id === state.marketCompany) &&
    (!state.marketModel || x.id === state.marketModel));
  const observedModel = app.models.find(x => x.id === state.marketModel);
  const compatible = app.models.filter(x => !state.marketCompany || x.company_id === state.marketCompany);
  const releaseModels = state.marketCompany === app.focus.company_id ? app.focus.models : [];
  const releaseKey = model => `release:${model.name}`;
  const selectedRelease = releaseModels.find(model => releaseKey(model) === state.marketModel);
  const modelFilters = [
    companySelect("筛选厂商", "market-company", state.marketCompany, value => {
      state.marketCompany = value;
      state.marketModel = "";
      render();
    }, true),
    select("筛选模型", "market-model", [["", "全部模型"],
      ...releaseModels.map(model => [releaseKey(model), model.name]),
      ...compatible.map(model => [model.id, model.name])], state.marketModel,
    value => { state.marketModel = value; render(); }),
  ];
  if (selectedRelease || (releaseModels.length && !compatible.length)) {
    const rows = selectedRelease ? [selectedRelease] : releaseModels;
    return [
      heading("市场洞察", `${companyLabel(state.marketCompany)} · 已核实的公开模型与试用入口。`),
      el("div", { class: "controls" }, modelFilters),
      releaseCataloguePanel(app.focus, rows, "当前模型暂无可展示的 OpenRouter 目录或用量记录。"),
    ];
  }
  const slugModels = new Map();
  for (const item of app.models) {
    if (item.permaslug && (!slugModels.has(item.permaslug) || item.id === item.permaslug)) slugModels.set(item.permaslug, item);
  }
  const api = app.usage.filter(x => x.kind === "usage_api");
  const publicRows = app.usage.filter(x => x.kind === "usage_public").sort((a, b) => a.rank - b.rank);
  const dates = [...new Set(api.map(x => x.date))].sort();
  const last = dates.at(-1);
  const apiDate = dates.includes(state.usageDate) ? state.usageDate : last;
  const mode = api.length && (state.usageMode === "api" || !publicRows.length) ? "api" : "public";
  const officialRows = api.filter(x => x.date === apiDate && !x.is_other)
    .sort((a, b) => BigInt(a.total_tokens) === BigInt(b.total_tokens) ? a.model_id.localeCompare(b.model_id) : BigInt(a.total_tokens) > BigInt(b.total_tokens) ? -1 : 1)
    .map((x, i) => ({ ...x, rank: i + 1, name: slugModels.get(x.model_id)?.name, model_url: slugModels.get(x.model_id)?.source_url }));
  const scoped = rows => rows.filter(x => (!state.marketCompany || state.marketCompany === x.company_id) &&
    (!observedModel || (x.kind === "usage_api" ? x.model_id === (observedModel.permaslug ?? observedModel.id) : x.name.toLowerCase() === observedModel.name.split(": ").at(-1).toLowerCase()
      && x.author.toLowerCase() === observedModel.author?.toLowerCase())));
  const leaderboard = scoped(mode === "api" ? officialRows : publicRows);
  const controls = el("div", { class: "controls" },
    modelFilters,
    select("榜单来源", "usage-mode", [["public", "公开 24 小时榜单"], ...(api.length ? [["api", "官方逐日 API"]] : [])], mode,
      value => { state.usageMode = value; render(); }),
    mode === "api" ? select("UTC 日期", "usage-date", dates.toReversed().map(d => [d, d]), apiDate,
      value => { state.usageDate = value; render(); }) : null);
  const stats = el("div", { class: "stats" },
    [["模型目录", number(filteredModels.length)], ["当前榜单条目", number(leaderboard.length)], ["官方日用量覆盖", dates.length ? `${dates.length} 天` : "未接入"]]
      .map(([label, value]) => el("div", { class: "stat" }, el("span", {}, label), el("strong", {}, value))));
  const inScope = scoped(api.filter(x => !x.is_other));
  const newestInScope = [...inScope].sort((a, b) => b.date.localeCompare(a.date) ||
    (a.total_tokens === b.total_tokens ? a.model_id.localeCompare(b.model_id) : BigInt(a.total_tokens) > BigInt(b.total_tokens) ? -1 : 1));
  const seriesIds = [...new Set(newestInScope.map(x => x.model_id))].slice(0, 5);
  const values = new Map(inScope.map(row => [`${row.model_id}|${row.date}`, Number(row.total_tokens)]));
  const trendDays = dates.slice(-90);
  const trendSeries = seriesIds.map(id => ({
    name: slugModels.get(id)?.name ?? id, type: "line", connectNulls: false, showSymbol: trendDays.length < 11,
    data: trendDays.map(day => values.get(`${id}|${day}`) ?? null),
  }));
  const usageTrend = panel("日 Token 趋势",
    el("p", { class: "small" }, "官方 API 回溯 · UTC · 最多显示最近 90 个已有日期、5 个入榜模型。缺席留空。OpenRouter 路由用量仅反映该平台。"),
    statusNotice("usage_api"),
    api.length && trendSeries.length ? [
      el("p", { class: "small" }, link([...api].sort((a, b) => b.as_of.localeCompare(a.as_of))[0].attribution, api[0].source_url)),
      chartLine("OpenRouter 官方历史日 Token 趋势", trendDays, trendSeries, "Token"),
    ] : message(api.length ? "当前选项暂无可画的官方历史记录。" : "配置 OpenRouter API Key 后可回溯精确的模型日用量。"));
  const priceTrend = panel("价格历史",
    el("p", { class: "small" }, "本地采集快照 · 每 UTC 日首次成功的目录报价 · USD / 百万 Token。"),
    observedModel ? priceHistory(ctx, observedModel) : message("选择一个模型以查看价格采集历史。"));
  return [
    heading("市场洞察", "观察 OpenRouter 用量、模型目录与报价。"),
    controls,
    releaseModels.length && !state.marketModel ? releaseCataloguePanel(app.focus) : null,
    stats, statusNotice("models"),
    el("div", { class: "grid" }, rankPanel(leaderboard, mode, apiDate, companyLabel, statusNotice(mode === "api" ? "usage_api" : "usage_public")), distribution(filteredModels)),
    usageTrend, priceTrend,
  ];
}

function priceHistory(ctx, model) {
  const histories = ctx.app.history.days.filter(day => day.price_path).slice(-90);
  if (!histories.length) return message("暂无本地价格快照。");
  if (ctx.state.priceHistory?.id !== model.id) {
    ctx.loadPriceHistory(model.id, histories);
    return message("正在读取价格快照…");
  }
  const { rows, failures } = ctx.state.priceHistory;
  if (!rows) return message("正在读取价格快照…");
  if (!rows.length) return message("历史快照中暂无该模型的报价记录。", Boolean(failures));
  const dateMap = new Map(rows.map(entry => [entry.date, entry.row]));
  const dates = histories.map(entry => entry.date);
  return [
    failures ? message(`${failures} 个快照暂不可读。`, true) : null,
    chartLine("本地模型报价采集趋势", dates, [
      { name: "输入", type: "line", connectNulls: false, data: dates.map(day => dateMap.get(day)?.input_usd_per_million ?? null) },
      { name: "输出", type: "line", connectNulls: false, data: dates.map(day => dateMap.get(day)?.output_usd_per_million ?? null) },
    ], "USD / 百万 Token"),
    table(["UTC 快照日", "采集时间", "输入", "输出", "来源"], rows.toReversed().map(({ date, row }) =>
      [date, time(row.collected_at), price(row.input_usd_per_million), price(row.output_usd_per_million), link(row.platform, row.source_url)]),
    "本地价格历史"),
  ];
}
