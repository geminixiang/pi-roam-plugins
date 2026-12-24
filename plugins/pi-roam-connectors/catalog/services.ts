export type Service = {
	readonly id: ServiceId;
	readonly name: string;
	readonly url: string;
};

export const SERVICE_IDS = [
	"notion",
	"linear",
	"sentry",
	"atlassian",
	"gitlab",
	"vercel",
	"netlify",
	"supabase",
	"cloudflare",
	"posthog",
	"stripe",
	"paypal",
	"intercom",
	"todoist",
	"canva",
	"huggingface",
] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export const SERVICES: readonly Service[] = [
	{ id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp" },
	{ id: "linear", name: "Linear", url: "https://mcp.linear.app/mcp" },
	{ id: "sentry", name: "Sentry", url: "https://mcp.sentry.dev/mcp" },
	{ id: "atlassian", name: "Atlassian", url: "https://mcp.atlassian.com/v1/mcp" },
	{ id: "gitlab", name: "GitLab", url: "https://gitlab.com/api/v4/mcp" },
	{ id: "vercel", name: "Vercel", url: "https://mcp.vercel.com" },
	{ id: "netlify", name: "Netlify", url: "https://netlify-mcp.netlify.app/mcp" },
	{ id: "supabase", name: "Supabase", url: "https://mcp.supabase.com/mcp" },
	{ id: "cloudflare", name: "Cloudflare", url: "https://mcp.cloudflare.com/mcp" },
	{ id: "posthog", name: "PostHog", url: "https://mcp.posthog.com/mcp" },
	{ id: "stripe", name: "Stripe", url: "https://mcp.stripe.com" },
	{ id: "paypal", name: "PayPal", url: "https://mcp.paypal.com/mcp" },
	{ id: "intercom", name: "Intercom", url: "https://mcp.intercom.com/mcp" },
	{ id: "todoist", name: "Todoist", url: "https://ai.todoist.net/mcp" },
	{ id: "canva", name: "Canva", url: "https://mcp.canva.com/mcp" },
	{ id: "huggingface", name: "Hugging Face", url: "https://huggingface.co/mcp" },
];

export const addressOf = (url: string): string => {
	const { host, pathname } = new URL(url);
	return `${host}${pathname.replace(/\/+$/, "")}`;
};
