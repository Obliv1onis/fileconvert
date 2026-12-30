# 轻转

[Windows](#windows) · [macOS](#macos) · [English](./README.md)

轻转（FileConvert）可以在本机浏览器中批量转换视频、音频和图片。网页、转换任务和记录都在本机运行。无需账号，没有每日次数、文件数量或单文件大小配额。实际处理能力取决于本机性能、可用磁盘、文件系统和编码支持。

## 安装和启动

需要 Node.js 22.13 或更高版本、npm、FFmpeg 和 ffprobe。首次安装需要联网，安装好后可以离线转换。

### Windows

如果 Windows 10 或 11 上有 [WinGet](https://learn.microsoft.com/zh-cn/windows/package-manager/winget/install)，打开 PowerShell，依次运行以下两条命令。只需安装一次。

```powershell
winget install --id OpenJS.NodeJS.LTS --exact --source winget
winget install --id Gyan.FFmpeg --exact --source winget
```

1. [下载项目 ZIP](https://github.com/Obliv1onis/fileconvert/archive/refs/heads/main.zip)。在文件资源管理器里右键选择 **全部解压**。
2. 打开解压后的 `fileconvert-main` 文件夹，双击 **[Start FileConvert.cmd](./Start%20FileConvert.cmd)**。第一次启动会自动安装项目依赖，请保持窗口开启。
3. 浏览器会打开 [本地转换器](http://127.0.0.1:3781/)。点击右上角 **中文** 即可切换语言。以后双击同一个文件就能启动。

没有 WinGet 时，可以安装 [Node.js LTS](https://nodejs.org/en/download)，再下载 [Windows 版 FFmpeg](https://www.gyan.dev/ffmpeg/builds/)。在启动脚本旁边新建 `bin` 文件夹，把解压出的 `ffmpeg.exe` 和 `ffprobe.exe` 放进去，无需修改系统环境变量。

如果已经用 Git 克隆了项目，也可以在项目文件夹里打开新的 PowerShell 窗口，运行 `npm.cmd ci`，再运行 `npm.cmd start`。遇到 `npm.ps1` 被系统禁用时，直接用 `npm.cmd` 即可。从 Mac 复制来的项目需要重新运行 `npm.cmd ci` 安装 Windows 依赖。

用 WinGet 安装后如果提示缺少程序，请新开一个终端，分别运行 `node --version`、`ffmpeg -version` 和 `ffprobe -version`。如果只有后两条找不到程序，可以用上面的 `bin` 文件夹方式。

### macOS

使用 Homebrew 安装依赖时，先运行 `brew install node ffmpeg`，再在终端执行以下命令。

```sh
git clone https://github.com/Obliv1onis/fileconvert.git
cd fileconvert
npm ci
npm start
```

首次打开网页时默认显示英文。点击右上角的 **中文** 即可切换，浏览器会记住选择。切换语言不会刷新页面或中断任务。

## 日常使用

1. Windows 双击 [Start FileConvert.cmd](./Start%20FileConvert.cmd)，Mac 双击 [启动轻转.command](./启动轻转.command)。如果浏览器没有自动打开，可以访问 [http://127.0.0.1:3781](http://127.0.0.1:3781)。
2. 选择或拖入文件，检查目标格式。每行的滑杆按钮可以调整编码、分辨率、音轨或码率。
3. 点击 **开始转换**。Windows 默认保存在 `%USERPROFILE%\Downloads\FileConvert`，Mac 默认保存在 `~/Downloads/轻转`。点击网页底部的 **更改** 可以选择其他输出位置。遇到重名自动添加序号。
4. 在转换完成后点击文件夹图标定位结果，或在 **转换记录** 中查找。浏览器不支持的编码可使用本机播放器打开。

保持启动窗口运行。浏览器标签页可在文件读取完毕并开始转换后关闭，重新打开网页可查看进度。退出引擎时点击右上角 **设置 → 退出引擎**，或在启动窗口按 **Control + C**。正在处理的任务会停止，已完成的输出和历史记录会保留。

## 大文件和批量操作

- **大文件直读** 会在 Windows 和 macOS 上打开本机文件选择窗口，直接读取原件，省去临时副本。处理外接硬盘上的视频时，转换完成前请保持设备连接。
- **选择文件** 右侧的下拉菜单可以直接添加整个文件夹，包含子文件夹内支持的媒体文件。
- **粘贴本机路径** 也能直读。Windows 在文件资源管理器里选中文件，按住 **Shift** 右键，选择 **复制为路径**。直接粘贴 `"D:\家庭录像\旅行 01.mkv"` 这样的完整路径即可，双引号可以保留。Mac 在访达中按 **⌥ + ⌘ + C** 复制路径。每行一条，可一次粘贴多条。
- 浏览器文件选择、拖拽和剪贴板文件会分块写入本机的临时目录。转换完成、移除任务或正常退出后清理，失败或取消后可直接重试。不会上传到外部服务。
- 批量处理时可以按文件指定输出，也可以使用 **全部转换为**。不兼容的文件会保留原设置。设置中可选择 1–8 个并发任务，其他文件依次排队。大型视频建议同时处理 1–2 个。

## 常用转换

| 目标 | 推荐操作 |
| --- | --- |
| MKV 转 MP4 | 选择 MKV 后默认输出 MP4，保留全部音轨。智能转换优先复制 H.264 或 HEVC 视频流。多声道的默认音轨会额外生成一条适合普通扬声器的 AAC 立体声。 |
| 需要广泛的播放兼容性 | 在转换设置中选择 H.264。Windows 会试用 NVIDIA NVENC、AMD AMF 或 Intel Quick Sync，Mac 会试用 VideoToolbox。只有通过试编码的硬件才会出现在设置中，编码失败时会自动改用软件。 |
| 只换容器 | 选择 **仅重新封装**。编码必须与目标容器兼容。该模式不自动降级为重新编码。 |
| MP4 提取 MP3 | 带音轨的 MP4 默认提取到 MP3，默认码率 320 kbps。可以选择其他码率或指定音轨。转成 MP3 是有损编码。 |
| 从 MP4 取出原始 AAC | 选择 M4A 并保留原音轨，直接复制音频数据，避免再次有损压缩。 |
| 多音轨和字幕 | 智能转换默认保留多条音轨和兼容的文字字幕。MP4 的文字字幕会转为 MOV Text，复杂排版可能简化。PGS 等图形字幕不会写入 MP4，队列会提示。原始 MKV 不会被修改。 |

### MKV 转 MP4 时如何保留声音

日常使用选 **智能转换** 和 **保留全部音轨** 即可。有多种语言时会优先播放原片标为默认的语言，也可以在转换设置中指定某一条音轨。

- 普通单声道和立体声优先复制兼容的 AAC 音轨，其他编码按需转成 AAC。原片没有音轨时会保留无声视频。
- 默认音轨是 5.1 环绕声时，会把中置对白等声道混入默认的 AAC 立体声，并保留一条 5.1 音轨。AC-3、E-AC-3 和标准 AAC 环绕声直接复制，其他 5.1 编码转为标准 AAC 5.1。可在支持切换音轨的播放器中选择环绕声。
- **仅重新封装** 会保留原编码，不会增加立体声音轨。需要额外的播放兼容性时请选择智能转换。
- 保存前检查输出音轨数量、声道和默认标记，并对默认音轨进行短时解码。装有开发工具的 Mac 优先使用系统播放框架 AVFoundation，其余环境使用 FFmpeg。通过后显示 **音频已验证**。这项检查允许片头静音，无法判断原片本身是否全程静音。

### 输出格式

| 类型 | 支持的格式 |
| --- | --- |
| 视频 | MP4、MKV、MOV、WebM、AVI、TS、M4V，另可从视频生成 GIF 动图 |
| 音频 | MP3、WAV、FLAC、M4A、AAC、Opus、OGG、AIFF、WMA、AC3 |
| 图片 | JPG、PNG、WebP、AVIF、TIFF、GIF、HEIC、BMP |

网页的 **全部格式** 中可以搜索输入与输出扩展名。具体可用的输出由文件内的实际媒体轨道决定。无声视频不能提取音频。HEIC 目前仅支持在 Mac 上导出。Windows 能否读取 HEIC 取决于安装的 FFmpeg 版本和原文件的编码。

## 文件与记录

下载完成后，点击网页右上角的 **清理缓存** 即可一次清空任务列表、全部转换记录、缩略图和暂存的输入副本。未开始、已完成、已取消和失败的任务会从列表移除。清理后无法从记录中再次下载，但可直接打开对应的本机文件。

这个按钮会保留源文件、已保存的转换结果、浏览器下载的文件和个人设置。正在读取、排队或转换的任务会继续运行。下载仍在传输时，网页会提示等待下载完成后再清理。下载本身不会触发清理。

服务只监听本机回环地址 `127.0.0.1`。本地字体和脚本随应用提供，运行期间无需外网。清空队列或历史记录不会删除转换结果。项目下的 `.local/library.sqlite` 保存本机设置、历史记录及结果位置。`.local/work-*` 仅用于暂存输入和缩略图。意外退出后，下次启动会尝试清理已登记的残留临时文件。

## 开发与验证

服务需要在本机运行 Node.js 和 FFmpeg，单独托管 `public/` 目录无法转换文件。要使用其他端口并将运行数据放到单独的目录，可以在项目文件夹里打开 PowerShell，运行以下命令，然后访问 [127.0.0.1:4080](http://127.0.0.1:4080/)。

```powershell
$env:PORT = '4080'
$env:QZ_DATA_DIR = "$env:LOCALAPPDATA\FileConvert"
npm.cmd run dev
```

常用命令如下，Windows PowerShell 中也可以将 `npm` 写成 `npm.cmd`。

```sh
npm run dev    # 编译网页并启动本地服务
npm start      # 同时打开默认浏览器
npm run build  # 仅编译网页、样式和字体
npm test       # 转换、流保留、大文件、批量、记录与中断恢复测试
npm run test:ui  # 用独立的 Chrome 测试配置完成端到端检查
```

可以设置 `PORT` 更改端口，使用 `QZ_DATA_DIR` 指定状态目录，或用 `FFMPEG`、`FFPROBE` 指定可执行文件。界面测试可用 `CHROME_PATH` 指定 Chrome 路径，截图输出至 `.local/qa/`。测试使用合成媒体和临时输出目录。
