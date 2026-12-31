import { invalid } from "@earendil-works/pi-roam/v1";

const ADDRESS = /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/pull\/[1-9]\d*$/;
const RECHECK = "15m";
const EVENTS = [
	"check_suite.status.changed",
	"review.submitted",
	"comment.created",
	"state.changed",
	"head.changed",
	"merge_conflict",
]
	.map((name) => `com.github.pull_request.${name}.v1`)
	.join(",");
const FIELDS = "state,isDraft,mergeable,headRefOid,reviews,comments,statusCheckRollup";
const PENDING = `[.statusCheckRollup[] | select(if .__typename == "StatusContext" then (.state == "PENDING" or .state == "EXPECTED") else .status != "COMPLETED" end)] | length`;
const FACTS = `"\\(.state) draft=\\(.isDraft) conflict=\\(.mergeable == "CONFLICTING") reviews=\\(.reviews | length) comments=\\(.comments | length)"`;
const FAILED = `[.statusCheckRollup[] | (.conclusion // .state) | select(IN("FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"))] | length`;
const SNAPSHOT = `"\\(${PENDING})|\\(${FAILED})|\\(.headRefOid)|\\(${FACTS})"`;

export function watchPullRequest(url: string): string {
	if (!ADDRESS.test(url)) throw invalid("args", "Expected https://github.com/OWNER/REPO/pull/NUMBER.");
	return `
url='${url}'
listener=
trap '[ -z "$listener" ] || kill "$listener" 2>/dev/null' EXIT
first=
waiting=
while :; do
	ended=
	while IFS= read -r line; do
		case $line in
			"listener "*) listener=\${line#listener }; continue ;;
			"Timed out waiting for events." | "Changes made before"*) continue ;;
			"ended "*) ended=\${line#ended }; listener=; break ;;
			*check_suite*) checked=1 ;;
			"Listening for events."* | "{"*) checked= ;;
			*) printf '%s\\n' "$line"; continue ;;
		esac
		now=$(gh pr view "$url" --json ${FIELDS} --jq '${SNAPSHOT}') || continue
		IFS='|' read -r pending failed head facts <<< "$now"
		if [ -z "$first" ]; then first=$facts; printf 'Watching %s\\n%s head=%s pending=%s failed=%s\\n' "$url" "$facts" "$head" "$pending" "$failed"; fi
		if [ "$facts" != "$first" ]; then printf 'Pull request changed\\nbefore: %s\\nnow: %s head=%s pending=%s failed=%s\\n' "$first" "$facts" "$head" "$pending" "$failed"; exit 0; fi
		if [ "$pending" != 0 ]; then waiting=1
		elif [ -n "$waiting$checked" ]; then printf 'Checks finished: failed=%s head=%s\\n' "$failed" "$head"; exit 0; fi
	done < <(gh event listen --follow --timeout ${RECHECK} --resource "$url" --event ${EVENTS} 2>&1 & echo "listener $!"; wait $!; echo "ended $?")
	if [ "$ended" != 8 ]; then echo "GitHub event stream stopped (exit $ended). Needs gh 2.105.0 or later and Event Streams access."; exit 1; fi
done
`;
}
