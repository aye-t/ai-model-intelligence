import { csv, download, el, heading, json, link, message, mountCharts, number, panel, select, table, time } from "./ui.js";
import { marketView } from "./market.js?v=2";
import { modelsView } from "./models.js?v=2";
import { communityView, researchView } from "./research.js";
import { focusView } from "./focus.js?v=2";

const labels = {
  models: "OpenRouter 模型目录",
  usage_public: "OpenRouter 公开榜单",
  usage_api: "OpenRouter 日用量 API",
  huggingface: "Hugging Face 模型",
  hackernews: "Hacker News 搜索",
  github: "GitHub REST",
};
const stateLabels = { ok: "已同步", stale: "保留上次成功数据", unavailable: "不可用" };
const exports = { models: "模型目录", usage: "Token 用量", ecosystem: "模型生态", community: "开发者讨论", events: "GitHub 事件", sync_status: "同步状态", history: "历史快照索引" };
const pages = { research: focusView, community: communityView, data: dataView, market: marketView, models: modelsView, analysis: researchView };
const main = document.querySelector("#main");
let app;
let state;
const titleState = { running: false, autoload: true, error: null, values: new Map() };
const priceFiles = new Map();
const activePage = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : "research";

function companyLabel(id) {
  const company = app.companies.find(item => item.id === id);
  return company?.name_zh;
}

function companySelect(label, id, value, change, all = false) {
  return select(label, id, [...(all ? [["", "全部厂商"]] : []), ...app.companies.map(company => [
    company.id, company.name_zh === company.name_en ? company.name_zh : `${company.name_zh} / ${company.name_en}`,
  ])], value, change);
}

function statusNotice(source, company) {
  const statuses = Object.values(app.status.sources).filter(x => x.source === source && (!company || x.company_id === company));
  if (!statuses.length) return message(company ? "此厂商暂未配置已核实的来源。" : "此来源尚无采集记录。");
  if (statuses.every(x => x.status === "ok")) return null;
  const failed = statuses.filter(x => x.status !== "ok");
  return el("div", { class: "message warning" },
    el("strong", {}, `${labels[source]} · ${failed.length} / ${statuses.length} 个同步项需关注`),
    el("ul", { class: "list small" }, failed.map(x => el("li", {},
      `${x.scope === "all" ? "" : x.scope + " · "}${stateLabels[x.status]} · ${x.error} · 上次成功 ${time(x.last_success_at)}`))));
}

function render() {
  if (!app) return;
  const page = activePage();
  const focused = document.activeElement;
  const focusedId = main.contains(focused) && focused.id;
  for (const anchor of document.querySelectorAll("[data-page]")) {
    if (anchor.dataset.page === page) anchor.setAttribute("aria-current", "page");
    else anchor.removeAttribute("aria-current");
  }
  main.replaceChildren(...pages[page]({ app, state, companyLabel, companySelect, statusNotice, render,
    loadPriceHistory, titleState, fetchTitles }).filter(Boolean));
  mountCharts();
  if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
}

async function loadPriceHistory(id, days) {
  const pending = { id };
  state.priceHistory = pending;
  let failures = 0;
  const rows = [];
  // Bound concurrent reads when a long archive has accumulated.
  for (let i = 0; i < days.length && state.priceHistory === pending; i += 6) {
    await Promise.all(days.slice(i, i + 6).map(async day => {
      if (!priceFiles.has(day.price_path)) {
        priceFiles.set(day.price_path, json(`./data/${day.price_path}`).catch(error => {
          priceFiles.delete(day.price_path);
          throw error;
        }));
      }
      try {
        const snapshot = await priceFiles.get(day.price_path);
        const row = snapshot.records.find(record => record.id === id);
        if (row) rows.push({ date: day.date, row });
      } catch {
        failures++;
      }
    }));
  }
  if (state.priceHistory !== pending) return;
  pending.rows = rows.sort((a, b) => a.date.localeCompare(b.date));
  pending.failures = failures;
  if (activePage() === "market") render();
}

async function fetchTitles(company, rows) {
  if (titleState.running || state.communityCompany !== company || activePage() !== "community") return;
  titleState.autoload = false;
  titleState.running = true;
  titleState.error = null;
  render();
  const tasks = new Map();
  for (const row of rows) {
    // A deduplicated story can belong to multiple scopes. Its stored query led to this ID.
    const url = new URL(row.api_url);
    url.searchParams.set("attributesToRetrieve", "title,objectID");
    tasks.set(url.href, url);
  }
  let failures = 0;
  for (const url of tasks.values()) {
    try {
      const payload = await json(url);
      for (const hit of payload.hits) {
        if (hit.title && typeof hit.title === "string") titleState.values.set(String(hit.objectID), hit.title);
      }
    } catch {
      failures++;
    }
  }
  const missing = rows.filter(row => !titleState.values.has(row.id)).length;
  titleState.running = false;
  if (state.communityCompany === company) {
    titleState.error = failures ? `${failures} 个标题请求失败，仍可打开原帖。`
      : missing ? `${missing} 个标题暂未在索引中返回，仍可打开原帖。` : null;
  }
  if (activePage() === "community") render();
}

