import { inboxPlugin } from "../plugin.ts";

export const messages = inboxPlugin.messages({
	en: {
		title: "Inbox",
		intro: "What happened outside Pi, newest first.",
		add: "Add something to do",
		addButton: "Add",
		search: "Search",
		empty: "Nothing yet. New events show here as they arrive.",
		noneFound: "Nothing matches.",
		connecting: "Connecting to mgrd…",
		offline: "mgrd isn't running on this device. Nothing new arrives until it does.",
		yours: "Yours",
		tickRead: "Read",
		tickAdd: "Add",
	},
	"zh-Hant": {
		title: "Inbox",
		intro: "Pi 以外發生的事，最新的在最上面。",
		add: "加一件要做的事",
		addButton: "加入",
		search: "搜尋",
		empty: "還沒有東西。有新的事就會出現在這裡。",
		noneFound: "找不到符合的項目。",
		connecting: "正在連接 mgrd…",
		offline: "這部裝置上的 mgrd 沒有在執行，恢復前不會有新的項目。",
		yours: "自己加的",
		tickRead: "讀取",
		tickAdd: "新增",
	},
});
