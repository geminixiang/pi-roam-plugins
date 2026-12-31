import {
	arr,
	described,
	evolve,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, Location, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { background } from "./plugin.ts";

export const backgroundSwitches = ["start", "list", "read", "stop"] as const;
export const BackgroundTools = background.thing("tools", toolSwitches(backgroundSwitches, "Background Tasks"));

const options = {
	command: str({ min: 1, max: 65536 }),
	label: opt(str({ min: 1, max: 200 })),
	cwd: opt(
		described(str({ min: 1, max: 4096 }), "Working directory, absolute or relative to the conversation's folder."),
	),
	timeout: opt(described(int({ min: 1 }), "Time limit in seconds. Omit for no limit.")),
	notify: opt(described(oneOf("always", "failure", "never"), "When to notify this conversation. Defaults to always.")),
};
export const StartArgs = obj({
	...options,
	label: opt(
		described(
			str({ min: 1, max: 200 }),
			"Short task name for the person, in their language. Name the goal, not a command, ID or secret.",
		),
	),
	command: opt(options.command),
	pullRequest: opt(
		described(
			str({ min: 1, max: 2048 }),
			"GitHub pull request URL to wait on instead of a command. Finishes when its pending checks finish or it gets a review, comment, conflict or state change.",
		),
	),
});
export const Start = obj({ ...options, location: Location, conversation: ConversationKey, callId: str({ min: 1 }) });
export type Start = Static<typeof Start>;

const id = str({ min: 1 });
export const StopArgs = obj({ id });
export const ReadArgs = obj({ id, lines: opt(described(int({ min: 1 }), "Return the last N lines of output.")) });
const result = { id, status: str() };
export const Result = obj(result);
export type Result = Static<typeof Result>;
const task = { ...result, label: str(), startedAt: int(), exitCode: union([int(), nul()]) };
export const Task = obj(task);
export type Task = Static<typeof Task>;
export const TaskList = obj({ tasks: arr(Task) });
export const TaskOutput = obj({ ...task, output: str() });
export type TaskOutput = Static<typeof TaskOutput>;

export const Background = background.remote("tasks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		start: method(Start, Result),
		list: method(obj({}), TaskList),
		read: method(ReadArgs, TaskOutput),
		stop: method(StopArgs, Result),
	},
});

export const TaskPanelV1 = background.remote("panel", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { tasks: arr(Task), archived: arr(str()) },
	methods: {
		read: method(ReadArgs, TaskOutput),
		stop: method(StopArgs, Result),
		archive: method(obj({ ids: arr(str()), action: oneOf("archive", "restore") })),
	},
});

export const TaskPanel = evolve(TaskPanelV1, (edit) =>
	edit.addMethod(
		"readLog",
		obj({ id, known: opt(str({ max: 64 })) }),
		union([nul(), obj({ version: str(), output: str() })]),
	),
);
