import { el, heading, link, message, number, panel, price, select, table, tags, time, unknown } from "./ui.js";
import { releaseCataloguePanel } from "./focus.js?v=2";

function dataList(values) {
  return values?.length ? tags(values) : values == null ? unknown : "无列出项";
}

function comparePanel(ctx, byId, hfById) {
  const { state, render, companyLabel } = ctx;
  const selected = [...state.compared].map(id => byId.get(id)).filter(Boolean);
  const labels = selected.map(model => model.name);
  const linked = selected.map(model => hfById.get(model.hf_model_id));
  const rows = [
    ["厂商", ...selected.map(model => companyLabel(model.company_id) ?? model.author ?? unknown)],
    ["输入 USD / 百万 Token", ...selected.map(model => price(model.input_usd_per_million))],
    ["输出 USD / 百万 Token", ...selected.map(model => price(model.output_usd_per_million))],
    ["上下文 / Token", ...selected.map(model => number(model.context_tokens))],
    ["最大输出 / Token", ...selected.map(model => number(model.max_output_tokens))],
    ["输入模态", ...selected.map(model => dataList(model.input_modalities))],
    ["输出模态", ...selected.map(model => dataList(model.output_modalities))],
    ["支持参数", ...selected.map(model => dataList(model.supported_parameters))],
    ["HF 近 30 天下载", ...linked.map(model => number(model?.downloads_30d))],
    ["HF 点赞", ...linked.map(model => number(model?.likes))],
    ["数据来源", ...selected.map((model, i) => el("div", {},
      link(model.platform, model.source_url), el("small", {}, time(model.collected_at)),
      linked[i] ? el("small", {}, link(linked[i].platform, linked[i].source_url), " · ", time(linked[i].collected_at)) : null))],
  ];
  return panel("横向对比",
    el("p", { class: "small" }, "从目录中勾选最多 4 个模型。Hugging Face 指标仅在目录提供的仓库 ID 与采集结果精确一致时展示。"),
    selected.length ? [
      el("div", { class: "actions details" }, selected.map(model => el("button", {
        type: "button", "aria-label": `移除 ${model.name}`, onclick: () => { state.compared.delete(model.id); render(); },
      }, `移除 ${model.name}`)), el("button", { type: "button", onclick: () => { state.compared.clear(); render(); } }, "清空对比")),
      table(["指标", ...labels], rows, "模型横向对比表"),
    ] : message("尚未选择模型。"));
}

