# FileConvert

[Windows](#windows) · [macOS](#macos) · [简体中文](./README.zh-CN.md)

FileConvert (轻转) converts video, audio and images on your computer. You manage the queue in a browser. A local Node.js process runs FFmpeg and Sharp, so you can close the tab once a conversion is underway.

For an MKV with H.264 video and Dolby Digital 5.1 audio, the default MP4 preset copies the video, keeps the surround track and adds a stereo track for everyday playback.

![FileConvert in English, showing the file picker and four conversion presets](docs/converter.png)

## Run it locally

FileConvert needs Node.js 22.13 or newer, npm, FFmpeg and ffprobe.

### Windows

On a Windows 10 or 11 PC with [WinGet](https://learn.microsoft.com/en-us/windows/package-manager/winget/install), open PowerShell and run these two commands once.

```powershell
winget install --id OpenJS.NodeJS.LTS --exact --source winget
winget install --id Gyan.FFmpeg --exact --source winget
```

1. [Download the project ZIP](https://github.com/Obliv1onis/fileconvert/archive/refs/heads/main.zip) and choose **Extract All** in File Explorer.
2. Open the extracted `fileconvert-main` folder and double-click **[Start FileConvert.cmd](./Start%20FileConvert.cmd)**. The first launch downloads the project's npm packages. Leave the window open while you convert files.
3. The browser opens at [127.0.0.1:3781](http://127.0.0.1:3781/). Next time, just double-click the same file.

If you don't have WinGet, install [Node.js LTS](https://nodejs.org/en/download) and download a [Windows build of FFmpeg](https://www.gyan.dev/ffmpeg/builds/). Create a folder named `bin` next to the launcher and copy `ffmpeg.exe` and `ffprobe.exe` into it. FileConvert checks that folder before searching `PATH`.

If you already cloned the repository, open a new PowerShell window in the project folder and run `npm.cmd ci`, then `npm.cmd start`. Using `npm.cmd` also works when PowerShell blocks `npm.ps1`. If you moved the project from a Mac, run `npm.cmd ci` to install Windows versions of the native packages.

If the launcher reports a missing program after a WinGet install, open a new terminal and try `node --version`, `ffmpeg -version` and `ffprobe -version`. If only the last two fail, use the local `bin` folder described above.

### macOS

With Homebrew installed, run `brew install node ffmpeg`. Then run these commands in Terminal.

```sh
git clone https://github.com/Obliv1onis/fileconvert.git
cd fileconvert
npm ci
npm start
```

You can also double-click [启动轻转.command](./启动轻转.command) in Finder. Leave the terminal running. If the browser doesn't open, go to [127.0.0.1:3781](http://127.0.0.1:3781/).

### Language and shutdown

English is the default. Click **中文** in the top bar to switch to Chinese, or **English** to switch back. The browser remembers your choice. After setup, conversions work offline.

To stop the server, choose **Settings → Stop engine** or press **Ctrl+C** in the terminal. This stops unfinished jobs.

## Convert a file

1. Drop files onto the page or click **Choose files**. For a large video, use **Open large files directly** to skip the temporary input copy. Keep the source drive connected until the job finishes.
2. Pick an output format on each row, or use **Convert all to** for a batch. The sliders beside the format open the codec, resolution and audio settings.
3. Click **Start conversion**. The folder icon next to a finished job shows the result on disk.

Results go to `%USERPROFILE%\Downloads\FileConvert` on Windows and `~/Downloads/轻转` on macOS. Click **Change** next to **Save to** to choose another folder. **Save as** downloads an extra copy. If a name is taken, FileConvert adds a number to the new file.

For a whole folder, use the arrow beside **Choose files** and select **Add folder**. This includes subfolders. You can also select files in Windows Explorer, hold **Shift**, right-click and choose **Copy as path**. Select **Paste paths** in FileConvert and paste one path per line. Quoted paths such as `"D:\Home videos\Trip 01.mkv"` work as copied.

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

Open **All formats** for the input list. HEIC export is available on macOS only. On Windows, reading HEIC files depends on the FFmpeg build.

For H.264 and HEVC encoding, FileConvert tests NVIDIA NVENC, AMD AMF and Intel Quick Sync on Windows, and VideoToolbox on macOS. **Settings** shows the encoders that passed. If hardware encoding fails, FileConvert retries in software. Copying a compatible video stream doesn't require a GPU.

## Local deployment

Run the server on the computer that holds your files. It listens on `127.0.0.1` and can read local paths. Keep it on the loopback interface. Static hosting such as GitHub Pages can't run the conversion engine.

To run without opening a browser, use `npm run dev` in the project folder. These examples use port 4080 and a separate data directory.

**Windows PowerShell**

```powershell
$env:PORT = '4080'
$env:QZ_DATA_DIR = "$env:LOCALAPPDATA\FileConvert"
npm.cmd run dev
```

**macOS**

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

The tests generate their own media in temporary directories. The UI suite uses a separate browser profile. It looks for Chrome and, on Windows, Edge. Set `CHROME_PATH` if your browser is installed elsewhere. Screenshots go to `.local/qa/`.
