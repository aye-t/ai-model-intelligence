export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

export function link(label, href) {
  if (!href) return label;
  const url = new URL(href);
  if (url.protocol !== "https:") return label;
  return el("a", { href: url.href, target: "_blank", rel: "noopener noreferrer" }, label);
}

export const unknown = "未知";
export const number = value => value == null ? unknown : Number(value).toLocaleString("zh-CN");
export const exactInteger = value => value == null ? unknown : BigInt(value).toLocaleString("zh-CN");
export const price = value => value == null ? unknown : new Intl.NumberFormat("en-US", { maximumSignificantDigits: 8 }).format(Number(value));
const localDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
export const time = value => value ? localDate.format(new Date(value)) : "暂无";
export const message = (text, warning = false) => el("p", { class: warning ? "message warning" : "message" }, text);

export function select(label, id, entries, selected, change) {
  const node = el("select", { id, onchange: event => change(event.target.value) },
    entries.map(([value, name]) => el("option", { value }, name)));
  node.value = selected;
  return el("label", { class: "field", for: id }, label, node);
}

export function heading(title, description, controls) {
  return el("div", { class: "heading" }, el("div", {}, el("h1", {}, title), el("p", {}, description)), controls);
}

export const panel = (title, ...children) => el("section", { class: "panel" }, el("h2", {}, title), children);
export const tags = labels => el("div", { class: "tags" }, labels.map(text => el("span", { class: "tag" }, text)));
export const list = items => el("ul", { class: "list" }, items.map(item => el("li", {}, item)));

export function table(headers, rows, label) {
  return el("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": label },
    el("table", { "aria-label": label }, el("thead", {}, el("tr", {},
      headers.map(header => el("th", { scope: "col" }, header)))),
    el("tbody", {}, rows.map(cells => el("tr", {}, cells.map(cell => el("td", {}, cell)))))));
}

export const chartTasks = [];

export function chart(label, option, short = false) {
  const node = el("div", { class: short ? "chart short" : "chart", role: "img", "aria-label": label });
  chartTasks.push([node, option]);
  return node;
}

let instances = [];
const colors = ["#087b71", "#355ec4", "#ab5523", "#96529d", "#46667a", "#839332"];

export function mountCharts() {
  for (const [instance, resize] of instances) {
    resize.disconnect();
    instance.dispose();
  }
  instances = [];
  for (const [node, option] of chartTasks.splice(0)) {
    if (!node.isConnected) continue;
    if (!globalThis.echarts) {
      node.removeAttribute("role");
      node.replaceChildren(message("图表组件未加载，表格仍可查看。", true));
      continue;
    }
    const instance = globalThis.echarts.init(node, null, { renderer: "canvas" });
    instance.setOption({
      animation: false,
      textStyle: { fontFamily: "system-ui, sans-serif", color: "#425a6b" },
      color: colors,
      tooltip: { trigger: "axis", renderMode: "richText", confine: true },
      ...option,
    });
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(node);
    instances.push([instance, resize]);
  }
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = el("a", { href: url, download: name });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function csv(rows) {
  const keys = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const cell = value => {
    let text = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
    if (typeof value === "string" && /^\s*[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + [keys.map(cell).join(","), ...rows.map(row => keys.map(key => cell(row[key])).join(","))].join("\r\n") + "\r\n";
}

export async function json(path) {
  const response = await fetch(path, { cache: "no-cache", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