export function modelsView(ctx) {
  const { app, state, companySelect, companyLabel, statusNotice, render } = ctx;
  const hfRows = app.ecosystem.filter(row => !state.modelsCompany || row.company_id === state.modelsCompany);
  const hfById = new Map(app.ecosystem.map(row => [row.id, row]));
  const modelsById = new Map(app.models.map(row => [row.id, row]));
  const results = el("div", { id: "model-results", "aria-live": "polite" });
  const releaseResults = el("div", { "aria-live": "polite" });
  const showReleases = state.modelsCompany === app.focus.company_id;
  const search = el("input", { id: "model-query", type: "search", value: state.modelQuery,
    placeholder: "名称、模型 ID 或能力", oninput: event => {
      state.modelQuery = event.target.value;
      state.modelPage = 0;
      fill();
    } });
  const controls = el("div", { class: "controls" },
    companySelect("目录厂商", "models-company", state.modelsCompany, value => { state.modelsCompany = value; state.modelPage = 0; render(); }, true),
    el("label", { class: "field", for: "model-query" }, "搜索目录", search),
    select("排序", "models-sort", [["name", "名称"], ["input", "输入价从低到高"], ["output", "输出价从低到高"], ["context", "上下文从大到小"]],
      state.modelSort, value => { state.modelSort = value; state.modelPage = 0; fill(); }));
  const compare = el("div", {}, comparePanel(ctx, modelsById, hfById));
  function fill() {
    const needle = state.modelQuery.trim().toLowerCase();
    if (showReleases) {
      const matchingReleases = app.focus.models.filter(model =>
        [model.name, model.spec, model.position, model.access].some(text => text.toLowerCase().includes(needle)));
      releaseResults.replaceChildren(releaseCataloguePanel(app.focus, matchingReleases));
    }
    const models = app.models.filter(m => (!state.modelsCompany || state.modelsCompany === m.company_id) &&
      (!needle || [m.id, m.name, ...m.supported_parameters ?? [], ...m.input_modalities ?? [], ...m.output_modalities ?? []]
        .some(text => text.toLowerCase().includes(needle))));
    const sortKey = { input: "input_usd_per_million", output: "output_usd_per_million", context: "context_tokens" }[state.modelSort];
    models.sort((a, b) => {
      if (!sortKey) return a.name.localeCompare(b.name);
      const av = a[sortKey] ?? (state.modelSort === "context" ? -1 : Infinity);
      const bv = b[sortKey] ?? (state.modelSort === "context" ? -1 : Infinity);
      return (state.modelSort === "context" ? Number(bv) - Number(av) : Number(av) - Number(bv)) || a.name.localeCompare(b.name);
    });
    const pageSize = 25;
    const pages = Math.max(1, Math.ceil(models.length / pageSize));
    const page = Math.min(state.modelPage, pages - 1);
    const rows = models.slice(page * pageSize, (page + 1) * pageSize).map(item => {
      const hf = hfById.get(item.hf_model_id);
      const chosen = state.compared.has(item.id);
      return [
        el("input", { type: "checkbox", checked: chosen, disabled: !chosen && state.compared.size >= 4,
          "aria-label": `对比 ${item.name}`, onchange: event => {
            if (event.target.checked) state.compared.add(item.id);
            else state.compared.delete(item.id);
            for (const box of results.querySelectorAll('input[type="checkbox"]')) {
              box.disabled = !box.checked && state.compared.size >= 4;
            }
            compare.replaceChildren(comparePanel(ctx, modelsById, hfById));
          } }),
        el("div", { class: "narrow-cell" }, link(item.name, item.source_url),
          el("small", {}, item.id), el("small", {}, companyLabel(item.company_id) ?? "未映射厂商", " · ", time(item.collected_at))),
        price(item.input_usd_per_million), price(item.output_usd_per_million), number(item.context_tokens),
        dataList(item.input_modalities), dataList(item.output_modalities),
        item.supported_parameters?.length ? el("details", {}, el("summary", {}, `${item.supported_parameters.length} 项`),
          dataList(item.supported_parameters)) : dataList(item.supported_parameters),
        hf ? link(number(hf.downloads_30d), hf.source_url) : unknown, number(hf?.likes),
      ];
    });
    results.replaceChildren(el("p", { class: "small" }, `匹配 ${number(models.length)} 个目录条目。`),
      rows.length ? table(["对比", "模型 / 来源", "输入价", "输出价", "上下文", "输入模态", "输出模态", "支持参数", "HF 近 30 天下载", "HF 点赞"],
        rows, "OpenRouter 模型目录") : message("当前范围暂无匹配的 OpenRouter 模型。"),
      pages > 1 ? el("div", { class: "pager" },
        el("button", { type: "button", disabled: page === 0, onclick: () => { state.modelPage = page - 1; fill(); } }, "上一页"),
        el("span", { class: "small" }, `第 ${page + 1} / ${pages} 页`),
        el("button", { type: "button", disabled: page === pages - 1, onclick: () => { state.modelPage = page + 1; fill(); } }, "下一页")) : "");
  }
  fill();
  return [
    heading("模型竞争力", "比较公开目录报价、上下文、模态与开发生态。"),
    controls,
    showReleases ? releaseResults : null,
    panel("OpenRouter 模型目录", el("p", { class: "small" }, "价格为 USD / 百万 Token，上下文单位为 Token。条目包含模型变体。"),
      statusNotice("models"), results),
    compare,
    panel("Hugging Face 模型仓库", el("p", { class: "small" }, "每个账号最多 40 个公开模型仓库。下载量按 Hub 近 30 天事件计数。"),
      statusNotice("huggingface", state.modelsCompany),
      hfRows.length ? table(["模型 / 来源", "厂商", "近 30 天下载", "点赞", "任务 / 标签"],
        [...hfRows].sort((a, b) => (b.downloads_30d ?? -1) - (a.downloads_30d ?? -1)).map(row => [
          el("div", { class: "narrow-cell" }, link(row.id, row.source_url), el("small", {}, time(row.collected_at))),
          companyLabel(row.company_id) ?? unknown, number(row.downloads_30d), number(row.likes),
          el("details", {}, el("summary", {}, row.pipeline_tag ?? `${row.tags?.length ?? 0} 个标签`), dataList(row.tags)),
        ]), "Hugging Face 下载与点赞") : message("当前范围没有已采集的 Hugging Face 模型记录。")),
  ];
}
