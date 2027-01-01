# Blender

Click a `.blend` file chip in chat or select the file in **Files** to preview that exact scene automatically. This uses the native file pane and requires a configured local directory. The file tab never substitutes the latest scene or another file with the same name. Refresh to rebuild.

![A Studio.blend file opened from a Pi Roam chat, with an interactive cutaway living room beside the conversation](../../docs/images/studio-desktop.webp)

Alternatively, open **+ → Blender** next to a chat on a trusted Pi. Choose a `.blend` file, then **開啟 3D 預覽**. Orbit by dragging, pan with the right mouse button, zoom with the wheel or pinch. Tap a mesh to select it. Double-click to frame it, or use **聚焦**. Hide objects to look inside, then **全部顯示** to restore them. Use refresh to rebuild the same file after saving over it. The original file is never saved by the plugin.

## Walk inside a room

Choose **步行** for a first-person view at 1.60 m. The viewer estimates a clear starting spot using the floor and object bounds. For a specific room, click **選站位** and tap a spot on the plan. Drag to turn or look up. Use **看天花板** to look straight up, **回正** to level the view and **重置** to return to the initial spot. Choose **全景** or **俯視** to orbit again.

Use WASD or arrow keys with the canvas focused, or hold the on-screen arrows. Adjust **眼高** from 0.70 to 2.10 m. Movement stays horizontal even when looking up. This is free camera movement, not collision detection or stair climbing. If a starting spot is obstructed, select another one. The floor is estimated from the largest visible floor-like mesh by name, falling back to zero.

For multi-scene files use **切換場景**. The preview includes hidden ceiling meshes recognized by object or collection names (e.g. `Ceiling` or `天花板`), excluding annotation-like names. Walking reveals those extras, while orbit presets hide them. Ceilings already visible in the file stay visible. The switch does not generate missing geometry. The viewport uses fill light indoors; a Cycles render uses the original lighting and can be darker.

## Window glass

For glass shaders that cannot be exported to glTF, set the **material** or **object** property `glazing` to `clear`, `semi`, `frost`, `pattern` or `tint`. Optionally set `preview_alpha` to opacity from 0 (transparent) to 1 (opaque). The `semi` default is 0.29; explicit opacity takes precedence. Refresh the file to see the change. Each face uses its assigned Blender material. Material hints override object hints independently. A material shared between objects carries the same explicit hints; missing fields use each object’s own defaults. Leave non-glass objects and their materials unmarked. When mixing glass and solid frames in a mesh, mark only the glass materials. The preview uses translucent color and roughness, not optical refraction, actual frost or a patterned texture. Cycles still renders the original Blender shaders.

## Rendering

**渲染目前視角** sends the viewport camera and the ceiling reveal setting to Blender. **場景相機渲染** uses the scene's original active camera, including orthographic projection. Download the PNG before closing the tab. This version renders CPU Cycles stills (8 samples, 960 px on the long side), not animations or final-quality composites. One build per session, five minutes per job, 128 MiB per output. No resume on restart. Blender runs on the Pi server, not the browser or a remote session machine.

The Three.js preview is a snapshot of visible exported geometry with studio lighting. It approximates orthographic framing with a narrow perspective. The grid, highlights and preview-only hiding do not change the render. Materials, lights, modifiers, render visibility and linked assets can differ. Orbiting and clicking do not re-transfer the scene. Reopening a preview exports a new GLB.

<p>
  <img src="docs/images/studio-selection.webp" width="280" alt="A selected piece of furniture in the mobile 3D viewport with focus, hide and share controls">
  <img src="docs/images/studio-render.webp" width="280" alt="The same room rendered in Cycles with the PNG download action on mobile">
</p>

## Setup

Requires Pi Roam 1.12, a browser with WebGL 2 and local Blender with the built-in glTF exporter (tested on macOS with Blender 4.5 LTS). Install the plugin folder. In the **server data directory** create a private `blender.json` owned by the server user, mode 0600. Use absolute paths and the session workspace ID, not its display name. Example:

```json
{
	"binary": "/Applications/Blender.app/Contents/MacOS/Blender",
	"sessions": { "YOUR-SESSION-ID": "/absolute/path/to/trusted/scenes" }
}
```

Only direct, non-hidden regular `.blend` files are listed, newest first. No symlinks, browser uploads, recursive scans, arbitrary paths or user-supplied Python. Use only trusted projects on a trusted machine: factory startup, offline mode and disabled auto-execution are precautions, not a security sandbox. Scene dependencies can reference other local files. Keep the directory and executable configuration protected. Do not install both a standalone copy and a repository source containing the same plugin.

Only the owner can load scenes and start builds. **分享選取給 Agent** (or **分享視角給 Agent**) explicitly shares the current filename, scene name, ceiling setting, object name and Three.js Y-up camera, not meshes or pictures. Ask the session's main agent to call `geminixiang__blender__selection__current`. The last shared snapshot stays in server memory until replaced or reloaded; changing the selection alone doesn't update it. The worker cannot pick another session. Shared values may reach the model and transcript; use a private session for personal projects.
