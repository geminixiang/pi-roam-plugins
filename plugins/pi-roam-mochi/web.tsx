import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold, useMe } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, PersonInitial, TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentProps, useEffect } from "react";
import "./styles/tokens.css";
import "./styles/frame.css";
import "./styles/touch.css";
import { showPresses } from "./interaction/press-feedback.ts";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(TitleBarView, MochiTitleBar, { replaces: true })]);
	pageHold(self, PressHold);
});

function PressHold() {
	useEffect(() => showPresses(document), []);
	return null;
}

function MochiTitleBar(props: ComponentProps<typeof TitleBarView>) {
	const { BuiltIn, form } = props;
	if (form === "phone") return <BuiltIn {...props} />;
	return <BuiltIn {...props} account={<InitialAccount />} />;
}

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
