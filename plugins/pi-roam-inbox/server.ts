import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { GitHubPreview, previewURL } from "./preview.ts";
import { PreviewCache } from "./brief/preview-cache.ts";
import { discussion } from "./brief/discussion.ts";
import { readGitHub } from "./brief/github.ts";

export default defineFacet((host) => {
	const previews = new PreviewCache((url) => discussion(url, readGitHub(undefined)));
	host.serve(
		GitHubPreview,
		(_args, principal) => {
			const readWithPeople = async ({ url, refresh }: { url: string; refresh?: boolean }) => {
				const source = previewURL(url);
				if (!source || principal.kind !== "person")
					throw invalid("args", "Expected a GitHub issue or pull request.");
				try {
					return await previews.read(principal.person, source, refresh);
				} catch {
					throw invalid("args", "GitHub discussion unavailable.");
				}
			};
			return {
				readWithPeople,
				read: async (args) => {
					const {
						thread: { assignees: _assignees, reviewers: _reviewers, ...legacy },
					} = await readWithPeople(args);
					return legacy;
				},
			};
		},
		{ admit: admitOwner },
	);
});
