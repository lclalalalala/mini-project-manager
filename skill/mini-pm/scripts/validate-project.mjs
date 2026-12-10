#!/usr/bin/env node
// Generated from src/cli/validate-project.ts and src/model/validate-document.ts.
// Do not edit by hand. Run `npm run validator:build` instead.
import { readFile as e } from "node:fs/promises";
import { resolve as t } from "node:path";
import { z as n } from "zod";
// src/model/date.ts
var r = 864e5;
function i(e) {
	if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(e)) return null;
	let [t, n, r] = e.split("-").map(Number), i = new Date(t, n - 1, r);
	return i.getFullYear() !== t || i.getMonth() !== n - 1 || i.getDate() !== r ? null : i;
}
function a(e) {
	return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, "0")}-${String(e.getDate()).padStart(2, "0")}`;
}
function o(e, t) {
	let n = i(e);
	return n ? (n.setDate(n.getDate() + t), a(n)) : e;
}
function s(e, t) {
	return o(e, Math.max(1, Math.trunc(t)) - 1);
}
function c(e, t) {
	let n = i(e), a = i(t);
	return !n || !a ? 0 : Math.round((l(a) - l(n)) / r) + 1;
}
function l(e) {
	return Date.UTC(e.getFullYear(), e.getMonth(), e.getDate());
}
// src/types.ts
var u = [
	"todo",
	"doing",
	"blocked",
	"done"
], d = [
	"task",
	"summary",
	"milestone"
], f = [
	"FS",
	"SS",
	"FF",
	"SF"
], p = ["calendar", "working"], m = [
	"P0",
	"P1",
	"P2",
	"P3"
];
// src/model/graph.ts
function h(e) {
	let t = [], n = /* @__PURE__ */ new Map(), r = /* @__PURE__ */ new Set();
	for (let i of e.tasks) n.has(i.id) && t.push({
		code: "duplicate-id",
		taskId: i.id,
		message: `任务 ID 重复：${i.id}`
	}), n.set(i.id, i), i.key && (r.has(i.key) && t.push({
		code: "duplicate-key",
		taskId: i.id,
		message: `任务 key 重复：${i.key}`
	}), r.add(i.key)), i.title.trim() || t.push({
		code: "empty-title",
		taskId: i.id,
		message: `任务 ${i.id} 缺少标题`
	}), u.includes(i.status) || t.push({
		code: "status",
		taskId: i.id,
		message: `任务 ${i.id} 的状态无效`
	}), d.includes(i.type) || t.push({
		code: "type",
		taskId: i.id,
		message: `任务 ${i.id} 的类型无效`
	}), i.priority && !m.includes(i.priority) && t.push({
		code: "priority",
		taskId: i.id,
		message: `任务 ${i.id} 的优先级无效`
	}), i.assignee && i.assignee.length > 80 && t.push({
		code: "assignee",
		taskId: i.id,
		message: `任务 ${i.id} 的负责人名称过长`
	}), g(i, t);
	for (let r of e.tasks) {
		if (r.parentId !== null) {
			let e = n.get(r.parentId);
			e ? e.id === r.id && t.push({
				code: "self-parent",
				taskId: r.id,
				message: `任务 ${r.title} 不能以自身为父任务`
			}) : t.push({
				code: "missing-parent",
				taskId: r.id,
				message: `任务 ${r.title} 的父任务不存在`
			});
		}
		for (let e of r.dependsOn) {
			let i = n.get(e.taskId);
			i ? i.id === r.id && t.push({
				code: "self-dependency",
				taskId: r.id,
				message: `任务 ${r.title} 不能依赖自身`
			}) : t.push({
				code: "missing-dependency",
				taskId: r.id,
				message: `任务 ${r.title} 依赖的任务不存在：${e.taskId}`
			}), f.includes(e.type) || t.push({
				code: "dependency-type",
				taskId: r.id,
				message: `任务 ${r.title} 的依赖类型无效`
			}), e.lagUnit && !p.includes(e.lagUnit) && t.push({
				code: "lag-unit",
				taskId: r.id,
				message: `任务 ${r.title} 的 lag 单位无效`
			}), e.lagDays !== void 0 && !Number.isFinite(e.lagDays) && t.push({
				code: "lag-days",
				taskId: r.id,
				message: `任务 ${r.title} 的 lagDays 无效`
			});
		}
		let e = /* @__PURE__ */ new Set();
		for (let n of r.dependsOn) {
			let i = `${n.taskId}:${n.type}`;
			e.has(i) && t.push({
				code: "duplicate-dependency",
				taskId: r.id,
				message: `任务 ${r.title} 存在重复依赖：${i}`
			}), e.add(i);
		}
	}
	return _(e, n, t), v(e, n, t), t;
}
function g(e, t) {
	e.type !== "summary" && (e.start || t.push({
		code: "missing-start",
		taskId: e.id,
		message: `任务 ${e.title} 缺少开始日期`
	}), e.type === "task" && !e.end && !e.durationDays && t.push({
		code: "missing-end",
		taskId: e.id,
		message: `任务 ${e.title} 缺少结束日期或工期`
	})), e.start && !i(e.start) && t.push({
		code: "invalid-start",
		taskId: e.id,
		message: `任务 ${e.title} 的开始日期无效`
	}), e.end && !i(e.end) && t.push({
		code: "invalid-end",
		taskId: e.id,
		message: `任务 ${e.title} 的结束日期无效`
	}), e.start && e.end && i(e.start) && i(e.end) && (c(e.start, e.end) < 1 && t.push({
		code: "date-range",
		taskId: e.id,
		message: `任务 ${e.title} 的结束日期早于开始日期`
	}), e.type === "milestone" && e.start !== e.end && t.push({
		code: "milestone-range",
		taskId: e.id,
		message: `里程碑 ${e.title} 的结束日期必须等于开始日期`
	})), e.type === "milestone" && e.start && !e.end && t.push({
		code: "milestone-end",
		taskId: e.id,
		message: `里程碑 ${e.title} 缺少结束日期`
	}), e.durationDays !== void 0 && (!Number.isFinite(e.durationDays) || e.durationDays < 1) && t.push({
		code: "duration",
		taskId: e.id,
		message: `任务 ${e.title} 的工期必须至少为 1 天`
	});
}
function _(e, t, n) {
	let r = /* @__PURE__ */ new Map(), i = (e) => {
		if (r.get(e) === "visiting") return !0;
		if (r.get(e) === "done") return !1;
		r.set(e, "visiting");
		let n = t.get(e);
		return n?.parentId && i(n.parentId) ? !0 : (r.set(e, "done"), !1);
	};
	for (let t of e.tasks) if (i(t.id)) {
		n.push({
			code: "parent-cycle",
			taskId: t.id,
			message: `任务 ${t.title} 的父级关系形成循环`
		});
		break;
	}
}
function v(e, t, n) {
	let r = /* @__PURE__ */ new Map(), i = !1, a = (e) => {
		if (r.get(e) === "visiting") return !0;
		if (r.get(e) === "done") return !1;
		r.set(e, "visiting");
		let n = t.get(e);
		for (let e of n?.dependsOn ?? []) if (a(e.taskId)) return !0;
		return r.set(e, "done"), !1;
	};
	for (let t of e.tasks) a(t.id) && !i && (i = !0, n.push({
		code: "dependency-cycle",
		taskId: t.id,
		message: `任务 ${t.title} 的依赖关系形成循环`
	}));
}
// src/model/summary.ts
function y(e) {
	if (e.type === "milestone") return 1;
	if (e.durationDays && e.durationDays > 0) return e.durationDays;
	if (e.start && e.end) {
		let t = c(e.start, e.end);
		return t > 0 ? t : 1;
	}
	return 1;
}
function b(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e.tasks) {
		if (!n.parentId) continue;
		let e = t.get(n.parentId) ?? [];
		e.push(n), t.set(n.parentId, e);
	}
	let n = /* @__PURE__ */ new Set(), r = /* @__PURE__ */ new Set(), i = (e) => {
		if (e.type !== "summary" || r.has(e.id)) return {
			start: e.start,
			end: e.end,
			progress: e.progress,
			weight: y(e)
		};
		if (n.has(e.id)) return {
			progress: e.progress,
			weight: 1
		};
		n.add(e.id);
		let a = t.get(e.id) ?? [], o, s, c = 0, l = 0;
		for (let e of a) {
			let t = i(e);
			t.start && (!o || t.start < o) && (o = t.start), t.end && (!s || t.end > s) && (s = t.end), t.weight > 0 && (c += t.progress * t.weight, l += t.weight);
		}
		return n.delete(e.id), r.add(e.id), e.start = o, e.end = s, e.progress = l > 0 ? Math.round(c / l) : 0, delete e.durationDays, {
			start: o,
			end: s,
			progress: e.progress,
			weight: y(e)
		};
	};
	for (let t of e.tasks) t.type !== "summary" && t.parentId || i(t);
	for (let t of e.tasks) t.type === "summary" && !r.has(t.id) && i(t);
}
// src/model/normalize.ts
function x(e) {
	let t = structuredClone(e);
	for (let e of t.tasks) if (e.title = e.title.trim(), e.assignee = e.assignee?.trim() || void 0, e.tags = e.tags?.map((e) => e.trim()).filter(Boolean), e.type !== "summary") {
		if (e.type === "milestone" && e.start) e.end = e.start, e.durationDays = 1;
		else if (e.start && e.end) {
			let t = c(e.start, e.end);
			t > 0 && (e.durationDays = t);
		} else e.start && e.durationDays && (e.end = s(e.start, e.durationDays));
	}
	return b(t), t;
}
// src/model/validation.ts
function S(e) {
	return e.issues.map((e) => ({
		code: "schema",
		message: `${e.path.length ? e.path.join(".") + "：" : ""}${e.message}`
	}));
}
// src/model/validate-document.ts
var C = n.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须是 YYYY-MM-DD"), w = n.object({
	taskId: n.string().min(1),
	type: n.enum([
		"FS",
		"SS",
		"FF",
		"SF"
	]),
	lagDays: n.number().finite().optional(),
	lagUnit: n.enum(["calendar", "working"]).optional()
}).passthrough(), T = n.object({
	id: n.string().min(1),
	key: n.string().optional(),
	title: n.string(),
	type: n.enum([
		"task",
		"summary",
		"milestone"
	]),
	parentId: n.string().nullable(),
	order: n.number().finite(),
	status: n.enum([
		"todo",
		"doing",
		"blocked",
		"done"
	]),
	progress: n.number().int().min(0).max(100),
	start: C.optional(),
	end: C.optional(),
	durationDays: n.number().int().min(1).optional(),
	dependsOn: n.array(w),
	priority: n.enum([
		"P0",
		"P1",
		"P2",
		"P3"
	]).optional(),
	assignee: n.string().max(80).optional(),
	notes: n.string().optional(),
	tags: n.array(n.string()).optional()
}).passthrough(), E = n.object({
	id: n.string().min(1),
	title: n.string().min(1),
	timezone: n.string().min(1)
}).passthrough(), D = n.object({
	schemaVersion: n.literal("1.0.0"),
	revision: n.number().int().min(0),
	updatedAt: n.string().min(1),
	project: E,
	tasks: n.array(T),
	extensions: n.record(n.string(), n.unknown()).optional()
}).passthrough();
function O(e) {
	let t = [], n = [];
	j(e, n), A(e, t);
	let r = D.safeParse(e);
	if (!r.success) return t.push(...S(r.error)), {
		ok: !1,
		errors: t,
		warnings: n
	};
	let i = r.data;
	k(i, t);
	let a = x(i);
	return t.push(...h(a)), t.length ? {
		ok: !1,
		errors: t,
		warnings: n
	} : {
		ok: !0,
		document: a,
		errors: t,
		warnings: n
	};
}
function k(e, t) {
	for (let n of e.tasks) n.type === "milestone" && (n.end ? (i(n.end) || t.push({
		code: "invalid-end",
		taskId: n.id,
		message: `任务 ${n.title} 的结束日期无效`
	}), n.start && n.start !== n.end && t.push({
		code: "milestone-range",
		taskId: n.id,
		message: `里程碑 ${n.title} 的结束日期必须等于开始日期`
	})) : t.push({
		code: "milestone-end",
		taskId: n.id,
		message: `里程碑 ${n.title} 缺少结束日期`
	}));
}
function A(e, t) {
	N(e) && typeof e.updatedAt == "string" && e.updatedAt.trim() && Number.isNaN(Date.parse(e.updatedAt)) && t.push({
		code: "updated-at-format",
		message: "updatedAt is not parseable as a date."
	});
}
function j(e, t) {
	N(e) && Array.isArray(e.tasks) && e.tasks.forEach((e, n) => {
		if (!N(e)) return;
		let r = `tasks[${n}]`, a = typeof e.id == "string" && e.id ? e.id : r;
		if (e.type === "summary" && (e.start !== void 0 || e.end !== void 0 || e.durationDays !== void 0) && M(t, "summary-derived", `${r} has date fields; the browser recalculates summaries.`, a), e.type !== "summary" && typeof e.start == "string" && typeof e.end == "string" && i(e.start) && i(e.end) && typeof e.durationDays == "number") {
			let n = c(e.start, e.end);
			e.durationDays !== n && M(t, "duration-mismatch", `${r}.durationDays is ${e.durationDays}, but the date range is ${n} days.`, a);
		}
		e.type === "milestone" && typeof e.durationDays == "number" && e.durationDays !== 1 && M(t, "milestone-duration", `${r}.durationDays should be 1.`, a);
	});
}
function M(e, t, n, r) {
	e.push({
		code: t,
		message: n,
		...r ? { taskId: r } : {}
	});
}
function N(e) {
	return !!e && typeof e == "object" && !Array.isArray(e);
}
// src/cli/validate-project.ts
var P = process.argv.slice(2), F = P.includes("--json"), I = P.includes("--quiet"), L = P.find((e) => !e.startsWith("-"));
L || (console.error("Usage: node scripts/validate-project.mjs <project-data.json> [--json] [--quiet]"), process.exit(1));
var R = t(L), z = [], B = [];
try {
	let t = await e(R, "utf8"), n;
	try {
		n = JSON.parse(t);
	} catch (e) {
		let t = e instanceof SyntaxError ? `Invalid JSON: ${e.message}` : String(e);
		z.push({
			code: "read-error",
			message: t
		});
	}
	if (!z.length) {
		let e = O(n);
		z = e.errors, B = e.warnings;
	}
} catch (e) {
	let t = e instanceof SyntaxError ? `Invalid JSON: ${e.message}` : String(e);
	z.push({
		code: "read-error",
		message: t
	});
}
V();
function V() {
	let e = {
		ok: z.length === 0,
		file: R,
		errors: z,
		warnings: B
	};
	if (F) console.log(JSON.stringify(e, null, 2));
	else if (!I || !e.ok) {
		e.ok && console.log(`OK: ${e.file}`);
		for (let e of B) console.log(`WARN [${e.code}] ${e.message}`);
		for (let e of z) console.error(`ERROR [${e.code}] ${e.message}`);
		z.length ? console.error(`Validation failed: ${z.length} error(s), ${B.length} warning(s).`) : console.log(`Validation passed with ${B.length} warning(s).`);
	}
	process.exitCode = +!e.ok;
}
export {};
