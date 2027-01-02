export type Stage =
	| "noMicrophone"
	| "blockedMicrophone"
	| "busyMicrophone"
	| "microphoneError"
	| "secureContext"
	| "audioDevice"
	| "worklet"
	| "audioGraph"
	| "voiceConnection";
export class StartupError extends Error {
	readonly stage: Stage;
	constructor(stage: Stage, cause?: unknown) {
		const code = cause instanceof DOMException && /^[A-Za-z]+Error$/.test(cause.name) ? cause.name : "";
		super(code);
		this.stage = stage;
	}
}
export async function microphone() {
	if (!navigator.mediaDevices?.getUserMedia) throw new StartupError("secureContext");
	try {
		return await navigator.mediaDevices.getUserMedia({
			audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
			video: false,
		});
	} catch (error) {
		switch (error instanceof DOMException ? error.name : "") {
			case "NotFoundError":
				throw new StartupError("noMicrophone", error);
			case "NotAllowedError":
			case "SecurityError":
				throw new StartupError("blockedMicrophone", error);
			case "NotReadableError":
			case "AbortError":
				throw new StartupError("busyMicrophone", error);
			default:
				throw new StartupError("microphoneError", error);
		}
	}
}
