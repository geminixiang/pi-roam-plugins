import {
	arr,
	nul,
	bool,
	evolve,
	bytes,
	int,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	str,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { blender } from "./plugin.ts";
export const Camera = obj({ position: arr(num()), quaternion: arr(num()), fov: num(), aspect: num() });
export type Camera = Static<typeof Camera>;
const scene = obj({ name: str(), revision: str() });
export type Scene = Static<typeof scene>;
export const chunk = 512 * 1024;
const StudioV1 = blender.remote("studio", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { progress: int() },
	methods: {
		list: method(obj({}), obj({ files: arr(scene), error: str() })),
		build: method(
			obj({ scene, kind: oneOf("preview", "render"), camera: opt(Camera) }),
			obj({ id: str(), size: int(), error: str() }),
		),
		part: method(obj({ id: str(), offset: int({ min: 0 }) }), bytes({ max: chunk })),
		cancel: method(obj({})),
		share: method(obj({ scene, name: str({ max: 1024 }), camera: Camera })),
	},
});
const StudioV2 = evolve(StudioV1, (edit) =>
	edit.addMethod("file", obj({ path: str() }), obj({ files: arr(scene), error: str() })),
);
const options = { sceneName: opt(str({ max: 1024 })), ceiling: opt(bool()) };
export const Build = obj({ scene, kind: oneOf("preview", "render"), camera: opt(Camera), ...options });
export const Share = obj({ scene, name: str({ max: 1024 }), camera: Camera, ...options });
export const Studio = evolve(StudioV2, (edit) =>
	edit
		.addMethod("buildScene", Build, obj({ id: str(), size: int(), error: str() }))
		.addMethod("shareScene", Share, nul()),
);
export const Selection = blender.remote("selection", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { current: method(obj({}), str()) },
});
