import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { keepFromPage } from "./input-method-enter.ts";

export default defineFacet((_host, self) => {
	pageHold(self, InputMethodEnter);
});

function InputMethodEnter() {
	useEffect(() => keepFromPage(document), []);
	return null;
}
