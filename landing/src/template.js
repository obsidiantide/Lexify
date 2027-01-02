// Turns the parsed page template into Preact nodes.
// Template syntax: {{path}} holes, <sc-for list="{{x}}" as="i">, <sc-if value="{{x}}">.
import { h } from "preact";

const HOLE = /\{\{\s*([\w.]+)\s*\}\}/g;
const get = (path, scope) => path.split(".").reduce((value, key) => (value == null ? value : value[key]), scope);
const whole = (text) => /^\{\{\s*([\w.]+)\s*\}\}$/.exec(text);

function resolve(text, scope) {
  const match = whole(text);
  if (match) return get(match[1], scope);
  return text.replace(HOLE, (_, path) => get(path, scope));
}

export function renderTemplate(nodes, scope) {
  const out = [];
  for (const node of nodes) {
    if (typeof node === "string") {
      out.push(resolve(node, scope));
    } else {
      const [tag, attrs, children] = node;
      if (tag === "sc-for") {
        for (const item of resolve(attrs.list, scope)) out.push(...renderTemplate(children, { ...scope, [attrs.as]: item }));
      } else if (tag === "sc-if") {
        // Keep the slot so siblings don't shift when a branch appears.
        out.push(resolve(attrs.value, scope) ? h("div", { key: attrs.value }, renderTemplate(children, scope)) : null);
      } else {
        const props = {};
        for (const name in attrs) props[name] = resolve(attrs[name], scope);
        out.push(h(tag, props, renderTemplate(children, scope)));
      }
    }
  }
  return out;
}
