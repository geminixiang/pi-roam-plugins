import { activityWords } from "../ui/activity/words.ts";
import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import type { ToolKind } from "../acp/types.ts";
import { acpPlugin } from "../plugin.ts";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

const TOKENS = new Intl.NumberFormat("en", {
	notation: "compact",
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
});
const CENTS = new Intl.NumberFormat("en", { style: "currency", currency: "USD" });
const SMALL = new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumSignificantDigits: 2 });

const tokens = (count: number) => TOKENS.format(count);

const costFigure = (dollars: number) => (dollars > 0 && dollars < 0.01 ? "<$0.01" : CENTS.format(dollars));
const money = (dollars: number) => (dollars === 0 || dollars >= 1 ? CENTS : SMALL).format(dollars);

function didEn(tool: ToolKind, count: number): string {
	const some = (one: string, many: string) => (count === 1 ? one : `${formatNumber(count)} ${many}`);
	switch (tool) {
		case "read":
			return `read ${some("a file", "files")}`;
		case "edit":
			return `edited ${some("a file", "files")}`;
		case "run":
			return `ran ${some("a command", "commands")}`;
		case "search":
			return count === 1 ? "searched" : `searched ${formatNumber(count)} times`;
		case "other":
			return `used ${some("a tool", "tools")}`;
	}
}

function didZh(tool: ToolKind, count: number): string {
	const n = formatNumber(count);
	switch (tool) {
		case "read":
			return `已讀取 ${n} 個檔案`;
		case "edit":
			return `已編輯 ${n} 個檔案`;
		case "run":
			return `已執行 ${n} 個指令`;
		case "search":
			return `已搜尋 ${n} 次`;
		case "other":
			return `已使用 ${n} 個工具`;
	}
}