function dataView({ app, state, render }) {
  const sourceEntries = Object.entries(app.status.sources).filter(([, row]) => !row.company_id || row.company_id === app.focus.company_id);
  const sources = sourceEntries.map(([, row]) => row);
  const selected = sources.filter(row => !state.sourceFilter || row.source === state.sourceFilter);
  const scopedStatus = { ...app.status, sources: Object.fromEntries(sourceEntries) };
  const payload = state.exportDataset === "sync_status" ? scopedStatus : state.exportDataset === "history" ? app.history : app.datasets[state.exportDataset];
  const rows = state.exportDataset === "sync_status" ? sources : state.exportDataset === "history" ? app.history.days : payload.records;
  const sourceRows = selected.map(row => [
    el("div", { class: "narrow-cell" }, link(labels[row.source], row.source_url), el("small", {}, row.scope === "all" ? "全部" : row.scope)),
    el("span", { class: `badge ${row.status}` }, stateLabels[row.status]),
    time(row.attempted_at), time(row.last_success_at), number(row.count), row.error ?? "—",
  ]);
  return [
    heading("数据来源", "查看研究厂商和全局数据源的同步状态，下载原始采集记录。"),
    panel("同步状态", el("p", { class: "small" }, `最近同步 ${time(app.status.updated_at)}。记录数为保存的查询范围内样本。同一讨论可命中多个范围。`),
      el("div", { class: "controls details" }, select("数据源", "source-filter", [["", "全部数据源"], ...Object.entries(labels)],
        state.sourceFilter, value => { state.sourceFilter = value; render(); })),
      table(["平台 / 查询范围", "状态", "最近尝试", "上次成功", "保存记录", "失败原因"], sourceRows, "数据源同步状态")),
    panel("数据导出", el("p", { class: "small" }, `选择数据集。当前 ${number(rows.length)} 条。CSV 的空单元格对应缺失字段，JSON 保留原始字段类型。`),
      el("div", { class: "controls details" }, select("数据集", "export-dataset", Object.entries(exports), state.exportDataset,
        value => { state.exportDataset = value; render(); }),
      el("button", { type: "button", disabled: !rows.length, onclick: () => download(`${state.exportDataset}.csv`, csv(rows), "text/csv;charset=utf-8") }, "导出 CSV"),
      el("button", { type: "button", onclick: () => download(`${state.exportDataset}.json`, JSON.stringify(payload, null, 2) + "\n", "application/json") }, "导出 JSON"))),
    panel("历史快照", el("p", { class: "small" }, "按 UTC 日保存每个同步项当天首次成功的快照。目录快照保存历史报价，日用量保留官方统计日。"),
      app.history.days.length ? table(["UTC 快照日", "数据文件", "下载"], app.history.days.toReversed().slice(0, 15).map(day => [
        day.date, number(day.files.length), el("details", {}, el("summary", {}, "查看快照文件"),
          el("ul", { class: "list small" }, day.files.map(path => el("li", {},
            el("a", { href: `./data/${path}`, download: path.split("/").at(-1) }, path.split("/").at(-1)))))),
      ]), "历史快照最近十五天") : message("暂无已持久化的历史快照。")),
  ];
}

async function start() {
  try {
    const keys = ["models", "usage", "ecosystem", "community", "events"];
    const [config, focus, status, history, ...payloads] = await Promise.all([
      json("./config/companies.json"), json("./config/research-focus.json"), json("./data/sync_status.json"), json("./data/history/index.json"),
      ...keys.map(key => json(`./data/${key}.json`)),
    ]);
    const datasets = Object.fromEntries(keys.map((key, i) => [key, payloads[i]]));
    app = { ...config, focus, status, history, datasets, ...Object.fromEntries(keys.map(key => [key, datasets[key].records])) };
    const defaultId = config.default_company_id;
    const initial = app.companies.find(item => item.id === defaultId);
    state = { marketCompany: "", marketModel: "", usageMode: app.usage.some(row => row.kind === "usage_public") ? "public" : "api",
      modelsCompany: "", modelQuery: "", modelPage: 0, modelSort: "name", compared: new Set(),
      communityCompany: focus.company_id, communitySort: "points", communityLimit: 12, topic: "",
      researchCompany: defaultId, competitors: new Set(initial.competitors), sourceFilter: "", exportDataset: "sync_status" };
    document.querySelector("#freshness").textContent = `最近同步 ${time(status.updated_at)}`;
    render();
  } catch (error) {
    main.replaceChildren(heading("数据加载失败", "请检查站点发布文件或本地服务。"), message(error.message, true),
      el("button", { type: "button", onclick: start }, "重新加载"));
  } finally {
    main.setAttribute("aria-busy", "false");
  }
}

window.addEventListener("hashchange", () => {
  if (location.hash === "#main") return;
  render();
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
});
start();
