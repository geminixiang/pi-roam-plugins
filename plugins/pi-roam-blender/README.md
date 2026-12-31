# Blender

Click a `.blend` file chip in chat or select the file in **Files** to preview that exact scene automatically. This uses the native file pane and requires a configured local directory. The file tab never substitutes the latest scene or another file with the same name. Refresh to rebuild.

![A Studio.blend file opened from a Pi Roam chat, with an interactive cutaway living room beside the conversation](../../docs/images/studio-desktop.webp)

Alternatively, open **+ → Blender** next to a chat on a trusted Pi. Choose a `.blend` file, then **開啟 3D 預覽**. Orbit by dragging, pan with the right mouse button, zoom with the wheel or pinch. Tap a mesh to select it. Double-click to frame it, or use **聚焦**. Hide objects to look inside, then **全部顯示** to restore them. Refresh and reopen after changing the source. The original file is never saved by the plugin.

**渲染目前視角** sends the viewport camera to Blender. **場景相機渲染** uses the scene's original active camera, including orthographic projection. Download the PNG before closing the tab. This version renders CPU Cycles stills (8 samples, 960 px on the long side), not animations or final-quality composites. One build per session, five minutes per job, 128 MiB per output. No resume on restart. Blender runs on the Pi server, not the browser or a remote session machine.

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

Only the owner can load scenes and start builds. **分享選取給 Agent** (or **分享視角給 Agent**) explicitly shares the current filename, object name and Three.js Y-up camera, not meshes or pictures. Ask the session's main agent to call `geminixiang__blender__selection__current`. The last shared snapshot stays in server memory until replaced or reloaded; changing the selection alone doesn't update it. The worker cannot pick another session. Shared values may reach the model and transcript; use a private session for personal projects.