export const messages = acpPlugin.messages({
	en: {
		...activityWords.en,
		kindTitle: "ACP Agent (old chats)",
		historyOnly: "Read-only history. Start new work with an ACP model in a Pi session.",
		view: "Chat",
		tickRead: "Read",
		tickOperate: "Send messages",
		tickConfigure: "Configure",
		tickReport: "Report its limits",
		agentKind: "ACP Agent",
		customKind: "ACP Registry",
		customAdd: "Add ACP agent",
		customOwner: "Only the Pi owner can add an agent on This device.",
		directorySearch: "Search the official ACP Registry",
		directoryClear: "Clear search",
		directorySync: "Checking the ACP Registry…",
		directoryCached: "The ACP Registry is unavailable. Showing the last saved list.",
		directoryOffline: "The ACP Registry is unavailable. Only recognized local agents can be added.",
		directoryLoading: "Checking agents on This device…",
		directoryEmpty:
			"No matching agents. Claude Code, Codex and Antigravity have their own shortcuts below the composer.",
		directoryInstalled: "Installed on This device",
		directoryInstall: "Available to install",
		directoryManual: "Manual setup",
		directorySource: "Source",
		directoryChange: "Choose another agent",
		directoryRetry: "Check again",
		directoryGuide:
			"Pi can’t install this agent automatically. Check the project’s installation and sign-in instructions, then check again.",
		directoryRun: "Adding starts this program on This device.",
		directorySetup: "Adding installs and starts this program on This device.",
		directoryTrust:
			"YOLO is on by default. Pi approves ACP requests to edit files and run commands without asking. Only add agents you trust.",
		directoryWorking: (name: string) => `Installing ${name} and checking its models…`,
		customAsk: "Ask for permission",

		makeIntro:
			"Runs the agent on the machine of the chat folder. New local agents allow everything. Remote agents use native permission modes.",
		needs: (command: string) =>
			`Uses the \`${command}\` command on the selected machine, with the login it already has.`,
		adding: (name: string) => `Asking ${name} for its models. The first time can take a minute or two.`,
		addedAlready: (name: string) =>
			`${name} is added already: pick its models in any chat. Add it again only to use it in another mode.`,
		readyToUse: (name: string) =>
			`${name} is ready. Start a chat, choose a folder, then pick one of its models below the message field.`,
		startChat: "Start a chat",
		agents: "ACP agents",
		models: "Models",
		useAgent: (name: string) => `${name} is connected over ACP. Pick one of its models`,
		addAgent: (name: string) => `Add ${name} over ACP`,
		mode: "Mode",
		allowAll: "Allow everything (local only)",
		allowAllShort: "YOLO · local",
		running: (title: string) => title,
		changes: "Changes",
		step: "Worked",
		used: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Took" : "took"} ${count === 1 ? "an action" : `${formatNumber(count)} actions`}`,
		agent: "Agent",
		folder: "Folder",
		chooseFolder: "Choose a folder",
		thisDeviceOnly: "ACP agents run on This device. Choose a folder there.",
		placeholder: (name: string) => `Message ${name}…`,
		starting: (name: string) => `Starting ${name}…`,
		working: "Working…",
		thought: "Thought",
		thinking: "Thinking…",
		steps: (count: number) => (count === 1 ? "1 step" : `${formatNumber(count)} steps`),
		failures: (count: number) => `${formatNumber(count)} failed`,

		did: (tool: ToolKind, count: number, first: boolean) => {
			const words = didEn(tool, count);
			return first ? words.charAt(0).toUpperCase() + words.slice(1) : words;
		},
		joined: (parts: readonly string[]) => parts.join(", "),
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`,
		you: "You",
		messageRole: "message",
		showMore: "Show more",
		showLess: "Show less",
		copyAnswer: "Copy answer",
		copied: "Copied",
		quote: "Quote",
		today: (at: number) => formatTime(at, CLOCK),
		yesterday: (at: number) => `Yesterday ${formatTime(at, CLOCK)}`,
		before: (at: number) => `${formatTime(at, DAY)}, ${formatTime(at, CLOCK)}`,
		tokens,
		costFigure,
		money,
		contextName: "Context",
		contextFigureName: (used: string, size: string) => `Context: ${used} of ${size} tokens used`,
		contextShare: (share: string) => `${share} used`,
		contextUsed: "Used",
		contextFree: "Free",
		cacheFigure: (rate: string) => `CH ${rate}`,
		cacheTitle: "Cache hit rate, last turn",
		cacheRead: "From the cache",
		cacheWritten: "Written to it",
		cacheWrite: "Cache write tokens",
		cacheMissed: "Not cached",
		cacheConversation: "This conversation",
		costTitle: "Cost, this conversation",
		usageTitle: "ACP usage",
		usageSession: "Session",
		usageAgents: "Agents",
		usageScope:
			"This session, including subagents. Recorded tokens by model. Only positive reported USD amounts are shown; missing prices and zero cannot be distinguished. Not a bill.",
		usageDollars: "Reported cost",
		usageUnknown: "Unknown",
		usageNoTokens: "No token breakdown recorded.",
		input: "Input tokens",
		output: "Output tokens",
		costLast: "Last turn",
		empty: (name: string) => `Ask ${name} to do something in this folder.`,
		earlier: "Show earlier",
		wantsTo: "Needs your permission",
		options: "Settings",
		search: "Search",
	},
	"zh-Hant": {
		...activityWords["zh-Hant"],
		kindTitle: "ACP Agent（舊版對話）",
		historyOnly: "舊對話僅供閱讀。請在 Pi 對話中選擇 ACP 模型進行新工作。",
		view: "對話",
		tickRead: "讀取",
		tickOperate: "傳送訊息",
		tickConfigure: "設定",
		tickReport: "回報自身限制",
		agentKind: "ACP Agent",
		customKind: "ACP 官方目錄",
		customAdd: "加入 ACP Agent",
		customOwner: "只有 Pi 擁有者能在這部裝置上加入 Agent。",
		directorySearch: "搜尋 ACP 官方目錄",
		directoryClear: "清除搜尋",
		directorySync: "正在讀取 ACP 官方目錄…",
		directoryCached: "暫時無法連線到 ACP 官方目錄，顯示上次儲存的清單。",
		directoryOffline: "暫時無法連線到 ACP 官方目錄，只能加入已辨識的本機 Agent。",
		directoryLoading: "正在檢查這部裝置上的 Agent…",
		directoryEmpty: "找不到符合的 Agent。Claude Code、Codex 和 Antigravity 可直接從輸入框下方加入。",
		directoryInstalled: "這部裝置已安裝",
		directoryInstall: "可自動安裝",
		directoryManual: "需手動設定",
		directorySource: "來源",
		directoryChange: "改選其他 Agent",
		directoryRetry: "重新檢查",
		directoryGuide: "Pi 無法自動安裝這個 Agent。請參閱專案的安裝與登入說明，完成後再重新檢查。",
		directoryRun: "加入時會在這部裝置上啟動程式。",
		directorySetup: "加入時會在這部裝置上安裝並啟動程式。",
		directoryTrust:
			"預設開啟 YOLO。Pi 會自動同意 ACP 修改檔案、執行指令等權限請求，不會先詢問。請只加入信任的 Agent。",
		directoryWorking: (name: string) => `正在安裝 ${name} 並取得模型清單…`,
		customAsk: "詢問權限",

		makeIntro: "Agent 在對話資料夾所在的機器上執行。本機新增時預設全部允許，遠端使用原生權限模式。",
		needs: (command: string) => `會使用所選機器上的 \`${command}\` 指令，以及它現有的登入。`,
		adding: (name: string) => `正在向 ${name} 取得模型清單，第一次可能需要一兩分鐘。`,
		addedAlready: (name: string) =>
			`${name} 已經加過了，在任何對話的模型選單都能選它。只有想用不同模式時，才需要再加一個。`,
		readyToUse: (name: string) => `${name} 已可使用。開始新對話、選擇資料夾，再從輸入框下方的模型選單挑它的模型。`,
		startChat: "開始新對話",
		agents: "ACP Agent",
		models: "模型",
		useAgent: (name: string) => `${name} 已透過 ACP 連接，按一下選模型`,
		addAgent: (name: string) => `透過 ACP 加入 ${name}`,
		mode: "模式",
		allowAll: "全部允許（僅限本機）",
		allowAllShort: "YOLO · 本機",
		running: (title: string) => title,
		changes: "變更",
		step: "已處理",
		used: (count: number, _place: "first" | "later") => `已執行 ${formatNumber(count)} 個動作`,
		agent: "Agent",
		folder: "資料夾",
		chooseFolder: "選擇資料夾",
		thisDeviceOnly: "ACP Agent 只能在這部裝置上執行，請選擇這部裝置的資料夾。",
		placeholder: (name: string) => `傳訊息給 ${name}…`,
		starting: (name: string) => `正在啟動 ${name}…`,
		working: "處理中…",
		thought: "思考過程",
		thinking: "思考中…",
		steps: (count: number) => `${formatNumber(count)} 個步驟`,
		failures: (count: number) => `${formatNumber(count)} 個失敗`,
		did: (tool: ToolKind, count: number, _first: boolean) => didZh(tool, count),
		joined: (parts: readonly string[]) => parts.join("，"),
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`,
		you: "您",
		messageRole: "訊息",
		showMore: "顯示更多",
		showLess: "顯示較少",
		copyAnswer: "複製回覆",
		copied: "已複製",
		quote: "引用",
		today: (at: number) => formatTime(at, CLOCK),
		yesterday: (at: number) => `昨天 ${formatTime(at, CLOCK)}`,
		before: (at: number) => `${formatTime(at, DAY)} ${formatTime(at, CLOCK)}`,
		tokens,
		costFigure,
		money,
		contextName: "Context",
		contextFigureName: (used: string, size: string) => `Context：已使用 ${used} 個 Token，共 ${size} 個`,
		contextShare: (share: string) => `已使用 ${share}`,
		contextUsed: "已使用",
		contextFree: "可用",
		cacheFigure: (rate: string) => `快取 ${rate}`,
		cacheTitle: "快取命中率（上一輪）",
		cacheRead: "來自快取",
		cacheWritten: "寫入快取",
		cacheWrite: "寫入快取 Token",
		cacheMissed: "未快取",
		cacheConversation: "此對話",
		costTitle: "費用（此對話）",
		usageTitle: "ACP 用量",
		usageSession: "工作階段",
		usageAgents: "依 Agent",
		usageScope: "含整個工作階段與子 Agent。零元與未報價無法區分，已回報費用不代表實際帳單。",
		usageDollars: "已回報費用",
		usageUnknown: "無法確認",
		usageNoTokens: "未記錄 Token 明細。",
		input: "輸入 Token",
		output: "輸出 Token",
		costLast: "上一輪",
		empty: (name: string) => `請 ${name} 在這個資料夾裡做點什麼。`,
		earlier: "顯示較早的內容",
		wantsTo: "需要您的同意",
		options: "設定",
		search: "搜尋",
	},
});
