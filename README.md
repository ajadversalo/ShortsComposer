# Shorts Composer

A local Next.js app for organizing a short-form video project, mapping scene images to narration phrases, and exporting a vertical MP4 with FFmpeg.

## Requirements

- Node.js 24 or later. The app uses Node's built-in SQLite module for local project metadata.
- FFmpeg and FFprobe available on `PATH` for video export. On Windows, the FFmpeg Essentials build can be installed with:

  ```powershell
  winget install "FFmpeg (Essentials Build)"
  ```

  Restart the terminal and development server after installing. Check the tools with `ffmpeg -version` and `ffprobe -version`.

- Optional local Whisper transcription. Install the Python dependency with:

  ```powershell
  python -m pip install -r requirements-whisper.txt
  ```

  The first transcription downloads the selected Whisper model; subsequent runs use the local model. Set `WHISPER_MODEL=small` for better accuracy, or `WHISPER_PYTHON` if Python is not on `PATH`.

## Run locally

```powershell
npm install
npm run dev
```

Open [http://localhost:3001](http://localhost:3001). To create a production build, run `npm run build`, then `npm run start`.

## Project storage

Projects are local to this machine. Project records and scene mappings are stored in `data/projects.sqlite`. Project files are stored under `Projects/<Project Name>`:

```text
Projects/
└── My Short/
    ├── Audio/
    │   └── narration.mp3
    ├── Images/
    ├── Script/
    │   └── scenes.json
    ├── SRT/
    │   └── captions.srt
    ├── Thumbnail/
    └── Exports/
```

The folders are created when a project is created. `Thumbnail` and `Exports` are created when first needed. Keep the `Projects` and `data` directories together with the app to retain your projects. The project folder path is held in the local SQLite database.

## Dashboard

The Home dashboard lists projects. Use **New Project** to make one, or open a project to choose a tool. A project card can have an optional thumbnail, saved in its `Thumbnail` folder.

Use **Clone Project** on Home to create a named copy of an existing project. The clone gets its own scene records, settings, images, audio, scripts, subtitles, and thumbnail. Generated exports and browser permission to an external source folder are not copied; the original remains unchanged.

### Project library

The project library is the place to add and manage imported files. The image drop area handles images. **Import Assets** accepts multiple MP3, SRT, and JSON files and routes them by extension:

- PNG, JPG/JPEG, and WebP images are copied to `Images` and shown as draggable thumbnails. Use the trash icon on an image to delete it; scene assignments to that image are cleared.
- One MP3 narration is stored as `Audio/narration.mp3`. Importing another replaces it.
- One SRT file is stored as `SRT/captions.srt`. Importing another replaces it. The upload checks for SRT-style timestamps.
- A JSON scene mapping can be imported into the project's shared scene list.

After uploading an MP3, **Transcribe MP3** runs Whisper locally and creates `SRT/captions.srt` plus `Script/image-timing.json`. Existing scene `startPhrase` values are matched to the transcript to calculate image start/end times. If a complete numbered script is present, its exact narration text is used for the SRT while Whisper supplies the timing. When a source folder was selected with folder write access, it also saves `captions.srt` and `image-timing.json` in that folder. Manual SRT upload remains available as an override.

For shorts without narration, select **Music only (manual durations)** in Composer Pro. Choose a music MP3 and set each scene's duration in seconds (3 seconds by default). Export uses those durations without requiring or burning an SRT. The music track is stored separately from narration, loops if shorter than the scenes, and stops when the scenes end. Existing projects remain in narration mode unless you switch them.

The library also lists the saved `Script/scenes.json` mapping. That saved mapping can be deleted from the library; deleting the file does not delete the scenes stored in SQLite.

## JSON Builder

JSON Builder has a shared scene editor. Add scenes, drag an image onto a scene, enter the narration phrase that starts the scene, and drag scenes to reorder them. Scene edits autosave to SQLite and are shared with Video Composer.

The JSON preview contains an array of `{ "image", "startPhrase" }` mappings. **Copy JSON** copies the preview. **Save JSON** writes the current mappings to `Script/scenes.json` as well as saving the current scene list. **Export JSON** downloads the mapping as `scenes.json`.

## Video Composer and synchronization

Video Composer uses the same project scenes as JSON Builder. For synchronized export, import:

1. Scene images and a start phrase for each scene.
2. Optionally, the full narration as one MP3.
3. Optionally, an SRT file whose cue text contains each scene's start phrase.

The first scene's image is shown from the start of the video. When an SRT is present, each later scene begins at the start time of its matching SRT cue and remains visible until the next scene begins. Without an SRT, each scene is shown for three seconds. If there are no saved scene mappings, the image library is exported in filename order with the same three-second timing. The last image remains until the narration ends, or for its default scene duration when there is no audio. MP3 and SRT are optional. FFmpeg exports a 1080 × 1920 (9:16) MP4, adding AAC narration when an MP3 is present. A saved `scenes.json` file is not required; the project scene list is stored in SQLite. The export dialog shows FFmpeg progress.

The Scene editor's project-wide **Transition** setting is saved with the project. Options are **Cut**, **Crossfade**, **Dissolve**, **Wipe left/right**, **Slide left/right**, and **Circle reveal**. Effects run for half a second beginning at each matched cue time. Transition export requires at least half a second between consecutive scene starts.

Phrase matching ignores capitalization, punctuation, and diacritical marks. A later scene phrase must have one unique match in the SRT. Phrases must match in the same order as the scenes and occur before the audio ends; export reports an error when a match is missing, duplicated, or out of order. SRT cue timing gives cue-level precision, not exact word-level alignment. Captions are not burned into the video.

The exported MP4 is temporarily generated in `Exports` and downloaded by the browser. The imported MP3 and SRT remain in their project folders.

## Video Composer Pro

Video Composer Pro adds a **Choose Source Folder** workflow. Select a folder containing supported PNG/JPEG/WebP images and, optionally, an MP3 narration, SRT subtitles, and `scenes.json`. The app imports the images and uses `narration.mp3`, `captions.srt`, and `scenes.json` when present; when multiple audio or subtitle files are present, those named files are preferred, otherwise the first filename alphabetically is used. Folder contents are copied into the selected project, so the project remains self-contained. In browsers with the File System Access API, Pro requests read/write access and saves exported MP4s into the selected source folder. Otherwise, the browser downloads the MP4 normally. Folder access is selected again when the app is reopened.

Use **Generate Scenes** in Video Composer Pro to display the current scene mappings as an ordered visual timeline. Each timeline card shows the image and start phrase from the mapping. The scene editor supports Vertical, Horizontal, and Thumbnails views; phrases are shown as thumbnail tooltips in Thumbnails view. Scene timing is applied from SRT cue matches during video export.

The Home project dashboard offers Thumbnails, List, and Icons views for the project cards. Icons uses compact portrait thumbnails.

## Useful commands

```powershell
npm run dev       # Development server on port 3001
npm run build     # Production build
npm run start     # Run the production build
npx tsc --noEmit  # TypeScript check
```
