# Immich → VRChat Print

A userscript that adds a **printer button** to the [Immich](https://immich.app) photo viewer. Clicking it uploads the open photo to VRChat as a **print**, with the world name, world ID and capture time filled in so the print shows them in the corner, the same as one taken with the in-game print camera.

No changes to Immich are needed. It runs in your browser through a userscript manager.

## Features

- **Reads VRChat metadata automatically** from:
  - the JSON that [VRCX](https://github.com/vrcx-team/VRCX) embeds in screenshots (via Immich's description field, or straight from the PNG),
  - VRChat's own XMP metadata in screenshots,
  - the capture time in the photo's EXIF, or the `VRChat_YYYY-MM-DD_HH-MM-SS` filename.
- **Framing editor** before upload:
  - portrait photos are rotated automatically, and can be rotated 90° either way,
  - drag to move, scroll or use the slider to zoom,
  - **Fit** (whole image, letterboxed), **Fill** (cropped), or anything in between for partial letterboxing,
  - choose the letterbox bar colour.
- Optional note (caption), and editable world name, world ID and timestamp.
- Uses the same print card layout as VRCX: a 2048×1440 PNG with the photo in a 1920×1080 area.
- Uses photos you have edited in Immich (crop or rotate) in their edited form.

## Requirements

- A browser with [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
- An Immich server. Developed against Immich v3.4.2. If a later version changes the toolbar, the button appears in the bottom-right corner instead.
- A VRChat account with **VRC+**, which VRChat requires for uploading prints.
- Being **logged in at [vrchat.com](https://vrchat.com/home)** in the same browser. The script uses that login and never sees your password.

## Installation

1. Install Tampermonkey or Violentmonkey.
2. Open this link and confirm the install:
   **https://raw.githubusercontent.com/WesternIcelander/ImmichVRChatPrint/main/immich-vrchat-print.user.js**
3. Tell the script where your Immich server is (next section).

### Set your Immich address

The script ships with a placeholder address (`https://immich.example.com/*`). Add your own as a **user match**. User matches are kept when the script updates, so you only do this once.

**Tampermonkey**

1. Open the Tampermonkey dashboard and click the script's name.
2. Go to the **Settings** tab of the script (not Tampermonkey's global settings).
3. Under **Includes/Excludes**, next to **User matches**, click **Add…** and enter your Immich address followed by `/*`, for example `https://photos.example.org/*`.
4. Optional: untick **Original matches** so the placeholder is no longer used.
5. Click **Save**.

**Violentmonkey**

1. Open the Violentmonkey dashboard and click the script's edit button.
2. Go to the **Settings** tab.
3. In the **@match** box under custom metadata, enter your Immich address followed by `/*`, for example `https://photos.example.org/*`.
4. Leave **Keep original** ticked or untick it. The placeholder never matches a real server, so either works.
5. Save.

Reload your Immich tab afterwards.

## Usage

1. Open a photo in Immich.
2. Click the **printer icon** in the top toolbar.
3. Frame the image, add a note if you want, and check the world and time fields.
4. Click **Upload**.

The print then appears in your VRChat prints and can be spawned in-game.

## Updates

The script checks this repository for updates through your userscript manager, using `@updateURL`/`@downloadURL`. A new version installs when `@version` in the script header goes up. You can also check manually from the manager's dashboard.

## Troubleshooting

- **"VRChat HTTP 401: Not logged in"**: log in at vrchat.com in the same browser. If you are already logged in, your browser's third-party cookie protection may be stopping the userscript manager from sending the vrchat.com cookie. Allow cookies for vrchat.com.
- **"VRChat HTTP 403"**: may mean the account has no active VRC+ subscription. The error text VRChat returns is shown in the dialog.
- **No button appears**: check that your Immich address is added as a user match (see above) and that the script is enabled. The button only shows when a photo is open.
- **World fields are empty**: the photo has no VRCX or VRChat metadata. Some image editors and messaging apps strip it. You can type the world name and ID in by hand.

## Notes

- This uses VRChat's unofficial web API, the same endpoint VRChat's website and VRCX use. It sends one request per upload. Use it in line with VRChat's Terms of Service.
- Print author is always the logged-in account. VRChat sets it, not the script.
- Not affiliated with Immich, VRChat or VRCX.

## License

[MIT](LICENSE)
