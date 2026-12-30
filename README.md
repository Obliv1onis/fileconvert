# FileConvert

[简体中文](./README.zh-CN.md)

FileConvert (轻转) converts video, audio and images on your computer. You manage the queue in a browser. A local Node.js process runs FFmpeg and Sharp, so you can close the tab once a conversion is underway.

For an MKV with H.264 video and Dolby Digital 5.1 audio, the default MP4 preset copies the video, keeps the surround track and adds a stereo track for everyday playback.

![FileConvert in English, showing the file picker and four conversion presets](docs/converter.png)

## Run it locally

You need Node.js 22.13 or later, npm, and both `ffmpeg` and `ffprobe` on your `PATH`. The setup below was tested on Apple Silicon with Node.js 24 and FFmpeg 8.1.2.

On a Mac with Homebrew, `brew install node ffmpeg` installs the prerequisites. Then run these commands in Terminal.

```sh
git clone https://github.com/Obliv1onis/fileconvert.git
cd fileconvert
npm ci
npm start
```

If the browser doesn't open automatically, go to [127.0.0.1:3781](http://127.0.0.1:3781/). Leave the terminal running. After the initial install, conversions work offline.

Next time, run `npm start` in the project folder, or double-click [启动轻转.command](./启动轻转.command) in Finder. To stop the server, choose **Settings → Stop engine** or press **Ctrl+C** in Terminal. This stops unfinished jobs.

English is the default. Click **中文** in the top bar to switch to Chinese, or **English** to switch back. The browser remembers your choice.

## Convert a file

1. Drop files onto the page or click **Choose files**. For a large video, use **Open large files directly** to skip the temporary input copy. Keep the source drive connected until the job finishes.
2. Pick an output format on each row, or use **Convert all to** for a batch. The sliders beside the format open the codec, resolution and audio settings.
3. Click **Start conversion**. The folder icon next to a finished job shows the result on disk.

By default, FileConvert saves each result in `~/Downloads/轻转`. On macOS, click **Change** next to **Save to** to choose a different folder. **Save as** downloads another copy. If a name is already taken, FileConvert adds a number to the new file.

### MKV to MP4

Leave **Video mode** on **Auto** and **Audio track** on **Keep all tracks**. Compatible H.264 and HEVC video can be copied without re-encoding. If your player doesn't support HEVC, choose **H.264** instead.

When the default audio track is multichannel, a stereo AAC mix plays first. You can switch to the surround track in a player with an audio track selector. Compatible AC-3, E-AC-3 and AAC surround tracks are copied. Other common 5.1 formats are converted to AAC 5.1.

**Audio verified** means the expected tracks and channel counts were found and a short sample of the default track decoded successfully. **Remux only** skips re-encoding entirely, so it won't add a stereo mix. MP4 supports text subtitles with limited styling. Keep the MKV if you need image-based subtitles such as PGS.

### MP4 to MP3

Add an MP4 with audio and the queue defaults to MP3 at 320 kbps. Use the sliders to choose a different bitrate or language track. If the source is already AAC and you want to keep it unchanged, select **M4A** and leave **Copy original audio** on.

### Other output formats

| Media | Formats |
| --- | --- |
| Video | MP4, MKV, MOV, WebM, AVI, TS, M4V, animated GIF |
| Audio | MP3, WAV, FLAC, M4A, AAC, Opus, OGG, AIFF, WMA, AC3 |
| Images | JPG, PNG, WebP, AVIF, TIFF, GIF, HEIC, BMP |

Open **All formats** for the input list. HEIC and BMP export use macOS tools. The native file picker and VideoToolbox acceleration are also Mac-specific. **Paste paths** accepts one absolute file or folder path per line.

## Local deployment

Run the server on the computer that holds your files. It listens on `127.0.0.1` and can read local paths. Keep it on the loopback interface. Static hosting such as GitHub Pages can't run the conversion engine.

To start without opening a browser, use `npm run dev`. For example, this starts the app on port 4080 with a separate data directory.

```sh
PORT=4080 QZ_DATA_DIR="$HOME/.fileconvert" npm run dev
```

- `PORT` defaults to `3781`. If that port is busy, choose a free one.
- `QZ_DATA_DIR` defaults to `.local/` in the project. It holds settings, history, thumbnails and temporary input copies. Converted files go to the output folder shown in the app.
- Set `FFMPEG` and `FFPROBE` to full executable paths if the server can't find them.

There's no file size or batch quota. For large batches, check free disk space and start with one or two parallel jobs in **Settings**.

**Clear cache** removes idle jobs, history and temporary files. It leaves originals, saved outputs, downloads and active jobs alone. Downloading a file doesn't clear anything.

## Tests

```sh
npm test
npm run test:ui
```

The tests generate their own media in temporary directories. The UI suite uses a separate Chrome profile. Set `CHROME_PATH` if Chrome or Chromium is installed in a nonstandard location. Screenshots go to `.local/qa/`.
