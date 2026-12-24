// Mochi on the page. Its stylesheets, which the page links for as long as the plugin is on (`tokens.css`: the
// colours and corners; `frame.css`: the shapes; `touch.css`: a finger's presses and sizes). The account at the title
// bar's end as the person's initial in a circle instead of their name. A finger's presses marked for the stylesheet
// (`press.ts`).
import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold, useMe } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, PersonInitial, TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentProps, useEffect } from "react";
import "./tokens.css";
import "./frame.css";
import "./touch.css";
import { showPresses } from "./press.ts";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(TitleBarView, MochiTitleBar, { replaces: true })]);
	pageHold(self, PressHold);
});

/** Marks a finger's presses for the page's life. */
function PressHold() {
	useEffect(() => showPresses(document), []);
	return null;
}

/** The built-in title bar with the initial for its account; a phone's bar keeps its own (an initial already). */
function MochiTitleBar(props: ComponentProps<typeof TitleBarView>) {
	const { BuiltIn, form } = props;
	if (form === "phone") return <BuiltIn {...props} />;
	return <BuiltIn {...props} account={<InitialAccount />} />;
}

/** The person signed in as their initial, a link to their own settings; nothing while no one is. */
function InitialAccount() {
	const me = useMe();
	const href = useModalRouteHref();
	if (me?.kind !== "person") return null;
	return (
		<ButtonLink
			aria-label={me.name}
			data-account=""
			data-mochi-account=""
			density="compact"
			hierarchy="tertiary"
			href={href(MeModalRoute)}
			title={me.name}
		>
			<PersonInitial name={me.name} size="small" />
		</ButtonLink>
	);
}
